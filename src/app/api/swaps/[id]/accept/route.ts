import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import { getSwap, acceptSwap } from "@/lib/db";

const SESSION_COOKIE = "ss_session";
const AGE_COOKIE = "ss_age";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const swap = getSwap(id);
  if (!swap || swap.status === "hidden") {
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
  if (swap.session_id === sessionId) {
    return NextResponse.json({ error: "That's your own swap" }, { status: 400 });
  }

  const result = acceptSwap(id, sessionId);
  if (result === "taken") {
    return NextResponse.json({ error: "Already accepted by someone else" }, { status: 409 });
  }
  if (result === "closed") {
    return NextResponse.json({ error: "Swap is no longer open" }, { status: 409 });
  }

  const res = NextResponse.json({ ok: true, status: "accepted" });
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
