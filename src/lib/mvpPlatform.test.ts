import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LruTtlCache,
  SlidingWindowRateLimiter,
  buildApiStatusReport,
  buildDirectVsArgosComparison,
  computeCompositeRiskScore0to100,
  computeLindqvistFuelProxy,
  describeDetectionConfidence,
  getMvpReleaseReport,
  getOpenApiSpec,
  getPrecomputedDemoScenes,
  sanitizeUploadFilename,
  validateAndAnalyzeSarPatch,
  validateRoutePlanRequest,
} from './mvpPlatform.ts';
import { VESSEL_PROFILES } from './polarData.ts';
import { WEEK3_CORRIDORS, planWeek3Routes } from './week3RoutingEngine.ts';

test('validateRoutePlanRequest enforces corridor, vessel, preset, and 2..5 NM buffer bounds', () => {
  const valid = validateRoutePlanRequest({
    corridorId: 'capetown-bharati',
    vesselId: VESSEL_PROFILES[0].id,
    selectedPreset: 'safest',
    bergBufferNm: 4.0,
  });
  assert.equal(valid.ok, true);

  const invalid = validateRoutePlanRequest({
    corridorId: 'invalid-corridor',
    bergBufferNm: 9.5,
    selectedPreset: 'reckless',
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.ok(invalid.fieldErrors.length >= 3);
  }
});

test('LruTtlCache enforces LRU eviction and TTL expiration while tracking hit rate', () => {
  const cache = new LruTtlCache<string>(2, 1000);
  cache.set('k1', 'v1', 1000, 100);
  cache.set('k2', 'v2', 1000, 100);
  assert.equal(cache.get('k1', 200), 'v1'); // refreshes k1, k2 is LRU
  cache.set('k3', 'v3', 1000, 300); // evicts k2
  assert.equal(cache.get('k2', 350), undefined);
  assert.equal(cache.get('k1', 1500), undefined); // expired
  assert.equal(cache.get('k3', 500), 'v3');
  assert.equal(cache.stats().hits, 2);
});

test('SlidingWindowRateLimiter blocks requests past quota and resets after window', () => {
  const limiter = new SlidingWindowRateLimiter(3, 10_000);
  assert.equal(limiter.check('10.0.0.1', 1000).allowed, true);
  assert.equal(limiter.check('10.0.0.1', 2000).allowed, true);
  assert.equal(limiter.check('10.0.0.1', 3000).allowed, true);
  const blocked = limiter.check('10.0.0.1', 4000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 1);
  // After window slides past 11_001ms
  assert.equal(limiter.check('10.0.0.1', 12_000).allowed, true);
});

test('validateAndAnalyzeSarPatch validates PNG/GeoTIFF magic bytes, sanitizes paths, and blocks spoofed or oversized files', () => {
  assert.equal(sanitizeUploadFilename('../../etc/passwd/my patch?.png'), 'my_patch_.png');

  // Valid PNG header + payload
  const pngBytes = Buffer.alloc(128, 0xaa);
  pngBytes[0] = 0x89;
  pngBytes[1] = 0x50;
  pngBytes[2] = 0x4e;
  pngBytes[3] = 0x47;
  const okPng = validateAndAnalyzeSarPatch({
    filename: 'sentinel1_prydz.png',
    mimeType: 'image/png',
    base64Data: pngBytes.toString('base64'),
    iceRegime: 'marginal_ice_zone',
  });
  assert.equal(okPng.ok, true);
  if (okPng.ok) {
    assert.equal(okPng.result.detectedFormat, 'PNG');
    assert.ok(okPng.result.detections.length >= 2);
    assert.equal(okPng.result.backscatterHistogram.length, 6);
  }

  // Valid GeoTIFF little-endian header
  const tiffBytes = Buffer.alloc(128, 0x55);
  tiffBytes[0] = 0x49;
  tiffBytes[1] = 0x49;
  tiffBytes[2] = 0x2a;
  tiffBytes[3] = 0x00;
  const okTiff = validateAndAnalyzeSarPatch({
    filename: 's1_ew_grd.tif',
    mimeType: 'image/tiff',
    base64Data: tiffBytes.toString('base64'),
  });
  assert.equal(okTiff.ok, true);
  if (okTiff.ok) {
    assert.equal(okTiff.result.detectedFormat, 'GEOTIFF');
  }

  // Spoofed PNG (text bytes with .png extension) -> 415
  const spoofed = validateAndAnalyzeSarPatch({
    filename: 'fake.png',
    mimeType: 'image/png',
    base64Data: Buffer.from('<script>alert(1)</script>not-a-png').toString('base64'),
  });
  assert.equal(spoofed.ok, false);
  if (!spoofed.ok) {
    assert.equal(spoofed.httpStatus, 415);
  }

  // Unsupported extension -> 415
  const badExt = validateAndAnalyzeSarPatch({
    filename: 'payload.svg',
    mimeType: 'image/svg+xml',
    base64Data: pngBytes.toString('base64'),
  });
  assert.equal(badExt.ok, false);
  if (!badExt.ok) {
    assert.equal(badExt.httpStatus, 415);
  }
});

test('getPrecomputedDemoScenes returns exactly 3 Antarctic and 1 Arctic cached scenes with overlay bounds', () => {
  const scenes = getPrecomputedDemoScenes();
  assert.equal(scenes.length, 4);
  assert.equal(scenes.filter((s) => s.hemisphere === 'Antarctic').length, 3);
  assert.equal(scenes.filter((s) => s.hemisphere === 'Arctic').length, 1);
  for (const s of scenes) {
    assert.equal(s.sarOverlayBounds.length, 4);
    assert.ok(s.sarOverlayPreviewSvgDataUri.startsWith('data:image/svg+xml;base64,'));
    assert.ok(s.detectionSummary.totalBergs > 0);
  }
});

test('Lindqvist Fuel Proxy v0, 0-100 Risk Score, and Direct vs ARGOS counterfactuals work across Week 5 corridors', () => {
  const pc6 = VESSEL_PROFILES[0];
  const openFuel = computeLindqvistFuelProxy(1000, 0.05, 22, pc6);
  const packFuel = computeLindqvistFuelProxy(1000, 0.65, 14, pc6);
  assert.equal(openFuel.isProxy, true);
  assert.ok(packFuel.iceResistanceFuelTonnes > openFuel.iceResistanceFuelTonnes * 3);

  const lowRisk = computeCompositeRiskScore0to100({
    maxSicPct: 12,
    vesselMaxSicPct: 70,
    meanBergRisk: 0.02,
    meanWindMs: 7,
  });
  const highRisk = computeCompositeRiskScore0to100({
    maxSicPct: 82,
    vesselMaxSicPct: 70,
    meanBergRisk: 0.72,
    meanWindMs: 21,
  });
  assert.equal(lowRisk.band, 'LOW');
  assert.ok(highRisk.score >= 70);

  // Verify all Week 5 preset corridors (Cape Town -> Bharati, Syowa -> Maitri, Peninsula, etc.) plan cleanly
  assert.ok(WEEK3_CORRIDORS.length >= 6);
  for (const corridor of WEEK3_CORRIDORS) {
    const plan = planWeek3Routes({ corridorId: corridor.id, vesselId: pc6.id, bergBufferNm: 3.5 });
    const cmp = buildDirectVsArgosComparison(plan, 'balanced');
    assert.equal(plan.alternatives.balanced.reachable, true, `${corridor.id} should be reachable`);
    assert.equal(plan.alternatives.balanced.summary.clippedLandOrBuffer, false);
    assert.equal(cmp.argosRoute.fuelProxy.isProxy, true);
    assert.ok(cmp.directRoute.riskScore.score >= cmp.argosRoute.riskScore.score);
  }
});

test('buildApiStatusReport triggers staleness fallback multiplier and getMvpReleaseReport + OpenAPI spec validate', () => {
  const normal = buildApiStatusReport({
    simulateStaleFeed: false,
    routeCacheStats: { entries: 4, maxEntries: 128, hits: 10, misses: 4, hitRatePct: 71.4 },
    clipCacheStats: { entries: 2, hits: 5, misses: 2 },
    uptimeSec: 120,
    rateLimitMaxRpm: 120,
  });
  assert.equal(normal.status, 'healthy');
  assert.equal(normal.uncertaintyMultiplier, 1.0);

  const stale = buildApiStatusReport({
    simulateStaleFeed: true,
    routeCacheStats: { entries: 4, maxEntries: 128, hits: 10, misses: 4, hitRatePct: 71.4 },
    clipCacheStats: { entries: 2, hits: 5, misses: 2 },
    uptimeSec: 120,
    rateLimitMaxRpm: 120,
  });
  assert.equal(stale.status, 'degraded_fallback_active');
  assert.equal(stale.uncertaintyMultiplier, 1.35);

  const release = getMvpReleaseReport();
  assert.equal(release.version, 'v1.0-mvp');
  assert.equal(release.calibration.reliabilityBins.length, 10);
  assert.equal(release.modelCards.length, 2);
  assert.equal(release.k6LoadTests.length, 4);
  assert.ok(describeDetectionConfidence(0.91, 420).plainLanguage.includes('High confidence'));

  const spec = getOpenApiSpec();
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.paths['/route/plan']);
  assert.ok(spec.paths['/detect/upload']);
});
