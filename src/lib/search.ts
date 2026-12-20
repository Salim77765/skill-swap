import type { SwapCategory, PublicSwap } from "@/lib/swaps";
import { distanceKm } from "@/lib/swaps";

// keyword/synonym map: query term -> categories it implies
const TERM_CATEGORIES: Record<string, SwapCategory[]> = {
  laptop: ["tech"], computer: ["tech"], phone: ["tech"], smartphone: ["tech"],
  coding: ["tech"], python: ["tech"], javascript: ["tech"], app: ["tech"],
  website: ["tech", "design"], wifi: ["tech"], printer: ["tech"], software: ["tech"],
  debugging: ["tech"], tech: ["tech"],
  logo: ["design"], design: ["design"], poster: ["design"], graphic: ["design"],
  flyer: ["design"], branding: ["design"], photoshop: ["design"], ui: ["design"],
  resume: ["writing"], cv: ["writing"], linkedin: ["writing"], copy: ["writing"],
  editing: ["writing", "design"], blog: ["writing"], article: ["writing"],
  essay: ["writing"], content: ["writing"], proposal: ["writing"], writing: ["writing"],
  tutor: ["tutoring"], teach: ["tutoring"], teaching: ["tutoring"], lesson: ["tutoring"],
  math: ["tutoring"], physics: ["tutoring"], chemistry: ["tutoring"], english: ["tutoring"],
  homework: ["tutoring"], study: ["tutoring"], student: ["tutoring"],
  cook: ["food"], food: ["food"], meal: ["food"], dinner: ["food"], baking: ["food"],
  recipe: ["food"], chef: ["food"], grocery: ["food"], nutrition: ["food"],
  move: ["errands"], moving: ["errands"], furniture: ["errands"], lifting: ["errands"],
  delivery: ["errands"], shopping: ["errands"], cleaning: ["errands"], organize: ["errands"],
  errand: ["errands"], pack: ["errands"],
  fix: ["repairs"], repair: ["repairs"], leak: ["repairs"], leaking: ["repairs"],
  pipe: ["repairs"], tap: ["repairs"], plumbing: ["repairs"], ac: ["repairs"],
  appliance: ["repairs"], electrical: ["repairs"], bike: ["repairs"], car: ["repairs"],
  mechanic: ["repairs"],
  gym: ["fitness"], yoga: ["fitness"], workout: ["fitness"], fitness: ["fitness"],
  trainer: ["fitness"], exercise: ["fitness"], diet: ["fitness", "food"], weight: ["fitness"],
  guitar: ["music"], piano: ["music"], singing: ["music"], music: ["music"],
  instrument: ["music"], vocal: ["music"], drum: ["music"],
};

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with",
  "is", "are", "was", "were", "be", "been", "i", "me", "my", "we", "you", "your",
  "he", "she", "it", "they", "them", "his", "her", "its", "our", "us",
  "who", "what", "where", "when", "how", "can", "could", "would", "should",
  "do", "does", "did", "done", "have", "has", "had", "need", "needs", "want",
  "wants", "looking", "look", "find", "show", "get", "got", "some", "any", "someone",
  "anyone", "near", "nearby", "around", "here", "there", "please", "help", "helps",
  "that", "this", "these", "those", "from", "by", "as", "if", "so", "too", "very",
  "just", "about", "into", "over", "after", "before", "between", "under", "again",
]);

const REMOTE_TERMS = new Set(["online", "remote", "virtual", "anywhere", "digital"]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

// exact match, or prefix match for longer terms (tutor ~ tutoring)
function tokMatch(queryTok: string, candidate: string): boolean {
  if (queryTok === candidate) return true;
  if (queryTok.length >= 4 && candidate.startsWith(queryTok)) return true;
  if (candidate.length >= 4 && queryTok.startsWith(candidate)) return true;
  return false;
}

export interface SearchHit {
  swap: PublicSwap;
  score: number;
  reasons: string[];
}

export function searchSwaps(
  query: string,
  swaps: PublicSwap[],
  viewerLat: number | null,
  viewerLng: number | null
): SearchHit[] {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return [];

  const qLower = query.toLowerCase();
  const wantsRemote = [...REMOTE_TERMS].some((t) => qLower.includes(t));
  const qCats = new Set<SwapCategory>();
  for (const t of qTokens) {
    for (const c of TERM_CATEGORIES[t] ?? []) qCats.add(c);
  }

  const hits: SearchHit[] = [];

  for (const swap of swaps) {
    const offerTokens = tokenize(swap.offer);
    const wantTokens = tokenize(swap.want);
    const allText = `${swap.offer} ${swap.want}`.toLowerCase();
    const reasons: string[] = [];
    let score = 0;
    // relevance gate — distance/remote bonuses alone must never qualify a swap
    let content = 0;

    // token overlap — offer side weighted higher (that's what they can DO for you)
    for (const t of qTokens) {
      if (offerTokens.some((c) => tokMatch(t, c))) {
        score += 3;
        content += 3;
        reasons.push(`offer: "${t}"`);
      } else if (wantTokens.some((c) => tokMatch(t, c))) {
        score += 1.5;
        content += 1.5;
        reasons.push(`want: "${t}"`);
      } else if (allText.includes(t)) {
        score += 1;
        content += 1;
      }
    }

    // category/synonym boost
    if (qCats.has(swap.category)) {
      score += 4;
      content += 2;
      reasons.push(`category: ${swap.category}`);
    }
    // phrase bonus: whole query fragment appears
    const phrase = qTokens.slice(0, 3).join(" ");
    if (phrase.length > 3 && allText.includes(phrase)) {
      score += 5;
      content += 5;
      reasons.push("phrase match");
    }

    // remote handling
    if (wantsRemote && swap.remote) {
      score += 2;
      reasons.push("remote");
    } else if (!wantsRemote && swap.remote) {
      score -= 1; // physical searches deprioritize remote swaps
    }

    // distance bonus for located swaps
    if (!swap.remote && swap.lat != null && swap.lng != null && viewerLat != null && viewerLng != null) {
      const d = distanceKm(viewerLat, viewerLng, swap.lat, swap.lng);
      if (d <= 50) {
        score += Math.max(0, 3 - d / 20);
        reasons.push(`${d.toFixed(1)} km`);
      }
    }

    if (content >= 3) hits.push({ swap, score, reasons });
  }

  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, 20);
}
