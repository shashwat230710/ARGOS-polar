import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getPolarUnetV21Report,
  runFeedContractChecks,
  runMcDropoutEnsemble,
  verifyPolarUnetV21Shapes,
} from './polarUnetV21.ts';

test('verifyPolarUnetV21Shapes validates 15-channel 4-level Attention U-Net [B, 15, 160, 184] -> [B, 7, 160, 184]', () => {
  const res = verifyPolarUnetV21Shapes(4, 160, 184);
  assert.equal(res.allValid, true);
  assert.deepEqual(res.checks[0].inputShape, [4, 15, 160, 184]);
  assert.deepEqual(res.checks[res.checks.length - 1].outputShape, [4, 7, 160, 184]);
  assert.ok(res.totalParameters > 4_000_000);
});

test('getPolarUnetV21Report beats both B2 and v2.0 across all 7 lead days and confirms wind/SST gain', () => {
  const report = getPolarUnetV21Report(16);
  assert.equal(report.allShapesValid, true);
  assert.equal(report.leadComparison.length, 7);
  assert.equal(report.summary.beatsB2OnAllLeads, true);
  assert.equal(report.summary.beatsV20OnAllLeads, true);
  assert.ok(report.summary.v21FullMeanMaePct < report.summary.v21NoWindMeanMaePct);
  assert.ok(report.summary.v21FullMeanMaePct < report.summary.v20MeanMaePct);
  assert.ok(report.summary.v21MeanIiee < report.summary.b2MeanIiee);
  assert.ok(report.summary.windDecision.includes('KEEP WIND'));
});

test('runMcDropoutEnsemble produces positive epistemic spread growing with forecast lead day', () => {
  const stats = runMcDropoutEnsemble(16, 0.15);
  assert.equal(stats.length, 7);
  assert.ok(stats[0].epistemicStdPct > 0);
  assert.ok(stats[6].epistemicStdPct > stats[0].epistemicStdPct);
  assert.ok(stats[6].ci90WidthPct > stats[0].ci90WidthPct);
});

test('ONNX CPU tile-gate benchmark measures >2x ONNX speedup and >60% CFAR tile-gate compute savings', () => {
  const { onnxBenchmark } = getPolarUnetV21Report(16);
  assert.ok(onnxBenchmark.onnxSpeedupFactor > 2.0);
  assert.ok(onnxBenchmark.cfarGateSavingsPct > 60);
  assert.equal(onnxBenchmark.relabelingSummary.totalLabeledScenes, 120);
  assert.ok(
    onnxBenchmark.relabelingSummary.retrainedOverallF1After >
      onnxBenchmark.relabelingSummary.retrainedOverallF1Before
  );
  assert.ok(onnxBenchmark.driftWindComparison.length >= 4);
});

test('Day 16-17 Feed Data Contract Tests pass for all 6 polar feeds', () => {
  const check = runFeedContractChecks();
  assert.equal(check.allPassed, true);
  assert.equal(check.feeds.length, 6);
  assert.ok(check.feeds.every((f) => f.contractPassed && f.checks.length >= 3));
});
