import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getSwaps,
  insertSwap,
  upsertSession,
  getSession,
  countRecentSwaps,
  getRatingInfo,
  purgeExpiredSwaps,
  getBlockedSessionIds,
} from "@/lib/db";
import {
  SWAP_TTL_MS,
  MAX_SWAP_TEXT_LEN,
  MAX_SWAPS_PER_HOUR,
  isCategory,
  toPublicSwap,
} from "@/lib/swaps";

const SESSION_COOKIE = "ss_session";
const AGE_COOKIE = "ss_age";

async function getSessionId(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export async function GET(req: NextRequest) {
  const latParam = req.nextUrl.searchParams.get("lat");
  const lngParam = req.nextUrl.searchParams.get("lng");
  const viewerLat = latParam != null ? Number(latParam) : null;
  const viewerLng = lngParam != null ? Number(lngParam) : null;
  const hasViewerLoc =
    viewerLat != null && viewerLng != null && Number.isFinite(viewerLat) && Number.isFinite(viewerLng);

  const sessionId = await getSessionId();
  const cutoff = Date.now() - SWAP_TTL_MS;
  purgeExpiredSwaps(cutoff);
  const rows = getSwaps(cutoff);
  const blockedSessions = sessionId ? getBlockedSessionIds(sessionId) : new Set<string>();

  const swaps = rows
    .filter((row) => !row.session_id || !blockedSessions.has(row.session_id))
    .map((row) => {
      const rating = getRatingInfo(row.id);
      return toPublicSwap(
        row,
        hasViewerLoc ? viewerLat : null,
        hasViewerLoc ? viewerLng : null,
        sessionId,
        rating.avg,
        rating.count
      );
    })
    .sort((a, b) => {
      // open swaps first, then by distance (remote/unknown last)
      const statusOrder = (s: PublicSwapStatus) => (s === "open" ? 0 : 1);
      const d = (a.distanceKm ?? 999) - (b.distanceKm ?? 999);
      return statusOrder(a.status) - statusOrder(b.status) || d || b.ageMin - a.ageMin;
    });

  return NextResponse.json({ swaps });
}

type PublicSwapStatus = "open" | "accepted" | "done";

export async function POST(req: NextRequest) {
  let body: {
    offer?: string;
    want?: string;
    category?: string;
    remote?: boolean;
    lat?: number;
    lng?: number;
    name?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const offer = (body.offer ?? "").trim();
  const want = (body.want ?? "").trim().slice(0, MAX_SWAP_TEXT_LEN);
  const category = body.category ?? "other";
  const remote = body.remote === true;
  const lat = body.lat != null ? Number(body.lat) : null;
  const lng = body.lng != null ? Number(body.lng) : null;

  if (!offer || offer.length > MAX_SWAP_TEXT_LEN) {
    return NextResponse.json(
      { error: `Offer must be 1-${MAX_SWAP_TEXT_LEN} characters` },
      { status: 400 }
    );
  }
  if (want.length > MAX_SWAP_TEXT_LEN) {
    return NextResponse.json(
      { error: `Want must be under ${MAX_SWAP_TEXT_LEN} characters` },
      { status: 400 }
    );
  }
  if (!isCategory(category)) {
    return NextResponse.json({ error: "Invalid category" }, { status: 400 });
  }
  const hasLoc =
    lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if (!remote && !hasLoc) {
    return NextResponse.json(
      { error: "Location swaps need coordinates, or mark it as remote" },
      { status: 400 }
    );
  }

  const store = await cookies();
  if (store.get(AGE_COOKIE)?.value !== "1") {
    return NextResponse.json({ error: "Age verification required" }, { status: 403 });
  }
  let sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  if (!sessionId) {
    sessionId = randomUUID();
  }

  const hourAgo = Date.now() - 60 * 60 * 1000;
  if (countRecentSwaps(sessionId, hourAgo) >= MAX_SWAPS_PER_HOUR) {
    return NextResponse.json(
      { error: `Slow down — max ${MAX_SWAPS_PER_HOUR} swaps per hour` },
      { status: 429 }
    );
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 30) : null;
  upsertSession(sessionId, name || null);
  const session = getSession(sessionId);
  const displayName = name || session?.display_name || null;

  insertSwap({
    id: randomUUID(),
    offer,
    want,
    category,
    remote,
    lat: hasLoc ? lat : null,
    lng: hasLoc ? lng : null,
    displayName,
    sessionId,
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
