import { useMemo, useState } from 'react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import { VESSEL_PROFILES, type VesselProfile } from '../lib/polarData';
import {
  computeEdgeSpeedKmh,
  solveToyGridRoute,
  validateVesselProfile,
  type RouteMode,
  type ToyCellType,
} from '../lib/routingEngine';

const GRID_ROWS = 12;
const GRID_COLS = 18;
const START_CELL: [number, number] = [1, 6];
const GOAL_CELL: [number, number] = [16, 5];

function buildDefaultToyGrid(): ToyCellType[][] {
  const g: ToyCellType[][] = Array.from({ length: GRID_ROWS }, () =>
    Array.from({ length: GRID_COLS }, () => 'ocean' as ToyCellType)
  );
  // Coastal land peninsula blocking direct center corridor
  for (let r = 0; r <= 6; r++) {
    g[r][7] = 'land';
    if (r >= 2 && r <= 5) g[r][8] = 'land';
  }
  // Heavy sea-ice ridge (>60% SIC) south of peninsula
  for (let r = 7; r <= 9; r++) {
    g[r][7] = 'heavy_ice';
    g[r][8] = 'heavy_ice';
  }
  // Drifting tabular iceberg exclusion buffer in eastern approach
  g[4][12] = 'berg_buffer';
  g[5][12] = 'berg_buffer';
  g[5][13] = 'berg_buffer';
  g[6][12] = 'berg_buffer';
  return g;
}

