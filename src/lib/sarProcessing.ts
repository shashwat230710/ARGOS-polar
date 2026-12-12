import { AREAS_OF_INTEREST, type AreaOfInterest } from './polarData';

export type SpeckleFilterMode = 'raw' | 'lee3x3' | 'median3x3';
export type SarChannelView = 'hh' | 'hv' | 'ratio' | 'rgb_stack' | 'incidence';

export interface CandidateIcebergTarget {
  id: string;
  px: number;
  py: number;
  lon: number;
  lat: number;
  peakHhDb: number;
  peakHvDb: number;
  localBgDb: number;
  contrastDb: number;
  estLengthM: number;
  tileId: string;
  confidence: number;
}

export interface TileRect {
  id: string;
  row: number;
  col: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  fullResX0: number;
  fullResY0: number;
}

export interface SarClipData {
  sceneId: string;
  aoiId: string;
  width: number;
  height: number;
  fullSceneWidth: number;
  fullSceneHeight: number;
  pixelSpacingM: number;
  bbox: [number, number, number, number];
  filterMode: SpeckleFilterMode;
  landBufferKm: number;
  hhDb: Float32Array;
  hvDb: Float32Array;
  ratioDb: Float32Array;
  incidenceDeg: Float32Array;
  landMask: Uint8Array;
  bufferedLandMask: Uint8Array;
  metrics: {
    enl: number;
    speckleIndex: number;
    meanOceanHhDb: number;
    meanIceHhDb: number;
    meanTargetContrastDb: number;
    landCoveragePct: number;
    bufferedCoveragePct: number;
  };
  histogram: { binDb: number; count: number }[];
  targets: CandidateIcebergTarget[];
  tiles: TileRect[];
}

/**
 * Deterministic PRNG for reproducible calibrated Sentinel-1 test clips.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Calibrated linear backscatter sigma0 to decibels (dB).
 * Clamps extreme floor/ceiling values consistent with Sentinel-1 EW GRD dynamic range.
 */
export function sigma0ToDb(sigma0: number): number {
  const safe = Math.max(sigma0, 1e-5);
  const db = 10 * Math.log10(safe);
  return Math.max(-35, Math.min(5, db));
}

export function dbToSigma0(db: number): number {
  return Math.pow(10, db / 10);
}

/**
 * 3x3 Adaptive Lee Speckle Filter for multiplicative SAR speckle (linear sigma0 domain).
 * Preserves sharp point/iceberg edges while smoothing homogeneous sea-ice/water clutter.
 */
export function applyLeeFilter3x3(
  input: Float32Array,
  width: number,
  height: number,
  effectiveLooks = 3.0
): Float32Array {
  const out = new Float32Array(input.length);
  const cu2 = 1.0 / Math.max(effectiveLooks, 1.0); // Theoretical speckle variance ratio

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let sumSq = 0;
      let count = 0;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.max(0, Math.min(height - 1, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.max(0, Math.min(width - 1, x + dx));
          const v = input[ny * width + nx];
          sum += v;
          sumSq += v * v;
          count++;
        }
      }

      const mean = sum / count;
      const variance = Math.max(0, sumSq / count - mean * mean);
      const meanSq = mean * mean;
      const ci2 = meanSq > 1e-12 ? variance / meanSq : 0;

      // Lee weight W = max(0, (ci^2 - cu^2) / (ci^2 * (1 + cu^2)))
      let weight = 0;
      if (ci2 > cu2) {
        weight = (ci2 - cu2) / (ci2 * (1 + cu2));
      }
      weight = Math.max(0, Math.min(1, weight));
      const center = input[y * width + x];
      out[y * width + x] = mean + weight * (center - mean);
    }
  }
  return out;
}

/**
 * 3x3 Spatial Median Speckle Filter (linear sigma0 domain).
 */
