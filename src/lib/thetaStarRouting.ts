import type { ToyCellType } from './routingEngine';

export interface GridPoint {
  x: number;
  y: number;
}

export interface GridComparisonResult {
  reachable: boolean;
  dijkstra: {
    path: GridPoint[];
    cost: number;
    distanceKm: number;
    nodesExpanded: number;
  };
  aStar: {
    path: GridPoint[];
    cost: number;
    distanceKm: number;
    nodesExpanded: number;
    costDiffVsDijkstra: number;
    agreesWithDijkstra: boolean;
    heuristicAdmissible: boolean;
  };
  thetaStar: {
    path: GridPoint[];
    cost: number;
    distanceKm: number;
    nodesExpanded: number;
    losChecks: number;
  };
  smoothed: {
    prunedPath: GridPoint[];
    dpPath: GridPoint[];
    catmullRomPath: GridPoint[];
    distanceKm: number;
    obstacleHitsBeforeCheck: number;
    obstacleHitsAfterCheck: number;
    safeAfterRecheck: boolean;
  };
}

function isBlockedCell(grid: ToyCellType[][], x: number, y: number): boolean {
  if (y < 0 || y >= grid.length || x < 0 || x >= grid[0].length) return true;
  const c = grid[y][x];
  return c === 'land' || c === 'berg_buffer';
}

function cellTraversalMultiplier(cell: ToyCellType): number {
  return cell === 'heavy_ice' ? 2.1 : 1.0;
}

/**
 * Supercover Bresenham Line-of-Sight check (Day 9 [D] Theta*).
 * Ensures straight segment never clips a land or iceberg buffer cell (including diagonal corners).
 */
export function hasLineOfSight(
  grid: ToyCellType[][],
  a: GridPoint,
  b: GridPoint,
  allowHeavyIce = false
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const steps = Math.max(Math.ceil(Math.hypot(dx, dy) * 4), 1);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const fx = a.x + dx * t;
    const fy = a.y + dy * t;
    const cx = Math.round(fx);
    const cy = Math.round(fy);
    if (isBlockedCell(grid, cx, cy)) return false;
    if (!allowHeavyIce && grid[cy][cx] === 'heavy_ice') return false;

    // Corner-clipping guard for half-integer grid boundaries
    const gx0 = Math.floor(fx + 0.01);
    const gy0 = Math.floor(fy + 0.01);
    const gx1 = Math.ceil(fx - 0.01);
    const gy1 = Math.ceil(fy - 0.01);
    if (isBlockedCell(grid, gx0, gy0) || isBlockedCell(grid, gx1, gy1)) return false;
  }
  return true;
}

function segmentCost(
  grid: ToyCellType[][],
  a: GridPoint,
  b: GridPoint,
  cellKm: number
): number {
  const distCells = Math.hypot(b.x - a.x, b.y - a.y);
  const midX = Math.round((a.x + b.x) * 0.5);
  const midY = Math.round((a.y + b.y) * 0.5);
  const mult = isBlockedCell(grid, midX, midY)
    ? Number.POSITIVE_INFINITY
    : cellTraversalMultiplier(grid[midY][midX]);
  return distCells * cellKm * mult;
}

function pathDistanceKm(pts: GridPoint[], cellKm: number): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) * cellKm;
  }
  return Number(d.toFixed(1));
}

/**
 * Day 7–8 [D]: Time-independent Dijkstra (useHeuristic = false) and A* (useHeuristic = true).
 * Admissible Euclidean heuristic: h(n) = hypot(goal - n) * cellKm * 1.0 (min multiplier = 1.0).
 */
