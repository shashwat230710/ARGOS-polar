import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Layers,
  MapPin,
  Radar,
  ShieldCheck,
  Ship,
  Wind,
} from 'lucide-react';
import {
  AREAS_OF_INTEREST,
  POLAR_STATIONS,
  VESSEL_PROFILES,
  type AreaOfInterest,
  type SatelliteScene,
  type VesselProfile,
} from '../lib/polarData';
import type { SarClipData, SpeckleFilterMode } from '../lib/sarProcessing';
import type { RouteMode, RoutePlanResult } from '../lib/routingEngine';
import { PolarMapCanvas, type MapLayerState } from './PolarMapCanvas';

export interface MeteoSnapshot {
  atmosphere: {
    source: string;
    windSpeedMs: number;
    windDirDeg: number;
    u10: number;
    v10: number;
    temperatureC: number;
    pressureHpa: number;
    waveHeightM: number;
  };
  oceanCurrents: {
    source: string;
    uoMs: number;
    voMs: number;
    speedMs: number;
  };
}

interface MissionMapViewProps {
  aoi: AreaOfInterest;
  onSelectAoi: (aoiId: string) => void;
  scenes: SatelliteScene[];
  scenesSource: string;
  scenesLoading: boolean;
  selectedSceneId: string;
  onSelectScene: (sceneId: string) => void;
  onLoadSceneClip: (sceneId: string) => void;
  clipLoading: boolean;
  clipCacheStatus: 'HIT' | 'MISS' | null;
  sarClip: SarClipData | null;
  filterMode: SpeckleFilterMode;
  onChangeFilterMode: (mode: SpeckleFilterMode) => void;
  vessel: VesselProfile;
  onSelectVessel: (vesselId: string) => void;
  routeMode: RouteMode;
  onSelectRouteMode: (mode: RouteMode) => void;
  originId: string;
  destinationId: string;
  customDestination: { name: string; lon: number; lat: number } | null;
  onSelectOrigin: (id: string) => void;
  onSelectDestination: (id: string) => void;
  onSetCustomDestination: (pt: { name: string; lon: number; lat: number } | null) => void;
  routePlan: RoutePlanResult | null;
  dayOffset: number;
  onChangeDayOffset: (d: number) => void;
  meteo: MeteoSnapshot | null;
  onOpenSarInspector: () => void;
}

