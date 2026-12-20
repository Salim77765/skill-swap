export const QUICK_NEED_TTL_MS = 24 * 60 * 60 * 1000; // needs expire after 24h
export const MAX_QUICK_NEEDS_PER_HOUR = 10;
export const MAX_QUICK_TEXT_LEN = 140;
export const QUICK_RADII = [1, 2, 5] as const;

export type QuickRadius = (typeof QUICK_RADII)[number];

export interface PublicQuickNeed {
  id: string;
  text: string;
  radiusKm: number;
  displayName: string | null;
  status: "open" | "got";
  mine: boolean;
  helperName: string | null;
  helperMine: boolean;
  helperLat: number | null;
  helperLng: number | null;
  needLat: number;
  needLng: number;
  ageMin: string;
  distanceKm: number | null;
}

export function isQuickRadius(v: unknown): v is QuickRadius {
  return typeof v === "number" && (QUICK_RADII as readonly number[]).includes(v);
}
