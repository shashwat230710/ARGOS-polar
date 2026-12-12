import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSeaIceBaselines, formatBaselinesCsv } from './baselines';

test('computeSeaIceBaselines scores B0, B1, B2 for lead days 1..7 on 2021+ split', () => {
  const res = computeSeaIceBaselines('all', 0.82);
  assert.equal(res.rows.length, 7);
  assert.ok(res.sampleDays > 1500, 'Should evaluate 5-year 2021-2025 verification split');

  // Error should grow monotonically with lead day for persistence B0
  for (let i = 1; i < res.rows.length; i++) {
    assert.ok(
      res.rows[i].b0MaePct > res.rows[i - 1].b0MaePct,
      `B0 MAE should grow from day ${i} to ${i + 1}`
    );
  }

  // Damped Anomaly Persistence (B2) should beat raw Persistence (B0) on multi-day leads (+4d..+7d)
  const day7 = res.rows[6];
  assert.ok(
    day7.b2MaePct < day7.b0MaePct,
    `Expected B2 (${day7.b2MaePct}%) to beat B0 (${day7.b0MaePct}%) at +7d`
  );
  assert.ok(
    res.summary.meanB2Mae < res.summary.meanB0Mae,
    'Mean B2 MAE should beat mean B0 MAE'
  );
});

test('formatBaselinesCsv outputs valid 8-line CSV table', () => {
  const res = computeSeaIceBaselines('djf', 0.80);
  const csv = formatBaselinesCsv(res);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 8);
  assert.ok(lines[0].startsWith('lead_day,b0_mae_pct'));
});
