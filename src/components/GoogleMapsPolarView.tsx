import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useAdvancedMarkerRef,
  useMap,
} from "@vis.gl/react-google-maps";
import {
  Compass,
  ExternalLink,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  Ship,
  Sparkles,
  X,
} from "lucide-react";

export interface GMapStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  country?: string;
  elevation_m?: number;
  operator?: string;
}

export interface GMapIceberg {
  id: string;
  name: string;
  lat: number;
  lon: number;
  length_km?: number;
  risk_level?: string;
  sector?: string;
}

export interface GMapShip {
  name: string;
  lat: number;
  lon: number;
  heading_deg?: number;
  speed_kt?: number;
  ice_class?: string;
}

export interface GMapRoutePoint {
  lat: number;
  lng: number;
}

interface MapsGroundingLink {
  title: string;
  uri: string;
  placeId?: string;
  reviewSnippets: string[];
}

interface GroundingResult {
  text: string;
  links: MapsGroundingLink[];
  model: string;
  coordinatesUsed: { latitude: number; longitude: number };
}

interface GoogleMapsPolarViewProps {
  stations: GMapStation[];
  icebergs: GMapIceberg[];
  ship: GMapShip | null;
  routePath: GMapRoutePoint[];
  selectedStationId?: string;
  onSelectStation?: (stationId: string) => void;
}

const QUICK_JUMP_HUBS = [
  { id: "maitri", label: "Maitri", lat: -70.7667, lng: 11.7333, zoom: 7 },
  { id: "bharati", label: "Bharati", lat: -69.4072, lng: 76.1872, zoom: 7 },
  { id: "capetown", label: "Cape Town", lat: -33.905, lng: 18.42, zoom: 11 },
  { id: "ushuaia", label: "Ushuaia", lat: -54.8019, lng: -68.303, zoom: 11 },
  { id: "mcmurdo", label: "McMurdo", lat: -77.8419, lng: 166.6863, zoom: 8 },
  { id: "rothera", label: "Rothera", lat: -67.5681, lng: -68.1258, zoom: 7 },
];

const GROUNDING_PRESETS = [
  "Nearest polar resupply ports and ship repair yards near Cape Town Harbor for Antarctic voyages",
  "Antarctic gateway ports and logistics terminals in Ushuaia and Punta Arenas",
  "Research stations and ice runways near McMurdo Sound and Ross Island",
  "Maritime weather stations and supply routes between Southern Africa and Dronning Maud Land",
];