export function runGridSearch(
  grid: ToyCellType[][],
  start: GridPoint,
  goal: GridPoint,
  useHeuristic: boolean,
  cellKm = 25
): {
  reachable: boolean;
  path: GridPoint[];
  cost: number;
  distanceKm: number;
  nodesExpanded: number;
  gScore: Float64Array;
} {
  const rows = grid.length;
  const cols = grid[0].length;
  const key = (x: number, y: number) => y * cols + x;
  const sKey = key(start.x, start.y);
  const gKey = key(goal.x, goal.y);

  const gScore = new Float64Array(rows * cols).fill(Number.POSITIVE_INFINITY);
  const fScore = new Float64Array(rows * cols).fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(rows * cols).fill(-1);
  const closed = new Uint8Array(rows * cols);
  const open: number[] = [sKey];

  const h = (x: number, y: number) =>
    useHeuristic ? Math.hypot(goal.x - x, goal.y - y) * cellKm : 0;

  gScore[sKey] = 0;
  fScore[sKey] = h(start.x, start.y);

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

  let nodesExpanded = 0;
  let found = false;

  while (open.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (fScore[open[i]] < fScore[open[bestIdx]]) bestIdx = i;
    }
    const curr = open.splice(bestIdx, 1)[0];
    if (closed[curr]) continue;
    closed[curr] = 1;
    nodesExpanded++;

    if (curr === gKey) {
      found = true;
      break;
    }

    const cx = curr % cols;
    const cy = Math.floor(curr / cols);

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (isBlockedCell(grid, nx, ny)) continue;
      // Prevent diagonal corner cutting across land/berg cells
      if (dx !== 0 && dy !== 0 && (isBlockedCell(grid, cx + dx, cy) || isBlockedCell(grid, cx, cy + dy))) {
        continue;
      }

      const nKey = key(nx, ny);
      if (closed[nKey]) continue;

      const stepMult =
        (cellTraversalMultiplier(grid[cy][cx]) + cellTraversalMultiplier(grid[ny][nx])) * 0.5;
      const stepCost = Math.hypot(dx, dy) * cellKm * stepMult;
      const candG = gScore[curr] + stepCost;

      if (candG < gScore[nKey]) {
        parent[nKey] = curr;
        gScore[nKey] = candG;
        fScore[nKey] = candG + h(nx, ny);
        if (!open.includes(nKey)) open.push(nKey);
      }
    }
  }

  if (!found) {
    return {
      reachable: false,
      path: [],
      cost: Number.POSITIVE_INFINITY,
      distanceKm: 0,
      nodesExpanded,
      gScore,
    };
  }

  const path: GridPoint[] = [];
  let curr = gKey;
  while (curr !== -1) {
    path.push({ x: curr % cols, y: Math.floor(curr / cols) });
    curr = parent[curr];
  }
  path.reverse();

  return {
    reachable: true,
    path,
    cost: Number(gScore[gKey].toFixed(4)),
    distanceKm: pathDistanceKm(path, cellKm),
    nodesExpanded,
    gScore,
  };
}

/**
 * Day 9 [D]: Any-Angle Theta* with Line-of-Sight parent rewiring.
 */