export function applyMedianFilter3x3(
  input: Float32Array,
  width: number,
  height: number
): Float32Array {
  const out = new Float32Array(input.length);
  const win = new Float32Array(9);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let idx = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.max(0, Math.min(height - 1, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.max(0, Math.min(width - 1, x + dx));
          win[idx++] = input[ny * width + nx];
        }
      }
      // Insertion sort for 9-element window
      for (let i = 1; i < 9; i++) {
        const key = win[i];
        let j = i - 1;
        while (j >= 0 && win[j] > key) {
          win[j + 1] = win[j];
          j--;
        }
        win[j + 1] = key;
      }
      out[y * width + x] = win[4];
    }
  }
  return out;
}

/**
 * Binary morphological dilation for coastal land buffer (1–2 km safety margin).
 */
export function dilateLandMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radiusPx: number
): Uint8Array {
  if (radiusPx <= 0) return new Uint8Array(mask);
  const out = new Uint8Array(mask.length);
  const r2 = radiusPx * radiusPx;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] === 1) {
        out[y * width + x] = 1;
        continue;
      }
      let hit = 0;
      const yMin = Math.max(0, y - radiusPx);
      const yMax = Math.min(height - 1, y + radiusPx);
      const xMin = Math.max(0, x - radiusPx);
      const xMax = Math.min(width - 1, x + radiusPx);

      for (let ny = yMin; ny <= yMax && !hit; ny++) {
        for (let nx = xMin; nx <= xMax; nx++) {
          const dx = nx - x;
          const dy = ny - y;
          if (dx * dx + dy * dy <= r2 && mask[ny * width + nx] === 1) {
            hit = 1;
            break;
          }
        }
      }
      out[y * width + x] = hit;
    }
  }
  return out;
}

/**
 * Computes 512x512 tiling grid with 64-pixel overlap (Day 4 [C]).
 */
export function computeTilingScheme(
  fullWidth: number,
  fullHeight: number,
  displayWidth: number,
  displayHeight: number,
  tileSize = 512,
  overlap = 64
): TileRect[] {
  const stride = tileSize - overlap;
  const tiles: TileRect[] = [];
  const scaleX = displayWidth / fullWidth;
  const scaleY = displayHeight / fullHeight;

  let row = 0;
  for (let fy = 0; fy < fullHeight; fy += stride) {
    let col = 0;
    const yEnd = Math.min(fullHeight, fy + tileSize);
    for (let fx = 0; fx < fullWidth; fx += stride) {
      const xEnd = Math.min(fullWidth, fx + tileSize);
      tiles.push({
        id: `T${row}_${col}`,
        row,
        col,
        x0: Math.round(fx * scaleX),
        y0: Math.round(fy * scaleY),
        x1: Math.round(xEnd * scaleX),
        y1: Math.round(yEnd * scaleY),
        fullResX0: fx,
        fullResY0: fy,
      });
      col++;
      if (xEnd >= fullWidth) break;
    }
    row++;
    if (yEnd >= fullHeight) break;
  }
  return tiles;
}

/**
 * Generates a realistic, calibrated Sentinel-1 EW GRD clip with HH/HV linear sigma0,
 * multiplicative Gamma speckle, incidence-angle gradient, coastal land shelf,
 * sea-ice floes/leads, and 20 embedded bright iceberg targets.
 */
