import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getQuickNeeds,
  insertQuickNeed,
  upsertSession,
  getSession,
  countRecentQuickNeeds,
  purgeExpiredQuickNeeds,
  getBlockedSessionIds,
  getDeclinedNeedIds,
} from "@/lib/db";
import { distanceKm, timeAgo } from "@/lib/swaps";
import {
  QUICK_NEED_TTL_MS,
  MAX_QUICK_NEEDS_PER_HOUR,
  MAX_QUICK_TEXT_LEN,
  isQuickRadius,
  type PublicQuickNeed,
} from "@/lib/quick";

const SESSION_COOKIE = "ss_session";
const AGE_COOKIE = "ss_age";

export async function GET(req: NextRequest) {
  const latParam = req.nextUrl.searchParams.get("lat");
  const lngParam = req.nextUrl.searchParams.get("lng");
  const viewerLat = latParam != null ? Number(latParam) : null;
  const viewerLng = lngParam != null ? Number(lngParam) : null;
  const hasViewerLoc =
    viewerLat != null && viewerLng != null && Number.isFinite(viewerLat) && Number.isFinite(viewerLng);

  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const cutoff = Date.now() - QUICK_NEED_TTL_MS;
  purgeExpiredQuickNeeds(cutoff);
  const rows = getQuickNeeds(cutoff);
  const blocked = sessionId ? getBlockedSessionIds(sessionId) : new Set<string>();
  const declined = sessionId ? getDeclinedNeedIds(sessionId) : new Set<string>();

  const needs: PublicQuickNeed[] = rows
    .filter(
      (r) =>
        r.status === "open" &&
        !declined.has(r.id) &&
        (!r.session_id || !blocked.has(r.session_id))
    )
    .map((r) => ({
      id: r.id,
      text: r.text,
      radiusKm: r.radius_km,
      displayName: r.display_name,
      status: r.status === "got" ? ("got" as const) : ("open" as const),
      mine: sessionId !== null && r.session_id === sessionId,
      helperName: r.helper_name ?? (r.helper_session ? "someone" : null),
      helperMine: sessionId !== null && r.helper_session === sessionId,
      helperLat: r.helper_lat,
      helperLng: r.helper_lng,
      needLat: r.lat,
      needLng: r.lng,
      ageMin: timeAgo(Math.max(0, Math.round((Date.now() - r.created_at) / 60000))),
      distanceKm:
        hasViewerLoc
          ? Math.round(distanceKm(viewerLat, viewerLng, r.lat, r.lng) * 10) / 10
          : null,
    }))
    .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));

  return NextResponse.json({ needs });
}

export async function POST(req: NextRequest) {
  let body: {
    text?: string;
    radiusKm?: number;
    lat?: number;
    lng?: number;
    name?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const text = (body.text ?? "").trim();
  const radiusKm = body.radiusKm;
  const lat = body.lat != null ? Number(body.lat) : null;
  const lng = body.lng != null ? Number(body.lng) : null;

  if (!text || text.length > MAX_QUICK_TEXT_LEN) {
    return NextResponse.json(
      { error: `Need must be 1-${MAX_QUICK_TEXT_LEN} characters` },
      { status: 400 }
    );
  }
  if (!isQuickRadius(radiusKm)) {
    return NextResponse.json({ error: "Pick a radius of 1, 2 or 5 km" }, { status: 400 });
  }
  const hasLoc =
    lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if (!hasLoc) {
    return NextResponse.json({ error: "Quick needs need your location" }, { status: 400 });
  }

  const store = await cookies();
  if (store.get(AGE_COOKIE)?.value !== "1") {
    return NextResponse.json({ error: "Age verification required" }, { status: 403 });
  }
  let sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  if (!sessionId) sessionId = randomUUID();

  const hourAgo = Date.now() - 60 * 60 * 1000;
  if (countRecentQuickNeeds(sessionId, hourAgo) >= MAX_QUICK_NEEDS_PER_HOUR) {
    return NextResponse.json(
      { error: `Slow down — max ${MAX_QUICK_NEEDS_PER_HOUR} quick needs per hour` },
      { status: 429 }
    );
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 30) : null;
  upsertSession(sessionId, name || null);
  const session = getSession(sessionId);

  insertQuickNeed({
    id: randomUUID(),
    sessionId,
    displayName: name || session?.display_name || null,
    text,
    radiusKm,
    lat: lat!,
    lng: lng!,
  });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return res;
}