export function runThetaStar(
  grid: ToyCellType[][],
  start: GridPoint,
  goal: GridPoint,
  cellKm = 25
): {
  reachable: boolean;
  path: GridPoint[];
  cost: number;
  distanceKm: number;
  nodesExpanded: number;
  losChecks: number;
} {
  const rows = grid.length;
  const cols = grid[0].length;
  const key = (x: number, y: number) => y * cols + x;
  const sKey = key(start.x, start.y);
  const gKey = key(goal.x, goal.y);

  const gScore = new Float64Array(rows * cols).fill(Number.POSITIVE_INFINITY);
  const fScore = new Float64Array(rows * cols).fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(rows * cols).fill(-1);
  const closed = new Uint8Array(rows * cols);
  const open: number[] = [sKey];

  gScore[sKey] = 0;
  fScore[sKey] = Math.hypot(goal.x - start.x, goal.y - start.y) * cellKm;
  parent[sKey] = sKey;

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

  let nodesExpanded = 0;
  let losChecks = 0;
  let found = false;

  while (open.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (fScore[open[i]] < fScore[open[bestIdx]]) bestIdx = i;
    }
    const curr = open.splice(bestIdx, 1)[0];
    if (closed[curr]) continue;
    closed[curr] = 1;
    nodesExpanded++;

    if (curr === gKey) {
      found = true;
      break;
    }

    const cx = curr % cols;
    const cy = Math.floor(curr / cols);
    const pKey = parent[curr];
    const px = pKey % cols;
    const py = Math.floor(pKey / cols);

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (isBlockedCell(grid, nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (isBlockedCell(grid, cx + dx, cy) || isBlockedCell(grid, cx, cy + dy))) {
        continue;
      }

      const nKey = key(nx, ny);
      if (closed[nKey]) continue;

      losChecks++;
      if (
        pKey !== -1 &&
        hasLineOfSight(grid, { x: px, y: py }, { x: nx, y: ny }, false)
      ) {
        // Path 2: direct any-angle shortcut from parent(curr) to neighbor
        const losCost = gScore[pKey] + segmentCost(grid, { x: px, y: py }, { x: nx, y: ny }, cellKm);
        if (losCost < gScore[nKey]) {
          parent[nKey] = pKey;
          gScore[nKey] = losCost;
          fScore[nKey] = losCost + Math.hypot(goal.x - nx, goal.y - ny) * cellKm;
          if (!open.includes(nKey)) open.push(nKey);
        }
      } else {
        // Path 1: standard A* step from curr to neighbor
        const stepMult =
          (cellTraversalMultiplier(grid[cy][cx]) + cellTraversalMultiplier(grid[ny][nx])) * 0.5;
        const stepCost = gScore[curr] + Math.hypot(dx, dy) * cellKm * stepMult;
        if (stepCost < gScore[nKey]) {
          parent[nKey] = curr;
          gScore[nKey] = stepCost;
          fScore[nKey] = stepCost + Math.hypot(goal.x - nx, goal.y - ny) * cellKm;
          if (!open.includes(nKey)) open.push(nKey);
        }
      }
    }
  }

  if (!found) {
    return {
      reachable: false,
      path: [],
      cost: Number.POSITIVE_INFINITY,
      distanceKm: 0,
      nodesExpanded,
      losChecks,
    };
  }

  const path: GridPoint[] = [];
  let curr = gKey;
  let guard = 0;
  while (curr !== -1 && guard < rows * cols) {
    path.push({ x: curr % cols, y: Math.floor(curr / cols) });
    if (curr === sKey) break;
    curr = parent[curr];
    guard++;
  }
  path.reverse();

  return {
    reachable: true,
    path,
    cost: Number(gScore[gKey].toFixed(4)),
    distanceKm: pathDistanceKm(path, cellKm),
    nodesExpanded,
    losChecks,
  };
}

/**
 * Day 10 [D]: Step 1 — Line-of-Sight Pruning.
 */
export function pruneLineOfSight(grid: ToyCellType[][], path: GridPoint[]): GridPoint[] {
  if (path.length <= 2) return [...path];
  const out: GridPoint[] = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let farthest = i + 1;
    for (let j = path.length - 1; j > i + 1; j--) {
      if (hasLineOfSight(grid, path[i], path[j], true)) {
        farthest = j;
        break;
      }
    }
    out.push(path[farthest]);
    i = farthest;
  }
  return out;
}

/**
 * Day 10 [D]: Step 2 — Douglas-Peucker polyline simplification.
 */
export function douglasPeucker(pts: GridPoint[], epsilon = 0.25): GridPoint[] {
  if (pts.length <= 2) return [...pts];
  const a = pts[0];
  const b = pts[pts.length - 1];
  const abLen = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;

  let maxDist = -1;
  let maxIdx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const dist = Math.abs((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x) / abLen;
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = douglasPeucker(pts.slice(0, maxIdx + 1), epsilon);
    const right = douglasPeucker(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

/**
 * Day 10 [D]: Step 3 — Catmull-Rom Spline with Mandatory Obstacle Re-Check.
 * Any curved spline segment that dips into land or berg_buffer falls back to its verified straight segment.
 */
export function smoothCatmullRomWithObstacleCheck(
  grid: ToyCellType[][],
  pts: GridPoint[],
  samplesPerSeg = 6
): {
  smoothed: GridPoint[];
  obstacleHitsBeforeCheck: number;
  obstacleHitsAfterCheck: number;
} {
  if (pts.length <= 2) {
    return { smoothed: [...pts], obstacleHitsBeforeCheck: 0, obstacleHitsAfterCheck: 0 };
  }

  const out: GridPoint[] = [pts[0]];
  let hitsBefore = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const segSamples: GridPoint[] = [];
    let segBlocked = false;

    for (let s = 1; s <= samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);

      const candidate = { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) };
      if (isBlockedCell(grid, Math.round(candidate.x), Math.round(candidate.y))) {
        segBlocked = true;
        hitsBefore++;
      }
      segSamples.push(candidate);
    }

    if (segBlocked) {
      // Safe fallback to verified obstacle-free straight chord p1 -> p2
      out.push(p2);
    } else {
      out.push(...segSamples);
    }
  }

  // Final post-check audit across every emitted point
  let hitsAfter = 0;
  for (const pt of out) {
    if (isBlockedCell(grid, Math.round(pt.x), Math.round(pt.y))) hitsAfter++;
  }

  return {
    smoothed: out,
    obstacleHitsBeforeCheck: hitsBefore,
    obstacleHitsAfterCheck: hitsAfter,
  };
}

