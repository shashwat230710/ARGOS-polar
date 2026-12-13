import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEcdisNavigationGeoJson,
  formatEcdisFilename,
} from './ecdisGeoJsonExporter';

test('buildEcdisNavigationGeoJson packages active route, waypoints, ship fix, tracked icebergs, and SAR polygons with valid WGS84 bbox', () => {
  const geojson = buildEcdisNavigationGeoJson({
    corridorId: 'bharati->maitri',
    forecastDateD0: '2023-01-10',
    vesselName: 'RV Polar Explorer',
    vesselIceClass: 'PC6',
    riskWeightLambda: 0.45,
    // Simple deterministic linear mock projector for EPSG:3412 -> WGS84 test
    projectXyToLonLat: ([x, y]) => [x / 10000, y / 10000],
    forecastAwareRoute: {
      xy: [
        [761900, -694100],
        [450000, -685000],
        [117300, -707700],
      ],
      metrics: {
        distance_km: 2640,
        hours: 122,
        heavy_ice_hours: 4.5,
        max_sic: 0.34,
        ml_mean_pct: 14,
        ml_peak_pct: 28,
        waypoints: [
          { code: 'WP-0', label: 'Bharati Departure', lat: -69.41, lon: 76.19, hour: 0, day: 0, cog_deg: 272, speed_kmh: 22, sic: 0.08 },
          { code: 'WP-1', label: 'Mawson Bypass', lat: -67.5, lon: 62.9, hour: 48, day: 2, cog_deg: 285, speed_kmh: 21, sic: 0.14 },
          { code: 'WP-4', label: 'Maitri Arrival', lat: -70.77, lon: 11.73, hour: 122, day: 5, cog_deg: 260, speed_kmh: 19, sic: 0.22 },
        ],
      },
    },
    activeShip: {
      lon: 62.9,
      lat: -67.5,
      cog_deg: 285,
      speed_kmh: 21,
      sic: 0.14,
      hour: 48,
    },
    trackedIcebergs: [
      {
        id: 'A-74',
        name: 'Tabular Berg A-74',
        lon: 39.6,
        lat: -69.2,
        size_nm: '19 x 10 NM',
        length_km: 35,
        width_km: 18,
        ml_caution: { caution_level: 'NO-GO ZONE', caution_short: 'NO-GO', probability_pct: 85 },
        track: [
          { lon: 39.6, lat: -69.2, lead_days: 0 },
          { lon: 38.2, lat: -68.9, lead_days: 3 },
          { lon: 36.8, lat: -68.5, lead_days: 7 },
        ],
      },
    ],
    sarDetections: {
      scene: { id: 'ANT-01', sector: 'Prydz Bay' },
      params: { detectorMode: 'cfar', horizonHours: 72 },
      features: [
        {
          id: 'ANT-01-B01',
          sizeClass: 'large',
          label: 'iceberg',
          colorHex: '#EF4444',
          centroid: [74.2, -68.4],
          // Unclosed polygon input verifies automatic RFC 7946 ring closure
          polygonCoords: [
            [74.1, -68.35],
            [74.3, -68.35],
            [74.3, -68.45],
            [74.1, -68.45],
          ],
          driftConeCoords: [
            [74.2, -68.4],
            [73.8, -68.2],
            [73.7, -68.5],
          ],
          cfarRatio: 6.2,
          classifierProbBerg: 0.94,
          ellipse: { lengthM: 420, widthM: 190, orientationDeg: 35 },
          driftVector: { speedKmh: 0.82, bearingDeg: 284, displacementKm: 59, horizonHours: 72 },
        },
      ],
    },
    generatedAtIso: '2026-12-13T11:30:00.000Z',
  });

  assert.equal(geojson.type, 'FeatureCollection');
  assert.equal(geojson.properties.crs, 'EPSG:4326');
  assert.equal(geojson.properties.featureCounts.routeLines, 1);
  assert.equal(geojson.properties.featureCounts.waypoints, 3);
  assert.equal(geojson.properties.featureCounts.trackedIcebergs, 1);
  assert.equal(geojson.properties.featureCounts.sarIcebergPolygons, 1);
  assert.equal(geojson.properties.featureCounts.driftCones, 1);
  // 1 route + 3 waypoints + 1 ship + 1 tracked berg + 1 berg track + 1 sar poly + 1 sar cone = 9
  assert.equal(geojson.features.length, 9);

  // Verify SAR polygon ring is strictly closed per RFC 7946
  const sarPoly = geojson.features.find((f) => f.id === 'sar-berg-ANT-01-B01');
  assert.ok(sarPoly && sarPoly.geometry.type === 'Polygon');
  const ring = sarPoly.geometry.coordinates[0];
  assert.equal(ring.length, 5);
  assert.deepEqual(ring[0], ring[ring.length - 1]);

  // Verify bbox spans all exported features
  assert.ok(geojson.bbox);
  assert.equal(geojson.bbox[0], 11.73);
  assert.equal(geojson.bbox[2], 76.19);
  assert.ok(geojson.bbox[1] <= -70.77);
  assert.ok(geojson.bbox[3] >= -67.5);
});

test('buildEcdisNavigationGeoJson handles empty or invalid coordinates gracefully without throwing', () => {
  const geojson = buildEcdisNavigationGeoJson({
    corridorId: 'custom',
    forecastAwareRoute: { xy: [[NaN, 999]], metrics: { waypoints: [{ lat: 120, lon: 400 }] } },
    trackedIcebergs: [{ id: 'BAD', lon: 999, lat: -999 }],
    sarDetections: { features: [] },
  });

  assert.equal(geojson.type, 'FeatureCollection');
  assert.equal(geojson.features.length, 0);
  assert.equal(geojson.bbox, undefined);
});

test('formatEcdisFilename produces clean filesystem-safe .geojson names', () => {
  assert.equal(
    formatEcdisFilename('bharati->maitri', '2023-01-10'),
    'argos_ecdis_bharati_to_maitri_2023-01-10.geojson'
  );
  assert.equal(
    formatEcdisFilename('Custom Pin (-68.4°S)', '2026-12-13'),
    'argos_ecdis_custom_pin_68_4_s_2026-12-13.geojson'
  );
});
