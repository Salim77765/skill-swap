import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, getSessionRatings, upsertSession } from "@/lib/db";

const SESSION_COOKIE = "ss_session";
const AGE_COOKIE = "ss_age";

export async function GET() {
  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  if (!sessionId) {
    return NextResponse.json({ displayName: null, rating: null, completed: 0 });
  }
  const session = getSession(sessionId);
  const ratings = getSessionRatings(sessionId);
  return NextResponse.json({
    displayName: session?.display_name ?? null,
    rating: ratings.avg,
    ratingCount: ratings.count,
    completed: ratings.completed,
  });
}

export async function POST(req: Request) {
  const store = await cookies();
  if (store.get(AGE_COOKIE)?.value !== "1") {
    return NextResponse.json({ error: "Age verification required" }, { status: 403 });
  }
  let sessionId = store.get(SESSION_COOKIE)?.value ?? "";
  if (!sessionId) {
    const { randomUUID } = await import("crypto");
    sessionId = randomUUID();
  }
  let body: { name?: string } = {};
  try {
    body = await req.json();
  } catch {}
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 30) : null;
  upsertSession(sessionId, name || null);
  const res = NextResponse.json({ ok: true, displayName: name });
  res.cookies.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return res;
}