function StationMarkerItem({
  station,
  isSelected,
  onSelect,
  onClose,
}: {
  station: GMapStation;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: station.lat, lng: station.lon }}
        title={station.name}
        onClick={onSelect}
      >
        <Pin
          background={isSelected ? "#38bdf8" : "#0284c7"}
          borderColor="#e0f2fe"
          glyphColor="#ffffff"
          scale={isSelected ? 1.18 : 1.0}
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose}>
          <div className="gmaps-infowindow">
            <div className="gmaps-iw-tag">ANTARCTIC STATION</div>
            <h4 className="gmaps-iw-title">{station.name}</h4>
            <p className="gmaps-iw-meta">
              {station.lat.toFixed(3)}°, {station.lon.toFixed(3)}°
              {station.country ? ` · ${station.country}` : ""}
            </p>
            {station.operator && (
              <p className="gmaps-iw-sub">{station.operator}</p>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function IcebergMarkerItem({
  berg,
  isSelected,
  onSelect,
  onClose,
}: {
  berg: GMapIceberg;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const isCritical = berg.risk_level === "HIGH" || berg.risk_level === "CRITICAL";
  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: berg.lat, lng: berg.lon }}
        title={`Iceberg ${berg.name}`}
        onClick={onSelect}
      >
        <Pin
          background={isCritical ? "#ef4444" : "#f59e0b"}
          borderColor="#fef3c7"
          glyphColor="#0f172a"
          scale={isSelected ? 1.12 : 0.92}
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose}>
          <div className="gmaps-infowindow">
            <div className="gmaps-iw-tag gmaps-iw-tag-warn">USNIC TABULAR ICEBERG</div>
            <h4 className="gmaps-iw-title">{berg.name}</h4>
            <p className="gmaps-iw-meta">
              {berg.lat.toFixed(2)}°, {berg.lon.toFixed(2)}°
              {berg.length_km ? ` · ${berg.length_km} km` : ""}
            </p>
            {berg.sector && <p className="gmaps-iw-sub">Sector: {berg.sector}</p>}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function VesselMarkerItem({
  ship,
  isSelected,
  onSelect,
  onClose,
}: {
  ship: GMapShip;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: ship.lat, lng: ship.lon }}
        title={ship.name}
        onClick={onSelect}
      >
        <div className="gmaps-ship-pin" title={ship.name}>
          <Ship size={14} />
          <span>{ship.name.split(" ").slice(0, 2).join(" ")}</span>
        </div>
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose}>
          <div className="gmaps-infowindow">
            <div className="gmaps-iw-tag gmaps-iw-tag-ship">ACTIVE POLAR VESSEL</div>
            <h4 className="gmaps-iw-title">{ship.name}</h4>
            <p className="gmaps-iw-meta">
              {ship.lat.toFixed(3)}°, {ship.lon.toFixed(3)}°
            </p>
            <p className="gmaps-iw-sub">
              {ship.speed_kt ? `${ship.speed_kt.toFixed(1)} kt` : "Underway"}
              {ship.heading_deg != null ? ` · HDG ${Math.round(ship.heading_deg)}°` : ""}
              {ship.ice_class ? ` · ${ship.ice_class}` : ""}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

interface GMapPolylineHandle {
  setMap: (map: unknown) => void;
}

interface GMapWindow extends Window {
  google?: {
    maps?: {
      Polyline?: new (opts: {
        path: GMapRoutePoint[];
        geodesic: boolean;
        strokeColor: string;
        strokeOpacity: number;
        strokeWeight: number;
      }) => GMapPolylineHandle;
    };
  };
}

function PolarRouteOverlay({
  routePath,
  cameraTarget,
}: {
  routePath: GMapRoutePoint[];
  cameraTarget: { lat: number; lng: number; zoom: number; seq: number } | null;
}) {
  const map = useMap();
  const polylineRef = useRef<GMapPolylineHandle | null>(null);

  useEffect(() => {
    const PolylineCtor = (window as unknown as GMapWindow).google?.maps?.Polyline;
    if (!map || !PolylineCtor) return;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    if (routePath.length >= 2) {
      const polyline = new PolylineCtor({
        path: routePath,
        geodesic: true,
        strokeColor: "#38bdf8",
        strokeOpacity: 0.92,
        strokeWeight: 3.5,
      });
      polyline.setMap(map);
      polylineRef.current = polyline;
    }

    return () => {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
    };
  }, [map, routePath]);

  useEffect(() => {
    if (!map || !cameraTarget) return;
    map.panTo({ lat: cameraTarget.lat, lng: cameraTarget.lng });
    map.setZoom(cameraTarget.zoom);
  }, [map, cameraTarget]);

  return null;
}

