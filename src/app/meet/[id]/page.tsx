"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { PublicQuickNeed } from "@/lib/quick";
import SwapThread from "@/components/SwapThread";

const MAP_STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const WORKER_URL = "/maplibre-gl-worker.mjs";

maplibregl.setWorkerUrl(WORKER_URL);

interface RouteData {
  coordinates: [number, number][];
  distanceM: number | null;
  durationS: number | null;
}

function MeetInner() {
  const { id } = useParams<{ id: string }>();
  const [need, setNeed] = useState<PublicQuickNeed | null | undefined>(undefined);
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [route, setRoute] = useState<RouteData | null>(null);
  const [routeErr, setRouteErr] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  // location
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      (p) => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => {},
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, []);

  // fetch the need
  useEffect(() => {
    fetch("/api/quick")
      .then((r) => r.json())
      .then((d) => {
        const n = (d.needs ?? []).find((x: PublicQuickNeed) => x.id === id) ?? null;
        setNeed(n);
      })
      .catch(() => setNeed(null));
  }, [id]);

  // init map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [78.5, 17.5],
      zoom: 12,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    mapRef.current = map;
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // fetch route once we know the need and our location
  useEffect(() => {
    if (!need || !loc) return;
    const isPoster = need.mine;
    const isHelper = need.helperMine;
    if (!isPoster && !isHelper) return;
    const targetLat = isPoster ? need.helperLat : need.needLat;
    const targetLng = isPoster ? need.helperLng : need.needLng;
    if (targetLat == null || targetLng == null) {
      setRouteErr(true);
      return;
    }
    let dead = false;
    fetch(
      `/api/directions?fromLat=${loc.lat}&fromLng=${loc.lng}&toLat=${targetLat}&toLng=${targetLng}&profile=foot-walking`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (dead) return;
        if (!d?.coordinates?.length) {
          setRouteErr(true);
          return;
        }
        const coords: [number, number][] = [...d.coordinates];
        const last = coords[coords.length - 1];
        if (Math.hypot(targetLng - last[0], targetLat - last[1]) > 0.0003) {
          coords.push([targetLng, targetLat]);
        }
        setRoute({ coordinates: coords, distanceM: d.distanceM, durationS: d.durationS });
      })
      .catch(() => !dead && setRouteErr(true));
    return () => {
      dead = true;
    };
  }, [need, loc]);

  // draw route + markers once map and route are ready
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !route || !loc) return;

    const apply = () => {
      const m = mapRef.current;
      if (!m || !m.isStyleLoaded()) return;

      // clear previous
      markersRef.current.forEach((mk) => mk.remove());
      markersRef.current = [];
      if (m.getLayer("meet-line")) m.removeLayer("meet-line");
      if (m.getLayer("meet-casing")) m.removeLayer("meet-casing");
      if (m.getSource("meet-route")) m.removeSource("meet-route");

      m.addSource("meet-route", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: route.coordinates },
        },
      });
      m.addLayer({
        id: "meet-casing",
        type: "line",
        source: "meet-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#16130e", "line-width": 8, "line-opacity": 0.85 },
      });
      m.addLayer({
        id: "meet-line",
        type: "line",
        source: "meet-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#f59e0b", "line-width": 4.5, "line-opacity": 0.95 },
      });

      // me marker
      const meEl = document.createElement("div");
      meEl.className = "you-pin";
      meEl.innerHTML =
        '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M12 21.5C12 21.5 19.5 13.2 19.5 8.5a7.5 7.5 0 0 0-15 0C4.5 13.2 12 21.5 12 21.5Z" fill="#16130e" stroke="#fff9ea" stroke-width="1.4" stroke-linejoin="round"/>' +
        '<ellipse cx="9.6" cy="9.8" rx="1.9" ry="2.6" fill="#fff9ea" opacity="0.9" transform="rotate(-18 9.6 9.8)"/>' +
        "</svg>";
      markersRef.current.push(
        new maplibregl.Marker({ element: meEl, anchor: "bottom" })
          .setLngLat([loc.lng, loc.lat])
          .addTo(m)
      );

      // other person marker — last route point is the exact target
      const [tLng, tLat] = route.coordinates[route.coordinates.length - 1];
      const otherEl = document.createElement("div");
      otherEl.className = "vibe-pin";
      otherEl.style.background = "#f59e0b";
      otherEl.style.borderColor = "#16130e";
      markersRef.current.push(
        new maplibregl.Marker({ element: otherEl, anchor: "center" })
          .setLngLat([tLng, tLat])
          .addTo(m)
      );

      // frame the whole route
      let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
      for (const [lng, lat] of route.coordinates) {
        w = Math.min(w, lng);
        s = Math.min(s, lat);
        e = Math.max(e, lng);
        n = Math.max(n, lat);
      }
      m.fitBounds(
        [
          [w, s],
          [e, n],
        ],
        { padding: 90, maxZoom: 16, duration: 800 }
      );
    };

    if (map.isStyleLoaded()) apply();
    else {
      map.once("load", apply);
      map.once("styledata", apply);
    }
  }, [route, loc, mapRef.current]);

  const isPoster = need?.mine === true;
  const isHelper = need?.helperMine === true;
  const party = isPoster || isHelper;
  const otherName = isPoster ? need?.helperName : need?.displayName;
  const km = route?.distanceM != null ? (route.distanceM / 1000).toFixed(1) : null;
  const mins = route?.durationS != null ? Math.round(route.durationS / 60) : null;

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {/* top card */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="brutal pointer-events-auto w-full max-w-md rounded-2xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">⚡ {need?.text ?? "…"}</p>
              <p className="mt-0.5 text-xs text-stone-500">
                {need === undefined
                  ? "loading…"
                  : need === null
                    ? "need not found"
                    : !party
                      ? "this need isn't yours"
                      : `${otherName ?? "someone"} can help${
                          km ? ` · ${km} km` : ""
                        }${mins ? ` · ~${mins} min walk` : ""}`}
              </p>
            </div>
            <Link
              href="/"
              className="brutal-sm shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold text-stone-700"
            >
              Back
            </Link>
          </div>
          {routeErr && party && (
            <p className="mt-2 text-[11px] text-stone-500">
              Couldn't load a walking route — meet near the pin instead.
            </p>
          )}
        </div>
      </div>

      {/* chat — only for the two parties */}
      {party && need && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="brutal w-full max-w-md rounded-3xl p-4">
            <SwapThread messagesPath={`/api/quick/${need.id}/messages`} showToast={() => {}} />
          </div>
        </div>
      )}
    </div>
  );
}

export default function MeetPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full w-full items-center justify-center bg-background text-sm text-stone-500">
          Loading meetup…
        </div>
      }
    >
      <MeetInner />
    </Suspense>
  );
}