export function RoutingLabView() {
  const [vesselId, setVesselId] = useState(VESSEL_PROFILES[0].id);
  const [routeMode, setRouteMode] = useState<RouteMode>('balanced');
  const [paintTool, setPaintTool] = useState<ToyCellType>('land');
  const [grid, setGrid] = useState<ToyCellType[][]>(() => buildDefaultToyGrid());

  const vessel: VesselProfile = useMemo(
    () => VESSEL_PROFILES.find((v) => v.id === vesselId) ?? VESSEL_PROFILES[0],
    [vesselId]
  );

  const schemaCheck = useMemo(() => validateVesselProfile(vessel), [vessel]);

  const toyResult = useMemo(
    () => solveToyGridRoute(grid, START_CELL, GOAL_CELL, vessel, routeMode, 25),
    [grid, vessel, routeMode]
  );

  const pathSet = useMemo(() => {
    const s = new Set<string>();
    for (const [c, r] of toyResult.path) s.add(`${c},${r}`);
    return s;
  }, [toyResult.path]);

  // Generate 21 speed-vs-SIC curve points (0%..100%)
  const speedCurve = useMemo(() => {
    const pts: { sicPct: number; speed: number }[] = [];
    for (let s = 0; s <= 100; s += 5) {
      pts.push({ sicPct: s, speed: computeEdgeSpeedKmh(s / 100, vessel) });
    }
    return pts;
  }, [vessel]);

  const handleCellClick = (c: number, r: number) => {
    if ((c === START_CELL[0] && r === START_CELL[1]) || (c === GOAL_CELL[0] && r === GOAL_CELL[1])) {
      return;
    }
    setGrid((prev) =>
      prev.map((row, rIdx) =>
        rIdx === r
          ? row.map((cell, cIdx) => (cIdx === c ? (cell === paintTool ? 'ocean' : paintTool) : cell))
          : row
      )
    );
  };

  // Speed curve SVG geometry
  const cw = 480;
  const ch = 200;
  const pL = 44;
  const pR = 16;
  const pT = 16;
  const pB = 30;
  const iw = cw - pL - pR;
  const ih = ch - pT - pB;
  const maxSpd = 32;
  const sx = (pct: number) => pL + (pct / 100) * iw;
  const sy = (spd: number) => pT + ih - (spd / maxSpd) * ih;
  const curvePath = speedCurve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${sx(pt.sicPct).toFixed(1)} ${sy(pt.speed).toFixed(1)}`)
    .join(' ');

  return (
    <div className="mx-auto max-w-[1440px] p-4 lg:p-6">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-[#1D2A3D] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E8F0FA]">
            Routing Cost-Grid & Edge-Cost Function v0 Lab
          </h1>
          <p className="mt-1 font-mono text-xs text-[#8DA3BE]">
            25 km & 6.25 km polar cost-grid spec · Vessel profile JSON schema · Interactive land-block & iceberg-buffer solver
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="lab-vessel" className="sr-only">
            Select Vessel Class
          </label>
          <select
            id="lab-vessel"
            value={vesselId}
            onChange={(e) => setVesselId(e.target.value)}
            className="rounded-md border border-[#24344C] bg-[#0B111C] px-3 py-2 text-xs text-[#E8F0FA]"
          >
            {VESSEL_PROFILES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.iceClass})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 rounded-md border border-[#1D2A3D] bg-[#0B111C] p-1">
            {(['fastest', 'balanced', 'safest'] as RouteMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setRouteMode(m)}
                className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                  routeMode === m ? 'bg-sky-500 text-[#04101D]' : 'text-[#8DA3BE] hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top Row: Interactive Toy Grid Sandbox (Day 5 [D]) + Edge-Cost Curve (Day 4 [D]) */}
      <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Interactive 25 km Toy Grid Solver (7 cols) */}
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#E8F0FA]">
                25 km Polar Cost-Grid Sandbox (Click Cells to Toggle Obstacles)
              </h2>
              <p className="mt-0.5 text-xs text-[#8DA3BE]">
                Origin (S) → Destination (D) solved live via A* with hard land and iceberg buffer barriers
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGrid(buildDefaultToyGrid())}
              className="inline-flex items-center gap-1.5 rounded border border-[#24344C] bg-[#070B12] px-2.5 py-1 text-xs text-[#C8D8EC] hover:border-sky-400 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset Grid</span>
            </button>
          </div>

          {/* Paint Brush Selector */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 text-[#7C93B0]">Paint cell:</span>
            {(
              [
                ['land', 'Land Block'],
                ['berg_buffer', 'Iceberg Buffer'],
                ['heavy_ice', 'Heavy Ice (62% SIC)'],
                ['ocean', 'Open Ocean'],
              ] as [ToyCellType, string][]
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                onClick={() => setPaintTool(t)}
                className={`rounded border px-2.5 py-1 font-medium transition-colors ${
                  paintTool === t
                    ? 'border-sky-400 bg-[#15273E] text-sky-200'
                    : 'border-[#1D2A3D] bg-[#070B12] text-[#8DA3BE] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Grid Matrix */}
          <div
            data-testid="toy-routing-grid"
            className="grid gap-1 rounded border border-[#1D2A3D] bg-[#070B12] p-2"
            style={{ gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))` }}
          >
            {grid.map((row, r) =>
              row.map((cell, c) => {
                const isStart = c === START_CELL[0] && r === START_CELL[1];
                const isGoal = c === GOAL_CELL[0] && r === GOAL_CELL[1];
                const onPath = pathSet.has(`${c},${r}`);

                let bg = 'bg-[#0C1D30] hover:bg-[#132B45]';
                if (cell === 'land') bg = 'bg-[#2C3A4C] hover:bg-[#3A4B61]';
                else if (cell === 'berg_buffer') bg = 'bg-rose-950/90 border border-rose-500/60';
                else if (cell === 'heavy_ice') bg = 'bg-sky-900/55 border border-sky-400/35';

                if (isStart) bg = 'bg-emerald-500 text-[#04101D] font-bold';
                else if (isGoal) bg = 'bg-amber-400 text-[#04101D] font-bold';
                else if (onPath) bg = 'bg-sky-400/85 text-[#04101D] font-semibold';

                return (
                  <button
                    key={`${c}-${r}`}
                    type="button"
                    onClick={() => handleCellClick(c, r)}
                    aria-label={`Grid cell ${c},${r}: ${cell}${onPath ? ' on route' : ''}`}
                    className={`flex aspect-square items-center justify-center rounded-[2px] font-mono text-[10px] transition-colors ${bg}`}
                  >
                    {isStart ? 'S' : isGoal ? 'D' : cell === 'berg_buffer' ? 'B' : cell === 'land' ? 'L' : onPath ? '•' : ''}
                  </button>
                );
              })
            )}
          </div>

          {/* Live Invariant Verification Strip */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#1D2A3D] pt-3 font-mono text-xs tabular-nums">
            {toyResult.reachable ? (
              <>
                <div className="flex flex-wrap items-center gap-4 text-[#C8D8EC]">
                  <span>Distance: {toyResult.totalDistanceKm} km</span>
                  <span>Transit: {toyResult.estHours} hrs</span>
                  <span>Waypoints: {toyResult.path.length}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 text-emerald-400">
                  <ShieldCheck className="h-4 w-4" />
                  <span>
                    Land: {toyResult.landIntersections} · Bergs: {toyResult.bergViolations} · Over-SIC:{' '}
                    {toyResult.heavyIceViolations}
                  </span>
                </div>
              </>
            ) : (
              <div className="text-amber-300">
                No safe path exists: obstacles seal all ocean corridors for {vessel.iceClass} (max SIC{' '}
                {Math.round(vessel.maxSic * 100)}%).
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Speed vs SIC Degradation Curve + Vessel JSON Schema (5 cols) */}
        <div className="space-y-4 lg:col-span-5">
          {/* Speed vs SIC SVG Chart */}
          <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#E8F0FA]">
                Edge-Cost v0: Transit Speed vs Sea-Ice Concentration
              </h2>
              <span className="font-mono text-xs text-rose-400">
                Wall @ {Math.round(vessel.maxSic * 100)}% SIC
              </span>
            </div>

            <svg viewBox={`0 0 ${cw} ${ch}`} className="w-full" role="img" aria-label="Vessel speed vs SIC chart">
              {[0, 8, 16, 24, 32].map((spd) => (
                <g key={spd}>
                  <line x1={pL} y1={sy(spd)} x2={cw - pR} y2={sy(spd)} stroke="#1D2A3D" strokeWidth="1" />
                  <text
                    x={pL - 8}
                    y={sy(spd) + 3}
                    textAnchor="end"
                    fill="#7C93B0"
                    fontSize="10"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {spd}
                  </text>
                </g>
              ))}

              {[0, 20, 40, 60, 80, 100].map((pct) => (
                <text
                  key={pct}
                  x={sx(pct)}
                  y={ch - 8}
                  textAnchor="middle"
                  fill="#7C93B0"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {pct}%
                </text>
              ))}

              {/* Hard Limit Impassable Zone */}
              <rect
                x={sx(vessel.maxSic * 100)}
                y={pT}
                width={cw - pR - sx(vessel.maxSic * 100)}
                height={ih}
                fill="rgba(244, 63, 94, 0.12)"
              />
              <line
                x1={sx(vessel.maxSic * 100)}
                y1={pT}
                x2={sx(vessel.maxSic * 100)}
                y2={pT + ih}
                stroke="#F43F5E"
                strokeWidth="1.4"
                strokeDasharray="4 3"
              />

              <path d={curvePath} fill="none" stroke="#38BDF8" strokeWidth="2.4" />
            </svg>
          </div>

          {/* Vessel Profile JSON Schema Inspector (Day 1 [D]) */}
          <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#E8F0FA]">
                Vessel Profile JSON Schema (Day 1 Spec)
              </h2>
              <span className="font-mono text-xs text-emerald-400">
                {schemaCheck.valid ? 'Schema Valid' : 'Invalid'}
              </span>
            </div>
            <pre className="max-h-56 overflow-auto rounded border border-[#1D2A3D] bg-[#070B12] p-3 font-mono text-[11px] leading-relaxed text-[#9CB0C9]">
              {JSON.stringify(vessel, null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
