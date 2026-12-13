import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TWO_PI,
  normalizeAngleRad,
  angularLagBehindSweep,
  computeTargetPingIntensity,
  computeRadarSweepState,
} from './sarRadarSweep';

test('normalizeAngleRad wraps negative and >2PI angles into [0, 2PI)', () => {
  assert.equal(normalizeAngleRad(0), 0);
  assert.ok(Math.abs(normalizeAngleRad(-Math.PI / 2) - 1.5 * Math.PI) < 1e-9);
  assert.ok(Math.abs(normalizeAngleRad(TWO_PI + 0.5) - 0.5) < 1e-9);
  assert.equal(normalizeAngleRad(Number.NaN), 0);
});

test('computeRadarSweepState advances bearing smoothly and wraps cleanly over periodMs', () => {
  const s0 = computeRadarSweepState(0, { periodMs: 4000, swathPeriodMs: 5000 });
  const sQuarter = computeRadarSweepState(1000, { periodMs: 4000, swathPeriodMs: 5000 });
  const sWrap = computeRadarSweepState(4000, { periodMs: 4000, swathPeriodMs: 5000 });

  assert.equal(s0.bearingDeg, 0);
  assert.equal(sQuarter.bearingDeg, 90);
  assert.equal(sWrap.bearingDeg, 0);
  assert.ok(sQuarter.swathProgress > s0.swathProgress && sQuarter.swathProgress < 1);
  assert.ok(s0.angleRad >= 0 && s0.angleRad < TWO_PI);
});

test('computeTargetPingIntensity peaks at 1.0 on beam intersection and decays monotonically to 0', () => {
  const targetAngle = Math.PI / 3;
  const decayArc = Math.PI / 3; // 60 deg

  const atHit = computeTargetPingIntensity(targetAngle, targetAngle, decayArc);
  const slightlyAfter = computeTargetPingIntensity(targetAngle + 0.2, targetAngle, decayArc);
  const nearEnd = computeTargetPingIntensity(targetAngle + decayArc - 0.05, targetAngle, decayArc);
  const outsideTrail = computeTargetPingIntensity(targetAngle + decayArc + 0.1, targetAngle, decayArc);
  const justAhead = computeTargetPingIntensity(targetAngle - 0.1, targetAngle, decayArc);

  assert.equal(atHit, 1);
  assert.ok(slightlyAfter > nearEnd && nearEnd > 0);
  assert.equal(outsideTrail, 0);
  assert.equal(justAhead, 0);
  assert.ok(angularLagBehindSweep(0.1, TWO_PI - 0.1) < 0.25);
});
