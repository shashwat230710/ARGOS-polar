import {
  isLandPoint,
  sampleSicField,
  USNIC_TABULAR_BERGS,
  type VesselProfile,
} from './polarData';

export type RouteMode = 'fastest' | 'balanced' | 'safest';

export const ROUTE_MODE_LAMBDA: Record<RouteMode, number> = {
  fastest: 0.15,
  balanced: 0.45,
  safest: 0.85,
};

export interface RouteWaypoint {
  lon: number;
  lat: number;
  sic: number;
  speedKmh: number;
  cumDistanceKm: number;
}

export interface RoutePlanResult {
  reachable: boolean;
  vesselId: string;
  routeMode: RouteMode;
  lambda: number;
  origin: { name: string; lon: number; lat: number };
  destination: { name: string; lon: number; lat: number };
  waypoints: RouteWaypoint[];
  totalDistanceKm: number;
  totalDistanceNm: number;
  estHours: number;
  estDays: number;
  estFuelT: number;
  remainingFuelT: number;
  maxEncounteredSic: number;
  meanEncounteredSic: number;
  invariants: {
    landIntersections: number;
    bergBufferViolations: number;
    maxSicExceeded: boolean;
    allPassed: boolean;
  };
}

export type ToyCellType = 'ocean' | 'land' | 'heavy_ice' | 'berg_buffer';

export interface ToyGridResult {
  reachable: boolean;
  path: [number, number][]; // [col, row]
  totalCost: number;
  totalDistanceKm: number;
  estHours: number;
  landIntersections: number;
  bergViolations: number;
  heavyIceViolations: number;
}

/**
 * Validates a VesselProfile against Week 1 Day 1 JSON schema rules.
 */
