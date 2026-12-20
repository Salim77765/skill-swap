import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getQuickNeed,
  setQuickNeedStatus,
  deleteQuickNeed,
  offerQuickHelp,
  addQuickNeedDecline,
  getSession,
  upsertSession,
} from "@/lib/db";

const SESSION_COOKIE = "ss_session";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const store = await cookies();
  let sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const need = getQuickNeed(id);
  if (!need) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let body: { status?: string; action?: string; lat?: number; lng?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // browse-only users have no session yet — mint one so help/decline work
  let freshSession = false;
  if (!sessionId && (body.action === "cant" || body.action === "help")) {
    sessionId = randomUUID();
    freshSession = true;
    upsertSession(sessionId, null);
  }
  const okRes = () => {
    const res = NextResponse.json({ ok: true });
    if (freshSession && sessionId) {
      res.cookies.set(SESSION_COOKIE, sessionId, {
        httpOnly: true,
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 30,
        path: "/",
      });
    }
    return res;
  };

  if (body.action === "cant") {
    // "I can't help" — hides the need for this user only; others still get notified
    if (!sessionId) {
      return NextResponse.json({ error: "Session required" }, { status: 401 });
    }
    if (need.session_id === sessionId || need.helper_session === sessionId) {
      return NextResponse.json({ error: "Not applicable" }, { status: 400 });
    }
    addQuickNeedDecline(id, sessionId);
    return okRes();
  }
  if (body.action === "help") {
    // anyone nearby can offer to help — first offer wins
    if (!sessionId) {
      return NextResponse.json({ error: "Session required" }, { status: 401 });
    }
    if (need.session_id === sessionId) {
      return NextResponse.json({ error: "That's your own need" }, { status: 400 });
    }
    const name = getSession(sessionId)?.display_name ?? null;
    const hLat = body.lat != null && Number.isFinite(Number(body.lat)) ? Number(body.lat) : null;
    const hLng = body.lng != null && Number.isFinite(Number(body.lng)) ? Number(body.lng) : null;
    if (
      !offerQuickHelp(
        id,
        sessionId,
        name,
        hLat != null && Math.abs(hLat) <= 90 ? hLat : null,
        hLng != null && Math.abs(hLng) <= 180 ? hLng : null
      )
    ) {
      return NextResponse.json({ error: "Need is closed or already has help" }, { status: 409 });
    }
    return okRes();
  }
  if (body.status !== "got") {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }
  // only the poster can mark it got
  if (!sessionId || need.session_id !== sessionId) {
    return NextResponse.json({ error: "Only the poster can do that" }, { status: 403 });
  }
  setQuickNeedStatus(id, "got");
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const need = getQuickNeed(id);
  if (!need) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!sessionId || need.session_id !== sessionId) {
    return NextResponse.json({ error: "Only the poster can delete" }, { status: 403 });
  }
  deleteQuickNeed(id);
  return NextResponse.json({ ok: true });
}
