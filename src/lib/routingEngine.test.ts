import test from 'node:test';
import assert from 'node:assert/strict';
import { POLAR_STATIONS, VESSEL_PROFILES } from './polarData';
import {
  computeEdgeCost,
  computeEdgeSpeedKmh,
  planCorridorRoute,
  solveToyGridRoute,
  validateVesselProfile,
  type ToyCellType,
} from './routingEngine';

test('all default vessel profiles pass JSON schema validation', () => {
  for (const v of VESSEL_PROFILES) {
    const check = validateVesselProfile(v);
    assert.equal(check.valid, true, `Vessel ${v.id} failed: ${check.errors.join(', ')}`);
  }
});

test('edge-cost function enforces speed degradation and hard SIC/land/berg limits', () => {
  const pc6 = VESSEL_PROFILES[0]; // maxSic = 0.70
  const openSpd = computeEdgeSpeedKmh(0.05, pc6);
  const midSpd = computeEdgeSpeedKmh(0.50, pc6);
  const blockedSpd = computeEdgeSpeedKmh(0.75, pc6);

  assert.equal(openSpd, pc6.openWaterSpeedKmh);
  assert.ok(midSpd > 0 && midSpd < openSpd, 'Speed must degrade in heavy sea ice');
  assert.equal(blockedSpd, 0, 'Speed must be 0 above vessel maxSic');

  assert.equal(computeEdgeCost(25, 0.2, pc6, 0.45, true, false), Number.POSITIVE_INFINITY);
  assert.equal(computeEdgeCost(25, 0.2, pc6, 0.45, false, true), Number.POSITIVE_INFINITY);
  assert.equal(computeEdgeCost(25, 0.85, pc6, 0.45, false, false), Number.POSITIVE_INFINITY);
});

test('planned Antarctic corridor route strictly avoids land and tabular iceberg buffers', () => {
  const bharati = POLAR_STATIONS.find((s) => s.id === 'bharati')!;
  const maitri = POLAR_STATIONS.find((s) => s.id === 'maitri')!;
  const pc6 = VESSEL_PROFILES[0];

  const route = planCorridorRoute(bharati, maitri, pc6, 'balanced', 0, 'Antarctic');
  assert.equal(route.reachable, true, 'Bharati to Maitri corridor must be reachable for PC6');
  assert.ok(route.waypoints.length > 5);
  assert.equal(route.invariants.landIntersections, 0, 'Route must NEVER intersect land');
  assert.equal(route.invariants.bergBufferViolations, 0, 'Route must NEVER cross iceberg safety buffers');
  assert.equal(route.invariants.maxSicExceeded, false, 'Route must respect vessel maxSic');
  assert.equal(route.invariants.allPassed, true);
});

test('toy grid solver routes cleanly around land blocks and berg buffers', () => {
  const rows = 10;
  const cols = 14;
  const grid: ToyCellType[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 'ocean' as ToyCellType)
  );
  // Vertical land wall with opening at bottom + berg buffer blocking center
  for (let r = 0; r < 7; r++) grid[r][6] = 'land';
  grid[7][6] = 'berg_buffer';
  grid[8][6] = 'berg_buffer';

  const pc6 = VESSEL_PROFILES[0];
  const res = solveToyGridRoute(grid, [1, 4], [12, 4], pc6, 'safest', 25);

  assert.equal(res.reachable, true);
  assert.equal(res.landIntersections, 0, 'Toy route must not cross land blocks');
  assert.equal(res.bergViolations, 0, 'Toy route must not cross berg buffers');
  assert.ok(res.path.some(([c, r]) => c === 6 && r === 9), 'Route should navigate through the sole open southern cell (6,9)');
});
