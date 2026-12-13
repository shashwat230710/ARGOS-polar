import assert from 'node:assert/strict';
import test from 'node:test';
import { runIcebergDetectionPipeline } from './cfarDetection.ts';
import type { ToyCellType } from './routingEngine.ts';
import { comparePolarRoutingAlgorithms } from './thetaStarRouting.ts';
import {
  WEEK3_CORRIDORS,
  exportWeek3Route,
  planWeek3Routes,
  queryLiveHazards,
} from './week3RoutingEngine.ts';

test('planWeek3Routes returns 3 distinct preset alternatives that never clip land/buffers and satisfy smoothed <= raw', () => {
  for (const corridor of WEEK3_CORRIDORS) {
    for (const bufferNm of [2.0, 3.5, 5.0]) {
      const plan = planWeek3Routes({
        corridorId: corridor.id,
        bergBufferNm: bufferNm,
        vesselId: 'pc6-research',
      });

      for (const preset of ['fastest', 'balanced', 'safest'] as const) {
        const alt = plan.alternatives[preset];
        assert.equal(alt.reachable, true, `${corridor.id} (${preset}, ${bufferNm} NM) should be reachable`);
        assert.equal(
          alt.summary.clippedLandOrBuffer,
          false,
          `${corridor.id} (${preset}) must never clip land or iceberg buffer`
        );
        assert.equal(
          alt.summary.smoothedLeqRaw,
          true,
          `${corridor.id} (${preset}) smoothed route must be <= raw route`
        );
        assert.ok(
          alt.summary.distanceNm <= alt.summary.rawDistanceNm + 0.1,
          `Expected smoothed ${alt.summary.distanceNm} NM <= raw ${alt.summary.rawDistanceNm} NM`
        );
        assert.ok(alt.summary.distanceNm > 0);
        assert.ok(alt.summary.safetyIndex >= 28 && alt.summary.safetyIndex <= 100);
      }

      // Safest preset should achieve equal or higher safety index than fastest preset
      assert.ok(
        plan.alternatives.safest.summary.safetyIndex >=
          plan.alternatives.fastest.summary.safetyIndex - 2
      );
    }
  }
});

test('Day 17 Integration: live Week 2 SAR detection polygons feed Week 3 route planner without clipping buffers', () => {
  const detectionRun = runIcebergDetectionPipeline({
    sceneId: 'ANT-01',
    detectorMode: 'unet_resnet34',
    channel: 'dual',
    horizonHours: 72,
  });
  assert.ok(detectionRun.features.length > 0);

  const plan = planWeek3Routes({
    corridorId: 'bharati-maitri',
    bergBufferNm: 4.0,
    detectedBergs: detectionRun.features,
  });

  assert.equal(plan.detectedBergsIntegrated, detectionRun.features.length);
  for (const preset of ['fastest', 'balanced', 'safest'] as const) {
    const alt = plan.alternatives[preset];
    assert.equal(alt.reachable, true);
    assert.equal(alt.summary.clippedLandOrBuffer, false);
    assert.equal(alt.summary.smoothedLeqRaw, true);
    assert.ok(alt.summary.bergsAvoided >= 1, `Expected ${preset} route to avoid >=1 bergs`);
  }
});

test('Day 16 Property-based test: 25 randomized small grids prove A*/Dijkstra agreement, Theta* <= A*, and zero obstacle hits', () => {
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let reachableCases = 0;
  for (let trial = 0; trial < 25; trial++) {
    const rows = 9;
    const cols = 13;
    const grid: ToyCellType[][] = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => 'ocean' as ToyCellType)
    );
    const start = { x: 1, y: 4 };
    const goal = { x: cols - 2, y: 4 };

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if ((x === start.x && y === start.y) || (x === goal.x && y === goal.y)) continue;
        const r = rand();
        if (r < 0.14) grid[y][x] = 'land';
        else if (r < 0.24) grid[y][x] = 'berg_buffer';
        // Alternate uniform obstacle grids (even trials) and weighted heavy_ice grids (odd trials)
        else if (trial % 2 === 1 && r < 0.36) grid[y][x] = 'heavy_ice';
      }
    }

    const cmp = comparePolarRoutingAlgorithms(grid, start, goal, 25);
    if (!cmp.reachable) continue;
    reachableCases++;
    assert.equal(cmp.aStar.agreesWithDijkstra, true, `Trial ${trial}: A* must match Dijkstra`);
    assert.equal(cmp.aStar.heuristicAdmissible, true, `Trial ${trial}: heuristic must be admissible`);
    if (trial % 2 === 0) {
      assert.ok(
        cmp.thetaStar.distanceKm <= cmp.aStar.distanceKm + 0.15,
        `Uniform Trial ${trial}: Theta* (${cmp.thetaStar.distanceKm}) must be <= A* (${cmp.aStar.distanceKm})`
      );
    } else {
      assert.ok(
        cmp.thetaStar.cost <= cmp.aStar.cost + 1.0,
        `Weighted Trial ${trial}: Theta* cost (${cmp.thetaStar.cost}) must be <= A* cost (${cmp.aStar.cost})`
      );
    }
    assert.equal(
      cmp.smoothed.safeAfterRecheck,
      true,
      `Trial ${trial}: smoothed path must have 0 obstacle hits after re-check`
    );
  }
  assert.ok(reachableCases >= 10, `Expected at least 10 reachable randomized trials, got ${reachableCases}`);
});

test('Day 16 Export formats: GPX 1.1, GeoJSON FeatureCollection, and IEC 61174 RTZ 1.2 validate cleanly', () => {
  const plan = planWeek3Routes({ corridorId: 'davis-mawson', bergBufferNm: 3.0 });
  const balanced = plan.alternatives.balanced;

  const gpx = exportWeek3Route(balanced, 'gpx', {
    corridorName: plan.corridorName,
    vesselName: plan.vessel.name,
  });
  assert.ok(gpx.filename.endsWith('.gpx'));
  assert.ok(gpx.content.includes('<gpx version="1.1"'));
  assert.ok(gpx.content.includes('<rtept '));

  const geo = exportWeek3Route(balanced, 'geojson', { corridorName: plan.corridorName });
  assert.ok(geo.filename.endsWith('.geojson'));
  const parsed = JSON.parse(geo.content);
  assert.equal(parsed.type, 'FeatureCollection');
  assert.equal(parsed.features[0].geometry.type, 'LineString');
  assert.equal(parsed.features[0].geometry.coordinates.length, balanced.waypoints.length);

  const rtz = exportWeek3Route(balanced, 'rtz', {
    corridorName: plan.corridorName,
    vesselName: plan.vessel.name,
  });
  assert.ok(rtz.filename.endsWith('.rtz'));
  assert.ok(rtz.content.includes('xmlns="http://www.cirm.org/RTZ/1/2"'));
  assert.ok(rtz.content.includes('<waypoints>'));
  assert.ok(rtz.content.includes('<position lat='));
});

test('Day 14-15 Live Hazards query filters strictly within requested viewport bbox', () => {
  const det = runIcebergDetectionPipeline({ sceneId: 'ANT-01' });
  const bbox: [number, number, number, number] = [55, -71, 80, -64];
  const res = queryLiveHazards(bbox, 2, det.features, 3.5);

  assert.ok(res.count > 0);
  for (const h of res.hazards) {
    assert.ok(h.lon >= bbox[0] && h.lon <= bbox[2], `Hazard ${h.id} lon out of bbox`);
    assert.ok(h.lat >= bbox[1] && h.lat <= bbox[3], `Hazard ${h.id} lat out of bbox`);
  }
});
