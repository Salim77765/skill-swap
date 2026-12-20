"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type * as maplibregl from "maplibre-gl";
import SwapMap, { type RouteLine } from "@/components/SwapMap";
import AgeGate from "@/components/AgeGate";
import SwapThread from "@/components/SwapThread";
import ThemeSwitcher from "@/components/ThemeSwitcher";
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
import {
  QUICK_RADII,
  type PublicQuickNeed,
} from "@/lib/quick";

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
    <span className="text-amber-700">
      {"★".repeat(Math.round(value))}
      <span className="text-stone-300">{"★".repeat(5 - Math.round(value))}</span>
    </span>
  );
}

const STATUS_LABEL: Record<PublicSwap["status"], string> = {
  open: "Open",
  accepted: "Accepted",
  done: "Done",
};

export default function Home() {
  const router = useRouter();
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locState, setLocState] = useState<LocState>("pending");
  const [locBannerOff, setLocBannerOff] = useState(false);
  const [view, setView] = useState<ViewMode>("map");
  const [swaps, setSwaps] = useState<PublicSwap[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [blockArmed, setBlockArmed] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const [ageOk, setAgeOk] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [, setMyRating] = useState<{ rating: number | null; completed: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);
  const [searchCount, setSearchCount] = useState<number | null>(null);
  const [highlightIds, setHighlightIds] = useState<Set<string> | null>(null);
  const [routes, setRoutes] = useState<RouteLine[]>([]);
  const [routeLabel, setRouteLabel] = useState<string | null>(null);
  const mapInstanceRef = useRef<maplibregl.Map | null>(null);
  const swapsLoadedRef = useRef(false);
  const [quickNeeds, setQuickNeeds] = useState<PublicQuickNeed[]>([]);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickChatNeed, setQuickChatNeed] = useState<PublicQuickNeed | null>(null);
  const seenQuickRef = useRef<Set<string>>(new Set());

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
      try {
        const seen = JSON.parse(localStorage.getItem("ss_quick_seen") ?? "[]") as string[];
        seenQuickRef.current = new Set(seen);
      } catch {}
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

  // quick needs — fetch + notify for new ones inside their radius
  // unaccepted needs inside their radius — drive the persistent alert + toasts
  const pendingNeeds = quickNeeds.filter(
    (n) =>
      n.status === "open" &&
      !n.mine &&
      !n.helperName &&
      n.distanceKm != null &&
      n.distanceKm <= n.radiusKm
  );

  const fetchQuick = useCallback(async () => {
    try {
      const params = loc ? `?lat=${loc.lat}&lng=${loc.lng}` : "";
      const res = await fetch(`/api/quick${params}`);
      if (!res.ok) return;
      const data = await res.json();
      const needs: PublicQuickNeed[] = data.needs ?? [];
      setQuickNeeds(needs);
      for (const n of needs) {
        // keep nudging every poll until someone offers help
        if (
          n.status === "open" &&
          !n.mine &&
          !n.helperName &&
          n.distanceKm != null &&
          n.distanceKm <= n.radiusKm
        ) {
          showToast(`⚡ Nearby need: "${n.text}" · ${distanceLabel(n.distanceKm)}`);
        }
        const helpKey = `${n.id}:help`;
        if (n.mine && n.helperName && !seenQuickRef.current.has(helpKey)) {
          seenQuickRef.current.add(helpKey);
          showToast(`🤝 ${n.helperName} can help with "${n.text}"`);
        }
      }
    } catch {
      // keep stale needs on network error
    }
  }, [loc, showToast]);

  const markQuickGot = useCallback(async (id: string) => {
    try {
      await fetch(`/api/quick/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "got" }),
      });
      setQuickChatNeed(null);
      fetchQuick();
    } catch {}
  }, [fetchQuick]);

  const offerQuickHelp = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/quick/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "help", lat: loc?.lat, lng: loc?.lng }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) showToast(data.error ?? "Couldn't offer help");
      fetchQuick();
    } catch {}
  }, [fetchQuick, showToast, loc]);

  const declineQuick = useCallback(async (id: string) => {
    try {
      await fetch(`/api/quick/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cant" }),
      });
      showToast("Okay — we'll keep looking");
      fetchQuick();
    } catch {}
  }, [fetchQuick, showToast]);

  const deleteQuick = useCallback(async (id: string) => {
    try {
      await fetch(`/api/quick/${id}`, { method: "DELETE" });
      fetchQuick();
    } catch {}
  }, [fetchQuick]);

  useEffect(() => {
    const first = setTimeout(() => {
      fetchSwaps();
      fetchQuick();
    }, 0);
    const t = setInterval(() => {
      fetchSwaps();
      fetchQuick();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [fetchSwaps, fetchQuick]);

  const selected = swaps.find((s) => s.id === selectedId) ?? null;
  const isParty = selected ? selected.mine || selected.acceptedByMe : false;

  // smart search — debounced, highlights matches on the map
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHighlightIds(null);
      setSearchCount(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q });
        if (loc) {
          params.set("lat", String(loc.lat));
          params.set("lng", String(loc.lng));
        }
        const res = await fetch(`/api/swaps/search?${params}`);
        if (!res.ok) return;
        const data = await res.json();
        const hits: PublicSwap[] = data.swaps ?? [];
        setHighlightIds(new Set(hits.map((s) => s.id)));
        setSearchCount(data.matches ?? hits.length);
      } catch {
        // keep previous highlights on error
      }
    }, 400);
    return () => clearTimeout(t);
  }, [query, loc]);

  // frame all search matches on the map — from feed, switch to map first
  const pendingZoomRef = useRef(false);
  const zoomToMatches = useCallback(() => {
    if (view !== "map") {
      pendingZoomRef.current = true;
      setView("map");
      return;
    }
    const map = mapInstanceRef.current;
    if (!map || !highlightIds) return;
    const pts = swaps.filter(
      (s) => highlightIds.has(s.id) && s.lat != null && s.lng != null
    );
    if (pts.length === 0) return;
    if (pts.length === 1) {
      map.easeTo({ center: [pts[0].lng!, pts[0].lat!], zoom: 15, duration: 600 });
      return;
    }
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const p of pts) {
      w = Math.min(w, p.lng!);
      s = Math.min(s, p.lat!);
      e = Math.max(e, p.lng!);
      n = Math.max(n, p.lat!);
    }
    map.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding: 80, maxZoom: 16, duration: 700 }
    );
  }, [highlightIds, swaps, view]);

  // run a deferred zoom once the map has finished mounting
  useEffect(() => {
    if (!pendingZoomRef.current || view !== "map") return;
    let tries = 0;
    const attempt = () => {
      if (mapInstanceRef.current) {
        pendingZoomRef.current = false;
        zoomToMatches();
      } else if (++tries < 20) {
        setTimeout(attempt, 300);
      } else {
        pendingZoomRef.current = false;
      }
    };
    const t = setTimeout(attempt, 300);
    return () => clearTimeout(t);
  }, [view, zoomToMatches]);

  // route from user to selected swap
  useEffect(() => {
    if (!selected || selected.remote || selected.lat == null || selected.lng == null || !loc) {
      setRoutes([]);
      return;
    }
    let dead = false;
    setRoutes([]);
    setRouteLabel(null);
    fetch(
      `/api/directions?fromLat=${loc.lat}&fromLng=${loc.lng}&toLat=${selected.lat}&toLng=${selected.lng}&profile=foot-walking`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (dead || !d?.coordinates?.length) return;
        // ORS snaps to the nearest walkable point — extend the line to the
        // exact pin so the route always visually reaches the swap
        const coords: [number, number][] = [...d.coordinates];
        const last = coords[coords.length - 1];
        const dLng = selected.lng! - last[0];
        const dLat = selected.lat! - last[1];
        if (Math.hypot(dLng, dLat) > 0.0003) coords.push([selected.lng!, selected.lat!]);
        setRoutes([
          {
            coordinates: coords,
            color:
              getComputedStyle(document.documentElement)
                .getPropertyValue("--route")
                .trim() || "#7c3aed",
          },
        ]);
        const km = d.distanceM != null ? (d.distanceM / 1000).toFixed(1) : null;
        const mins = d.durationS != null ? Math.round(d.durationS / 60) : null;
        if (km || mins) setRouteLabel(`${km ? `${km} km` : ""}${km && mins ? " · " : ""}${mins ? `~${mins} min walk` : ""}`);
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [selected?.id, loc]);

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
          highlightIds={highlightIds}
          routes={routes}
          mapRefOut={mapInstanceRef}
          onSelect={(id) => {
            setSelectedId(id);
            setDeleteArmed(false);
            setBlockArmed(false);
            setReporting(null);
          }}
        />
      ) : (
        <SwapFeed
          swaps={mineOnly ? swaps.filter((s) => s.mine || s.acceptedByMe) : swaps}
          highlightIds={highlightIds}
          searchOpen={searchOpen}
          quickNeeds={quickNeeds}
          onQuickGot={markQuickGot}
          onQuickDelete={deleteQuick}
          onQuickHelp={offerQuickHelp}
          onQuickCant={declineQuick}
          onQuickRoute={(n) => router.push(`/meet/${n.id}`)}
          onQuickChat={setQuickChatNeed}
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
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4 sm:pt-[max(1rem,env(safe-area-inset-top))]">
        <button
          onClick={() => setSearchOpen((v) => !v)}
          className="brutal brutal-btn-dark pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full transition hover:opacity-85"
          aria-label={searchOpen ? "Close search" : "Search swaps"}
        >
          {searchOpen ? (
            <svg width="13" height="13" viewBox="0 0 12 12" fill="none">
              <path d="M2 2L10 10M10 2L2 10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          ) : (
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none">
              <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.6" />
              <path d="M9.5 9.5L13 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          )}
        </button>
        <div className="pointer-events-auto flex shrink-0 gap-1.5 sm:gap-2">
          <ThemeSwitcher />
          <button
            onClick={() => setView(view === "feed" ? "map" : "feed")}
            className="brutal brutal-btn-dark rounded-full px-3 py-2 text-[11px] font-medium transition hover:opacity-85 sm:px-4 sm:py-2.5 sm:text-xs"
          >
            {view === "feed" ? "Map" : "Feed"}
          </button>
          <button
            onClick={() => setQuickOpen(true)}
            className="brutal brutal-btn-dark flex items-center gap-1 rounded-full px-3 py-2 text-[11px] font-semibold transition hover:opacity-85 sm:gap-1.5 sm:px-4 sm:py-2.5 sm:text-xs"
          >
            <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" className="sm:h-3 sm:w-3">
              <path d="M7 1L2 7h3l-1 4 5-6H6l1-4z" />
            </svg>
            Quick
          </button>
          {view === "map" ? (
            <button
              onClick={requestLocation}
              className="brutal brutal-btn-dark rounded-full px-3 py-2 text-[11px] font-medium transition hover:opacity-85 sm:px-4 sm:py-2.5 sm:text-xs"
            >
              Recenter
            </button>
          ) : (
            <button
              onClick={() => setMineOnly((v) => !v)}
              className={`brutal rounded-full px-3 py-2 text-[11px] font-medium transition sm:px-4 sm:py-2.5 sm:text-xs ${
                mineOnly
                  ? "brutal-btn-dark"
                  : "text-stone-800 hover:bg-stone-200"
              }`}
            >
              {mineOnly ? "All" : "Mine"}
            </button>
          )}
        </div>
      </header>

      {/* smart search — pops out from the icon, top-left */}
      {searchOpen && (
        <div className="pointer-events-none absolute left-3 top-[3.55rem] z-10 w-[min(24rem,calc(100vw-1.5rem))]">
          <div className="search-pop pointer-events-auto relative">
            <span className="search-caret pointer-events-none" aria-hidden="true" />
            <div className="brutal pointer-events-auto flex items-center gap-2 rounded-full px-4 py-2">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="shrink-0 text-stone-500">
                <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.5" />
                <path d="M9.5 9.5L13 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='Try: "someone to fix my laptop nearby"'
                className="w-full bg-transparent text-sm outline-none placeholder:text-stone-400"
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  className="shrink-0 text-stone-400 transition hover:text-stone-800"
                  aria-label="Clear search"
                >
                  ×
                </button>
              )}
              <button
                onClick={() => setSearchOpen(false)}
                className="shrink-0 text-stone-500 transition hover:text-stone-900"
                aria-label="Close search"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M2 2L10 10M10 2L2 10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
      {searchOpen && searchCount != null && (
        <div className="absolute left-3 top-[6.6rem] z-10">
          <button
            onClick={zoomToMatches}
            className="brutal rounded-full bg-(--accent) px-4 py-1.5 text-xs font-semibold transition hover:opacity-85"
          >
            {searchCount} match{searchCount === 1 ? "" : "es"} found — zoom to them
          </button>
        </div>
      )}

      {/* pending quick needs — persistent alert until someone helps */}
      {view === "map" && !searchOpen && pendingNeeds.length > 0 && (
        <div className="absolute inset-x-3 top-[5.6rem] z-10">
          <div className="brutal rounded-2xl p-3 shadow-lg">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700">
                <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor">
                  <path d="M7 1L2 7h3l-1 4 5-6H6l1-4z" />
                </svg>
                {pendingNeeds.length} need{pendingNeeds.length === 1 ? "" : "s"} near you
              </p>
              <button
                onClick={() => setView("feed")}
                className="text-[11px] font-semibold text-stone-500 underline decoration-stone-300 underline-offset-2 transition hover:text-stone-900"
              >
                View all
              </button>
            </div>
            <div className="space-y-2">
              {pendingNeeds.slice(0, 2).map((n) => (
                <div key={n.id} className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 truncate text-xs font-semibold">
                    {n.text}
                    <span className="font-normal text-stone-500">
                      {" "}
                      · {distanceLabel(n.distanceKm!)}
                    </span>
                  </p>
                  <button
                    onClick={() => offerQuickHelp(n.id)}
                    className="brutal-btn brutal-btn-dark shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold"
                  >
                    I'll help
                  </button>
                  <button
                    onClick={() => declineQuick(n.id)}
                    className="brutal-sm shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold text-stone-500"
                  >
                    Can't
                  </button>
                </div>
              ))}
              {pendingNeeds.length > 2 && (
                <p className="text-[10px] text-stone-400">
                  +{pendingNeeds.length - 2} more — tap "View all"
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* location denied — small non-blocking banner */}
      {locState === "denied" && !locBannerOff && (
        <div className="absolute inset-x-0 bottom-24 z-20 flex justify-center px-4">
          <div className="brutal flex items-center gap-3 rounded-full py-2 pl-4 pr-2">
            <span className="text-xs text-stone-600">Location off — showing all swaps</span>
            <button
              onClick={requestLocation}
              className="brutal-btn rounded-full px-3 py-1.5 text-xs font-semibold text-stone-900"
            >
              Enable
            </button>
            <button
              onClick={() => setLocBannerOff(true)}
              className="rounded-full p-1.5 text-stone-400 transition hover:text-stone-800"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* empty state */}
      {swapsLoadedRef.current && swaps.length === 0 && !selected && !composeOpen && (
        <div className="pointer-events-none absolute inset-x-0 bottom-24 z-10 flex justify-center">
          <div className="brutal rounded-full px-4 py-2 text-xs text-stone-600">
            No swaps yet — post the first one
          </div>
        </div>
      )}

      {/* selected swap card */}
      {selected && (
        <div className="absolute inset-x-0 bottom-0 z-20 max-h-[75%] overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="brutal mx-auto w-full max-w-md rounded-3xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: CATEGORY_COLORS[selected.category] }}
                  />
                  <span className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
                    {SWAP_CATEGORIES.find((c) => c.id === selected.category)?.label}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      selected.status === "open"
                        ? "bg-emerald-300/15 text-emerald-700"
                        : selected.status === "accepted"
                          ? "bg-amber-400/15 text-amber-700"
                          : "bg-stone-200 text-stone-600"
                    }`}
                  >
                    {STATUS_LABEL[selected.status]}
                  </span>
                </div>
                <div className="mt-2 space-y-1.5">
                  <p className="text-sm leading-snug">
                    <span className="text-stone-500">I offer: </span>
                    <span className="font-medium">{selected.offer}</span>
                  </p>
                  <p className="text-sm leading-snug">
                    <span className="text-stone-500">I want: </span>
                    <span className="font-medium">{selected.want}</span>
                  </p>
                </div>
                <p className="mt-2 text-xs text-stone-500">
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
                  {routeLabel && (
                    <>
                      {" "}· <span className="font-medium text-(--route)">route: {routeLabel}</span>
                    </>
                  )}
                </p>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                className="shrink-0 rounded-full p-1.5 text-stone-500 transition hover:bg-stone-200 hover:text-stone-900"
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
                      ? "bg-red-400/20 text-red-600"
                      : "bg-stone-100 text-stone-500 hover:bg-red-400/10 hover:text-red-600"
                  }`}
                >
                  {deleteArmed ? "Sure?" : "Remove"}
                </button>
              )}
              {!selected.mine && selected.status === "open" && (
                <button
                  onClick={() => acceptSwap(selected)}
                  className="brutal-btn px-4 py-2 text-sm font-semibold text-stone-900"
                >
                  Accept swap
                </button>
              )}
              {isParty && selected.status === "accepted" && (
                <button
                  onClick={() => completeSwap(selected)}
                  className="rounded-full bg-emerald-300 px-4 py-2 text-sm font-semibold text-stone-900 transition hover:bg-emerald-300"
                >
                  Mark done
                </button>
              )}
              {isParty && selected.status === "done" && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-stone-500">Rate:</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      onClick={() => rateSwap(selected, n)}
                      className="text-lg leading-none text-amber-700/60 transition hover:text-amber-700"
                    >
                      ★
                    </button>
                  ))}
                </div>
              )}
              <button
                onClick={() => setComposeOpen(true)}
                className="ml-auto rounded-full bg-stone-200 px-4 py-2 text-sm font-medium text-stone-800 transition hover:bg-stone-300"
              >
                Post a swap
              </button>
            </div>

            {/* chat for participants */}
            {isParty && selected.status !== "open" && (
              <SwapThread messagesPath={`/api/swaps/${selected.id}/messages`} showToast={showToast} />
            )}
            {!selected.mine && selected.status === "open" && (
              <p className="mt-3 text-[11px] text-stone-500">
                Accept to unlock chat and plan the swap.
              </p>
            )}

            {/* report / block */}
            {!selected.mine && (
              <div className="mt-3 border-t border-stone-300 pt-3">
                {reporting === selected.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-stone-500">Report for:</span>
                    {REPORT_REASONS.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => sendReport(selected, r.id)}
                        className="rounded-full bg-stone-200 px-3 py-1 text-[11px] font-medium text-stone-700 transition hover:bg-stone-300"
                      >
                        {r.label}
                      </button>
                    ))}
                    <button
                      onClick={() => setReporting(null)}
                      className="text-[11px] text-stone-500 hover:text-stone-700"
                    >
                      cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex justify-end gap-4">
                    <button
                      onClick={() => setReporting(selected.id)}
                      className="text-[11px] text-stone-500 transition hover:text-stone-700"
                    >
                      Report
                    </button>
                    <button
                      onClick={() => blockUser(selected)}
                      className={`text-[11px] transition ${
                        blockArmed ? "font-medium text-red-600" : "text-stone-500 hover:text-red-600"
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
          className="brutal absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-full px-6 py-3 text-sm font-semibold shadow-lg transition hover:bg-stone-300"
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

      {/* quick need sheet */}
      {quickOpen && (
        <QuickSheet
          loc={loc}
          displayName={displayName}
          onClose={() => setQuickOpen(false)}
          onPosted={() => {
            setQuickOpen(false);
            showToast("Need posted — nearby people will see it!");
            fetchQuick();
          }}
          showToast={showToast}
        />
      )}

      {/* quick need chat */}
      {quickChatNeed && (
        <div className="absolute inset-0 z-20 flex items-end justify-center bg-stone-900/30">
          <div className="brutal max-h-[80%] w-full max-w-md overflow-y-auto rounded-t-3xl border-b-0 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="line-clamp-1 text-sm font-bold">⚡ {quickChatNeed.text}</p>
              <button
                onClick={() => setQuickChatNeed(null)}
                className="brutal-sm flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-stone-600"
                aria-label="Close chat"
              >
                ×
              </button>
            </div>
            <SwapThread
              messagesPath={`/api/quick/${quickChatNeed.id}/messages`}
              showToast={showToast}
            />
          </div>
        </div>
      )}

      {/* age gate */}
      {!ageOk && <AgeGate onVerified={() => setAgeOk(true)} />}

      {/* toast */}
      {toast && (
        <div className="brutal absolute left-1/2 top-20 z-30 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium">
          {toast}
        </div>
      )}
    </div>
  );
}

function SwapFeed({
  swaps,
  highlightIds,
  searchOpen,
  quickNeeds,
  onQuickGot,
  onQuickDelete,
  onQuickHelp,
  onQuickCant,
  onQuickRoute,
  onQuickChat,
  selectedId,
  onSelect,
}: {
  swaps: PublicSwap[];
  highlightIds: ReadonlySet<string> | null;
  searchOpen: boolean;
  quickNeeds: PublicQuickNeed[];
  onQuickGot: (id: string) => void;
  onQuickDelete: (id: string) => void;
  onQuickHelp: (id: string) => void;
  onQuickCant: (id: string) => void;
  onQuickRoute: (n: PublicQuickNeed) => void;
  onQuickChat: (n: PublicQuickNeed) => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const visible = highlightIds ? swaps.filter((s) => highlightIds.has(s.id)) : swaps;
  const [needMenu, setNeedMenu] = useState<{ id: string; top: number; right: number } | null>(null);
  const nearbyNeeds = quickNeeds.filter((n) => !n.mine);
  const myNeeds = quickNeeds.filter((n) => n.mine);
  const needMeta = (n: PublicQuickNeed) =>
    `${n.displayName ?? "someone"} · ${
      n.distanceKm != null ? `${distanceLabel(n.distanceKm)} away` : `within ${n.radiusKm} km`
    } · ${n.ageMin}`;
  return (
    <div className={`h-full overflow-y-auto pb-28 ${searchOpen ? "pt-36" : "pt-20"}`}>
      {nearbyNeeds.length > 0 && (
        <div className="mx-auto w-full max-w-2xl px-4 pb-3">
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor">
              <path d="M7 1L2 7h3l-1 4 5-6H6l1-4z" />
            </svg>
            Quick needs near you
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {nearbyNeeds.map((n) => (
              <div key={n.id} className="brutal-sm flex w-44 shrink-0 flex-col gap-1.5 p-3">
                <p className="line-clamp-2 text-xs font-semibold leading-snug">{n.text}</p>
                <p className="text-[10px] text-stone-500">{needMeta(n)}</p>
                {n.helperName ? (
                  <>
                    <p className="mt-auto text-[10px] font-semibold text-emerald-700">
                      🤝 {n.helperMine ? "you offered to help" : `${n.helperName} can help`}
                    </p>
                    {n.helperMine && (
                      <div className="mt-auto flex gap-1.5">
                        <button
                          onClick={() => onQuickRoute(n)}
                          className="brutal-btn brutal-btn-dark flex-1 rounded-full px-2 py-1 text-[10px] font-semibold"
                        >
                          Route
                        </button>
                        <button
                          onClick={() => onQuickChat(n)}
                          className="brutal-btn brutal-btn-dark flex-1 rounded-full px-2 py-1 text-[10px] font-semibold"
                        >
                          Chat
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="mt-auto flex gap-1.5">
                    <button
                      onClick={() => onQuickHelp(n.id)}
                      className="brutal-btn brutal-btn-dark flex-1 rounded-full px-2 py-1 text-[10px] font-semibold"
                    >
                      I'll help
                    </button>
                    <button
                      onClick={() => onQuickCant(n.id)}
                      className="brutal-sm flex-1 rounded-full px-2 py-1 text-[10px] font-semibold text-stone-500"
                    >
                      Can't
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {myNeeds.length > 0 && (
        <div className="mx-auto w-full max-w-2xl px-4 pb-3">
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor">
              <path d="M7 1L2 7h3l-1 4 5-6H6l1-4z" />
            </svg>
            Your needs
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {myNeeds.map((n) => (
              <div key={n.id} className="brutal-sm relative flex w-52 shrink-0 flex-col gap-1.5 border-(--accent) p-3">
                <p className="line-clamp-2 text-xs font-semibold leading-snug">{n.text}</p>
                {n.helperName && needMenu?.id === n.id && (
                  <>
                  <button
                    className="fixed inset-0 z-40 cursor-default"
                    onClick={() => setNeedMenu(null)}
                    aria-label="Close menu"
                  />
                  <div
                    className="brutal-sm fixed z-50 flex w-28 flex-col overflow-hidden rounded-xl"
                    style={{ top: needMenu.top, right: needMenu.right }}
                  >
                    <button
                      onClick={() => { setNeedMenu(null); onQuickRoute(n); }}
                      className="px-3 py-2 text-left text-[11px] font-semibold hover:bg-stone-200"
                    >
                      Route
                    </button>
                    <button
                      onClick={() => { setNeedMenu(null); onQuickChat(n); }}
                      className="border-t border-stone-300 px-3 py-2 text-left text-[11px] font-semibold hover:bg-stone-200"
                    >
                      Chat
                    </button>
                    <button
                      onClick={() => { setNeedMenu(null); onQuickGot(n.id); }}
                      className="border-t border-stone-300 px-3 py-2 text-left text-[11px] font-semibold text-emerald-700 hover:bg-stone-200"
                    >
                      Fixed it
                    </button>
                    <button
                      onClick={() => { setNeedMenu(null); onQuickDelete(n.id); }}
                      className="border-t border-stone-300 px-3 py-2 text-left text-[11px] font-semibold text-red-600 hover:bg-stone-200"
                    >
                      Delete
                    </button>
                  </div>
                  </>
                )}
                <div className="mt-auto flex items-center justify-between">
                  <p className="text-[10px] text-stone-500">
                    {n.helperName
                      ? `🤝 ${n.helperName} can help`
                      : `waiting for help · within ${n.radiusKm} km · ${n.ageMin}`}
                  </p>
                  {n.helperName ? (
                    <button
                      onClick={(e) => {
                        if (needMenu?.id === n.id) {
                          setNeedMenu(null);
                          return;
                        }
                        const r = e.currentTarget.getBoundingClientRect();
                        setNeedMenu({
                          id: n.id,
                          top: r.bottom + 6,
                          right: window.innerWidth - r.right,
                        });
                      }}
                      className="brutal-sm rounded-full px-2.5 py-1 text-xs font-bold leading-none text-stone-700"
                      aria-label="Need options"
                    >
                      ⋯
                    </button>
                  ) : (
                    <button
                      onClick={() => onQuickDelete(n.id)}
                      className="brutal-sm rounded-full px-2 py-1 text-[10px] text-stone-500"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-3 px-4 sm:grid-cols-2">
        {visible.length === 0 && (
          <p className="col-span-full pt-10 text-center text-sm text-stone-500">
            {highlightIds ? "No matches — try different words." : "Nothing here yet — post a swap or check back soon."}
          </p>
        )}
        {visible.map((s) => (
          <button
            key={s.id}
            onClick={() => onSelect(s.id === selectedId ? null : s.id)}
            className={`brutal rounded-3xl p-4 text-left transition hover:bg-stone-200 ${
              s.id === selectedId ? "ring-1 ring-stone-400" : ""
            }`}
          >
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: CATEGORY_COLORS[s.category] }}
              />
              <span className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
                {SWAP_CATEGORIES.find((c) => c.id === s.category)?.label}
              </span>
              <span className="ml-auto rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                {STATUS_LABEL[s.status]}
              </span>
            </div>
            <p className="mt-2 line-clamp-2 text-sm font-medium leading-snug">{s.offer}</p>
            <p className="mt-1 line-clamp-1 text-xs text-stone-500">⇄ {s.want}</p>
            <p className="mt-2 text-[11px] text-stone-500">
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

function QuickSheet({
  loc,
  displayName,
  onClose,
  onPosted,
  showToast,
}: {
  loc: { lat: number; lng: number } | null;
  displayName: string | null;
  onClose: () => void;
  onPosted: () => void;
  showToast: (m: string) => void;
}) {
  const [text, setText] = useState("");
  const [radiusKm, setRadiusKm] = useState<number>(2);
  const [posting, setPosting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const post = async () => {
    if (posting) return;
    if (!loc) {
      showToast("Enable location first — quick needs are nearby-only");
      return;
    }
    setPosting(true);
    try {
      const res = await fetch("/api/quick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: text.trim(),
          radiusKm,
          lat: loc.lat,
          lng: loc.lng,
          name: displayName ?? undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error ?? "Couldn't post — try again");
        return;
      }
      onPosted();
    } catch {
      showToast("Network error — try again");
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-20 flex items-end justify-center bg-stone-900/30">
      <div className="brutal max-h-[85%] w-full max-w-md overflow-y-auto rounded-t-3xl border-b-0 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">Quick need</h2>
            <p className="text-xs text-stone-500">
              Borrow something nearby — a tool, an ingredient, anything.
            </p>
          </div>
          <button
            onClick={onClose}
            className="brutal-sm flex h-8 w-8 items-center justify-center rounded-full text-stone-600"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && post()}
          placeholder='e.g. "Need a screwdriver" or "Borrowing a cup of sugar"'
          maxLength={140}
          className="brutal-input w-full px-4 py-3 text-sm"
        />

        <p className="mb-1.5 mt-4 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
          Notify people within
        </p>
        <div className="flex gap-2">
          {QUICK_RADII.map((r) => (
            <button
              key={r}
              onClick={() => setRadiusKm(r)}
              className={`brutal-sm flex-1 rounded-full py-2 text-xs font-semibold transition ${
                radiusKm === r ? "brutal-sm-dark" : "text-stone-600 hover:bg-stone-200"
              }`}
            >
              {r} km
            </button>
          ))}
        </div>

        <button
          onClick={post}
          disabled={posting || !text.trim()}
          className="brutal-btn brutal-btn-dark mt-5 w-full rounded-full py-3 text-sm font-bold"
        >
          {posting ? "Posting…" : "Post need"}
        </button>
        {!loc && (
          <p className="mt-2 text-center text-[11px] text-stone-500">
            Location is off — enable it to reach nearby people.
          </p>
        )}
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
    <div className="absolute inset-0 z-20 flex items-end justify-center bg-stone-900/30">
      <div className="brutal max-h-[85%] w-full max-w-md overflow-y-auto rounded-t-3xl border-b-0 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-stone-300" />
        <p className="text-xs text-stone-500">Propose a swap — what you'll do ⇄ what you want.</p>

        <input
          ref={offerRef}
          value={offer}
          onChange={(e) => setOffer(e.target.value.slice(0, MAX_SWAP_TEXT_LEN))}
          placeholder="I offer: e.g. fix your laptop"
          className="mt-3 w-full rounded-xl bg-stone-100 px-3 py-2.5 text-sm outline-none placeholder:text-stone-400 focus:bg-stone-200"
        />
        <input
          value={want}
          onChange={(e) => setWant(e.target.value.slice(0, MAX_SWAP_TEXT_LEN))}
          placeholder="I want: e.g. design my portfolio"
          className="mt-2 w-full rounded-xl bg-stone-100 px-3 py-2.5 text-sm outline-none placeholder:text-stone-400 focus:bg-stone-200"
        />

        <div className="mt-3 flex flex-wrap gap-2">
          {SWAP_CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                category === c.id ? "bg-(--accent) text-stone-900" : "bg-stone-200 text-stone-700 hover:bg-stone-300"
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
              remote ? "bg-stone-300 text-stone-900" : "bg-stone-100 text-stone-500"
            }`}
          >
            Remote / online
          </button>
          <button
            onClick={() => setRemote(false)}
            className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
              !remote ? "bg-stone-300 text-stone-900" : "bg-stone-100 text-stone-500"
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
          className="mt-3 w-full rounded-xl bg-stone-100 px-3 py-2 text-sm outline-none placeholder:text-stone-400 focus:bg-stone-200"
        />

        <div className="mt-4 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-full bg-stone-200 py-2.5 text-sm font-medium transition hover:bg-stone-300"
          >
            Cancel
          </button>
          <button
            onClick={post}
            disabled={!offer.trim() || !want.trim() || posting || (!remote && !loc)}
            className="flex-1 brutal-btn py-2.5 text-sm font-semibold text-stone-900 disabled:opacity-40"
          >
            {posting ? "Posting…" : "Post swap"}
          </button>
        </div>
      </div>
    </div>
  );
}
