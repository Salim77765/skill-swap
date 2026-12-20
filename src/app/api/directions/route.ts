import { NextRequest, NextResponse } from "next/server";

const ORS_URL = "https://api.heigit.org/openrouteservice/v2/directions";
const PROFILES = new Set(["driving-car", "foot-walking", "cycling-regular"]);

interface RouteResult {
  coordinates: [number, number][]; // [lng, lat]
  distanceM: number | null;
  durationS: number | null;
}

async function routeORS(
  profile: string,
  from: [number, number],
  to: [number, number],
  apiKey: string
): Promise<RouteResult | null> {
  const res = await fetch(`${ORS_URL}/${profile}/geojson`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ coordinates: [from, to] }),
  });
  if (!res.ok) return null;

  const data = await res.json();
  const feature = data?.features?.[0];
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length === 0) return null;

  // ORS geojson exposes totals in properties.summary, per-leg detail in segments
  const summary = feature?.properties?.summary ?? {};
  const segments = feature?.properties?.segments;
  let distanceM: number | null = summary.distance ?? null;
  let durationS: number | null = summary.duration ?? null;
  if ((distanceM == null || durationS == null) && Array.isArray(segments) && segments.length > 0) {
    if (distanceM == null) {
      distanceM = segments.reduce((s: number, seg: { distance?: number }) => s + (seg.distance ?? 0), 0);
    }
    if (durationS == null) {
      durationS = segments.reduce((s: number, seg: { duration?: number }) => s + (seg.duration ?? 0), 0);
    }
  }

  return { coordinates: coords, distanceM, durationS };
}

// Proxy to OpenRouteService so the API key stays server-side.
// Returns { coordinates: [[lng,lat],...], distanceM, durationS, profile }
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const fromLat = Number(p.get("fromLat"));
  const fromLng = Number(p.get("fromLng"));
  const toLat = Number(p.get("toLat"));
  const toLng = Number(p.get("toLng"));
  const profileParam = p.get("profile") ?? "driving-car";
  const profile = PROFILES.has(profileParam) ? profileParam : "driving-car";

  const valid =
    [fromLat, fromLng, toLat, toLng].every((n) => Number.isFinite(n) && Math.abs(n) <= 180) &&
    Math.abs(fromLat) <= 90 &&
    Math.abs(toLat) <= 90;
  if (!valid) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  const apiKey = process.env.ORS_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Routing not configured" }, { status: 503 });
  }

  try {
    const result = await routeORS(profile, [fromLng, fromLat], [toLng, toLat], apiKey);
    if (!result) {
      return NextResponse.json({ error: "No route found" }, { status: 404 });
    }
    return NextResponse.json({ ...result, profile });
  } catch {
    return NextResponse.json({ error: "Routing unavailable" }, { status: 502 });
  }
}
