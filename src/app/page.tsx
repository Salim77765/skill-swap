"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SwapMap from "@/components/SwapMap";
import AgeGate from "@/components/AgeGate";
import SwapThread from "@/components/SwapThread";
import {
  SWAP_CATEGORIES,
  CATEGORY_COLORS,
  REPORT_REASONS,
  distanceKm,
  timeAgo,
  type PublicSwap,
  type ReportReason,
  type SwapCategory,
} from "@/lib/swaps";

const POLL_MS = 20000;
const MAX_SWAP_TEXT_LEN = 140;

type LocState = "pending" | "ok" | "denied";
type ViewMode = "feed" | "map";

function distanceLabel(km: number): string {
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  return `${km.toFixed(1)} km`;
}

function Stars({ value }: { value: number }) {
  return (
    <span className="text-amber-300">
      {"★".repeat(Math.round(value))}
      <span className="text-white/20">{"★".repeat(5 - Math.round(value))}</span>
    </span>
  );
}

const STATUS_LABEL: Record<PublicSwap["status"], string> = {
  open: "Open",
  accepted: "Accepted",
  done: "Done",
};

export default function Home() {
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locState, setLocState] = useState<LocState>("pending");
  const [view, setView] = useState<ViewMode>("feed");
  const [swaps, setSwaps] = useState<PublicSwap[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [blockArmed, setBlockArmed] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const [ageOk, setAgeOk] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [myRating, setMyRating] = useState<{ rating: number | null; completed: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const swapsLoadedRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const locate = useCallback(() => {
    navigator.geolocation?.getCurrentPosition(
      (pos) => {
        setLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocState("ok");
      },
      () => setLocState("denied"),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }, []);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocState("denied");
      return;
    }
    setLocState("pending");
    locate();
  }, [locate]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (localStorage.getItem("ss_age_ok") === "1") setAgeOk(true);
      fetch("/api/me")
        .then((r) => r.json())
        .then((d) => {
          setDisplayName(d.displayName ?? null);
          setMyRating({ rating: d.rating ?? null, completed: d.completed ?? 0 });
        })
        .catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!ageOk) return;
    const t = setTimeout(() => {
      if (!navigator.geolocation) {
        setLocState("denied");
      } else {
        locate();
      }
    }, 0);
    return () => clearTimeout(t);
  }, [ageOk, locate]);

  const fetchSwaps = useCallback(async () => {
    try {
      const params = loc ? `?lat=${loc.lat}&lng=${loc.lng}` : "";
      const res = await fetch(`/api/swaps${params}`);
      if (!res.ok) return;
      const data = await res.json();
      setSwaps(data.swaps);
      swapsLoadedRef.current = true;
    } catch {
      // keep stale swaps on network error
    }
  }, [loc]);

  useEffect(() => {
    const first = setTimeout(fetchSwaps, 0);
    const t = setInterval(fetchSwaps, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [fetchSwaps]);

  const selected = swaps.find((s) => s.id === selectedId) ?? null;
  const isParty = selected ? selected.mine || selected.acceptedByMe : false;

  const sendReport = async (swap: PublicSwap, reason: ReportReason) => {
    try {
      const res = await fetch(`/api/swaps/${swap.id}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error ?? "Couldn't report — try again");
        return;
      }
      showToast(data.hidden ? "Reported — swap hidden" : "Report sent — thanks");
      setReporting(null);
      if (data.hidden) fetchSwaps();
    } catch {
      showToast("Couldn't report — try again");
    }
  };

  const blockUser = async (swap: PublicSwap) => {
    if (!blockArmed) {
      setBlockArmed(true);
      setTimeout(() => setBlockArmed(false), 3000);
      return;
    }
    try {
      const res = await fetch(`/api/swaps/${swap.id}/block`, { method: "POST" });
      if (res.ok) {
        showToast("Blocked — their swaps are hidden from you");
        setSelectedId(null);
        setBlockArmed(false);
        fetchSwaps();
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error ?? "Couldn't block — try again");
      }
    } catch {
      showToast("Couldn't block — try again");
    }
  };

  const removeSwap = async (swap: PublicSwap) => {
    if (!deleteArmed) {
      setDeleteArmed(true);
      setTimeout(() => setDeleteArmed(false), 3000);
      return;
    }
    try {
      const res = await fetch(`/api/swaps/${swap.id}`, { method: "DELETE" });
      if (res.ok) {
        setSwaps((vs) => vs.filter((v) => v.id !== swap.id));
        setSelectedId(null);
        setDeleteArmed(false);
        showToast("Swap removed");
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error ?? "Couldn't delete — try again");
      }
    } catch {
      showToast("Couldn't delete — try again");
    }
  };

  const acceptSwap = async (swap: PublicSwap) => {
    try {
      const res = await fetch(`/api/swaps/${swap.id}/accept`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast("Swap accepted — start chatting!");
        fetchSwaps();
      } else {
        showToast(data.error ?? "Couldn't accept — try again");
      }
    } catch {
      showToast("Couldn't accept — try again");
    }
  };

  const completeSwap = async (swap: PublicSwap) => {
    try {
      const res = await fetch(`/api/swaps/${swap.id}/complete`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast("Marked done — rate your swap partner!");
        fetchSwaps();
      } else {
        showToast(data.error ?? "Couldn't complete — try again");
      }
    } catch {
      showToast("Couldn't complete — try again");
    }
  };

  const rateSwap = async (swap: PublicSwap, rating: number) => {
    try {
      const res = await fetch(`/api/swaps/${swap.id}/rate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(data.alreadyRated ? "Already rated" : "Thanks for rating!");
        fetchSwaps();
      } else {
        showToast(data.error ?? "Couldn't rate — try again");
      }
    } catch {
      showToast("Couldn't rate — try again");
    }
  };

  return (
    <div className="relative h-full w-full">
      {view === "map" ? (
        <SwapMap
          swaps={swaps}
          userLocation={loc}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
            setDeleteArmed(false);
            setBlockArmed(false);
            setReporting(null);
          }}
        />
      ) : (
        <SwapFeed
          swaps={swaps}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
            setDeleteArmed(false);
            setBlockArmed(false);
            setReporting(null);
          }}
        />
      )}

      {/* header */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="glass pointer-events-auto rounded-2xl px-4 py-2.5">
          <h1 className="text-sm font-semibold tracking-tight">skill swap</h1>
          <p className="text-[11px] text-white/50">
            {myRating?.rating != null
              ? `you: ${myRating.rating}★ · ${myRating.completed} done`
              : locState === "ok"
                ? `${swaps.length} swap${swaps.length === 1 ? "" : "s"} nearby`
                : "trade skills, not money"}
          </p>
        </div>
        <div className="pointer-events-auto flex gap-2">
          <button
            onClick={() => setView(view === "feed" ? "map" : "feed")}
            className="glass rounded-full px-4 py-2.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
          >
            {view === "feed" ? "Map" : "Feed"}
          </button>
          <button
            onClick={requestLocation}
            className="glass rounded-full px-4 py-2.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
          >
            Recenter
          </button>
        </div>
      </header>

      {/* location denied */}
      {locState === "denied" && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 p-6">
          <div className="glass w-full max-w-xs rounded-3xl p-6 text-center">
            <h2 className="text-base font-semibold">Location helps</h2>
            <p className="mt-2 text-sm text-white/60">
              Enable location to find swaps near you — remote swaps work without it.
            </p>
            <button
              onClick={requestLocation}
              className="mt-5 w-full rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-white/90"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {/* empty state */}
      {swapsLoadedRef.current && swaps.length === 0 && !selected && !composeOpen && (
        <div className="pointer-events-none absolute inset-x-0 bottom-24 z-10 flex justify-center">
          <div className="glass rounded-full px-4 py-2 text-xs text-white/60">
            No swaps yet — post the first one
          </div>
        </div>
      )}

      {/* selected swap card */}
      {selected && (
        <div className="absolute inset-x-0 bottom-0 z-20 max-h-[75%] overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="glass mx-auto w-full max-w-md rounded-3xl p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: CATEGORY_COLORS[selected.category] }}
                  />
                  <span className="text-[11px] font-medium uppercase tracking-wider text-white/50">
                    {SWAP_CATEGORIES.find((c) => c.id === selected.category)?.label}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      selected.status === "open"
                        ? "bg-emerald-400/15 text-emerald-300"
                        : selected.status === "accepted"
                          ? "bg-amber-400/15 text-amber-300"
                          : "bg-white/10 text-white/60"
                    }`}
                  >
                    {STATUS_LABEL[selected.status]}
                  </span>
                </div>
                <div className="mt-2 space-y-1.5">
                  <p className="text-sm leading-snug">
                    <span className="text-white/40">I offer: </span>
                    <span className="font-medium">{selected.offer}</span>
                  </p>
                  <p className="text-sm leading-snug">
                    <span className="text-white/40">I want: </span>
                    <span className="font-medium">{selected.want}</span>
                  </p>
                </div>
                <p className="mt-2 text-xs text-white/50">
                  {selected.displayName ?? "anonymous"} ·{" "}
                  {selected.remote
                    ? "remote / online"
                    : selected.distanceKm != null
                      ? distanceLabel(selected.distanceKm)
                      : "location"}{" "}
                  · {timeAgo(selected.ageMin)}
                  {selected.ratingAvg != null && (
                    <>
                      {" "}· <Stars value={selected.ratingAvg} /> ({selected.ratingCount})
                    </>
                  )}
                </p>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                className="shrink-0 rounded-full p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {/* actions */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {selected.mine && selected.status === "open" && (
                <button
                  onClick={() => removeSwap(selected)}
                  className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                    deleteArmed
                      ? "bg-red-500/20 text-red-300"
                      : "bg-white/5 text-white/50 hover:bg-red-500/10 hover:text-red-300"
                  }`}
                >
                  {deleteArmed ? "Sure?" : "Remove"}
                </button>
              )}
              {!selected.mine && selected.status === "open" && (
                <button
                  onClick={() => acceptSwap(selected)}
                  className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-black transition hover:bg-white/90"
                >
                  Accept swap
                </button>
              )}
              {isParty && selected.status === "accepted" && (
                <button
                  onClick={() => completeSwap(selected)}
                  className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-semibold text-black transition hover:bg-emerald-300"
                >
                  Mark done
                </button>
              )}
              {isParty && selected.status === "done" && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-white/40">Rate:</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      onClick={() => rateSwap(selected, n)}
                      className="text-lg leading-none text-amber-300/60 transition hover:text-amber-300"
                    >
                      ★
                    </button>
                  ))}
                </div>
              )}
              <button
                onClick={() => setComposeOpen(true)}
                className="ml-auto rounded-full bg-white/10 px-4 py-2 text-sm font-medium text-white/80 transition hover:bg-white/15"
              >
                Post a swap
              </button>
            </div>

            {/* chat for participants */}
            {isParty && selected.status !== "open" && (
              <SwapThread swapId={selected.id} showToast={showToast} />
            )}
            {!selected.mine && selected.status === "open" && (
              <p className="mt-3 text-[11px] text-white/40">
                Accept to unlock chat and plan the swap.
              </p>
            )}

            {/* report / block */}
            {!selected.mine && (
              <div className="mt-3 border-t border-white/5 pt-3">
                {reporting === selected.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-white/40">Report for:</span>
                    {REPORT_REASONS.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => sendReport(selected, r.id)}
                        className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-white/70 transition hover:bg-white/20"
                      >
                        {r.label}
                      </button>
                    ))}
                    <button
                      onClick={() => setReporting(null)}
                      className="text-[11px] text-white/40 hover:text-white/70"
                    >
                      cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex justify-end gap-4">
                    <button
                      onClick={() => setReporting(selected.id)}
                      className="text-[11px] text-white/40 transition hover:text-white/70"
                    >
                      Report
                    </button>
                    <button
                      onClick={() => blockUser(selected)}
                      className={`text-[11px] transition ${
                        blockArmed ? "font-medium text-red-300" : "text-white/40 hover:text-red-300"
                      }`}
                    >
                      {blockArmed ? "Block?" : "Block"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* compose button */}
      {!composeOpen && !selected && (
        <button
          onClick={() => setComposeOpen(true)}
          className="glass absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-full px-6 py-3 text-sm font-semibold shadow-lg transition hover:bg-white/15"
          style={{ bottom: "max(1.5rem, calc(env(safe-area-inset-bottom) + 1rem))" }}
        >
          + Propose a swap
        </button>
      )}

      {/* compose sheet */}
      {composeOpen && (
        <ComposeSheet
          loc={loc}
          displayName={displayName}
          onClose={() => setComposeOpen(false)}
          onPosted={() => {
            setComposeOpen(false);
            showToast("Swap posted — happy swapping!");
            fetchSwaps();
          }}
          onNameChange={setDisplayName}
          showToast={showToast}
        />
      )}

      {/* age gate */}
      {!ageOk && <AgeGate onVerified={() => setAgeOk(true)} />}

      {/* toast */}
      {toast && (
        <div className="glass absolute left-1/2 top-20 z-30 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium">
          {toast}
        </div>
      )}
    </div>
  );
}

