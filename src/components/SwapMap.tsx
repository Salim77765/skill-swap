"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import Supercluster from "supercluster";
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
  mapRefOut?: React.MutableRefObject<maplibregl.Map | null>;
  onSelect: (id: string | null) => void;
}

export default function SwapMap({ swaps, userLocation, selectedId, highlightIds, routes, mapRefOut, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef(new Map<string, maplibregl.Marker>());
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const indexRef = useRef<Supercluster<{ swap: PublicSwap }> | null>(null);
  const locatedRef = useRef<PublicSwap[]>([]);
  const renderMarkersRef = useRef<() => void>(() => {});
  const popupsRef = useRef(new Map<string, maplibregl.Popup>());
  const markerDownRef = useRef(0);
  const showSwapPopupRef = useRef<(swap: PublicSwap) => void>(() => {});
  const onSelectRef = useRef(onSelect);
  const selectedIdRef = useRef(selectedId);
  const highlightIdsRef = useRef(highlightIds);
  const userLocationRef = useRef(userLocation);
  useEffect(() => {
    onSelectRef.current = onSelect;
    selectedIdRef.current = selectedId;
    highlightIdsRef.current = highlightIds;
    userLocationRef.current = userLocation;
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

    map.on("click", () => {
      // clicks on markers get pointer-captured to the canvas — ignore the
      // synthetic map click that follows a marker press
      if (Date.now() - markerDownRef.current < 400) return;
      onSelectRef.current(null);
    });
    map.on("moveend", () => {
      renderMarkersRef.current();
    });
    map.on("load", () => {
      mapRef.current = map;
      if (mapRefOut) mapRefOut.current = map;
      setMapReady(true);
      renderMarkersRef.current();
      const loc = userLocationRef.current;
      if (loc) {
        map.flyTo({ center: [loc.lng, loc.lat], zoom: 12, duration: 1200 });
      }
    });

    const markers = markersRef.current;

    return () => {
      markers.forEach((m) => m.remove());
      markers.clear();
      userMarkerRef.current?.remove();
      for (const p of popupsRef.current.values()) p.remove();
      popupsRef.current.clear();
      map.remove();
      mapRef.current = null;
      if (mapRefOut) mapRefOut.current = null;
    };
  }, []);

  // initial framing: fly to user if known, else fit all swap pins
  const didFitRef = useRef(false);
  const prevLocRef = useRef(userLocation);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (userLocation && userLocation !== prevLocRef.current) {
      prevLocRef.current = userLocation;
      map.flyTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: 12,
        duration: 1200,
      });
      return;
    }

    if (!didFitRef.current) {
      const pts = swaps.filter((s) => s.lat != null && s.lng != null);
      if (pts.length > 0) {
        didFitRef.current = true;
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
          { padding: 70, maxZoom: 13, duration: 800 }
        );
      }
    }
  }, [userLocation, mapReady, swaps]);

  // persistent popup for a swap pin — created once, stays until the pin
  // leaves the map (clustered or off-screen)
  const showSwapPopup = useCallback((swap: PublicSwap) => {
    const map = mapRef.current;
    if (!map) return;
    const existing = popupsRef.current.get(swap.id);
    if (existing) {
      existing
        .getElement()
        ?.querySelector(".swap-pop")
        ?.classList.toggle("match", highlightIdsRef.current?.has(swap.id) ?? false);
      return;
    }

    const content = document.createElement("div");
    content.className =
      "swap-pop" + (highlightIdsRef.current?.has(swap.id) ? " match" : "");
    const offer = document.createElement("p");
    offer.className = "swap-pop-offer";
    offer.textContent = swap.offer;
    const want = document.createElement("p");
    want.className = "swap-pop-want";
    want.textContent = `⇄ ${swap.want}`;
    const hint = document.createElement("span");
    hint.className = "swap-pop-hint";
    hint.textContent = "tap for details";
    content.append(offer, want, hint);
    content.addEventListener("click", (e) => {
      e.stopPropagation();
      popupsRef.current.get(swap.id)?.remove();
      popupsRef.current.delete(swap.id);
      onSelectRef.current(swap.id);
    });
    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      closeOnMove: false,
      offset: 16,
      maxWidth: "210px",
    })
      .setLngLat([swap.lng!, swap.lat!])
      .setDOMContent(content)
      .addTo(map);
    popup.on("close", () => popupsRef.current.delete(swap.id));
    popupsRef.current.set(swap.id, popup);
  }, []);

  useEffect(() => {
    showSwapPopupRef.current = showSwapPopup;
  }, [showSwapPopup]);

  // cluster index + marker rendering
  const renderMarkers = useCallback(() => {
    const map = mapRef.current;
    const index = indexRef.current;
    if (!map || !index) return;

    const zoom = Math.floor(map.getZoom());
    const b = map.getBounds();
    const items = index.getClusters(
      [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
      zoom
    ) as unknown as Array<{
      properties: {
        cluster?: boolean;
        cluster_id?: number;
        point_count?: number;
        expansionZoom?: number;
        swap?: PublicSwap;
      };
      geometry: { coordinates: [number, number] };
    }>;

    // zoom where every descendant pin of a cluster becomes individual
    const separationZoom = (clusterId: number): number => {
      const walk = (id: number): number => {
        let max = index.getClusterExpansionZoom(id) ?? 0;
        const children = index.getChildren(id) as Array<{
          properties?: { cluster?: boolean; cluster_id?: number };
        }>;
        for (const ch of children) {
          if (ch.properties?.cluster && ch.properties.cluster_id != null) {
            max = Math.max(max, walk(ch.properties.cluster_id));
          }
        }
        return max;
      };
      return walk(clusterId);
    };

    const seen = new Set<string>();
    const markers = markersRef.current;
    const renderedSwaps = new Map<string, PublicSwap>();

    const upsertSwapPin = (swap: PublicSwap) => {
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
      // block map gestures starting on the pin — otherwise mousedown
      // bubbles to the canvas, dragPan engages, and mouseup cancels
      // camera animations / fires a stray map click
      el.addEventListener("mousedown", (e) => e.stopPropagation());
      el.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
      el.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        markerDownRef.current = Date.now();
        onSelectRef.current(swap.id);
      });

      const existing = markers.get(swap.id);
      if (existing) {
        existing.setLngLat([swap.lng!, swap.lat!]);
        // keep MapLibre's own classes — overwriting className strips
        // maplibregl-marker (position:absolute) and the pin drifts
        const prev = existing.getElement();
        prev.className = `${el.className} maplibregl-marker maplibregl-marker-anchor-center`;
        prev.style.background = color;
      } else {
        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([swap.lng!, swap.lat!])
          .addTo(map);
        markers.set(swap.id, marker);
      }
    };

    for (const item of items) {
      const props = item.properties;
      const [lng, lat] = item.geometry.coordinates;

      if (props.cluster) {
        const key = `cluster-${props.cluster_id}`;
        seen.add(key);
        const count = props.point_count ?? 0;
        let marker = markers.get(key);
        if (!marker) {
          const el = document.createElement("button");
          el.type = "button";
          el.className = "cluster-pin";
          marker = new maplibregl.Marker({ element: el, anchor: "center" })
            .setLngLat([lng, lat])
            .addTo(map);
          markers.set(key, marker);
        }
        // cluster_id is reused across zoom levels for different clusters —
        // always refresh position, count, and the zoom handler
        marker.setLngLat([lng, lat]);
        const el = marker.getElement();
        if (el.textContent !== String(count)) el.textContent = String(count);
        el.onmousedown = (e) => e.stopPropagation();
        el.ontouchstart = (e) => e.stopPropagation();
        el.onpointerdown = (e) => {
          e.stopPropagation();
          if (props.cluster_id == null) return;
          markerDownRef.current = Date.now();
          let target = zoom + 2;
          try {
            target = Math.min(Math.max(zoom + 1, separationZoom(props.cluster_id)), 17);
          } catch {
            // fall back to a modest zoom-in
          }
          map.easeTo({ center: [lng, lat], zoom: target, duration: 400 });
        };
        continue;
      }

      const swap = props.swap;
      if (!swap) continue;
      upsertSwapPin(swap);
      seen.add(swap.id);
      renderedSwaps.set(swap.id, swap);
    }

    // the selected swap is excluded from clustering — always render its
    // pin at its exact location so it never drifts into a cluster bubble
    const sel = locatedRef.current.find((s) => s.id === selectedIdRef.current);
    if (sel) {
      upsertSwapPin(sel);
      seen.add(sel.id);
      renderedSwaps.set(sel.id, sel);
    }

    for (const [key, marker] of markers) {
      if (!seen.has(key)) {
        marker.remove();
        markers.delete(key);
      }
    }

    // every visible single pin carries a persistent popup; popups for
    // swaps that clustered or left the viewport are removed
    for (const [id, swap] of renderedSwaps) {
      showSwapPopupRef.current(swap);
    }
    for (const [id, popup] of popupsRef.current) {
      if (!renderedSwaps.has(id)) {
        popup.remove();
        popupsRef.current.delete(id);
      }
    }
  }, []);

  useEffect(() => {
    renderMarkersRef.current = renderMarkers;
  }, [renderMarkers]);

  // rebuild cluster index when swaps or selection change, then re-render
  useEffect(() => {
    const located = swaps.filter((s) => s.lat != null && s.lng != null);
    locatedRef.current = located;
    const features = located
      .filter((s) => s.id !== selectedId)
      .map((s) => ({
        type: "Feature" as const,
        properties: { swap: s },
        geometry: {
          type: "Point" as const,
          coordinates: [s.lng!, s.lat!] as [number, number],
        },
      }));
    indexRef.current = new Supercluster<{ swap: PublicSwap }>({
      radius: 56,
      maxZoom: 15,
    }).load(features);
    renderMarkers();
  }, [swaps, selectedId, renderMarkers]);

  // update selected/highlight styling without rebuilding markers
  useEffect(() => {
    for (const [id, marker] of markersRef.current) {
      if (id.startsWith("cluster-")) continue;
      const el = marker.getElement();
      el.classList.toggle("selected", id === selectedId);
      el.classList.toggle("match", highlightIds?.has(id) ?? false);
    }
  }, [selectedId, highlightIds, swaps]);

  // draw/clear route lines — rerun once the map finishes loading so
  // routes set before mount (e.g. quick-need routes) still render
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
  }, [routes, mapReady]);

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
    el.innerHTML =
      '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M12 21.5C12 21.5 19.5 13.2 19.5 8.5a7.5 7.5 0 0 0-15 0C4.5 13.2 12 21.5 12 21.5Z" fill="#16130e" stroke="#fff9ea" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<ellipse cx="9.6" cy="9.8" rx="1.9" ry="2.6" fill="#fff9ea" opacity="0.9" transform="rotate(-18 9.6 9.8)"/>' +
      "</svg>";
    userMarkerRef.current = new maplibregl.Marker({ element: el, anchor: "bottom" })
      .setLngLat([userLocation.lng, userLocation.lat])
      .addTo(map);
  }, [userLocation]);

  return <div ref={containerRef} className="h-full w-full" />;
}