export default function GoogleMapsPolarView({
  stations,
  icebergs,
  ship,
  routePath,
  selectedStationId,
  onSelectStation,
}: GoogleMapsPolarViewProps) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();
  const [mapTypeId, setMapTypeId] = useState<"hybrid" | "satellite" | "terrain">("hybrid");
  const [activeMarkerKey, setActiveMarkerKey] = useState<string | null>(
    selectedStationId ? `station:${selectedStationId}` : null
  );
  const [cameraTarget, setCameraTarget] = useState<{
    lat: number;
    lng: number;
    zoom: number;
    seq: number;
  } | null>(null);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: ship?.lat ?? -68.5,
    lng: ship?.lon ?? 15.0,
  });

  // Gemini Maps Grounding drawer state
  const [groundingOpen, setGroundingOpen] = useState(true);
  const gmapsShellRef = useRef<HTMLDivElement | null>(null);
  const gmapsToolbarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const shell = gmapsShellRef.current;
    const toolbar = gmapsToolbarRef.current;
    if (!shell || !toolbar) return;

    const syncToolbarHeight = () => {
      const h = Math.ceil(toolbar.offsetHeight || 42);
      shell.style.setProperty("--gmaps-toolbar-height", `${h}px`);
    };

    syncToolbarHeight();
    const rafId = requestAnimationFrame(syncToolbarHeight);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(syncToolbarHeight);
      ro.observe(toolbar);
      ro.observe(shell);
    }
    window.addEventListener("resize", syncToolbarHeight);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncToolbarHeight);
      if (ro) ro.disconnect();
    };
  }, [groundingOpen, mapTypeId]);

  const [queryText, setQueryText] = useState(
    "Nearest polar resupply ports and ship repair yards near Cape Town Harbor for Antarctic voyages"
  );
  const [useUserGps, setUseUserGps] = useState(false);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [groundingLoading, setGroundingLoading] = useState(false);
  const [groundingError, setGroundingError] = useState<string | null>(null);
  const [groundingResult, setGroundingResult] = useState<GroundingResult | null>(null);

  const validStations = useMemo(
    () =>
      (stations || []).filter(
        (s) => Number.isFinite(s.lat) && Number.isFinite(s.lon) && Math.abs(s.lat) <= 85
      ),
    [stations]
  );

  const validIcebergs = useMemo(
    () =>
      (icebergs || [])
        .filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lon) && Math.abs(b.lat) <= 85)
        .slice(0, 18),
    [icebergs]
  );

  const clampedRoutePath = useMemo(
    () =>
      (routePath || []).filter(
        (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 85
      ),
    [routePath]
  );

  const jumpToHub = useCallback((hub: (typeof QUICK_JUMP_HUBS)[number]) => {
    setCameraTarget({
      lat: hub.lat,
      lng: hub.lng,
      zoom: hub.zoom,
      seq: Date.now(),
    });
    setMapCenter({ lat: hub.lat, lng: hub.lng });
  }, []);

  const requestUserLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoStatus("Browser geolocation unavailable — anchoring to active map coordinates.");
      return;
    }
    setGeoStatus("Acquiring GPS coordinates…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setUseUserGps(true);
        setGeoStatus(
          `Anchored to your GPS (${pos.coords.latitude.toFixed(2)}°, ${pos.coords.longitude.toFixed(2)}°)`
        );
      },
      () => {
        setUseUserGps(false);
        setGeoStatus("Location permission declined — anchoring to active map coordinates.");
      },
      { timeout: 6000 }
    );
  }, []);

  const runMapsGrounding = useCallback(
    async (overrideQuery?: string) => {
      const q = (overrideQuery ?? queryText).trim();
      if (q.length < 3) {
        setGroundingError("Enter at least 3 characters to query Google Maps Grounding.");
        return;
      }
      if (overrideQuery) setQueryText(overrideQuery);
      setGroundingLoading(true);
      setGroundingError(null);

      const anchor = useUserGps && userCoords ? userCoords : mapCenter;

      try {
        const res = await fetch("/api/gemini/maps-grounding", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: q,
            latitude: anchor.lat,
            longitude: anchor.lng,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setGroundingError(data?.error || `Maps Grounding returned HTTP ${res.status}.`);
          return;
        }
        setGroundingResult(data);
      } catch (err) {
        setGroundingError(
          err instanceof Error ? err.message : "Network error while contacting Maps Grounding."
        );
      } finally {
        setGroundingLoading(false);
      }
    },
    [queryText, useUserGps, userCoords, mapCenter]
  );

  if (!apiKey) {
    return (
      <div className="gmaps-empty-state">
        <MapPin size={28} />
        <h3>Google Maps API Key Not Configured</h3>
        <p>
          Set <code>VITE_GOOGLE_MAPS_API_KEY</code> in your environment secrets to enable live
          Google Maps satellite imagery, markers, and gateway port views.
        </p>
      </div>
    );
  }

  return (
    <div ref={gmapsShellRef} className="gmaps-shell" data-testid="google-maps-polar-view">
      {/* Top Floating Controls Bar (no backdrop-filter over map canvas) */}
      <div ref={gmapsToolbarRef} className="gmaps-toolbar">
        <div className="gmaps-toolbar-group" role="group" aria-label="Google Maps layer type">
          <span className="gmaps-toolbar-label">
            <Layers size={13} /> Layer
          </span>
          {(["hybrid", "satellite", "terrain"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`gmaps-chip ${mapTypeId === mode ? "active" : ""}`}
              onClick={() => setMapTypeId(mode)}
            >
              {mode === "hybrid" ? "Hybrid" : mode === "satellite" ? "Satellite" : "Terrain"}
            </button>
          ))}
        </div>

        <div className="gmaps-toolbar-group gmaps-hub-scroll" role="group" aria-label="Polar gateway quick jump">
          <span className="gmaps-toolbar-label">
            <Compass size={13} /> Jump
          </span>
          {QUICK_JUMP_HUBS.map((hub) => (
            <button
              key={hub.id}
              type="button"
              className="gmaps-chip"
              onClick={() => jumpToHub(hub)}
            >
              {hub.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`gmaps-chip gmaps-chip-accent ${groundingOpen ? "active" : ""}`}
          onClick={() => setGroundingOpen((v) => !v)}
          data-testid="toggle-maps-grounding"
        >
          <Sparkles size={13} />
          <span>{groundingOpen ? "Hide Maps Intel" : "Maps Intel"}</span>
        </button>
      </div>

      {/* Live Google Maps Canvas */}
      <div className="gmaps-canvas-wrap" id="gmp-map">
        <APIProvider apiKey={apiKey} language="en" region="US">
          <GoogleMap
            style={{ width: "100%", height: "100%", minHeight: "520px" }}
            defaultCenter={{
              lat: ship?.lat ?? -67.5,
              lng: ship?.lon ?? 14.0,
            }}
            defaultZoom={4}
            mapId="DEMO_MAP_ID"
            mapTypeId={mapTypeId}
            gestureHandling="greedy"
            disableDefaultUI={false}
            mapTypeControl={false}
            fullscreenControl={false}
            streetViewControl={false}
            internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
            onCameraChanged={(ev) => {
              const c = ev.detail?.center;
              if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
                setMapCenter({ lat: c.lat, lng: c.lng });
              }
            }}
          >
            <PolarRouteOverlay routePath={clampedRoutePath} cameraTarget={cameraTarget} />

            {validStations.map((station) => {
              const key = `station:${station.id}`;
              return (
                <StationMarkerItem
                  key={station.id}
                  station={station}
                  isSelected={activeMarkerKey === key}
                  onSelect={() => {
                    setActiveMarkerKey(key);
                    onSelectStation?.(station.id);
                  }}
                  onClose={() => setActiveMarkerKey(null)}
                />
              );
            })}

            {validIcebergs.map((berg) => {
              const key = `berg:${berg.id}`;
              return (
                <IcebergMarkerItem
                  key={berg.id}
                  berg={berg}
                  isSelected={activeMarkerKey === key}
                  onSelect={() => setActiveMarkerKey(key)}
                  onClose={() => setActiveMarkerKey(null)}
                />
              );
            })}

            {ship && Number.isFinite(ship.lat) && Number.isFinite(ship.lon) && (
              <VesselMarkerItem
                ship={ship}
                isSelected={activeMarkerKey === "ship:active"}
                onSelect={() => setActiveMarkerKey("ship:active")}
                onClose={() => setActiveMarkerKey(null)}
              />
            )}
          </GoogleMap>
        </APIProvider>
      </div>

      {/* Legend Pill */}
      <div className="gmaps-legend">
        <span><i className="gmaps-dot gmaps-dot-station" /> Stations ({validStations.length})</span>
        <span><i className="gmaps-dot gmaps-dot-berg" /> Icebergs ({validIcebergs.length})</span>
        <span><i className="gmaps-dot gmaps-dot-route" /> Active Route ({clampedRoutePath.length} pts)</span>
      </div>

      {/* Collapsible Gemini Maps Grounding Panel */}
      {groundingOpen && (
        <aside className="gmaps-grounding-panel" aria-label="Polar Maps Intelligence">
          <div className="gmaps-grounding-head">
            <div className="gmaps-grounding-title">
              <Navigation size={15} />
              <div>
                <h4>Polar Maps Intelligence</h4>
                <span>Google Maps Grounding · Live Port &amp; Station Context</span>
              </div>
            </div>
            <button
              type="button"
              className="gmaps-icon-btn"
              onClick={() => setGroundingOpen(false)}
              aria-label="Close Maps Intelligence panel"
            >
              <X size={15} />
            </button>
          </div>

          <form
            className="gmaps-grounding-form"
            onSubmit={(e) => {
              e.preventDefault();
              runMapsGrounding();
            }}
          >
            <input
              type="text"
              className="gmaps-input"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Ask about Antarctic gateway ports, airfields, stations..."
              aria-label="Maps grounding search query"
              data-testid="maps-grounding-input"
            />
            <button
              type="submit"
              className="gmaps-submit-btn"
              disabled={groundingLoading}
              data-testid="maps-grounding-submit"
            >
              {groundingLoading ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
              <span>{groundingLoading ? "Grounding…" : "Ask Maps"}</span>
            </button>
          </form>

          <div className="gmaps-anchor-row">
            <button
              type="button"
              className={`gmaps-anchor-btn ${!useUserGps ? "active" : ""}`}
              onClick={() => {
                setUseUserGps(false);
                setGeoStatus(null);
              }}
            >
              <MapPin size={12} /> Map Center ({mapCenter.lat.toFixed(1)}°, {mapCenter.lng.toFixed(1)}°)
            </button>
            <button
              type="button"
              className={`gmaps-anchor-btn ${useUserGps ? "active" : ""}`}
              onClick={requestUserLocation}
            >
              <LocateFixed size={12} /> My Location
            </button>
          </div>

          {geoStatus && <p className="gmaps-geo-note">{geoStatus}</p>}

          <div className="gmaps-presets">
            {GROUNDING_PRESETS.map((preset, idx) => (
              <button
                key={idx}
                type="button"
                className="gmaps-preset-btn"
                onClick={() => runMapsGrounding(preset)}
                disabled={groundingLoading}
              >
                {preset}
              </button>
            ))}
          </div>

          {groundingError && (
            <div className="gmaps-grounding-error" role="alert">
              {groundingError}
            </div>
          )}

          {groundingResult && (
            <div className="gmaps-grounding-body" data-testid="maps-grounding-result">
              <div className="gmaps-answer-text">
                {groundingResult.text.split("\n").map((line, i) =>
                  line.trim() ? <p key={i}>{line}</p> : null
                )}
              </div>

              {groundingResult.links.length > 0 && (
                <div className="gmaps-sources">
                  <div className="gmaps-sources-head">Verified Google Maps Sources</div>
                  <div className="gmaps-sources-list">
                    {groundingResult.links.map((link, idx) => (
                      <a
                        key={`${link.uri}-${idx}`}
                        href={link.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gmaps-source-card"
                      >
                        <div className="gmaps-source-top">
                          <span>{link.title}</span>
                          <ExternalLink size={12} />
                        </div>
                        {link.reviewSnippets.length > 0 && (
                          <p className="gmaps-source-snippet">“{link.reviewSnippets[0]}”</p>
                        )}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