export function MissionMapView({
  aoi,
  onSelectAoi,
  scenes,
  scenesSource,
  scenesLoading,
  selectedSceneId,
  onSelectScene,
  onLoadSceneClip,
  clipLoading,
  clipCacheStatus,
  sarClip,
  filterMode,
  onChangeFilterMode,
  vessel,
  onSelectVessel,
  routeMode,
  onSelectRouteMode,
  originId,
  destinationId,
  customDestination,
  onSelectOrigin,
  onSelectDestination,
  onSetCustomDestination,
  routePlan,
  dayOffset,
  onChangeDayOffset,
  meteo,
  onOpenSarInspector,
}: MissionMapViewProps) {
  const [rightDrawerOpen, setRightDrawerOpen] = useState(true);
  const [pickDestinationMode, setPickDestinationMode] = useState(false);
  const [polFilter, setPolFilter] = useState<'ALL' | 'HH+HV' | 'HH'>('ALL');
  const [layers, setLayers] = useState<MapLayerState>({
    gibsBasemap: true,
    sicField: true,
    sicOpacity: 0.72,
    sicContours: true,
    sarClipOverlay: true,
    sarOpacity: 0.88,
    sceneFootprints: true,
    landBuffer: true,
    tabularBergs: true,
    sarTargets: true,
    stations: true,
    windCurrents: false,
    routePath: true,
  });

  const filteredScenes =
    polFilter === 'ALL' ? scenes : scenes.filter((s) => s.polarization === polFilter);

  const availableStations = POLAR_STATIONS.filter(
    (s) => s.hemisphere === (aoi.region === 'Arctic' ? 'north' : 'south')
  );

  const toggleLayer = (key: keyof MapLayerState) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="flex min-h-[calc(100vh-5.5rem)] flex-col lg:h-[calc(100vh-5.5rem)] lg:flex-row">
      {/* Left Sidebar: Mission Planner, AOI, Layers & Vessel Controls */}
      <aside
        aria-label="Mission Planner Controls"
        className="w-full shrink-0 overflow-y-auto border-b border-[#1D2A3D] bg-[#0B111C] lg:w-80 lg:border-r lg:border-b-0"
      >
        <div className="divide-y divide-[#1D2A3D]">
          {/* Section 1: Area of Interest */}
          <section className="p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                Area of Interest
              </h2>
              <span className="font-mono text-[11px] text-[#6C829E]">{aoi.crs}</span>
            </div>
            <label htmlFor="aoi-select" className="sr-only">
              Select Area of Interest
            </label>
            <select
              id="aoi-select"
              value={aoi.id}
              onChange={(e) => onSelectAoi(e.target.value)}
              className="w-full rounded-md border border-[#24344C] bg-[#070B12] px-3 py-2 text-sm text-[#E8F0FA] focus:border-sky-400 focus:outline-none"
            >
              {AREAS_OF_INTEREST.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs leading-relaxed text-[#8DA3BE]">{aoi.description}</p>
            <div className="mt-2.5 flex items-center gap-3 font-mono text-[11px] text-[#9CB0C9] tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Wind className="h-3.5 w-3.5 text-sky-400" />
                {meteo ? `${meteo.atmosphere.windSpeedMs} m/s` : `${aoi.defaultWindMs} m/s`}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Current {meteo ? `${meteo.oceanCurrents.speedMs}` : Math.hypot(aoi.defaultCurrentUo, aoi.defaultCurrentVo).toFixed(2)} m/s
              </span>
            </div>
          </section>

          {/* Section 2: Vessel Class Selector & Route-Mode Toggle (Day 4 [E]) */}
          <section className="p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                <Ship className="h-3.5 w-3.5 text-sky-400" />
                <span>Vessel & Route Mode</span>
              </h2>
              <span className="font-mono text-[11px] text-sky-300">{vessel.iceClass}</span>
            </div>

            <label htmlFor="vessel-select" className="block text-[11px] text-[#7C93B0]">
              Vessel Ice Class Profile
            </label>
            <select
              id="vessel-select"
              value={vessel.id}
              onChange={(e) => onSelectVessel(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#24344C] bg-[#070B12] px-3 py-2 text-sm text-[#E8F0FA] focus:border-sky-400 focus:outline-none"
            >
              {VESSEL_PROFILES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.iceClass})
                </option>
              ))}
            </select>

            <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
              <div>
                <div className="text-[#6C829E]">Max SIC</div>
                <div className="font-semibold text-[#E8F0FA]">{Math.round(vessel.maxSic * 100)}%</div>
              </div>
              <div>
                <div className="text-[#6C829E]">Speed</div>
                <div className="font-semibold text-[#E8F0FA]">{vessel.openWaterSpeedKmh} km/h</div>
              </div>
              <div>
                <div className="text-[#6C829E]">Draft</div>
                <div className="font-semibold text-[#E8F0FA]">{vessel.draftM} m</div>
              </div>
            </div>

            {/* Segmented Route-Mode Toggle */}
            <div className="mt-3">
              <div className="mb-1.5 text-[11px] text-[#7C93B0]">Route Optimization Mode</div>
              <div
                role="group"
                aria-label="Route optimization mode"
                className="grid grid-cols-3 gap-1 rounded-md border border-[#1D2A3D] bg-[#070B12] p-1"
              >
                {(['fastest', 'balanced', 'safest'] as RouteMode[]).map((mode) => {
                  const active = routeMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onSelectRouteMode(mode)}
                      className={`rounded px-2 py-1.5 text-xs font-medium capitalize transition-colors ${
                        active
                          ? 'bg-sky-500 text-[#04101D]'
                          : 'text-[#8DA3BE] hover:text-white'
                      }`}
                    >
                      {mode}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Corridor Origin & Destination */}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="origin-select" className="block text-[11px] text-[#7C93B0]">
                  Origin
                </label>
                <select
                  id="origin-select"
                  value={originId}
                  onChange={(e) => onSelectOrigin(e.target.value)}
                  className="mt-1 w-full rounded border border-[#24344C] bg-[#070B12] px-2 py-1.5 text-xs text-[#E8F0FA]"
                >
                  {availableStations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="dest-select" className="block text-[11px] text-[#7C93B0]">
                  Destination
                </label>
                <select
                  id="dest-select"
                  value={customDestination ? '__custom__' : destinationId}
                  onChange={(e) => {
                    onSetCustomDestination(null);
                    onSelectDestination(e.target.value);
                  }}
                  className="mt-1 w-full rounded border border-[#24344C] bg-[#070B12] px-2 py-1.5 text-xs text-[#E8F0FA]"
                >
                  {availableStations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                  {customDestination && (
                    <option value="__custom__">{customDestination.name}</option>
                  )}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPickDestinationMode((v) => !v)}
              className={`mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                pickDestinationMode
                  ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                  : 'border-[#24344C] bg-[#0E1624] text-[#C8D8EC] hover:border-sky-400/60 hover:text-white'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>
                {pickDestinationMode ? 'Click Map to Set Destination' : 'Pick Destination on Map'}
              </span>
            </button>
          </section>

          {/* Section 3: Map Layer Abstraction (Day 2 [E]) */}
          <section className="p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                <Layers className="h-3.5 w-3.5 text-sky-400" />
                <span>Map Layers</span>
              </h2>
              <span className="font-mono text-[11px] text-[#6C829E]">WMTS + Vector</span>
            </div>

            <div className="space-y-2 text-xs">
              {(
                [
                  ['gibsBasemap', 'NASA GIBS EPSG:3031 Imagery'],
                  ['sarClipOverlay', 'Sentinel-1 SAR dB Clip Overlay'],
                  ['sceneFootprints', 'Sentinel-1 Scene Footprints'],
                  ['sicField', 'NSIDC G02202 Sea-Ice Field'],
                  ['sicContours', '15% MIZ & 40% Pack Contours'],
                  ['landBuffer', '2 km Coastal Land Buffer'],
                  ['tabularBergs', 'USNIC Tabular Bergs & Buffers'],
                  ['sarTargets', '20 Bright SAR Target Markers'],
                  ['windCurrents', 'Open-Meteo Wind & CMEMS Currents'],
                  ['routePath', 'Computed Safe Polar Route'],
                ] as [keyof MapLayerState, string][]
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center justify-between gap-2 text-[#C8D8EC] hover:text-white"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(layers[key])}
                    onChange={() => toggleLayer(key)}
                    className="h-3.5 w-3.5 accent-sky-400"
                  />
                </label>
              ))}
            </div>

            {/* Opacity Sliders */}
            <div className="mt-3 space-y-2 border-t border-[#1D2A3D] pt-3">
              <div>
                <div className="flex justify-between text-[11px] text-[#8DA3BE]">
                  <span>SAR Clip Opacity</span>
                  <span className="font-mono tabular-nums">{Math.round(layers.sarOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={layers.sarOpacity}
                  onChange={(e) =>
                    setLayers((prev) => ({ ...prev, sarOpacity: Number(e.target.value) }))
                  }
                  aria-label="SAR clip opacity"
                  className="mt-1 w-full accent-sky-400"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-[#8DA3BE]">
                  <span>Forecast Lead Day</span>
                  <span className="font-mono tabular-nums">
                    D{dayOffset >= 0 ? `+${dayOffset}` : dayOffset}
                  </span>
                </div>
                <input
                  type="range"
                  min={-6}
                  max={7}
                  step={1}
                  value={dayOffset}
                  onChange={(e) => onChangeDayOffset(Number(e.target.value))}
                  aria-label="Forecast lead day"
                  className="mt-1 w-full accent-sky-400"
                />
              </div>
            </div>
          </section>
        </div>
      </aside>

      {/* Center Stage: Interactive Polar Stereographic Map */}
      <div className="relative flex min-h-[460px] flex-1 flex-col">
        <PolarMapCanvas
          aoi={aoi}
          layers={layers}
          scenes={filteredScenes}
          selectedSceneId={selectedSceneId}
          onSelectScene={(id) => {
            onSelectScene(id);
            onLoadSceneClip(id);
          }}
          sarClip={sarClip}
          routePlan={routePlan}
          dayOffset={dayOffset}
          windSpeedMs={meteo?.atmosphere.windSpeedMs ?? aoi.defaultWindMs}
          windDirDeg={meteo?.atmosphere.windDirDeg ?? aoi.defaultWindDirDeg}
          currentUo={meteo?.oceanCurrents.uoMs ?? aoi.defaultCurrentUo}
          currentVo={meteo?.oceanCurrents.voMs ?? aoi.defaultCurrentVo}
          pickDestinationMode={pickDestinationMode}
          onPickDestination={(lon, lat) => {
            onSetCustomDestination({
              name: `${Math.abs(lat).toFixed(1)}°${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`,
              lon,
              lat,
            });
            setPickDestinationMode(false);
          }}
        />

        {/* Toggle Right Inspector Button */}
        <button
          type="button"
          onClick={() => setRightDrawerOpen((v) => !v)}
          aria-label={rightDrawerOpen ? 'Collapse scene inspector' : 'Expand scene inspector'}
          className="absolute top-14 right-3 z-10 hidden items-center gap-1 rounded-md border border-[#1D2A3D] bg-[#070B12]/90 px-2.5 py-1.5 text-xs font-medium text-[#9CB0C9] hover:text-white lg:inline-flex"
        >
          {rightDrawerOpen ? (
            <>
              <span>Hide Panel</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Scenes & Route</span>
            </>
          )}
        </button>
      </div>

      {/* Right Inspector: Sentinel-1 Scenes (/api/v1/satellite/scenes) & Route Summary */}
      {rightDrawerOpen && (
        <aside
          aria-label="Sentinel-1 Scenes and Route Summary"
          className="w-full shrink-0 overflow-y-auto border-t border-[#1D2A3D] bg-[#0B111C] lg:w-[348px] lg:border-t-0 lg:border-l"
        >
          <div className="divide-y divide-[#1D2A3D]">
            {/* Route Telemetry & Safety Invariant Verification */}
            <section className="p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                  <Compass className="h-3.5 w-3.5 text-sky-400" />
                  <span>Route Telemetry</span>
                </h2>
                {routePlan && routePlan.reachable && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-emerald-400">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{routePlan.invariants.allPassed ? 'Verified Safe' : 'Check Limits'}</span>
                  </span>
                )}
              </div>

              {routePlan && routePlan.reachable ? (
                <>
                  <div className="text-xs text-[#9CB0C9]">
                    {routePlan.origin.name} → {routePlan.destination.name}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] text-[#6C829E]">Distance</div>
                      <div className="text-base font-semibold text-[#E8F0FA]">
                        {routePlan.totalDistanceKm.toLocaleString()}{' '}
                        <span className="text-xs font-normal text-[#7C93B0]">km</span>
                      </div>
                      <div className="text-[11px] text-[#7C93B0]">{routePlan.totalDistanceNm} NM</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6C829E]">Est. Transit</div>
                      <div className="text-base font-semibold text-[#E8F0FA]">
                        {routePlan.estDays}{' '}
                        <span className="text-xs font-normal text-[#7C93B0]">days</span>
                      </div>
                      <div className="text-[11px] text-[#7C93B0]">{routePlan.estHours} hrs</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6C829E]">Max SIC on Track</div>
                      <div className="text-sm font-semibold text-[#E8F0FA]">
                        {Math.round(routePlan.maxEncounteredSic * 100)}%{' '}
                        <span className="text-[11px] font-normal text-[#7C93B0]">
                          / {Math.round(vessel.maxSic * 100)}% limit
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6C829E]">Fuel Burn / Rem.</div>
                      <div className="text-sm font-semibold text-[#E8F0FA]">
                        {routePlan.estFuelT} t
                      </div>
                      <div className="text-[11px] text-[#7C93B0]">
                        {routePlan.remainingFuelT} t remaining
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#1D2A3D] pt-2.5 font-mono text-[11px] text-[#8DA3BE] tabular-nums">
                    <span>Land crossings: {routePlan.invariants.landIntersections}</span>
                    <span>Berg violations: {routePlan.invariants.bergBufferViolations}</span>
                  </div>
                </>
              ) : (
                <p className="text-xs text-amber-300">
                  No navigable corridor under current vessel SIC limits ({Math.round(vessel.maxSic * 100)}%). Select a higher Polar Class vessel or adjust destination.
                </p>
              )}
            </section>

            {/* Active Calibrated SAR Clip Summary */}
            <section className="p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                  <Radar className="h-3.5 w-3.5 text-sky-400" />
                  <span>Active SAR Clip</span>
                </h2>
                {clipCacheStatus && (
                  <span className="font-mono text-[11px] text-[#8DA3BE]">
                    Cache {clipCacheStatus}
                  </span>
                )}
              </div>

              <div className="mb-2.5 flex items-center gap-1 rounded-md border border-[#1D2A3D] bg-[#070B12] p-1">
                {(
                  [
                    ['raw', 'Raw dB'],
                    ['lee3x3', 'Lee 3×3'],
                    ['median3x3', 'Median 3×3'],
                  ] as [SpeckleFilterMode, string][]
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeFilterMode(mode)}
                    className={`flex-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
                      filterMode === mode
                        ? 'bg-[#172840] text-sky-300'
                        : 'text-[#8DA3BE] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {sarClip && (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                    <div>
                      <div className="text-[#6C829E]">ENL</div>
                      <div className="font-semibold text-[#E8F0FA]">{sarClip.metrics.enl}</div>
                    </div>
                    <div>
                      <div className="text-[#6C829E]">Targets</div>
                      <div className="font-semibold text-amber-300">{sarClip.targets.length}</div>
                    </div>
                    <div>
                      <div className="text-[#6C829E]">Mean TCR</div>
                      <div className="font-semibold text-[#E8F0FA]">
                        +{sarClip.metrics.meanTargetContrastDb} dB
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenSarInspector}
                    className="w-full rounded-md border border-[#24344C] bg-[#0E1624] px-3 py-1.5 text-xs font-medium text-sky-300 transition-colors hover:border-sky-400/60 hover:bg-[#132033]"
                  >
                    Open Full SAR Workbench
                  </button>
                </div>
              )}
            </section>

            {/* Sentinel-1 Scene Catalog (Connected to GET /api/v1/satellite/scenes) */}
            <section className="p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                  Sentinel-1 Scenes
                </h2>
                <span className="font-mono text-[11px] text-[#7C93B0]">{scenesSource}</span>
              </div>

              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded border border-[#1D2A3D] bg-[#070B12] p-0.5 text-[11px]">
                  {(['ALL', 'HH+HV', 'HH'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPolFilter(p)}
                      className={`rounded px-2 py-1 font-mono transition-colors ${
                        polFilter === p
                          ? 'bg-[#172840] text-sky-300'
                          : 'text-[#7C93B0] hover:text-white'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[11px] tabular-nums text-[#7C93B0]">
                  {filteredScenes.length} scenes
                </span>
              </div>

              {scenesLoading ? (
                <div className="space-y-2 py-4">
                  <div className="h-14 animate-pulse rounded border border-[#1D2A3D] bg-[#101927]" />
                  <div className="h-14 animate-pulse rounded border border-[#1D2A3D] bg-[#101927]" />
                </div>
              ) : filteredScenes.length === 0 ? (
                <p className="py-4 text-xs text-[#7C93B0]">
                  No Sentinel-1 scenes match the selected polarization filter.
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredScenes.map((scene) => {
                    const active = scene.id === selectedSceneId;
                    return (
                      <div
                        key={scene.id}
                        className={`rounded-md border p-3 transition-colors ${
                          active
                            ? 'border-sky-500/70 bg-[#101E30]'
                            : 'border-[#1D2A3D] bg-[#070B12] hover:border-[#2C3F59]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-mono text-xs font-semibold text-[#E8F0FA]">
                              {scene.platform} · {scene.mode}
                            </div>
                            <div className="mt-0.5 truncate whitespace-nowrap font-mono text-[11px] text-[#8DA3BE] tabular-nums">
                              {scene.acquiredAt.slice(0, 10)} · {scene.polarization} ·{' '}
                              {scene.orbitDirection === 'DESCENDING' ? 'D' : 'A'}#{scene.relativeOrbit}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectScene(scene.id);
                              onLoadSceneClip(scene.id);
                            }}
                            disabled={clipLoading && active}
                            className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                              active
                                ? 'bg-sky-500 text-[#04101D]'
                                : 'border border-[#24344C] bg-[#0D1523] text-[#C8D8EC] hover:border-sky-400 hover:text-white'
                            }`}
                          >
                            {active ? 'Loaded' : 'Load Clip'}
                          </button>
                        </div>
                        <div className="mt-1.5 truncate font-mono text-[10px] text-[#6C829E]">
                          {scene.productName}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </aside>
      )}
    </div>
  );
}
