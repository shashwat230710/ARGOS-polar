import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyViewportTier,
  getCanvasRenderProfile,
  simplifyPolyline2D,
  simplifyPolygonRing2D,
  simplifyGeoJsonIceShelves,
  paintCoastlineAndContoursToBuffer,
  getZoomSimplificationBucket,
  disposeObject3DTree,
} from './canvasPerfOptimizer.ts';

test('getCanvasRenderProfile adapts pixelRatio, terrainStride, textureScale, and tolerances for mobile vs desktop', () => {
  assert.equal(classifyViewportTier(390), 'mobile');
  assert.equal(classifyViewportTier(820), 'tablet');
  assert.equal(classifyViewportTier(1440), 'desktop');

  const mobile = getCanvasRenderProfile({
    viewportWidth: 390,
    devicePixelRatio: 3,
    isSoftwareGl: false,
    zoom2d: 2.0,
  });
  const desktop = getCanvasRenderProfile({
    viewportWidth: 1440,
    devicePixelRatio: 2,
    isSoftwareGl: false,
    zoom2d: 2.0,
  });
  const software = getCanvasRenderProfile({
    viewportWidth: 1440,
    devicePixelRatio: 2,
    isSoftwareGl: true,
    zoom2d: 2.0,
  });

  assert.equal(mobile.isMobile, true);
  assert.equal(mobile.pixelRatio, 1.35);
  assert.equal(mobile.terrainStride, 2);
  assert.equal(mobile.textureScale, 2);
  assert.equal(mobile.tubeRadialSegments, 5);
  assert.equal(mobile.useLightweightSecondaryLines, true);
  assert.equal(mobile.olUpdateWhileInteracting, false);
  assert.ok(mobile.polylineToleranceM > desktop.polylineToleranceM);
  assert.ok(mobile.iceShelfToleranceM > desktop.iceShelfToleranceM);

  assert.equal(desktop.isMobile, false);
  assert.equal(desktop.terrainStride, 1);
  assert.equal(desktop.textureScale, 4);
  assert.equal(desktop.pixelRatio, 2);

  assert.equal(software.pixelRatio, 1);

  // Zooming in tightens tolerance monotonically
  const mobileZoomedIn = getCanvasRenderProfile({
    viewportWidth: 390,
    devicePixelRatio: 3,
    zoom2d: 5.5,
  });
  assert.ok(mobileZoomedIn.polylineToleranceM < mobile.polylineToleranceM);
  assert.ok(mobileZoomedIn.iceShelfToleranceM < mobile.iceShelfToleranceM);
});

test('simplifyPolyline2D preserves endpoints, reduces dense waypoint polylines, and respects hard vertex cap', () => {
  // Dense 300-point slightly jittered coastal waypoint route across 1500 km
  const dense: Array<[number, number]> = [];
  for (let i = 0; i < 300; i++) {
    const t = i / 299;
    const x = t * 1_500_000;
    const bend = Math.sin(t * Math.PI * 2) * 140_000;
    const microJitter = Math.sin(i * 1.7) * 800; // sub-pixel jitter on mobile
    dense.push([x, bend + microJitter]);
  }

  const simplified = simplifyPolyline2D(dense, 9500);
  assert.deepEqual(simplified[0], dense[0]);
  assert.deepEqual(simplified[simplified.length - 1], dense[dense.length - 1]);
  assert.ok(simplified.length < dense.length * 0.25, `Expected >75% reduction, got ${simplified.length}/${dense.length}`);
  assert.ok(simplified.length >= 5, 'Must preserve macro S-curve bends');

  const capped = simplifyPolyline2D(dense, 100, 40);
  assert.equal(capped.length, 40);
  assert.deepEqual(capped[0], dense[0]);
  assert.deepEqual(capped[capped.length - 1], dense[dense.length - 1]);
});

