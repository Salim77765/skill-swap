import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import { getSwap, addBlock, getSession } from "@/lib/db";

const SESSION_COOKIE = "ss_session";
const AGE_COOKIE = "ss_age";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const swap = getSwap(id);
  if (!swap) {
    return NextResponse.json({ error: "Swap not found" }, { status: 404 });
  }

  const store = await cookies();
  if (store.get(AGE_COOKIE)?.value !== "1") {
    return NextResponse.json({ error: "Age verification required" }, { status: 403 });
  }
  let sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const isNewSession = !sessionId;
  if (!sessionId) {
    sessionId = randomUUID();
  }
  if (!swap.session_id || swap.session_id === sessionId) {
    return NextResponse.json({ error: "Can't block this user" }, { status: 400 });
  }

  addBlock(sessionId, swap.session_id);
  getSession(sessionId);

  const res = NextResponse.json({ ok: true });
  if (isNewSession) {
    res.cookies.set(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
  }
  return res;
}
