import assert from 'node:assert/strict';
import test from 'node:test';
import type { ToyCellType } from './routingEngine.ts';
import {
  comparePolarRoutingAlgorithms,
  hasLineOfSight,
  runGridSearch,
  runThetaStar,
} from './thetaStarRouting.ts';

function buildTestGrid(): ToyCellType[][] {
  const rows = 12;
  const cols = 18;
  const grid: ToyCellType[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 'ocean' as ToyCellType)
  );

  // Coastal peninsula / land barrier
  for (let y = 2; y <= 8; y++) {
    grid[y][6] = 'land';
    grid[y][7] = 'land';
  }
  // Iceberg danger buffer near middle-right
  grid[5][11] = 'berg_buffer';
  grid[6][11] = 'berg_buffer';
  grid[5][12] = 'berg_buffer';
  // Heavy ice pack strip along upper edge
  for (let x = 8; x <= 14; x++) {
    grid[2][x] = 'heavy_ice';
    grid[3][x] = 'heavy_ice';
  }
  return grid;
}

test('Time-independent A* agrees exactly with Dijkstra and proves heuristic admissibility', () => {
  const grid = buildTestGrid();
  const start = { x: 1, y: 6 };
  const goal = { x: 16, y: 6 };

  const cmp = comparePolarRoutingAlgorithms(grid, start, goal, 25);
  assert.equal(cmp.reachable, true);
  assert.equal(cmp.aStar.agreesWithDijkstra, true);
  assert.ok(cmp.aStar.costDiffVsDijkstra < 1e-3);
  assert.equal(cmp.aStar.heuristicAdmissible, true);
  assert.ok(
    cmp.aStar.nodesExpanded <= cmp.dijkstra.nodesExpanded,
    'A* should expand no more nodes than Dijkstra'
  );
});

test('Theta* produces shorter or equal any-angle paths and respects line-of-sight obstacle clearance', () => {
  const grid = buildTestGrid();
  const start = { x: 1, y: 6 };
  const goal = { x: 16, y: 6 };

  const cmp = comparePolarRoutingAlgorithms(grid, start, goal, 25);
  assert.ok(cmp.thetaStar.losChecks > 0);
  assert.ok(
    cmp.thetaStar.distanceKm <= cmp.aStar.distanceKm + 0.1,
    `Expected Theta* (${cmp.thetaStar.distanceKm} km) <= A* (${cmp.aStar.distanceKm} km)`
  );
  assert.equal(hasLineOfSight(grid, { x: 4, y: 5 }, { x: 9, y: 5 }), false);
  assert.equal(hasLineOfSight(grid, { x: 1, y: 1 }, { x: 5, y: 1 }), true);
});

test('Smoothing pipeline (LOS pruning -> Douglas-Peucker -> Catmull-Rom) passes mandatory obstacle re-check', () => {
  const grid = buildTestGrid();
  const cmp = comparePolarRoutingAlgorithms(grid, { x: 1, y: 6 }, { x: 16, y: 6 }, 25);

  assert.equal(cmp.smoothed.safeAfterRecheck, true);
  assert.equal(cmp.smoothed.obstacleHitsAfterCheck, 0);
  assert.ok(cmp.smoothed.catmullRomPath.length >= 2);
});

test('Blocked goal returns unreachable cleanly for both Dijkstra/A* and Theta*', () => {
  const grid = buildTestGrid();
  for (let y = 0; y < grid.length; y++) grid[y][9] = 'land';

  const d = runGridSearch(grid, { x: 1, y: 6 }, { x: 16, y: 6 }, false, 25);
  const t = runThetaStar(grid, { x: 1, y: 6 }, { x: 16, y: 6 }, 25);
  assert.equal(d.reachable, false);
  assert.equal(t.reachable, false);
});
