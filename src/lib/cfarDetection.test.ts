import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WEEK2_SCENE_INDEX,
  classifySizeClass,
  computeWindageDriftCone,
  getWeek2EvaluationReport,
  runCellAveragingCfar,
  runIcebergDetectionPipeline,
} from './cfarDetection.ts';

test('WEEK2_SCENE_INDEX contains exactly 30 Antarctic and 20 Arctic scenes', () => {
  assert.equal(WEEK2_SCENE_INDEX.length, 50);
  const antarctic = WEEK2_SCENE_INDEX.filter((s) => s.hemisphere === 'Antarctic');
  const arctic = WEEK2_SCENE_INDEX.filter((s) => s.hemisphere === 'Arctic');
  assert.equal(antarctic.length, 30);
  assert.equal(arctic.length, 20);
  assert.ok(antarctic.every((s) => s.referenceSource === 'USNIC / BYU'));
  assert.ok(arctic.every((s) => s.referenceSource === 'CMEMS Arctic Iceberg Shapefile'));
});

test('classifySizeClass assigns red, amber, and cyan by iceberg length', () => {
  assert.deepEqual(classifySizeClass(2400), { sizeClass: 'tabular', colorHex: '#EF4444' });
  assert.deepEqual(classifySizeClass(850), { sizeClass: 'large', colorHex: '#F87171' });
  assert.deepEqual(classifySizeClass(260), { sizeClass: 'medium', colorHex: '#F59E0B' });
  assert.deepEqual(classifySizeClass(75), { sizeClass: 'small', colorHex: '#22D3EE' });
});

test('runCellAveragingCfar detects bright target over dark ocean background', () => {
  const w = 32;
  const h = 32;
  const grid = new Float32Array(w * h).fill(-22.0);
  const landMask = new Uint8Array(w * h);
  // Embed deterministic 2x2 bright iceberg target
  grid[16 * w + 16] = -5.0;
  grid[16 * w + 17] = -6.0;
  grid[17 * w + 16] = -5.5;
  grid[17 * w + 17] = -6.5;

  const { mask, zScore } = runCellAveragingCfar(grid, landMask, w, h, 2, 5, 3.5);
  assert.equal(mask[16 * w + 16], 1);
  assert.ok(zScore[16 * w + 16] > 10);
  assert.equal(mask[8 * w + 8], 0);
});

test('computeWindageDriftCone enforces 2% windage rule, hemisphere Coriolis, and closed GeoJSON cone', () => {
  const ant = computeWindageDriftCone(74.0, -67.5, 12.0, 90, -0.15, 0.02, 72, 'Antarctic');
  const arc = computeWindageDriftCone(8.0, 78.2, 12.0, 90, -0.1, -0.2, 72, 'Arctic');

  assert.equal(ant.driftVector.windagePct, 2.0);
  assert.equal(ant.driftVector.coriolisTurnDeg, -20);
  assert.equal(arc.driftVector.coriolisTurnDeg, 20);
  assert.ok(ant.driftVector.displacementKm > 0);
  assert.ok(ant.driftConeCoords.length >= 10);
  assert.deepEqual(ant.driftConeCoords[0], ant.driftConeCoords[ant.driftConeCoords.length - 1]);
});

test('runIcebergDetectionPipeline returns valid GeoJSON polygons, ellipses, and 2% drift cones', () => {
  const res = runIcebergDetectionPipeline({
    sceneId: 'ANT-01',
    detectorMode: 'cfar',
    channel: 'dual',
    horizonHours: 72,
  });

  assert.equal(res.status, 'completed');
  assert.equal(res.geojson.type, 'FeatureCollection');
  assert.equal(res.features.length, res.geojson.features.length);
  assert.ok(res.features.length > 0, 'Expected at least 1 detected iceberg candidate');

  for (const feat of res.features) {
    assert.ok(feat.ellipse.lengthM >= feat.ellipse.widthM);
    assert.ok(feat.ellipse.widthM > 0);
    assert.ok(feat.polygonCoords.length >= 12);
    assert.deepEqual(feat.polygonCoords[0], feat.polygonCoords[feat.polygonCoords.length - 1]);
    assert.equal(feat.driftVector.windagePct, 2.0);
    assert.deepEqual(feat.driftConeCoords[0], feat.driftConeCoords[feat.driftConeCoords.length - 1]);
    assert.ok(['#EF4444', '#F87171', '#F59E0B', '#22D3EE'].includes(feat.colorHex));
  }

  const unetRes = runIcebergDetectionPipeline({
    sceneId: 'ARC-01',
    detectorMode: 'unet_resnet34',
    channel: 'hv',
  });
  assert.equal(unetRes.scene.hemisphere, 'Arctic');
  assert.equal(unetRes.params.detectorMode, 'unet_resnet34');
});

test('getWeek2EvaluationReport splits metrics by 4 size classes and reports Small weak class honestly', () => {
  const report = getWeek2EvaluationReport();
  assert.equal(report.iouThreshold, 0.5);
  assert.equal(report.scenesEvaluated.total, 50);
  assert.equal(report.bySizeClass.length, 4);

  const small = report.bySizeClass.find((r) => r.sizeClass === 'small')!;
  const tabular = report.bySizeClass.find((r) => r.sizeClass === 'tabular')!;
  assert.ok(small.cfar.f1 < tabular.cfar.f1, 'Small <100 m class should have lower F1 than Tabular');
  assert.ok(
    report.overall.unetResnet34.f1 > report.overall.cfar.f1,
    'Weakly-supervised ResNet-34 U-Net should outperform raw CA-CFAR on overall F1'
  );
  assert.ok(
    report.overall.unetResnet34.farPer1000Km2 < report.overall.cfar.farPer1000Km2,
    'ResNet-34 U-Net should reduce false alarms per 1,000 km2'
  );
  const fpShareSum = report.errorAnalysis.reduce((acc, e) => acc + e.shareOfFpPct, 0);
  assert.equal(fpShareSum, 100);
});
