export const SWAP_CATEGORIES = [
  { id: "tech", label: "Tech help" },
  { id: "design", label: "Design" },
  { id: "writing", label: "Writing" },
  { id: "tutoring", label: "Tutoring" },
  { id: "food", label: "Food" },
  { id: "errands", label: "Errands" },
  { id: "repairs", label: "Repairs" },
  { id: "fitness", label: "Fitness" },
  { id: "music", label: "Music" },
  { id: "other", label: "Other" },
] as const;

export type SwapCategory = (typeof SWAP_CATEGORIES)[number]["id"];

export const CATEGORY_COLORS: Record<SwapCategory, string> = {
  tech: "#38bdf8",
  design: "#e879f9",
  writing: "#fbbf24",
  tutoring: "#4ade80",
  food: "#fb923c",
  errands: "#a78bfa",
  repairs: "#f87171",
  fitness: "#34d399",
  music: "#f472b6",
  other: "#9ca3af",
};

export const SWAP_TTL_MS = 7 * 24 * 60 * 60 * 1000; // swaps live for 7 days
export const MAX_SWAP_TEXT_LEN = 140;
export const MAX_SWAPS_PER_HOUR = 10;
export const MAX_MESSAGES_PER_HOUR = 60;
export const MAX_CHAT_LEN = 280;
export const MAX_REPORTS_PER_HOUR = 30;
export const REPORT_HIDE_THRESHOLD = 3;

export const REPORT_REASONS = [
  { id: "spam", label: "Spam" },
  { id: "scam", label: "Scam" },
  { id: "harassment", label: "Harassment" },
  { id: "inappropriate", label: "Inappropriate" },
  { id: "other", label: "Other" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["id"];

export function isReportReason(v: string): v is ReportReason {
  return REPORT_REASONS.some((r) => r.id === v);
}

export function isCategory(v: string): v is SwapCategory {
  return SWAP_CATEGORIES.some((c) => c.id === v);
}

export function timeAgo(ageMin: number): string {
  if (ageMin < 1) return "just now";
  if (ageMin < 60) return `${ageMin}m ago`;
  const h = Math.floor(ageMin / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export interface PublicSwap {
  id: string;
  offer: string;
  want: string;
  category: SwapCategory;
  remote: boolean;
  lat: number | null;
  lng: number | null;
  displayName: string | null;
  status: "open" | "accepted" | "done";
  mine: boolean;
  acceptedByMe: boolean;
  ageMin: number;
  distanceKm: number | null;
  ratingAvg: number | null;
  ratingCount: number;
}

export interface PublicMessage {
  id: string;
  body: string;
  displayName: string | null;
  ageMin: number;
  mine: boolean;
}

// Round coords to ~110m precision so exact locations aren't exposed
export function toPublicSwap(
  row: {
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
  },
  viewerLat: number | null,
  viewerLng: number | null,
  viewerSession: string | null,
  ratingAvg: number | null,
  ratingCount: number
): PublicSwap {
  const hasLoc = row.lat != null && row.lng != null;
  return {
    id: row.id,
    offer: row.offer,
    want: row.want,
    category: isCategory(row.category) ? row.category : "other",
    remote: row.remote === 1,
    lat: hasLoc ? Math.round(row.lat! * 1000) / 1000 : null,
    lng: hasLoc ? Math.round(row.lng! * 1000) / 1000 : null,
    displayName: row.display_name,
    status: row.status === "accepted" || row.status === "done" ? row.status : "open",
    mine: viewerSession !== null && row.session_id === viewerSession,
    acceptedByMe: viewerSession !== null && row.accepted_by === viewerSession,
    ageMin: Math.max(0, Math.round((Date.now() - row.created_at) / 60000)),
    distanceKm:
      hasLoc && viewerLat != null && viewerLng != null
        ? Math.round(distanceKm(viewerLat, viewerLng, row.lat!, row.lng!) * 10) / 10
        : null,
    ratingAvg,
    ratingCount,
  };
}