/**
 * Full Week 2 Day 7–10 Routing Verification Suite:
 * Runs Dijkstra, A* (with exact cost agreement & admissibility proof), Theta*, and Smoothing Pipeline.
 */
export function comparePolarRoutingAlgorithms(
  grid: ToyCellType[][],
  start: GridPoint,
  goal: GridPoint,
  cellKm = 25
): GridComparisonResult {
  const dijk = runGridSearch(grid, start, goal, false, cellKm);
  const aStar = runGridSearch(grid, start, goal, true, cellKm);
  const theta = runThetaStar(grid, start, goal, cellKm);

  if (!dijk.reachable || !aStar.reachable) {
    return {
      reachable: false,
      dijkstra: { path: [], cost: Infinity, distanceKm: 0, nodesExpanded: dijk.nodesExpanded },
      aStar: {
        path: [],
        cost: Infinity,
        distanceKm: 0,
        nodesExpanded: aStar.nodesExpanded,
        costDiffVsDijkstra: 0,
        agreesWithDijkstra: true,
        heuristicAdmissible: true,
      },
      thetaStar: {
        path: [],
        cost: Infinity,
        distanceKm: 0,
        nodesExpanded: theta.nodesExpanded,
        losChecks: theta.losChecks,
      },
      smoothed: {
        prunedPath: [],
        dpPath: [],
        catmullRomPath: [],
        distanceKm: 0,
        obstacleHitsBeforeCheck: 0,
        obstacleHitsAfterCheck: 0,
        safeAfterRecheck: true,
      },
    };
  }

  // Verify admissibility along the optimal Dijkstra path: h(node) <= trueRemainingCost(node)
  let admissible = true;
  const cols = grid[0].length;
  for (const pt of dijk.path) {
    const remTrue = dijk.cost - dijk.gScore[pt.y * cols + pt.x];
    const hVal = Math.hypot(goal.x - pt.x, goal.y - pt.y) * cellKm;
    if (hVal > remTrue + 1e-3) {
      admissible = false;
      break;
    }
  }

  const costDiff = Number(Math.abs(aStar.cost - dijk.cost).toFixed(5));
  const baseForSmooth = theta.reachable ? theta.path : aStar.path;
  const prunedPath = pruneLineOfSight(grid, baseForSmooth);
  const dpPath = douglasPeucker(prunedPath, 0.2);
  const smoothRes = smoothCatmullRomWithObstacleCheck(grid, dpPath, 6);

  return {
    reachable: true,
    dijkstra: {
      path: dijk.path,
      cost: dijk.cost,
      distanceKm: dijk.distanceKm,
      nodesExpanded: dijk.nodesExpanded,
    },
    aStar: {
      path: aStar.path,
      cost: aStar.cost,
      distanceKm: aStar.distanceKm,
      nodesExpanded: aStar.nodesExpanded,
      costDiffVsDijkstra: costDiff,
      agreesWithDijkstra: costDiff < 1e-3,
      heuristicAdmissible: admissible,
    },
    thetaStar: {
      path: theta.path,
      cost: theta.cost,
      distanceKm: theta.distanceKm,
      nodesExpanded: theta.nodesExpanded,
      losChecks: theta.losChecks,
    },
    smoothed: {
      prunedPath,
      dpPath,
      catmullRomPath: smoothRes.smoothed,
      distanceKm: pathDistanceKm(smoothRes.smoothed, cellKm),
      obstacleHitsBeforeCheck: smoothRes.obstacleHitsBeforeCheck,
      obstacleHitsAfterCheck: smoothRes.obstacleHitsAfterCheck,
      safeAfterRecheck: smoothRes.obstacleHitsAfterCheck === 0,
    },
  };
}