test('simplifyPolygonRing2D & simplifyGeoJsonIceShelves reduce high-density ice shelves while preserving closure', () => {
  // Build a high-density 240-vertex Amery-style ice shelf polygon with small fjord noise
  const shelfRing: Array<[number, number]> = [];
  const N = 240;
  for (let i = 0; i < N; i++) {
    const ang = (i / N) * Math.PI * 2;
    const r = 180_000 + Math.cos(ang * 3) * 35_000 + Math.sin(ang * 29) * 1500;
    shelfRing.push([Math.cos(ang) * r, Math.sin(ang) * r]);
  }
  shelfRing.push([shelfRing[0][0], shelfRing[0][1]]);

  const simpRing = simplifyPolygonRing2D(shelfRing, 12000);
  assert.ok(simpRing.length >= 4);
  assert.deepEqual(simpRing[0], simpRing[simpRing.length - 1], 'Closed ring invariant preserved');
  assert.ok(simpRing.length < shelfRing.length * 0.35, `Expected >65% shelf vertex reduction, got ${simpRing.length}/${shelfRing.length}`);

  const fc = {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: { name: 'Amery Ice Shelf', kind: 'iceshelf' },
        geometry: { type: 'Polygon', coordinates: [shelfRing] },
      },
      {
        type: 'Feature' as const,
        properties: { name: 'East Antarctica', kind: 'land' },
        geometry: { type: 'MultiPolygon', coordinates: [[shelfRing]] },
      },
    ],
  };

  const { featureCollection, stats } = simplifyGeoJsonIceShelves(fc, 13500);
  assert.equal(featureCollection.features.length, 2);
  assert.equal(stats.iceShelfFeatures, 1);
  assert.ok(stats.reductionPct >= 65, `Expected >=65% reduction, got ${stats.reductionPct}%`);
  assert.ok(stats.simplifiedVertices < stats.originalVertices);
});

test('paintCoastlineAndContoursToBuffer writes ice-shelf rims and elevation contours directly into RGBA buffer', () => {
  const W = 12;
  const H = 12;
  const buf = new Uint8ClampedArray(W * H * 4);
  buf.fill(20);
  const surf = new Uint8Array(W * H);
  const elev = new Float32Array(W * H);

  for (let r = 2; r < 10; r++) {
    for (let c = 2; c < 10; c++) {
      const idx = r * W + c;
      surf[idx] = c < 5 ? 3 : 2; // left band = ice shelf, right band = continent
      elev[idx] = c * 350; // crosses 1000m and 2000m contour levels
    }
  }

  const res = paintCoastlineAndContoursToBuffer(buf, W, H, surf, elev);
  assert.ok(res.rimPixels > 0, 'Should paint ice shelf & coastline rim pixels');
  assert.ok(res.contourPixels > 0, 'Should paint elevation contour pixels');

  // Verify an ice shelf edge pixel (r=9, c=3 -> sDown=0) blended strongly toward cyan (56, 189, 248)
  const shelfEdgeP = (9 * W + 3) * 4;
  assert.ok(buf[shelfEdgeP + 2] > 200, 'Ice shelf edge should have bright cyan B channel');
});

test('getZoomSimplificationBucket quantizes zoom cleanly and disposeObject3DTree frees all nested GPU resources', () => {
  assert.equal(getZoomSimplificationBucket(1.8), 1.5);
  assert.equal(getZoomSimplificationBucket(3.1), 3.0);
  assert.equal(getZoomSimplificationBucket(4.4), 4.5);
  assert.equal(getZoomSimplificationBucket(6.2), 6.0);

  let geoDisposed = 0;
  let matDisposed = 0;
  const fakeGroup = {
    children: [
      {
        geometry: { dispose: () => { geoDisposed++; } },
        material: { dispose: () => { matDisposed++; } },
        children: [
          {
            geometry: { dispose: () => { geoDisposed++; } },
            material: [
              { dispose: () => { matDisposed++; } },
              { dispose: () => { matDisposed++; } },
            ],
            children: [],
          },
        ],
      },
    ],
  };

  const stats = disposeObject3DTree(fakeGroup);
  assert.equal(stats.geometriesDisposed, 2);
  assert.equal(stats.materialsDisposed, 3);
  assert.equal(geoDisposed, 2);
  assert.equal(matDisposed, 3);
});
