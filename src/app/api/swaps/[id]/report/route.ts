import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import {
  getSwap,
  insertReport,
  countReports,
  countRecentReports,
  hideSwap,
  upsertSession,
  getSession,
} from "@/lib/db";
import {
  REPORT_REASONS,
  MAX_REPORTS_PER_HOUR,
  REPORT_HIDE_THRESHOLD,
  isReportReason,
} from "@/lib/swaps";

const SESSION_COOKIE = "ss_session";
const AGE_COOKIE = "ss_age";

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

  let body: { reason?: string; name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const reason = body.reason ?? "";
  if (!isReportReason(reason)) {
    return NextResponse.json({ error: "Invalid reason" }, { status: 400 });
  }

  const hourAgo = Date.now() - 60 * 60 * 1000;
  if (countRecentReports(sessionId, hourAgo) >= MAX_REPORTS_PER_HOUR) {
    return NextResponse.json({ error: "Slow down" }, { status: 429 });
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 30) : null;
  if (name) upsertSession(sessionId, name);
  getSession(sessionId);

  const added = insertReport(id, sessionId, reason);
  const reports = countReports(id);
  const hidden = reports >= REPORT_HIDE_THRESHOLD;
  if (hidden) hideSwap(id);

  const res = NextResponse.json({
    ok: true,
    alreadyReported: !added,
    reports,
    hidden,
    reasons: REPORT_REASONS,
  });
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
