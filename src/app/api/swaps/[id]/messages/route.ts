import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getSwap,
  getSwapMessages,
  insertSwapMessage,
  countRecentMessages,
  upsertSession,
  getSession,
} from "@/lib/db";
import { MAX_CHAT_LEN, MAX_MESSAGES_PER_HOUR } from "@/lib/swaps";

const SESSION_COOKIE = "ss_session";
const AGE_COOKIE = "ss_age";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const swap = getSwap(id);
  if (!swap) {
    return NextResponse.json({ error: "Swap not found" }, { status: 404 });
  }
  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const isParty =
    sessionId != null &&
    (swap.session_id === sessionId || swap.accepted_by === sessionId);
  if (!isParty) {
    return NextResponse.json({ error: "Only swap participants can chat" }, { status: 403 });
  }
  const messages = getSwapMessages(id).reverse().map((m) => ({
    id: m.id,
    body: m.body,
    displayName: m.display_name,
    ageMin: Math.max(0, Math.round((Date.now() - m.created_at) / 60000)),
    mine: m.session_id === sessionId,
  }));
  return NextResponse.json({ messages });
}

export async function POST(
  req: Request,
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
  const isParty =
    swap.session_id === sessionId ||
    (swap.status === "accepted" && swap.accepted_by === sessionId);
  if (!isParty) {
    return NextResponse.json({ error: "Only swap participants can chat" }, { status: 403 });
  }

  let body: { body?: string; name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const text = (body.body ?? "").trim();
  if (!text || text.length > MAX_CHAT_LEN) {
    return NextResponse.json(
      { error: `Message must be 1-${MAX_CHAT_LEN} characters` },
      { status: 400 }
    );
  }

  const hourAgo = Date.now() - 60 * 60 * 1000;
  if (countRecentMessages(sessionId, hourAgo) >= MAX_MESSAGES_PER_HOUR) {
    return NextResponse.json({ error: "Slow down — too many messages" }, { status: 429 });
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 30) : null;
  if (name) upsertSession(sessionId, name);
  const session = getSession(sessionId);
  const displayName = name || session?.display_name || null;

  insertSwapMessage({
    id: randomUUID(),
    swapId: id,
    sessionId,
    displayName,
    body: text,
  });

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