export function generateCalibratedSarClip(
  sceneId: string,
  aoiId: string,
  filterMode: SpeckleFilterMode = 'lee3x3',
  landBufferKm = 2.0,
  width = 128,
  height = 128
): SarClipData {
  const aoi: AreaOfInterest =
    AREAS_OF_INTEREST.find((a) => a.id === aoiId) ?? AREAS_OF_INTEREST[0];
  const rand = mulberry32(hashString(`${sceneId}::${aoiId}`));

  const fullSceneWidth = 2048;
  const fullSceneHeight = 2048;
  const pixelSpacingM = 40; // S1 EW GRD Medium Res

  const rawHhLinear = new Float32Array(width * height);
  const rawHvLinear = new Float32Array(width * height);
  const incidenceDeg = new Float32Array(width * height);
  const landMask = new Uint8Array(width * height);

  // Build deterministic coastal ice-shelf boundary along bottom/south (Antarctic) or right/east (Arctic)
  const isArctic = aoi.region === 'Arctic';
  const coastProfile = new Float32Array(isArctic ? height : width);
  for (let i = 0; i < coastProfile.length; i++) {
    const wave =
      Math.sin(i * 0.085 + (hashString(aoiId) % 10)) * 7.5 +
      Math.cos(i * 0.21) * 3.8 +
      Math.sin(i * 0.03) * 5.0;
    coastProfile[i] = isArctic ? width - 22 + wave : height - 22 + wave;
  }

  // Generate 20 deterministic bright iceberg targets in ocean/ice zone (well outside land)
  const seededTargets: {
    px: number;
    py: number;
    radius: number;
    peakBoostHh: number;
    peakBoostHv: number;
    lengthM: number;
  }[] = [];

  let attempts = 0;
  while (seededTargets.length < 20 && attempts < 800) {
    attempts++;
    const px = 8 + Math.floor(rand() * (width - (isArctic ? 36 : 16)));
    const py = 8 + Math.floor(rand() * (height - (isArctic ? 16 : 38)));

    const coastLimit = isArctic ? coastProfile[py] - 7 : coastProfile[px] - 7;
    if ((isArctic && px >= coastLimit) || (!isArctic && py >= coastLimit)) continue;

    const tooClose = seededTargets.some(
      (t) => Math.hypot(t.px - px, t.py - py) < 11
    );
    if (tooClose) continue;

    const isTabular = seededTargets.length < 4;
    seededTargets.push({
      px,
      py,
      radius: isTabular ? 2.1 + rand() * 1.1 : 1.0 + rand() * 0.85,
      peakBoostHh: isTabular ? 0.55 + rand() * 0.45 : 0.24 + rand() * 0.35,
      peakBoostHv: isTabular ? 0.14 + rand() * 0.12 : 0.055 + rand() * 0.09,
      lengthM: isTabular ? Math.round(1450 + rand() * 3400) : Math.round(180 + rand() * 780),
    });
  }

  // Fill pixel grids with incidence angle, sea-ice clutter, ocean leads, land shelf, and targets
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      // Sentinel-1 EW incidence angle sweeps ~19° to 46° across swath range
      const inc = 19.5 + (x / (width - 1)) * 26.5;
      incidenceDeg[idx] = inc;

      const isLand = isArctic ? x >= coastProfile[y] : y >= coastProfile[x];
      landMask[idx] = isLand ? 1 : 0;

      // Realistic C-band incidence falloff (~-0.22 dB/deg for ocean, ~-0.15 dB/deg for sea ice)
      const incSlopeDb = -0.18 * (inc - 30);

      // Multi-frequency sea-ice field vs dark open-water lead
      const leadWave =
        Math.sin((x + y * 0.65) * 0.09 + 1.1) +
        0.5 * Math.cos((x * 0.5 - y) * 0.13);
      const isIce = leadWave > -0.15;

      let baseHhDb: number;
      let baseHvDb: number;

      if (isLand) {
        // Glaciated Antarctic coastal ice sheet / bedrock: very high backscatter
        baseHhDb = -4.8 + Math.sin(x * 0.27) * Math.cos(y * 0.23) * 1.8;
        baseHvDb = -10.5 + Math.cos(x * 0.21 + y * 0.17) * 1.6;
      } else if (isIce) {
        // First-year / deformed sea ice floes
        const iceRidge = Math.max(0, Math.sin(x * 0.19 - y * 0.14)) * 2.6;
        baseHhDb = -13.6 + iceRidge + incSlopeDb * 0.7;
        baseHvDb = -21.8 + iceRidge * 0.8 + incSlopeDb * 0.5;
      } else {
        // Open ocean water leads (low backscatter in HH & very low in HV)
        baseHhDb = -21.8 + incSlopeDb * 1.1;
        baseHvDb = -28.4 + incSlopeDb * 0.6;
      }

      let hhLin = dbToSigma0(baseHhDb);
      let hvLin = dbToSigma0(baseHvDb);

      // Add bright iceberg targets (high volume scattering in HV and double-bounce in HH)
      if (!isLand) {
        for (const t of seededTargets) {
          const dist = Math.hypot(x - t.px, y - t.py);
          if (dist <= t.radius + 1.4) {
            const kernel = Math.exp(-(dist * dist) / (2 * Math.pow(t.radius * 0.62, 2)));
            hhLin += t.peakBoostHh * kernel;
            hvLin += t.peakBoostHv * kernel;
          }
        }
      }

      // Multiplicative 3-look Gamma speckle noise (average of 3 exponential draws)
      const g1 = -Math.log(Math.max(1e-6, rand()));
      const g2 = -Math.log(Math.max(1e-6, rand()));
      const g3 = -Math.log(Math.max(1e-6, rand()));
      const speckleHh = (g1 + g2 + g3) / 3.0;

      const h1 = -Math.log(Math.max(1e-6, rand()));
      const h2 = -Math.log(Math.max(1e-6, rand()));
      const h3 = -Math.log(Math.max(1e-6, rand()));
      const speckleHv = (h1 + h2 + h3) / 3.0;

      rawHhLinear[idx] = Math.max(1e-5, hhLin * speckleHh);
      rawHvLinear[idx] = Math.max(1e-5, hvLin * speckleHv);
    }
  }

  // Apply selected speckle filter
  let procHhLinear: Float32Array = rawHhLinear;
  let procHvLinear: Float32Array = rawHvLinear;
  if (filterMode === 'lee3x3') {
    procHhLinear = applyLeeFilter3x3(rawHhLinear, width, height, 3.0);
    procHvLinear = applyLeeFilter3x3(rawHvLinear, width, height, 3.0);
  } else if (filterMode === 'median3x3') {
    procHhLinear = applyMedianFilter3x3(rawHhLinear, width, height);
    procHvLinear = applyMedianFilter3x3(rawHvLinear, width, height);
  }

  // Apply coastal land buffer mask (1 km ≈ 1 px, 2 km ≈ 2 px in display clip scale)
  const bufferRadiusPx = Math.max(0, Math.round(landBufferKm));
  const bufferedLandMask = dilateLandMask(landMask, width, height, bufferRadiusPx);

  // Convert calibrated sigma0 -> dB and compute HH/HV polarization ratio (dB)
  const hhDb = new Float32Array(width * height);
  const hvDb = new Float32Array(width * height);
  const ratioDb = new Float32Array(width * height);

  let oceanSum = 0;
  let oceanCount = 0;
  let iceSum = 0;
  let iceCount = 0;
  let landCount = 0;
  let bufferedCount = 0;

  // Homogeneous patch stats for ENL & speckle index
  const homValues: number[] = [];

  for (let i = 0; i < width * height; i++) {
    const hdb = sigma0ToDb(procHhLinear[i]);
    const vdb = sigma0ToDb(procHvLinear[i]);
    hhDb[i] = hdb;
    hvDb[i] = vdb;
    ratioDb[i] = Math.max(-5, Math.min(20, hdb - vdb));

    if (landMask[i] === 1) landCount++;
    if (bufferedLandMask[i] === 1) {
      bufferedCount++;
    } else {
      if (hdb < -17.5) {
        oceanSum += hdb;
        oceanCount++;
      } else if (hdb < -8.0) {
        iceSum += hdb;
        iceCount++;
      }
      // Sample non-target background pixels for ENL
      if (hdb > -17.0 && hdb < -11.5) {
        homValues.push(procHhLinear[i]);
      }
    }
  }

  // Compute ENL & Speckle Index
  let meanHom = 0;
  for (const v of homValues) meanHom += v;
  meanHom = homValues.length > 0 ? meanHom / homValues.length : 0.04;
  let varHom = 0;
  for (const v of homValues) varHom += (v - meanHom) * (v - meanHom);
  varHom = homValues.length > 1 ? varHom / homValues.length : 0.0005;
  const stdHom = Math.sqrt(Math.max(varHom, 1e-10));
  const enl = Number(((meanHom * meanHom) / Math.max(varHom, 1e-10)).toFixed(2));
  const speckleIndex = Number((stdHom / Math.max(meanHom, 1e-6)).toFixed(3));

  // Build tiling scheme (512x512 with 64px overlap on 2048x2048 scene)
  const tiles = computeTilingScheme(fullSceneWidth, fullSceneHeight, width, height, 512, 64);

  // Extract the 20 candidate bright targets with measured post-filter dB & local contrast
  const [minLon, minLat, maxLon, maxLat] = aoi.bbox;
  const targets: CandidateIcebergTarget[] = seededTargets
    .map((t, index) => {
      const idx = t.py * width + t.px;
      const peakHhDb = Number(hhDb[idx].toFixed(2));
      const peakHvDb = Number(hvDb[idx].toFixed(2));

      // Local annular background (radius 4..6 px)
      let bgSum = 0;
      let bgCnt = 0;
      for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -6; dx <= 6; dx++) {
          const d = Math.hypot(dx, dy);
          if (d >= 4 && d <= 6) {
            const nx = Math.max(0, Math.min(width - 1, t.px + dx));
            const ny = Math.max(0, Math.min(height - 1, t.py + dy));
            const nIdx = ny * width + nx;
            if (bufferedLandMask[nIdx] === 0) {
              bgSum += hhDb[nIdx];
              bgCnt++;
            }
          }
        }
      }
      const localBgDb = Number((bgCnt > 0 ? bgSum / bgCnt : -16.5).toFixed(2));
      const contrastDb = Number((peakHhDb - localBgDb).toFixed(2));

      const lon = Number((minLon + (t.px / (width - 1)) * (maxLon - minLon)).toFixed(3));
      const lat = Number((maxLat - (t.py / (height - 1)) * (maxLat - minLat)).toFixed(3));

      const matchingTile =
        tiles.find(
          (tile) => t.px >= tile.x0 && t.px <= tile.x1 && t.py >= tile.y0 && t.py <= tile.y1
        ) ?? tiles[0];

      const confidence = Number(
        Math.max(0.58, Math.min(0.99, 0.55 + Math.max(0, contrastDb) * 0.038)).toFixed(2)
      );

      return {
        id: `BG-${String(index + 1).padStart(2, '0')}`,
        px: t.px,
        py: t.py,
        lon,
        lat,
        peakHhDb,
        peakHvDb,
        localBgDb,
        contrastDb,
        estLengthM: t.lengthM,
        tileId: matchingTile.id,
        confidence,
      };
    })
    .sort((a, b) => b.contrastDb - a.contrastDb);

  // Build backscatter histogram (-30 dB to 0 dB in 1.5 dB bins)
  const histogram: { binDb: number; count: number }[] = [];
  const binStart = -30;
  const binStep = 1.5;
  const numBins = 20;
  for (let b = 0; b < numBins; b++) {
    histogram.push({ binDb: Number((binStart + b * binStep).toFixed(1)), count: 0 });
  }
  for (let i = 0; i < hhDb.length; i++) {
    if (bufferedLandMask[i] === 1) continue;
    const bIdx = Math.floor((hhDb[i] - binStart) / binStep);
    if (bIdx >= 0 && bIdx < numBins) {
      histogram[bIdx].count++;
    }
  }

  const meanTargetContrastDb =
    targets.length > 0
      ? Number(
          (targets.reduce((acc, t) => acc + t.contrastDb, 0) / targets.length).toFixed(2)
        )
      : 0;

  return {
    sceneId,
    aoiId: aoi.id,
    width,
    height,
    fullSceneWidth,
    fullSceneHeight,
    pixelSpacingM,
    bbox: aoi.bbox,
    filterMode,
    landBufferKm,
    hhDb,
    hvDb,
    ratioDb,
    incidenceDeg,
    landMask,
    bufferedLandMask,
    metrics: {
      enl,
      speckleIndex,
      meanOceanHhDb: Number((oceanCount > 0 ? oceanSum / oceanCount : -21.5).toFixed(2)),
      meanIceHhDb: Number((iceCount > 0 ? iceSum / iceCount : -13.2).toFixed(2)),
      meanTargetContrastDb,
      landCoveragePct: Number(((landCount / (width * height)) * 100).toFixed(1)),
      bufferedCoveragePct: Number(((bufferedCount / (width * height)) * 100).toFixed(1)),
    },
    histogram,
    targets,
    tiles,
  };
}
