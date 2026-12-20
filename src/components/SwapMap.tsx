"use client";

import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { PublicSwap } from "@/lib/swaps";
import { CATEGORY_COLORS } from "@/lib/swaps";

const MAP_STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const WORKER_URL = "/maplibre-gl-worker.mjs";

maplibregl.setWorkerUrl(WORKER_URL);

export interface RouteLine {
  coordinates: [number, number][]; // [lng, lat]
  color: string;
}

interface Props {
  swaps: PublicSwap[];
  userLocation: { lat: number; lng: number } | null;
  selectedId: string | null;
  highlightIds?: ReadonlySet<string> | null;
  routes?: RouteLine[] | null;
  onSelect: (id: string | null) => void;
}

export default function SwapMap({ swaps, userLocation, selectedId, highlightIds, routes, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef(new Map<string, maplibregl.Marker>());
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onSelectRef = useRef(onSelect);
  const selectedIdRef = useRef(selectedId);
  const highlightIdsRef = useRef(highlightIds);
  useEffect(() => {
    onSelectRef.current = onSelect;
    selectedIdRef.current = selectedId;
    highlightIdsRef.current = highlightIds;
  });

  // init map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [0, 20],
      zoom: 2,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    map.on("click", () => onSelectRef.current(null));
    map.on("load", () => {
      mapRef.current = map;
    });

    const markers = markersRef.current;

    return () => {
      markers.forEach((m) => m.remove());
      markers.clear();
      userMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // center on user when location first arrives
  useEffect(() => {
    if (!userLocation || !mapRef.current) return;
    mapRef.current.flyTo({
      center: [userLocation.lng, userLocation.lat],
      zoom: 12,
      duration: 1200,
    });
  }, [userLocation]);

  // sync swap markers (only swaps with coordinates)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const located = swaps.filter((s) => s.lat != null && s.lng != null);
    const seen = new Set<string>();

    for (const swap of located) {
      seen.add(swap.id);
      const color = CATEGORY_COLORS[swap.category];
      const el = document.createElement("div");
      el.className =
        "vibe-pin" +
        (swap.id === selectedIdRef.current ? " selected" : "") +
        (swap.status !== "open" ? " done" : "") +
        (highlightIdsRef.current?.has(swap.id) ? " match" : "");
      el.style.background = color;
      el.style.color = color;
      const pulse = document.createElement("span");
      pulse.className = "pin-pulse";
      el.appendChild(pulse);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelectRef.current(swap.id);
      });

      const existing = markersRef.current.get(swap.id);
      if (existing) {
        existing.setLngLat([swap.lng!, swap.lat!]);
        existing.getElement().className = el.className;
        existing.getElement().style.background = color;
      } else {
        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([swap.lng!, swap.lat!])
          .addTo(map);
        markersRef.current.set(swap.id, marker);
      }
    }

    for (const [id, marker] of markersRef.current) {
      if (!seen.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    }
  }, [swaps]);

  // update selected/highlight styling without rebuilding markers
  useEffect(() => {
    for (const [id, marker] of markersRef.current) {
      const el = marker.getElement();
      el.classList.toggle("selected", id === selectedId);
      el.classList.toggle("match", highlightIds?.has(id) ?? false);
    }
  }, [selectedId, highlightIds, swaps]);

  // draw/clear route lines
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const apply = () => {
      const m = mapRef.current;
      if (!m || !m.isStyleLoaded()) return;
      const features: GeoJSON.Feature<GeoJSON.LineString>[] = (routes ?? [])
        .filter((r) => r.coordinates.length > 1)
        .map((r) => ({
          type: "Feature",
          properties: { color: r.color },
          geometry: { type: "LineString", coordinates: r.coordinates },
        }));
      const data: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
        type: "FeatureCollection",
        features,
      };
      const existing = m.getSource("routes") as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(data);
        return;
      }
      if (features.length === 0) return;
      m.addSource("routes", { type: "geojson", data });
      m.addLayer({
        id: "routes-casing",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#16130e", "line-width": 7, "line-opacity": 0.85 },
      });
      m.addLayer({
        id: "routes-line",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": 4,
          "line-opacity": 0.95,
        },
      });
      m.moveLayer("routes-line");
      m.moveLayer("routes-casing", "routes-line");
    };

    if (map.isStyleLoaded()) {
      apply();
    } else {
      map.once("load", apply);
      map.once("styledata", apply);
    }
  }, [routes]);

  // you-are-here marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;

    if (userMarkerRef.current) {
      userMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat]);
      return;
    }

    const el = document.createElement("div");
    el.className = "you-pin";
    userMarkerRef.current = new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([userLocation.lng, userLocation.lat])
      .addTo(map);
  }, [userLocation]);

  return <div ref={containerRef} className="h-full w-full" />;
}
