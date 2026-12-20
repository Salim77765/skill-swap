import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import { getSwap, insertRating } from "@/lib/db";

const SESSION_COOKIE = "ss_session";
const AGE_COOKIE = "ss_age";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const swap = getSwap(id);
  if (!swap || swap.status !== "done") {
    return NextResponse.json({ error: "Swap not found or not completed" }, { status: 404 });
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
  const isParty =
    swap.session_id === sessionId || swap.accepted_by === sessionId;
  if (!isParty) {
    return NextResponse.json({ error: "Only participants can rate" }, { status: 403 });
  }

  let body: { rating?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const rating = Math.round(Number(body.rating));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Rating must be 1-5" }, { status: 400 });
  }

  const added = insertRating(id, sessionId, rating);
  const res = NextResponse.json({ ok: true, alreadyRated: !added });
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