export function validateVesselProfile(v: VesselProfile): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!v.id || !v.name) errors.push('Vessel id and name are required');
  if (v.openWaterSpeedKmh <= 0 || v.openWaterSpeedKmh > 60) {
    errors.push('openWaterSpeedKmh must be between 0 and 60 km/h');
  }
  if (v.maxSic <= 0 || v.maxSic > 1) errors.push('maxSic must be in (0, 1]');
  if (v.heavyIceSic < 0 || v.heavyIceSic >= v.maxSic) {
    errors.push('heavyIceSic must be >= 0 and < maxSic');
  }
  if (v.draftM <= 0 || v.draftM > 25) errors.push('draftM must be between 0 and 25 m');
  if (v.fuelBurnTpd <= 0) errors.push('fuelBurnTpd must be positive');
  if (v.startFuelT > v.fuelCapacityT || v.startFuelT < 0) {
    errors.push('startFuelT must be between 0 and fuelCapacityT');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Edge-Cost Function v0 (Day 4 [D]):
 * Computes achievable vessel speed (km/h) given local Sea-Ice Concentration (0..1).
 * Returns 0 if SIC exceeds the vessel's hard limit.
 */
export function computeEdgeSpeedKmh(sic: number, vessel: VesselProfile): number {
  const clamped = Math.max(0, Math.min(1, sic));
  if (clamped > vessel.maxSic) return 0;
  if (clamped <= 0.15) return vessel.openWaterSpeedKmh;

  if (clamped <= vessel.heavyIceSic) {
    // Mild brash/marginal ice slowdown (up to ~25% reduction)
    const frac = (clamped - 0.15) / Math.max(0.05, vessel.heavyIceSic - 0.15);
    return Number((vessel.openWaterSpeedKmh * (1 - 0.24 * frac)).toFixed(2));
  }

  // Steep icebreaking resistance between heavyIceSic and maxSic (down to 22% of open water speed)
  const frac = (clamped - vessel.heavyIceSic) / Math.max(0.05, vessel.maxSic - vessel.heavyIceSic);
  const factor = 0.76 - 0.54 * Math.pow(frac, 1.35);
  return Number(Math.max(vessel.openWaterSpeedKmh * 0.22, vessel.openWaterSpeedKmh * factor).toFixed(2));
}

/**
 * Computes traversal cost of an edge of length distanceKm across local SIC.
 * Returns Infinity if impassable (land, iceberg buffer, or SIC > maxSic).
 */
export function computeEdgeCost(
  distanceKm: number,
  sic: number,
  vessel: VesselProfile,
  lambda: number,
  isLand: boolean,
  isBergBuffer: boolean
): number {
  if (isLand || isBergBuffer) return Number.POSITIVE_INFINITY;
  const speed = computeEdgeSpeedKmh(sic, vessel);
  if (speed <= 0) return Number.POSITIVE_INFINITY;

  const hours = distanceKm / speed;
  // Ice-risk exposure penalty scaled by route-mode weight lambda
  const sicRatio = sic / Math.max(0.1, vessel.maxSic);
  const iceRiskPenalty = lambda * Math.pow(sicRatio, 2.2) * hours * 3.8;
  return hours + iceRiskPenalty;
}

/**
 * Haversine distance in kilometers between two lon/lat points.
 */
export function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isInsideBergBuffer(
  lon: number,
  lat: number,
  clearanceKm: number,
  bergs: { lon: number; lat: number; lengthKm: number }[]
): boolean {
  for (const b of bergs) {
    const safeDist = clearanceKm + b.lengthKm * 0.5;
    if (haversineKm(lon, lat, b.lon, b.lat) < safeDist) {
      return true;
    }
  }
  return false;
}

/**
 * Plans an A* safe route across the East Antarctic polar grid avoiding land masks,
 * heavy ice exceeding vessel.maxSic, and USNIC tabular iceberg safety buffers.
 */
export function planCorridorRoute(
  origin: { name: string; lon: number; lat: number },
  destination: { name: string; lon: number; lat: number },
  vessel: VesselProfile,
  routeMode: RouteMode = 'balanced',
  dayOffset = 0,
  region: 'Antarctic' | 'Arctic' = 'Antarctic'
): RoutePlanResult {
  const lambda = ROUTE_MODE_LAMBDA[routeMode];
  const bergs = region === 'Antarctic' ? USNIC_TABULAR_BERGS : [];

  // Build adaptive bounding grid around origin & destination (36 cols x 24 rows)
  const cols = 40;
  const rows = 26;
  const minLon = Math.min(origin.lon, destination.lon) - 6.0;
  const maxLon = Math.max(origin.lon, destination.lon) + 6.0;
  const minLat =
    region === 'Antarctic'
      ? Math.min(origin.lat, destination.lat, -70.8) - 1.0
      : Math.min(origin.lat, destination.lat) - 1.5;
  const maxLat =
    region === 'Antarctic'
      ? Math.max(origin.lat, destination.lat, -61.5) + 2.5
      : Math.max(origin.lat, destination.lat) + 1.5;

  const cellLon = (c: number) => minLon + (c / (cols - 1)) * (maxLon - minLon);
  const cellLat = (r: number) => maxLat - (r / (rows - 1)) * (maxLat - minLat);

  const nearestCell = (lon: number, lat: number): [number, number] => {
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - minLon) / (maxLon - minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((maxLat - lat) / (maxLat - minLat)) * (rows - 1))));
    return [c, r];
  };

  // Precompute grid attributes
  const landGrid = new Uint8Array(cols * rows);
  const bergGrid = new Uint8Array(cols * rows);
  const sicGrid = new Float32Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    const lat = cellLat(r);
    for (let c = 0; c < cols; c++) {
      const lon = cellLon(c);
      const idx = r * cols + c;
      const land = isLandPoint(lon, lat, region);
      landGrid[idx] = land ? 1 : 0;
      bergGrid[idx] = !land && isInsideBergBuffer(lon, lat, vessel.minBergClearanceKm, bergs) ? 1 : 0;
      sicGrid[idx] = land ? 1.0 : sampleSicField(lon, lat, dayOffset, region);
    }
  }

  // Snap coastal station endpoints to nearest navigable adjacent ocean cell (stations sit on shore)
  const snapToNavigable = (c0: number, r0: number): [number, number] => {
    if (
      landGrid[r0 * cols + c0] === 0 &&
      bergGrid[r0 * cols + c0] === 0 &&
      sicGrid[r0 * cols + c0] <= vessel.maxSic
    ) {
      return [c0, r0];
    }
    let best: [number, number] = [c0, r0];
    let bestDist = Number.POSITIVE_INFINITY;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (landGrid[idx] === 0 && bergGrid[idx] === 0 && sicGrid[idx] <= vessel.maxSic) {
          const d = Math.hypot(c - c0, r - r0);
          if (d < bestDist) {
            bestDist = d;
            best = [c, r];
          }
        }
      }
    }
    return best;
  };

  const [sc0, sr0] = nearestCell(origin.lon, origin.lat);
  const [gc0, gr0] = nearestCell(destination.lon, destination.lat);
  const [sc, sr] = snapToNavigable(sc0, sr0);
  const [gc, gr] = snapToNavigable(gc0, gr0);

  const startIdx = sr * cols + sc;
  const goalIdx = gr * cols + gc;

  // A* Search (8-connected)
  const gScore = new Float64Array(cols * rows).fill(Number.POSITIVE_INFINITY);
  const fScore = new Float64Array(cols * rows).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(cols * rows).fill(-1);
  const closed = new Uint8Array(cols * rows);
  const openSet: number[] = [startIdx];

  gScore[startIdx] = 0;
  fScore[startIdx] = haversineKm(cellLon(sc), cellLat(sr), cellLon(gc), cellLat(gr)) / vessel.openWaterSpeedKmh;

  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  let found = false;
  while (openSet.length > 0) {
    let bestPos = 0;
    for (let i = 1; i < openSet.length; i++) {
      if (fScore[openSet[i]] < fScore[openSet[bestPos]]) bestPos = i;
    }
    const current = openSet.splice(bestPos, 1)[0];
    if (current === goalIdx) {
      found = true;
      break;
    }
    if (closed[current]) continue;
    closed[current] = 1;

    const cr = Math.floor(current / cols);
    const cc = current % cols;
    const cLon = cellLon(cc);
    const cLat = cellLat(cr);

    for (const [dc, dr] of dirs) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nIdx = nr * cols + nc;
      if (closed[nIdx]) continue;

      const isLand = landGrid[nIdx] === 1;
      const isBerg = bergGrid[nIdx] === 1;
      const nLon = cellLon(nc);
      const nLat = cellLat(nr);
      const stepDist = haversineKm(cLon, cLat, nLon, nLat);
      const midSic = (sicGrid[current] + sicGrid[nIdx]) * 0.5;

      const stepCost = computeEdgeCost(stepDist, midSic, vessel, lambda, isLand, isBerg);
      if (!Number.isFinite(stepCost)) continue;

      const tentativeG = gScore[current] + stepCost;
      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentativeG;
        const h = haversineKm(nLon, nLat, cellLon(gc), cellLat(gr)) / vessel.openWaterSpeedKmh;
        fScore[nIdx] = tentativeG + h;
        if (!openSet.includes(nIdx)) openSet.push(nIdx);
      }
    }
  }

  if (!found) {
    return {
      reachable: false,
      vesselId: vessel.id,
      routeMode,
      lambda,
      origin,
      destination,
      waypoints: [],
      totalDistanceKm: 0,
      totalDistanceNm: 0,
      estHours: 0,
      estDays: 0,
      estFuelT: 0,
      remainingFuelT: vessel.startFuelT,
      maxEncounteredSic: 0,
      meanEncounteredSic: 0,
      invariants: {
        landIntersections: 0,
        bergBufferViolations: 0,
        maxSicExceeded: true,
        allPassed: false,
      },
    };
  }

  // Reconstruct cell path
  const rawIndices: number[] = [];
  let curr = goalIdx;
  while (curr !== -1) {
    rawIndices.push(curr);
    curr = cameFrom[curr];
  }
  rawIndices.reverse();

  // Compute exact metrics and verify safety invariants on every waypoint
  const waypoints: RouteWaypoint[] = [];
  let cumDist = 0;
  let totalHours = 0;
  let maxSic = 0;
  let sicSum = 0;
  let landIntersections = 0;
  let bergBufferViolations = 0;
  let maxSicExceeded = false;

  for (let i = 0; i < rawIndices.length; i++) {
    const idx = rawIndices[i];
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const lon = Number(cellLon(c).toFixed(3));
    const lat = Number(cellLat(r).toFixed(3));
    const sic = Number(sicGrid[idx].toFixed(3));
    const speedKmh = computeEdgeSpeedKmh(sic, vessel);

    if (landGrid[idx] === 1) landIntersections++;
    if (bergGrid[idx] === 1) bergBufferViolations++;
    if (sic > vessel.maxSic + 1e-6) maxSicExceeded = true;

    if (i > 0) {
      const prev = waypoints[i - 1];
      const segDist = haversineKm(prev.lon, prev.lat, lon, lat);
      cumDist += segDist;
      const segSpeed = Math.max(1, (prev.speedKmh + speedKmh) * 0.5);
      totalHours += segDist / segSpeed;
    }

    maxSic = Math.max(maxSic, sic);
    sicSum += sic;

    waypoints.push({
      lon,
      lat,
      sic,
      speedKmh,
      cumDistanceKm: Number(cumDist.toFixed(1)),
    });
  }

  const totalDistanceKm = Number(cumDist.toFixed(1));
  const totalDistanceNm = Number((cumDist / 1.852).toFixed(1));
  const estHours = Number(totalHours.toFixed(1));
  const estDays = Number((totalHours / 24).toFixed(2));
  const estFuelT = Number((estDays * vessel.fuelBurnTpd).toFixed(1));
  const remainingFuelT = Number(Math.max(0, vessel.startFuelT - estFuelT).toFixed(1));

  return {
    reachable: true,
    vesselId: vessel.id,
    routeMode,
    lambda,
    origin,
    destination,
    waypoints,
    totalDistanceKm,
    totalDistanceNm,
    estHours,
    estDays,
    estFuelT,
    remainingFuelT,
    maxEncounteredSic: Number(maxSic.toFixed(3)),
    meanEncounteredSic: Number((sicSum / Math.max(1, waypoints.length)).toFixed(3)),
    invariants: {
      landIntersections,
      bergBufferViolations,
      maxSicExceeded,
      allPassed: landIntersections === 0 && bergBufferViolations === 0 && !maxSicExceeded,
    },
  };
}

