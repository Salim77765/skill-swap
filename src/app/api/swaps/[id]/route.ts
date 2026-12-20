import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSwap } from "@/lib/db";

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
  return NextResponse.json({
    swap: {
      id: swap.id,
      status: swap.status,
      isParty,
      isOwner: swap.session_id === sessionId,
      acceptedByMe: swap.accepted_by === sessionId,
    },
  });
}

// owner can delete their own open swap
export async function DELETE(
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
  if (swap.session_id !== sessionId) {
    return NextResponse.json({ error: "Not your swap" }, { status: 403 });
  }
  if (swap.status !== "open") {
    return NextResponse.json({ error: "Only open swaps can be deleted" }, { status: 409 });
  }
  const { deleteSwap } = await import("@/lib/db");
  deleteSwap(id);
  return NextResponse.json({ ok: true });
}
