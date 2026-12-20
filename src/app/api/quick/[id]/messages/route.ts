import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getQuickNeed,
  getQuickMessages,
  insertQuickMessage,
  getSession,
  countRecentQuickMessages,
} from "@/lib/db";
import { MAX_CHAT_LEN, type PublicMessage } from "@/lib/swaps";

const SESSION_COOKIE = "ss_session";
const MAX_MSG_PER_HOUR = 60;

type Ctx = { params: Promise<{ id: string }> };

// only the poster and the helper can read/write a need's chat
function isParty(need: { session_id: string | null; helper_session: string | null }, sessionId: string | null) {
  return sessionId !== null && (need.session_id === sessionId || need.helper_session === sessionId);
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const need = getQuickNeed(id);
  if (!need) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  if (!isParty(need, sessionId)) {
    return NextResponse.json({ error: "Not a participant" }, { status: 403 });
  }

  const messages: PublicMessage[] = getQuickMessages(id)
    .map((m) => ({
      id: m.id,
      body: m.body,
      displayName: m.display_name,
      ageMin: Math.max(0, Math.round((Date.now() - m.created_at) / 60000)),
      mine: m.session_id === sessionId,
    }))
    .reverse();
  return NextResponse.json({ messages });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const need = getQuickNeed(id);
  if (!need) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (need.status !== "open" || !need.helper_session) {
    return NextResponse.json({ error: "Chat opens after someone offers help" }, { status: 409 });
  }

  const store = await cookies();
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  if (!isParty(need, sessionId)) {
    return NextResponse.json({ error: "Not a participant" }, { status: 403 });
  }

  let body: { body?: string };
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
  if (countRecentQuickMessages(sessionId!, hourAgo) >= MAX_MSG_PER_HOUR) {
    return NextResponse.json({ error: "Slow down — too many messages" }, { status: 429 });
  }

  insertQuickMessage({
    id: randomUUID(),
    needId: id,
    sessionId,
    displayName: getSession(sessionId!)?.display_name ?? null,
    body: text,
  });
  return NextResponse.json({ ok: true });
}
