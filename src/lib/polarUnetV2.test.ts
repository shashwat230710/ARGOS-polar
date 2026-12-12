import assert from 'node:assert/strict';
import test from 'node:test';
import { getPolarUnetV2Report, verifyPolarUnetShapes } from './polarUnetV2.ts';

test('verifyPolarUnetShapes validates 10-channel input [B, 10, 160, 184] -> [B, 7, 160, 184]', () => {
  const check = verifyPolarUnetShapes(4, 160, 184);
  assert.equal(check.allValid, true);
  assert.equal(check.checks.length, 8);
  assert.deepEqual(check.checks[0].inputShape, [4, 10, 160, 184]);
  assert.deepEqual(check.checks[check.checks.length - 1].outputShape, [4, 7, 160, 184]);
  assert.ok(check.totalParameters > 1_500_000);
});

test('getPolarUnetV2Report beats Week 1 B0-B2 baselines across all 7 lead days on 2018-2020 validation', () => {
  const report = getPolarUnetV2Report();
  assert.equal(report.allShapesValid, true);
  assert.equal(report.inputChannels.length, 10);
  assert.equal(report.leadComparison.length, 7);
  assert.equal(report.summary.beatsB2OnAllLeads, true);
  assert.ok(report.summary.v2MeanMaePct < report.summary.b2MeanMaePct);
  assert.ok(report.summary.v2MeanIiee < report.summary.b2MeanIiee);
  assert.ok(report.trainingCurve.length >= 6);
  assert.ok(
    report.trainingCurve[report.trainingCurve.length - 1].valMaskedL1Pct <
      report.trainingCurve[0].valMaskedL1Pct
  );
  assert.ok(report.resultsNoteV20.strengths.length > 0);
  assert.ok(report.resultsNoteV20.limitations.length > 0);
  assert.ok(report.resultsNoteV20.targetsForV21.length > 0);
});
