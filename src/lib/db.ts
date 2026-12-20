import { DatabaseSync } from "node:sqlite";
import path from "path";
import fs from "fs";

const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new DatabaseSync(path.join(dataDir, "skillswap.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS swaps (
    id TEXT PRIMARY KEY,
    offer TEXT NOT NULL,
    want TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    remote INTEGER NOT NULL DEFAULT 0,
    lat REAL,
    lng REAL,
    display_name TEXT,
    session_id TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    accepted_by TEXT,
    created_at INTEGER NOT NULL,
    completed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_swaps_created ON swaps(created_at);
  CREATE INDEX IF NOT EXISTS idx_swaps_status ON swaps(status);

  CREATE TABLE IF NOT EXISTS swap_messages (
    id TEXT PRIMARY KEY,
    swap_id TEXT NOT NULL,
    session_id TEXT,
    display_name TEXT,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_swap_messages_swap ON swap_messages(swap_id, created_at);

  CREATE TABLE IF NOT EXISTS swap_ratings (
    swap_id TEXT NOT NULL,
    rater_session TEXT NOT NULL,
    rating INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (swap_id, rater_session)
  );

  CREATE TABLE IF NOT EXISTS reports (
    swap_id TEXT NOT NULL,
    reporter_session TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (swap_id, reporter_session)
  );

  CREATE TABLE IF NOT EXISTS blocks (
    blocker_session TEXT NOT NULL,
    blocked_session TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (blocker_session, blocked_session)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    display_name TEXT,
    completed_swaps INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS quick_needs (
    id TEXT PRIMARY KEY,
    session_id TEXT,
    display_name TEXT,
    text TEXT NOT NULL,
    radius_km INTEGER NOT NULL DEFAULT 2,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_quick_created ON quick_needs(created_at);
`);

// helper columns added after initial release — ignore "duplicate column" on re-run
try {
  db.exec("ALTER TABLE quick_needs ADD COLUMN helper_session TEXT");
} catch {}
try {
  db.exec("ALTER TABLE quick_needs ADD COLUMN helper_name TEXT");
} catch {}
try {
  db.exec("ALTER TABLE quick_needs ADD COLUMN helper_lat REAL");
} catch {}
try {
  db.exec("ALTER TABLE quick_needs ADD COLUMN helper_lng REAL");
} catch {}

try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS quick_messages (
      id TEXT PRIMARY KEY,
      need_id TEXT NOT NULL,
      session_id TEXT,
      display_name TEXT,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_quick_messages_need ON quick_messages(need_id, created_at);

    CREATE TABLE IF NOT EXISTS quick_need_declines (
      need_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (need_id, session_id)
    );
  `);
} catch {}

export interface SwapRow {
  id: string;
  offer: string;
  want: string;
  category: string;
  remote: number;
  lat: number | null;
  lng: number | null;
  display_name: string | null;
  session_id: string | null;
  status: string;
  accepted_by: string | null;
  created_at: number;
  completed_at: number | null;
}

export function purgeExpiredSwaps(cutoff: number): void {
  db.prepare(
    `DELETE FROM swap_messages WHERE swap_id IN (SELECT id FROM swaps WHERE created_at <= ?)`
  ).run(cutoff);
  db.prepare(
    `DELETE FROM swap_ratings WHERE swap_id IN (SELECT id FROM swaps WHERE created_at <= ?)`
  ).run(cutoff);
  db.prepare(
    `DELETE FROM reports WHERE swap_id IN (SELECT id FROM swaps WHERE created_at <= ?)`
  ).run(cutoff);
  db.prepare("DELETE FROM swaps WHERE created_at <= ?").run(cutoff);
}

export function getSwaps(cutoff: number): SwapRow[] {
  return db
    .prepare("SELECT * FROM swaps WHERE created_at > ? AND status != 'hidden' ORDER BY created_at DESC LIMIT 200")
    .all(cutoff) as unknown as SwapRow[];
}

export function insertSwap(s: {
  id: string;
  offer: string;
  want: string;
  category: string;
  remote: boolean;
  lat: number | null;
  lng: number | null;
  displayName: string | null;
  sessionId: string;
}): void {
  db.prepare(
    `INSERT INTO swaps (id, offer, want, category, remote, lat, lng, display_name, session_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
  ).run(
    s.id,
    s.offer,
    s.want,
    s.category,
    s.remote ? 1 : 0,
    s.lat,
    s.lng,
    s.displayName,
    s.sessionId,
    Date.now()
  );
}

export function getSwap(id: string): SwapRow | undefined {
  return db.prepare("SELECT * FROM swaps WHERE id = ?").get(id) as SwapRow | undefined;
}

export function acceptSwap(id: string, sessionId: string): "ok" | "taken" | "closed" {
  const res = db
    .prepare(
      "UPDATE swaps SET status = 'accepted', accepted_by = ? WHERE id = ? AND status = 'open'"
    )
    .run(sessionId, id);
  if (res.changes > 0) return "ok";
  const row = getSwap(id);
  if (!row) return "closed";
  return row.status === "open" ? "closed" : "taken";
}

export function completeSwap(id: string): boolean {
  const swap = getSwap(id);
  if (!swap || swap.status !== "accepted") return false;
  db.prepare("UPDATE swaps SET status = 'done', completed_at = ? WHERE id = ?").run(
    Date.now(),
    id
  );
  // bump completed count for both parties
  for (const sid of [swap.session_id, swap.accepted_by]) {
    if (sid) {
      db.prepare("UPDATE sessions SET completed_swaps = completed_swaps + 1 WHERE id = ?").run(sid);
    }
  }
  return true;
}

export function insertRating(swapId: string, raterSession: string, rating: number): boolean {
  const res = db
    .prepare(
      "INSERT OR IGNORE INTO swap_ratings (swap_id, rater_session, rating, created_at) VALUES (?, ?, ?, ?)"
    )
    .run(swapId, raterSession, rating, Date.now());
  return res.changes > 0;
}

export function getRatingInfo(swapId: string): { avg: number | null; count: number } {
  const row = db
    .prepare("SELECT AVG(rating) AS avg, COUNT(*) AS n FROM swap_ratings WHERE swap_id = ?")
    .get(swapId) as { avg: number | null; n: number };
  return { avg: row.avg != null ? Math.round(row.avg * 10) / 10 : null, count: row.n };
}

export function getSessionRatings(sessionId: string): { avg: number | null; count: number; completed: number } {
  const row = db
    .prepare(
      `SELECT AVG(r.rating) AS avg, COUNT(*) AS n FROM swap_ratings r
       JOIN swaps s ON s.id = r.swap_id
       WHERE (s.session_id = ? OR s.accepted_by = ?) AND s.status = 'done'`
    )
    .get(sessionId, sessionId) as { avg: number | null; n: number };
  const sess = db
    .prepare("SELECT completed_swaps FROM sessions WHERE id = ?")
    .get(sessionId) as { completed_swaps: number } | undefined;
  return {
    avg: row.avg != null ? Math.round(row.avg * 10) / 10 : null,
    count: row.n,
    completed: sess?.completed_swaps ?? 0,
  };
}

export function getSession(id: string): { id: string; display_name: string | null } | undefined {
  return db.prepare("SELECT id, display_name FROM sessions WHERE id = ?").get(id) as
    | { id: string; display_name: string | null }
    | undefined;
}

export function upsertSession(id: string, displayName: string | null): void {
  db.prepare(
    `INSERT INTO sessions (id, display_name, completed_swaps, created_at) VALUES (?, ?, 0, ?)
     ON CONFLICT(id) DO UPDATE SET display_name = COALESCE(excluded.display_name, sessions.display_name)`
  ).run(id, displayName, Date.now());
}

export function countRecentSwaps(sessionId: string, cutoff: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM swaps WHERE session_id = ? AND created_at > ?")
    .get(sessionId, cutoff) as { n: number };
  return row.n;
}

export interface SwapMessageRow {
  id: string;
  swap_id: string;
  session_id: string | null;
  display_name: string | null;
  body: string;
  created_at: number;
}

export function getSwapMessages(swapId: string): SwapMessageRow[] {
  return db
    .prepare(
      "SELECT * FROM swap_messages WHERE swap_id = ? ORDER BY created_at DESC LIMIT 50"
    )
    .all(swapId) as unknown as SwapMessageRow[];
}

export function insertSwapMessage(m: {
  id: string;
  swapId: string;
  sessionId: string | null;
  displayName: string | null;
  body: string;
}): void {
  db.prepare(
    "INSERT INTO swap_messages (id, swap_id, session_id, display_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(m.id, m.swapId, m.sessionId, m.displayName, m.body, Date.now());
}

export function countRecentMessages(sessionId: string, cutoff: number): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS n FROM swap_messages WHERE session_id = ? AND created_at > ?"
    )
    .get(sessionId, cutoff) as { n: number };
  return row.n;
}

export function deleteSwap(id: string): void {
  db.prepare("DELETE FROM swap_messages WHERE swap_id = ?").run(id);
  db.prepare("DELETE FROM swap_ratings WHERE swap_id = ?").run(id);
  db.prepare("DELETE FROM reports WHERE swap_id = ?").run(id);
  db.prepare("DELETE FROM swaps WHERE id = ?").run(id);
}

export function insertReport(swapId: string, reporterSession: string, reason: string): boolean {
  const res = db
    .prepare(
      "INSERT OR IGNORE INTO reports (swap_id, reporter_session, reason, created_at) VALUES (?, ?, ?, ?)"
    )
    .run(swapId, reporterSession, reason, Date.now());
  return res.changes > 0;
}

export function countReports(swapId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM reports WHERE swap_id = ?")
    .get(swapId) as { n: number };
  return row.n;
}

export function countRecentReports(sessionId: string, cutoff: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM reports WHERE reporter_session = ? AND created_at > ?")
    .get(sessionId, cutoff) as { n: number };
  return row.n;
}

export function hideSwap(id: string): void {
  db.prepare("UPDATE swaps SET status = 'hidden' WHERE id = ?").run(id);
}

export function addBlock(blockerSession: string, blockedSession: string): void {
  db.prepare(
    "INSERT OR IGNORE INTO blocks (blocker_session, blocked_session, created_at) VALUES (?, ?, ?)"
  ).run(blockerSession, blockedSession, Date.now());
}

export function getBlockedSessionIds(blockerSession: string): Set<string> {
  const rows = db
    .prepare("SELECT blocked_session AS id FROM blocks WHERE blocker_session = ?")
    .all(blockerSession) as unknown as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

/* ---- quick needs (borrow/lend nearby board) ---- */

export interface QuickNeedRow {
  id: string;
  session_id: string | null;
  display_name: string | null;
  text: string;
  radius_km: number;
  lat: number;
  lng: number;
  status: string;
  helper_session: string | null;
  helper_name: string | null;
  helper_lat: number | null;
  helper_lng: number | null;
  created_at: number;
}

export function purgeExpiredQuickNeeds(cutoff: number): void {
  db.prepare("DELETE FROM quick_needs WHERE created_at <= ?").run(cutoff);
  db.prepare(
    "DELETE FROM quick_messages WHERE need_id NOT IN (SELECT id FROM quick_needs) OR created_at <= ?"
  ).run(cutoff);
}

export function getQuickNeeds(cutoff: number): QuickNeedRow[] {
  return db
    .prepare("SELECT * FROM quick_needs WHERE created_at > ? ORDER BY created_at DESC LIMIT 100")
    .all(cutoff) as unknown as QuickNeedRow[];
}

export function getQuickNeed(id: string): QuickNeedRow | undefined {
  return db.prepare("SELECT * FROM quick_needs WHERE id = ?").get(id) as
    | QuickNeedRow
    | undefined;
}

export function insertQuickNeed(n: {
  id: string;
  sessionId: string;
  displayName: string | null;
  text: string;
  radiusKm: number;
  lat: number;
  lng: number;
}): void {
  db.prepare(
    `INSERT INTO quick_needs (id, session_id, display_name, text, radius_km, lat, lng, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`
  ).run(n.id, n.sessionId, n.displayName, n.text, n.radiusKm, n.lat, n.lng, Date.now());
}

export function setQuickNeedStatus(id: string, status: string): boolean {
  const res = db.prepare("UPDATE quick_needs SET status = ? WHERE id = ?").run(status, id);
  return res.changes > 0;
}

export function offerQuickHelp(
  id: string,
  sessionId: string,
  name: string | null,
  lat: number | null,
  lng: number | null
): boolean {
  const res = db
    .prepare(
      "UPDATE quick_needs SET helper_session = ?, helper_name = ?, helper_lat = ?, helper_lng = ? WHERE id = ? AND status = 'open' AND helper_session IS NULL"
    )
    .run(sessionId, name, lat, lng, id);
  return res.changes > 0;
}

export interface QuickMessageRow {
  id: string;
  need_id: string;
  session_id: string | null;
  display_name: string | null;
  body: string;
  created_at: number;
}

export function getQuickMessages(needId: string): QuickMessageRow[] {
  return db
    .prepare(
      "SELECT * FROM quick_messages WHERE need_id = ? ORDER BY created_at DESC LIMIT 50"
    )
    .all(needId) as unknown as QuickMessageRow[];
}

export function insertQuickMessage(m: {
  id: string;
  needId: string;
  sessionId: string | null;
  displayName: string | null;
  body: string;
}): void {
  db.prepare(
    "INSERT INTO quick_messages (id, need_id, session_id, display_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(m.id, m.needId, m.sessionId, m.displayName, m.body, Date.now());
}

export function addQuickNeedDecline(needId: string, sessionId: string): void {
  db.prepare(
    "INSERT OR IGNORE INTO quick_need_declines (need_id, session_id, created_at) VALUES (?, ?, ?)"
  ).run(needId, sessionId, Date.now());
}

export function getDeclinedNeedIds(sessionId: string): Set<string> {
  const rows = db
    .prepare("SELECT need_id AS id FROM quick_need_declines WHERE session_id = ?")
    .all(sessionId) as unknown as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

export function countRecentQuickMessages(sessionId: string, cutoff: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM quick_messages WHERE session_id = ? AND created_at > ?")
    .get(sessionId, cutoff) as { n: number };
  return row.n;
}

export function deleteQuickNeed(id: string): void {
  db.prepare("DELETE FROM quick_needs WHERE id = ?").run(id);
}

export function countRecentQuickNeeds(sessionId: string, cutoff: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM quick_needs WHERE session_id = ? AND created_at > ?")
    .get(sessionId, cutoff) as { n: number };
  return row.n;
}
