import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePolarisRio,
  mapSicAndThicknessProxyToTenths,
  computeFourRiskLayers,
  classifyIcebergObject,
  solveHungarianAssignment,
  kalmanPredict,
  kalmanUpdate,
  runMultiSceneTracker,
  queryDetectionsPaginated,
  computeDepthAveragedCurrent,
  stepMomentumBalanceRk4,
  runDriftEnsemble100,
  evaluateForecastSkillGate,
  getWeek67HindcastAndModelReport,
  validateVesselPayload,
  buildNightlyPipelineRun,
} from './week67Engine';

test('IMO POLARIS RIO computes exact weighted sum, operational bands, and speed limits across PC3/PC5/PC6/1A', () => {
  // 10 tenths open water => RIO = +30 across all classes
  const openPc6 = computePolarisRio('PC6', { ice_free: 10 }, false);
  assert.equal(openPc6.rio, 30);
  assert.equal(openPc6.status, 'NORMAL_OPERATION');
  assert.equal(openPc6.speedLimitKn, null);

  // Heavy multi-year (6 tenths) + thick FY (4 tenths) for FSICR 1A => 6*(-5) + 4*(-2) = -38 => PROHIBITED
  const heavy1A = computePolarisRio('1A', { heavy_my: 6, thick_fy: 4 }, false);
  assert.equal(heavy1A.rio, -38);
  assert.equal(heavy1A.status, 'OPERATION_PROHIBITED');
  assert.equal(heavy1A.speedLimitKn, 0);

  // PC3 handles the exact same ice with higher RIO than 1A (6*(-1) + 4*(+2) = +2 => NORMAL)
  const heavyPc3 = computePolarisRio('PC3', { heavy_my: 6, thick_fy: 4 }, false);
  assert.equal(heavyPc3.rio, 2);
  assert.equal(heavyPc3.status, 'NORMAL_OPERATION');

  // Elevated risk (-10 <= RIO < 0) enforces speed limit
  const elevPc6 = computePolarisRio('PC6', { thick_fy: 8, ice_free: 2 }, false); // 8*(-1) + 2*(+3) = -2
  assert.equal(elevPc6.rio, -2);
  assert.equal(elevPc6.status, 'ELEVATED_RISK');
  assert.equal(elevPc6.speedLimitKn, 5);

  // Seasonal proxy maps SIC + thickness into 10 tenths and explicitly labels isThicknessProxy
  const proxy = mapSicAndThicknessProxyToTenths(65, 1.1);
  assert.equal(proxy.isThicknessProxy, true);
  const proxyRio = computePolarisRio('PC6', proxy.tenths, proxy.isThicknessProxy);
  assert.equal(proxyRio.totalTenths, 10);
  assert.equal(proxyRio.isThicknessProxy, true);
});

test('Four Risk Layers combine Ice RIO, Static Berg, Weather/Wave, and IBCSO UKC with factor attribution', () => {
  const safeCell = computeFourRiskLayers({
    iceClass: 'PC5',
    sicPct: 20,
    nearestBergDistNm: 35,
    bergDensityPer100Km2: 0.2,
    windSpeedMs: 7,
    sigWaveHeightM: 1.4,
    ibcsoDepthM: 1200,
    vesselDraftM: 7.2,
    currentSpeedMs: 0.2,
  });
  assert.equal(safeCell.riskBand, 'SAFE');
  assert.equal(safeCell.layers.ocean.ukcStatus, 'SAFE');

  // Grounding hazard (IBCSO depth 8.5 m vs vessel draft 7.2 m => UKC 1.3 m <= 2 m) forces NO_GO
  const shoalCell = computeFourRiskLayers({
    iceClass: 'PC5',
    sicPct: 10,
    nearestBergDistNm: 40,
    bergDensityPer100Km2: 0,
    windSpeedMs: 6,
    sigWaveHeightM: 1.0,
    ibcsoDepthM: 8.5,
    vesselDraftM: 7.2,
    currentSpeedMs: 0.1,
  });
  assert.equal(shoalCell.layers.ocean.ukcStatus, 'GROUNDING_HAZARD');
  assert.equal(shoalCell.riskBand, 'NO_GO');
  assert.ok(shoalCell.combinedScore >= 86);
});

test('Hungarian assignment finds global minimum-cost matching and enforces distance gates', () => {
  const cost = [
    [10, 2, 18],
    [3, 14, 20],
    [22, 19, 4],
  ];
  const matches = solveHungarianAssignment(cost, 15);
  assert.equal(matches.length, 3);
  assert.deepEqual(
    matches.map((m) => [m.row, m.col]),
    [
      [0, 1],
      [1, 0],
      [2, 2],
    ]
  );

  // Gate excludes out-of-range assignment
  const gated = solveHungarianAssignment([[5, 100], [95, 120]], 20);
  assert.equal(gated.length, 1);
  assert.equal(gated[0].row, 0);
  assert.equal(gated[0].col, 0);
});

