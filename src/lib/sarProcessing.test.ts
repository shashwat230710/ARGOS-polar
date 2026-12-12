import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLeeFilter3x3,
  applyMedianFilter3x3,
  computeTilingScheme,
  dilateLandMask,
  generateCalibratedSarClip,
  sigma0ToDb,
} from './sarProcessing';

test('sigma0ToDb converts calibrated linear backscatter to decibels with safe bounds', () => {
  assert.equal(Number(sigma0ToDb(0.01).toFixed(2)), -20);
  assert.equal(Number(sigma0ToDb(0.1).toFixed(2)), -10);
  assert.equal(sigma0ToDb(0), -35);
  assert.equal(sigma0ToDb(100), 5);
});

test('Lee 3x3 and Median 3x3 speckle filters reduce speckle index vs raw clip', () => {
  const raw = generateCalibratedSarClip('S1A_TEST_01', 'prydz-bay', 'raw', 2.0, 96, 96);
  const lee = generateCalibratedSarClip('S1A_TEST_01', 'prydz-bay', 'lee3x3', 2.0, 96, 96);
  const med = generateCalibratedSarClip('S1A_TEST_01', 'prydz-bay', 'median3x3', 2.0, 96, 96);

  assert.ok(lee.metrics.speckleIndex < raw.metrics.speckleIndex, 'Lee filter must reduce speckle index');
  assert.ok(med.metrics.speckleIndex < raw.metrics.speckleIndex, 'Median filter must reduce speckle index');
  assert.ok(lee.metrics.enl > raw.metrics.enl, 'Lee filter must increase Equivalent Number of Looks');
  assert.equal(lee.targets.length, 20, 'Must extract 20 candidate bright iceberg targets');
});

test('dilateLandMask expands coastal buffer symmetrically', () => {
  const mask = new Uint8Array(25);
  mask[12] = 1; // center of 5x5
  const buf1 = dilateLandMask(mask, 5, 5, 1);
  const sum = buf1.reduce((acc, v) => acc + v, 0);
  assert.equal(sum, 5); // cross shape of radius 1
});

test('computeTilingScheme builds 512x512 tiles with 64-pixel overlap', () => {
  const tiles = computeTilingScheme(2048, 2048, 128, 128, 512, 64);
  assert.ok(tiles.length === 25, `Expected 5x5 tiles for 2048 with stride 448, got ${tiles.length}`);
  assert.equal(tiles[0].fullResX0, 0);
  assert.equal(tiles[1].fullResX0, 448); // 512 - 64 overlap
});

test('filter functions preserve flat constant fields without bias', () => {
  const flat = new Float32Array(25).fill(0.05);
  const lee = applyLeeFilter3x3(flat, 5, 5);
  const med = applyMedianFilter3x3(flat, 5, 5);
  assert.ok(Math.abs(lee[12] - 0.05) < 1e-6);
  assert.ok(Math.abs(med[12] - 0.05) < 1e-6);
});