function SwapFeed({
  swaps,
  selectedId,
  onSelect,
}: {
  swaps: PublicSwap[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  return (
    <div className="h-full overflow-y-auto pb-28 pt-20">
      <div className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-3 px-4 sm:grid-cols-2">
        {swaps.map((s) => (
          <button
            key={s.id}
            onClick={() => onSelect(s.id === selectedId ? null : s.id)}
            className={`glass rounded-3xl p-4 text-left transition hover:bg-white/10 ${
              s.id === selectedId ? "ring-1 ring-white/30" : ""
            }`}
          >
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: CATEGORY_COLORS[s.category] }}
              />
              <span className="text-[11px] font-medium uppercase tracking-wider text-white/50">
                {SWAP_CATEGORIES.find((c) => c.id === s.category)?.label}
              </span>
              <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/60">
                {STATUS_LABEL[s.status]}
              </span>
            </div>
            <p className="mt-2 line-clamp-2 text-sm font-medium leading-snug">{s.offer}</p>
            <p className="mt-1 line-clamp-1 text-xs text-white/50">⇄ {s.want}</p>
            <p className="mt-2 text-[11px] text-white/40">
              {s.displayName ?? "anonymous"} ·{" "}
              {s.remote ? "remote" : s.distanceKm != null ? distanceLabel(s.distanceKm) : "—"}{" "}
              · {timeAgo(s.ageMin)}
              {s.ratingAvg != null && <> · ★{s.ratingAvg}</>}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}

function ComposeSheet({
  loc,
  displayName,
  onClose,
  onPosted,
  onNameChange,
  showToast,
}: {
  loc: { lat: number; lng: number } | null;
  displayName: string | null;
  onClose: () => void;
  onPosted: () => void;
  onNameChange: (n: string | null) => void;
  showToast: (m: string) => void;
}) {
  const [offer, setOffer] = useState("");
  const [want, setWant] = useState("");
  const [category, setCategory] = useState<SwapCategory>("other");
  const [remote, setRemote] = useState(true);
  const [name, setName] = useState(displayName ?? "");
  const [posting, setPosting] = useState(false);
  const offerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    offerRef.current?.focus();
  }, []);

  const post = async () => {
    if (posting) return;
    setPosting(true);
    try {
      const res = await fetch("/api/swaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offer: offer.trim(),
          want: want.trim(),
          category,
          remote,
          lat: loc?.lat,
          lng: loc?.lng,
          name: name.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error ?? "Couldn't post — try again");
        return;
      }
      if (name.trim()) onNameChange(name.trim());
      onPosted();
    } catch {
      showToast("Network error — try again");
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-20 flex items-end justify-center bg-black/50">
      <div className="glass max-h-[85%] w-full max-w-md overflow-y-auto rounded-t-3xl border-b-0 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
        <p className="text-xs text-white/50">Propose a swap — what you'll do ⇄ what you want.</p>

        <input
          ref={offerRef}
          value={offer}
          onChange={(e) => setOffer(e.target.value.slice(0, MAX_SWAP_TEXT_LEN))}
          placeholder="I offer: e.g. fix your laptop"
          className="mt-3 w-full rounded-xl bg-white/5 px-3 py-2.5 text-sm outline-none placeholder:text-white/30 focus:bg-white/10"
        />
        <input
          value={want}
          onChange={(e) => setWant(e.target.value.slice(0, MAX_SWAP_TEXT_LEN))}
          placeholder="I want: e.g. design my portfolio"
          className="mt-2 w-full rounded-xl bg-white/5 px-3 py-2.5 text-sm outline-none placeholder:text-white/30 focus:bg-white/10"
        />

        <div className="mt-3 flex flex-wrap gap-2">
          {SWAP_CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                category === c.id ? "bg-white text-black" : "bg-white/10 text-white/70 hover:bg-white/15"
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: CATEGORY_COLORS[c.id] }}
              />
              {c.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex items-center gap-3">
          <button
            onClick={() => setRemote(true)}
            className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
              remote ? "bg-white/15 text-white" : "bg-white/5 text-white/50"
            }`}
          >
            Remote / online
          </button>
          <button
            onClick={() => setRemote(false)}
            className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
              !remote ? "bg-white/15 text-white" : "bg-white/5 text-white/50"
            }`}
          >
            Near me{loc ? "" : " (needs location)"}
          </button>
        </div>

        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Display name (optional)"
          maxLength={30}
          className="mt-3 w-full rounded-xl bg-white/5 px-3 py-2 text-sm outline-none placeholder:text-white/30 focus:bg-white/10"
        />

        <div className="mt-4 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-full bg-white/10 py-2.5 text-sm font-medium transition hover:bg-white/15"
          >
            Cancel
          </button>
          <button
            onClick={post}
            disabled={!offer.trim() || !want.trim() || posting || (!remote && !loc)}
            className="flex-1 rounded-full bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-40"
          >
            {posting ? "Posting…" : "Post swap"}
          </button>
        </div>
      </div>
    </div>
  );
}