test('Kalman filter updates position/velocity and Multi-Scene Tracker links USNIC bergs and flags splits/merges', () => {
  const p = kalmanPredict({ lon: 70, lat: -67, vLonDegPerDay: -0.2, vLatDegPerDay: 0.05, posVar: 0.01, velVar: 0.005 }, 2);
  assert.ok(Math.abs(p.lon - 69.6) < 1e-6);
  const u = kalmanUpdate(p, 69.55, -66.92, 2);
  assert.ok(u.posVar < p.posVar);

  const run = runMultiSceneTracker();
  assert.equal(run.sceneTimeline.length, 5);
  assert.ok(run.tracks.length >= 6);
  assert.ok(run.summary.usnicMatched >= 3, 'Should match D-28, B-22A, and A-74');
  assert.ok(run.summary.splitsFlagged >= 1, 'Should flag calving split');
  assert.ok(run.summary.mergesFlagged >= 1, 'Should flag cluster merge candidate');

  const paged = queryDetectionsPaginated({ minSizeM: 500, minConf: 0.5, page: 1, limit: 5 });
  assert.ok(paged.items.length > 0 && paged.items.length <= 5);
  assert.ok(paged.items.every((d) => d.lengthM >= 500 && d.confidence >= 0.5));

  const obj = classifyIcebergObject(
    { areaM2: 350000, elongation: 1.8, hhDb: -5.2, hvDb: -12.4, textureContrast: 2.4, distanceToIceEdgeKm: 14 },
    820
  );
  assert.equal(obj.label, 'iceberg');
  assert.ok(obj.probability > 0.75);
});

test('RK4 Momentum-Balance Drift handles depth-averaged current, SIC >85% ice-drift switch, and 100-member percentile cones', () => {
  const cur = computeDepthAveragedCurrent(-0.18, 0.04, 180, -67.2);
  assert.ok(Number.isFinite(cur.uBar) && Number.isFinite(cur.vBar));

  // Open water uses OPEN_MOMENTUM; SIC > 85% switches to PACK_ICE_DRIFT
  const openStep = stepMomentumBalanceRk4(
    { lon: 72, lat: -67, vx: -0.1, vy: 0.02 },
    3600,
    {
      lengthM: 1200,
      draftM: 140,
      windU: -10,
      windV: 3,
      waterU: cur.uBar,
      waterV: cur.vBar,
      sigWaveHeightM: 2.4,
      ca: 1.5,
      cw: 0.9,
      sicPct: 35,
      iceDriftU: -0.05,
      iceDriftV: 0.01,
    }
  );
  assert.equal(openStep.regime, 'OPEN_MOMENTUM');

  const packStep = stepMomentumBalanceRk4(
    { lon: 72, lat: -67, vx: -0.1, vy: 0.02 },
    3600,
    {
      lengthM: 1200,
      draftM: 140,
      windU: -10,
      windV: 3,
      waterU: cur.uBar,
      waterV: cur.vBar,
      sigWaveHeightM: 2.4,
      ca: 1.5,
      cw: 0.9,
      sicPct: 92,
      iceDriftU: -0.05,
      iceDriftV: 0.01,
    }
  );
  assert.equal(packStep.regime, 'PACK_ICE_DRIFT');
  assert.equal(packStep.vx, -0.05);

  const ens = runDriftEnsemble100({
    bergId: 'TRK-01',
    bergName: 'D-28',
    lon: 72.1,
    lat: -66.85,
    lengthM: 28500,
    draftM: 215,
    windU: -11.5,
    windV: 3.4,
    surfaceCurrentU: -0.21,
    surfaceCurrentV: 0.06,
    sigWaveHeightM: 2.8,
    sicPct: 38,
    horizonHours: 168,
    ensembleMembers: 100,
  });

  assert.equal(ens.memberCount, 100);
  assert.ok(ens.ellipses.length === 12); // 4 horizons x 3 percentiles (50, 75, 90)
  const h168 = ens.ellipses.filter((e) => e.horizonHours === 168);
  const p50 = h168.find((e) => e.percentile === 50)!;
  const p75 = h168.find((e) => e.percentile === 75)!;
  const p90 = h168.find((e) => e.percentile === 90)!;
  assert.ok(p50.semiMajorKm < p75.semiMajorKm && p75.semiMajorKm < p90.semiMajorKm);
  assert.ok(p90.polygonCoords.length >= 20);
});

test('Skill Gate v2, Hindcast Metrics, Nightly Pipeline, and Vessel CRUD validation behave deterministically', () => {
  const passGate = evaluateForecastSkillGate(3.4, 5.2);
  assert.equal(passGate.gateDecision, 'USE_ML_FORECAST');
  assert.ok(passGate.skillScorePct > 0);

  const failGate = evaluateForecastSkillGate(6.1, 5.8);
  assert.equal(failGate.gateDecision, 'FALLBACK_TO_B2_PERSISTENCE');
  assert.ok(failGate.skillScorePct < 0);

  const report = getWeek67HindcastAndModelReport();
  assert.equal(report.driftHindcast1to7d.length, 7);
  assert.ok(report.driftHindcast1to7d.every((d) => d.momentumV2Km < d.wind2PctKm && d.wind2PctKm < d.constVelKm));
  assert.equal(report.conformalCalibration.length, 7);

  const badVessel = validateVesselPayload({ name: 'X', iceClass: 'INVALID', openWaterSpeedKmh: 99, draftM: 0 });
  assert.equal(badVessel.ok, false);

  const goodVessel = validateVesselPayload({
    name: 'RV Maitri Express',
    iceClass: 'PC5',
    openWaterSpeedKmh: 24,
    draftM: 7.4,
    maxSic: 0.8,
    maxIceThicknessM: 1.8,
    fuelBurnTpd: 21,
    fuelCapacityT: 1500,
  });
  assert.equal(goodVessel.ok, true);

  const run = buildNightlyPipelineRun('Manual Ops Trigger');
  assert.equal(run.stages.length, 6);
  assert.equal(run.status, 'SUCCESS');
});
