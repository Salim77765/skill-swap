import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getQuickNeed, setQuickNeedStatus, deleteQuickNeed } from "@/lib/db";

const SESSION_COOKIE = "ss_session";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const need = getQuickNeed(id);
  if (!need) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let body: { status?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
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
