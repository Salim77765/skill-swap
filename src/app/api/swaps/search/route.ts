import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSwaps, purgeExpiredSwaps, getRatingInfo, getBlockedSessionIds } from "@/lib/db";
import { SWAP_TTL_MS, toPublicSwap } from "@/lib/swaps";
import { searchSwaps } from "@/lib/search";

const SESSION_COOKIE = "ss_session";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q") ?? "";
  const latParam = req.nextUrl.searchParams.get("lat");
  const lngParam = req.nextUrl.searchParams.get("lng");
  const viewerLat = latParam != null ? Number(latParam) : null;
  const viewerLng = lngParam != null ? Number(lngParam) : null;
  const hasViewerLoc =
    viewerLat != null && viewerLng != null && Number.isFinite(viewerLat) && Number.isFinite(viewerLng);

  if (!q.trim()) {
    return NextResponse.json({ error: "q is required" }, { status: 400 });
  }

  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const cutoff = Date.now() - SWAP_TTL_MS;
  purgeExpiredSwaps(cutoff);
  const rows = getSwaps(cutoff);
  const blockedSessions = sessionId ? getBlockedSessionIds(sessionId) : new Set<string>();

  const publicSwaps = rows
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
    });

  // only swaps pinned on the map are searchable
  const hits = searchSwaps(
    q,
    publicSwaps.filter((s) => s.lat != null && s.lng != null),
    hasViewerLoc ? viewerLat : null,
    hasViewerLoc ? viewerLng : null
  );
  return NextResponse.json({
    swaps: hits.map((h) => h.swap),
    matches: hits.length,
  });
}
