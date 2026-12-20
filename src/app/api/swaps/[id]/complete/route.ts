import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSwap, completeSwap } from "@/lib/db";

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
  const sessionId = store.get(SESSION_COOKIE)?.value ?? null;
  const isParty =
    sessionId != null &&
    (swap.session_id === sessionId || swap.accepted_by === sessionId);
  if (!isParty) {
    return NextResponse.json({ error: "Only swap participants can complete" }, { status: 403 });
  }
  if (swap.status !== "accepted") {
    return NextResponse.json({ error: "Swap is not active" }, { status: 409 });
  }

  completeSwap(id);
  return NextResponse.json({ ok: true, status: "done" });
}
