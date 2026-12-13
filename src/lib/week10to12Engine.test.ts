import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getIcebergMonitorCatalog,
  getModelStudioMetrics,
  evaluateFeedFailureInjection,
  runHindcastBatch100,
  exportHindcastCsv,
  runCiRegressionGates,
  getHardeningAndAuditReport,
  getReleaseV2Documentation,
  buildFinalReportMarkdown,
  buildDataSourcesMarkdown,
} from './week10to12Engine.ts';

test('Week 10 Day 55: Iceberg Monitor filters by size/confidence/corridor and applies zoom LOD culling', () => {
  const full = getIcebergMonitorCatalog({ zoomLevel: 5 });
  assert.equal(full.totalCatalogCount, 12);
  assert.equal(full.bergs.length, 12);
  assert.equal(full.zoomLod.culledLowPriorityCount, 0);

  const lowZoom = getIcebergMonitorCatalog({ zoomLevel: 1 });
  assert.ok(lowZoom.bergs.length < full.bergs.length, 'Low zoom should cull small/medium targets');
  assert.ok(lowZoom.bergs.every((b) => b.sizeClass === 'tabular'));

  const filtered = getIcebergMonitorCatalog({ sizeClass: 'large', minConfidence: 0.9, corridor: 'Bharati', zoomLevel: 5 });
  assert.ok(filtered.bergs.length >= 1);
  assert.ok(filtered.bergs.every((b) => b.sizeClass === 'large' && b.confidence >= 0.9));
});

test('Week 10 Day 56: Model Studio metrics include 7 lead days, calibrated reliability bins, detector breakdown, and frozen data stamps', () => {
  const studio = getModelStudioMetrics();
  assert.equal(studio.leadDaySkill.length, 7);
  assert.ok(studio.leadDaySkill.every((d) => d.polarUnetMaePct < d.climatologyB2MaePct));
  assert.equal(studio.reliabilityBins.length, 5);
  assert.ok(studio.detectorBySizeAndRegime.length >= 6);
  assert.ok(studio.dataVersions.length >= 5);
  assert.equal(studio.routingTelemetry.hardBufferViolations, 0);
});

test('Week 10 Day 58: Chaos failure injection degrades gracefully when AMSR2 and Sentinel-1 go down', () => {
  const nominal = evaluateFeedFailureInjection([]);
  assert.equal(nominal.overallPosture, 'NOMINAL');
  assert.equal(nominal.forecastGateState, 'ML_ACTIVE');
  assert.equal(nominal.uncertaintyMultiplier, 1);

  const degraded = evaluateFeedFailureInjection(['amsr2_sic', 'sentinel1_sar']);
  assert.equal(degraded.overallPosture, 'SAFE_FALLBACK');
  assert.equal(degraded.forecastGateState, 'B2_FALLBACK');
  assert.ok(degraded.uncertaintyMultiplier > 1.4);
  assert.equal(degraded.routingState.operational, true);
  assert.equal(degraded.routingState.safetyViolations, 0);
  assert.equal(degraded.detectionState.operational, true);
  assert.ok(degraded.detectionState.mode.includes('Cached'));
});

test('Week 11 Days 61–63: 100-Departure Hindcast Study evaluates 100 runs honestly (wins/ties/losses), tracks 8 gap drops, and exports valid CSV', () => {
  const study = runHindcastBatch100({ page: 1, pageSize: 10 });
  assert.equal(study.scheduledCount, 108);
  assert.equal(study.droppedForGapsCount, 8);
  assert.equal(study.evaluatedCount, 100);
  assert.equal(study.rows.length, 10);
  assert.equal(study.pagination.totalPages, 10);

  // Honest outcomes: has wins, ties, AND losses
  assert.ok(study.summary.wins > 60);
  assert.ok(study.summary.ties > 5);
  assert.ok(study.summary.losses > 0);
  assert.equal(study.summary.wins + study.summary.ties + study.summary.losses, 100);
  assert.equal(study.summary.argosTotalBergExposures, 0);
  assert.ok(study.summary.staticTotalBergExposures > 0);
  assert.ok(study.summary.meanTimeSavedVsStaticHours > 0);

  const csv = exportHindcastCsv();
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 101, 'CSV must have 1 header + 100 departure rows');
  assert.ok(lines[0].startsWith('run_id,departure_date,year,season'));
});

test('Week 11 Days 64–65: Live CI Regression Gates and Hardening Audit all pass', () => {
  const gates = runCiRegressionGates();
  assert.equal(gates.length, 6);
  for (const g of gates) {
    assert.equal(g.passed, true, `CI gate failed: ${g.id} (${g.name}) -> ${g.measured}`);
  }
  const audit = getHardeningAndAuditReport();
  assert.equal(audit.allGatesPassed, true);
  assert.equal(audit.releaseTag, 'v2.0.0');
  assert.equal(audit.backupRestoreDrill.status, 'PASS');
});

test('Week 12 Days 67–72: Release v2.0 documentation, Final Report Markdown, and DATA_SOURCES Markdown validate cleanly', () => {
  const docs = getReleaseV2Documentation();
  assert.equal(docs.releaseTag, 'v2.0.0');
  assert.equal(docs.showcases.routes.length, 3);
  assert.equal(docs.showcases.scenes.length, 2);
  assert.equal(docs.demoScript.length, 5);
  assert.ok(docs.roadmapPhase2.length >= 4);
  assert.ok(docs.operationalDisclaimer.includes('DECISION-SUPPORT ONLY'));

  const reportMd = buildFinalReportMarkdown();
  assert.ok(reportMd.includes('ARGOS v2.0.0'));
  assert.ok(reportMd.includes('100 historical departures'));
  assert.ok(reportMd.includes('DECISION-SUPPORT ONLY'));

  const dsMd = buildDataSourcesMarkdown();
  assert.ok(dsMd.includes('AMSR2 ASI'));
  assert.ok(dsMd.includes('10.1594/PANGAEA.898399'));
});