/**
 * Day 5 [D]: Toy 25 km Grid Route Solver with Land Blocks, Heavy Ice & Iceberg Buffers.
 * Used in unit tests and the interactive Routing Lab sandbox.
 */
export function solveToyGridRoute(
  grid: ToyCellType[][],
  start: [number, number],
  goal: [number, number],
  vessel: VesselProfile,
  routeMode: RouteMode = 'balanced',
  cellKm = 25
): ToyGridResult {
  const rows = grid.length;
  const cols = grid[0].length;
  const lambda = ROUTE_MODE_LAMBDA[routeMode];
  const cellSic = (t: ToyCellType) => (t === 'heavy_ice' ? 0.62 : 0.14);

  const key = (c: number, r: number) => r * cols + c;
  const startKey = key(start[0], start[1]);
  const goalKey = key(goal[0], goal[1]);

  const gScore = new Float64Array(rows * cols).fill(Number.POSITIVE_INFINITY);
  const fScore = new Float64Array(rows * cols).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(rows * cols).fill(-1);
  const closed = new Uint8Array(rows * cols);
  const openSet: number[] = [startKey];

  gScore[startKey] = 0;
  fScore[startKey] = (Math.hypot(goal[0] - start[0], goal[1] - start[1]) * cellKm) / vessel.openWaterSpeedKmh;

  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  let found = false;
  while (openSet.length > 0) {
    let bestPos = 0;
    for (let i = 1; i < openSet.length; i++) {
      if (fScore[openSet[i]] < fScore[openSet[bestPos]]) bestPos = i;
    }
    const curr = openSet.splice(bestPos, 1)[0];
    if (curr === goalKey) {
      found = true;
      break;
    }
    if (closed[curr]) continue;
    closed[curr] = 1;

    const cr = Math.floor(curr / cols);
    const cc = curr % cols;

    for (const [dc, dr] of dirs) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nKey = key(nc, nr);
      if (closed[nKey]) continue;

      const cell = grid[nr][nc];
      const isLand = cell === 'land';
      const isBerg = cell === 'berg_buffer';
      const distKm = (dc !== 0 && dr !== 0 ? Math.SQRT2 : 1) * cellKm;
      const stepCost = computeEdgeCost(distKm, cellSic(cell), vessel, lambda, isLand, isBerg);
      if (!Number.isFinite(stepCost)) continue;

      const tentG = gScore[curr] + stepCost;
      if (tentG < gScore[nKey]) {
        cameFrom[nKey] = curr;
        gScore[nKey] = tentG;
        const h = (Math.hypot(goal[0] - nc, goal[1] - nr) * cellKm) / vessel.openWaterSpeedKmh;
        fScore[nKey] = tentG + h;
        if (!openSet.includes(nKey)) openSet.push(nKey);
      }
    }
  }

  if (!found) {
    return {
      reachable: false,
      path: [],
      totalCost: Number.POSITIVE_INFINITY,
      totalDistanceKm: 0,
      estHours: 0,
      landIntersections: 0,
      bergViolations: 0,
      heavyIceViolations: 0,
    };
  }

  const path: [number, number][] = [];
  let curr = goalKey;
  while (curr !== -1) {
    path.push([curr % cols, Math.floor(curr / cols)]);
    curr = cameFrom[curr];
  }
  path.reverse();

  let dist = 0;
  let hours = 0;
  let landIntersections = 0;
  let bergViolations = 0;
  let heavyIceViolations = 0;

  for (let i = 0; i < path.length; i++) {
    const [c, r] = path[i];
    const cell = grid[r][c];
    if (cell === 'land') landIntersections++;
    if (cell === 'berg_buffer') bergViolations++;
    const sic = cellSic(cell);
    const spd = computeEdgeSpeedKmh(sic, vessel);
    if (sic > vessel.maxSic) heavyIceViolations++;
    if (i > 0) {
      const [pc, pr] = path[i - 1];
      const step = Math.hypot(c - pc, r - pr) * cellKm;
      dist += step;
      hours += step / Math.max(1, spd);
    }
  }

  return {
    reachable: true,
    path,
    totalCost: Number(gScore[goalKey].toFixed(2)),
    totalDistanceKm: Number(dist.toFixed(1)),
    estHours: Number(hours.toFixed(1)),
    landIntersections,
    bergViolations,
    heavyIceViolations,
  };
}
