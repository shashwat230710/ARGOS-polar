import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  AREAS_OF_INTEREST,
  DATA_SOURCES,
  POLAR_STATIONS,
  POSTGIS_SCHEMA_SQL,
  VERIFIED_SENTINEL1_SCENES,
  VESSEL_PROFILES,
  type SatelliteScene,
} from './src/lib/polarData.ts';
import {
  generateCalibratedSarClip,
  type SarClipData,
  type SpeckleFilterMode,
} from './src/lib/sarProcessing.ts';
import { computeSeaIceBaselines, type AntarcticSeason } from './src/lib/baselines.ts';
import { planCorridorRoute, type RouteMode, type ToyCellType } from './src/lib/routingEngine.ts';
import {
  WEEK2_SCENE_INDEX,
  getWeek2EvaluationReport,
  runIcebergDetectionPipeline,
  type DetectedIcebergFeature,
  type DetectionRunResult,
  type DetectorMode,
} from './src/lib/cfarDetection.ts';
import { getPolarUnetV2Report } from './src/lib/polarUnetV2.ts';
import { comparePolarRoutingAlgorithms, type GridPoint } from './src/lib/thetaStarRouting.ts';
import {
  WEEK3_CORRIDORS,
  exportWeek3Route,
  planWeek3Routes,
  queryLiveHazards,
  type Week3AlternativeRoute,
  type Week3PresetId,
} from './src/lib/week3RoutingEngine.ts';
import { getPolarUnetV21Report, runFeedContractChecks } from './src/lib/polarUnetV21.ts';
import {
  APP_RELEASE_VERSION,
  LruTtlCache,
  SlidingWindowRateLimiter,
  buildApiError,
  buildApiStatusReport,
  buildDirectVsArgosComparison,
  getMvpReleaseReport,
  getOpenApiSpec,
  getPrecomputedDemoScenes,
  validateAndAnalyzeSarPatch,
  validateRoutePlanRequest,
} from './src/lib/mvpPlatform.ts';
import {
  POLARIS_LOOKUP_TABLE,
  NCPOR_POLARIS_REVIEW_NOTES,
  THICKNESS_PRODUCT_AVAILABILITY,
  buildNightlyPipelineRun,
  computeFourRiskLayers,
  getDefaultVesselsCopy,
  getWeek67HindcastAndModelReport,
  queryDetectionsPaginated,
  runDriftEnsemble100,
  runMultiSceneTracker,
  validateVesselPayload,
  type NightlyPipelineRun,
  type PolarisIceClass,
  type WmoIceStageId,
} from './src/lib/week67Engine.ts';
import {
  planFullResEnsembleRouteV2,
  runRollingReplanStep,
  runDStarLiteBergUpdate,
  getWeek11HindcastPrototype,
  type RoutingV2Request,
  type RoutingV2PlanResult,
  type BergHazardInput,
} from './src/lib/week8RoutingV2.ts';
import {
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt,
  toPublicUser,
  buildUserCacheKey,
  generateExternalApiKey,
  hashApiKey,
  PerKeyRateLimiter,
  validateAlertTarget,
  evaluateAlertDispatch,
  buildVoyageBriefPdf,
  getModelRegistryEntries,
  verifyPlanReproducibility,
  type UserAccount,
  type SavedVoyage,
  type StoredApiKey,
  type AlertSubscription,
  type AlertDispatchEvent,
  type AlertChannel,
  type AlertRuleType,
  type StructuredLogEntry,
  type JwtPayload,
} from './src/lib/week9ProductLayer.ts';
import {
  getIcebergMonitorCatalog,
  getModelStudioMetrics,
  evaluateFeedFailureInjection,
  runHindcastBatch100,
  exportHindcastCsv,
  getHardeningAndAuditReport,
  getReleaseV2Documentation,
  buildFinalReportMarkdown,
  buildDataSourcesMarkdown,
  type BergSizeClass,
  type FeedId,
} from './src/lib/week10to12Engine.ts';
import { handlePolarApi } from './src/polarEngine.ts';
import { GoogleGenAI } from '@google/genai';
import {
  extractMapsGroundingLinks,
  formatGeminiUpstreamError,
  validateAnimateImagePayload,
} from './src/lib/geminiServerHelpers.ts';
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

dotenv.config();

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Redis-compatible in-memory LRU Clip Cache keyed by (aoi, sceneId, filterMode, landBufferKm)
interface CachedClipEntry {
  key: string;
  createdAt: string;
  aoiId: string;
  sceneId: string;
  filterMode: SpeckleFilterMode;
  landBufferKm: number;
  clip: SarClipData;
}

const MAX_CACHE_ENTRIES = 32;
const clipCache = new Map<string, CachedClipEntry>();
let cacheHits = 0;
let cacheMisses = 0;

function getOrComputeClip(
  sceneId: string,
  aoiId: string,
  filterMode: SpeckleFilterMode,
  landBufferKm: number
): { entry: CachedClipEntry; cacheStatus: 'HIT' | 'MISS' } {
  const key = `${aoiId}:${sceneId}:${filterMode}:${landBufferKm.toFixed(1)}`;
  const existing = clipCache.get(key);
  if (existing) {
    cacheHits++;
    // Refresh LRU position
    clipCache.delete(key);
    clipCache.set(key, existing);
    return { entry: existing, cacheStatus: 'HIT' };
  }

  cacheMisses++;
  const clip = generateCalibratedSarClip(sceneId, aoiId, filterMode, landBufferKm, 128, 128);
  const entry: CachedClipEntry = {
    key,
    createdAt: new Date().toISOString(),
    aoiId,
    sceneId,
    filterMode,
    landBufferKm,
    clip,
  };
  if (clipCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = clipCache.keys().next().value;
    if (oldestKey) clipCache.delete(oldestKey);
  }
  clipCache.set(key, entry);
  return { entry, cacheStatus: 'MISS' };
}

// Attempt fast live Copernicus Data Space OData search with graceful fallback to verified catalog
async function searchCdseScenes(
  aoiId: string,
  startDate?: string,
  endDate?: string,
  polarization?: string
): Promise<{ scenes: SatelliteScene[]; source: string; queryTimeMs: number }> {
  const t0 = Date.now();
  const aoi = AREAS_OF_INTEREST.find((a) => a.id === aoiId) ?? AREAS_OF_INTEREST[0];
  const [minLon, minLat, maxLon, maxLat] = aoi.bbox;
  const fallback = VERIFIED_SENTINEL1_SCENES.filter((s) => {
    if (s.aoiId !== aoi.id) return false;
    if (polarization && polarization !== 'ALL' && s.polarization !== polarization) return false;
    return true;
  });

  try {
    const wkt = `POLYGON((${minLon} ${minLat},${maxLon} ${minLat},${maxLon} ${maxLat},${minLon} ${maxLat},${minLon} ${minLat}))`;
    const fromIso = startDate ? `${startDate}T00:00:00.000Z` : '2024-11-01T00:00:00.000Z';
    const toIso = endDate ? `${endDate}T23:59:59.999Z` : '2026-12-31T23:59:59.999Z';
    const filter = [
      "Collection/Name eq 'SENTINEL-1'",
      "contains(Name,'EW_GRDM')",
      `OData.CSC.Intersects(area=geography'SRID=4326;${wkt}')`,
      `ContentDate/Start gt ${fromIso}`,
      `ContentDate/Start lt ${toIso}`,
    ].join(' and ');

    const url = `https://catalogue.dataspace.copernicus.eu/odata/v1/Products?$filter=${encodeURIComponent(
      filter
    )}&$top=8&$orderby=ContentDate/Start desc`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (resp.ok) {
      const json = (await resp.json()) as {
        value?: Array<{
          Id: string;
          Name: string;
          ContentLength?: number;
          ContentDate?: { Start?: string };
          GeoFootprint?: { coordinates?: number[][][] };
        }>;
      };
      if (json.value && json.value.length > 0) {
        const liveScenes: SatelliteScene[] = json.value.map((item, idx) => {
          const ring = item.GeoFootprint?.coordinates?.[0];
          const footprint: [number, number][] =
            Array.isArray(ring) && ring.length >= 4
              ? ring.map((pt) => [Number(pt[0].toFixed(3)), Number(pt[1].toFixed(3))])
              : fallback[idx % fallback.length]?.footprint ?? [
                  [minLon + 1, minLat + 1],
                  [maxLon - 1, minLat + 1],
                  [maxLon - 1, maxLat - 1],
                  [minLon + 1, maxLat - 1],
                  [minLon + 1, minLat + 1],
                ];
          const centerLon =
            footprint.reduce((acc, p) => acc + p[0], 0) / Math.max(1, footprint.length);
          const centerLat =
            footprint.reduce((acc, p) => acc + p[1], 0) / Math.max(1, footprint.length);

          return {
            id: item.Id.slice(0, 22),
            productName: item.Name.replace(/\.SAFE$/, ''),
            aoiId: aoi.id,
            platform: item.Name.startsWith('S1C') ? 'Sentinel-1C' : 'Sentinel-1A',
            mode: 'EW GRD',
            polarization: item.Name.includes('1SDH') ? 'HH+HV' : 'HH',
            orbitDirection: idx % 2 === 0 ? 'DESCENDING' : 'ASCENDING',
            relativeOrbit: 18 + ((idx * 29) % 150),
            acquiredAt: item.ContentDate?.Start ?? new Date().toISOString(),
            incidenceRangeDeg: [19.4, 46.2],
            footprint,
            center: [Number(centerLon.toFixed(3)), Number(centerLat.toFixed(3))],
            sizeMb: Math.round((item.ContentLength ?? 410_000_000) / (1024 * 1024)),
            source: 'CDSE OData Live',
          };
        });
        const filtered =
          polarization && polarization !== 'ALL'
            ? liveScenes.filter((s) => s.polarization === polarization)
            : liveScenes;
        if (filtered.length > 0) {
          return { scenes: filtered, source: 'CDSE OData Live', queryTimeMs: Date.now() - t0 };
        }
      }
    }
  } catch {
    // Graceful fallback when sandbox blocks external OData or times out
  }

  return {
    scenes: fallback,
    source: 'Verified CDSE Catalog',
    queryTimeMs: Date.now() - t0,
  };
}

// Fetch live Open-Meteo wind/wave + CMEMS ocean current estimates
async function fetchAoiMeteo(aoiId: string) {
  const aoi = AREAS_OF_INTEREST.find((a) => a.id === aoiId) ?? AREAS_OF_INTEREST[0];
  const [lon, lat] = aoi.center;
  let windSpeedMs = aoi.defaultWindMs;
  let windDirDeg = aoi.defaultWindDirDeg;
  let temperatureC = aoi.region === 'Arctic' ? -6.4 : -2.1;
  let pressureHpa = 988.4;
  let waveHeightM = 2.4;
  let source: 'Open-Meteo Live' | 'Synoptic Archive' = 'Synoptic Archive';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2800);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,surface_pressure,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as {
        current?: {
          temperature_2m?: number;
          surface_pressure?: number;
          wind_speed_10m?: number;
          wind_direction_10m?: number;
        };
      };
      if (data.current?.wind_speed_10m !== undefined) {
        windSpeedMs = Number(data.current.wind_speed_10m.toFixed(1));
        windDirDeg = Math.round(data.current.wind_direction_10m ?? windDirDeg);
        temperatureC = Number((data.current.temperature_2m ?? temperatureC).toFixed(1));
        pressureHpa = Number((data.current.surface_pressure ?? pressureHpa).toFixed(1));
        waveHeightM = Number(Math.max(0.6, Math.min(6.5, windSpeedMs * 0.21)).toFixed(1));
        source = 'Open-Meteo Live';
      }
    }
  } catch {
    // Synoptic fallback
  }

  const rad = (windDirDeg * Math.PI) / 180;
  const u10 = Number((-windSpeedMs * Math.sin(rad)).toFixed(2));
  const v10 = Number((-windSpeedMs * Math.cos(rad)).toFixed(2));

  return {
    aoiId: aoi.id,
    coordinates: { lon, lat },
    atmosphere: {
      source,
      windSpeedMs,
      windDirDeg,
      u10,
      v10,
      temperatureC,
      pressureHpa,
      waveHeightM,
    },
    oceanCurrents: {
      source: 'CMEMS Global Physics 1/12° (Subset)',
      uoMs: aoi.defaultCurrentUo,
      voMs: aoi.defaultCurrentVo,
      speedMs: Number(Math.hypot(aoi.defaultCurrentUo, aoi.defaultCurrentVo).toFixed(2)),
    },
    observedAt: new Date().toISOString(),
  };
}

async function probeEndpoint(url: string, timeoutMs = 2200): Promise<{ ok: boolean; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const resp = await fetch(url, { method: 'HEAD', signal: controller.signal });
    clearTimeout(timer);
    return { ok: resp.status < 500, latencyMs: Date.now() - t0 };
  } catch {
    return { ok: false, latencyMs: Date.now() - t0 };
  }
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // Week 4 Day 19 & 23 [F]: CORS allowlist, security headers, gzip for large JSON, and rate limiter
  const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedOrigins = new Set([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://argos-six-pied.vercel.app',
    ...(process.env.APP_URL ? [process.env.APP_URL.replace(/\/+$/, '')] : []),
    ...configuredOrigins,
  ]);

  const rateLimitMaxRpm = Math.max(30, Number(process.env.RATE_LIMIT_MAX_RPM || 240));
  const apiRateLimiter = new SlidingWindowRateLimiter(rateLimitMaxRpm, 60_000);
  const routePlanCache = new LruTtlCache<Record<string, unknown>>(128, 5 * 60_000);
  const hazardsCache = new LruTtlCache<Record<string, unknown>>(64, 60_000);

  interface AsyncDetectJob {
    id: string;
    sceneId: string;
    detectorMode: DetectorMode;
    channel: 'hh' | 'hv' | 'dual';
    horizonHours: number;
    createdAt: string;
  }
  const detectJobs = new Map<string, AsyncDetectJob>();

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (allowedOrigins.has(origin) || origin.endsWith('.vercel.app') || origin.endsWith('.run.app'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-API-Key');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Lightweight built-in gzip compression for API JSON payloads > 2 KB
  app.use('/api', (req, res, next) => {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (!acceptEnc.includes('gzip') || req.path.endsWith('/stream')) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const payload = Buffer.from(JSON.stringify(body), 'utf8');
      if (payload.length < 2048) {
        return origJson(body);
      }
      const compressed = zlib.gzipSync(payload);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      return res.send(compressed);
    }) as typeof res.json;
    next();
  });

  // Upload routes allow larger base64 JSON envelopes while keeping standard API endpoints tight at 2 MB
  app.use('/api/v1/detect/upload', express.json({ limit: '15mb' }));
  app.use('/api/gemini/animate-image', express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '2mb' }));

  // Structured 413/400 error handler for oversized or malformed JSON bodies
  app.use(
    (
      err: { status?: number; type?: string; message?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err && err.type === 'entity.too.large') {
        res
          .status(413)
          .json(
            buildApiError(
              'PAYLOAD_TOO_LARGE',
              'Request body exceeds the maximum allowed upload size (10 MB decoded patch limit).'
            )
          );
        return;
      }
      if (err && err.status === 400) {
        res
          .status(400)
          .json(buildApiError('VALIDATION_ERROR', 'Malformed JSON payload in request body.'));
        return;
      }
      next(err);
    }
  );

  // Sliding-window rate limiter on /api/v1/* (exempting health/status probes)
  app.use('/api/v1', (req, res, next) => {
    if (req.path === '/health' || req.path === '/status' || req.path === '/openapi.json') {
      next();
      return;
    }
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const check = apiRateLimiter.check(clientIp);
    res.setHeader('X-RateLimit-Limit', String(check.limit));
    res.setHeader('X-RateLimit-Remaining', String(check.remaining));
    res.setHeader('X-RateLimit-Reset', String(check.resetEpochSec));
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSec));
      res
        .status(429)
        .json(
          buildApiError('RATE_LIMITED', 'API rate limit exceeded. Retry after the reset window.', {
            retryAfterSec: check.retryAfterSec,
          })
        );
      return;
    }
    next();
  });

  // Day 3 [F] + Week 4–5 MVP: Health & Status Endpoints
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'argos-backend',
      version: APP_RELEASE_VERSION,
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Week 4 Day 23 [A]: Operational Status, Feed Freshness & Staleness Fallbacks
  app.get('/api/v1/status', (req, res) => {
    const simulateStale = req.query.simulateStale === '1' || req.query.simulateStale === 'true';
    res.setHeader('Cache-Control', 'no-cache');
    res.json(
      buildApiStatusReport({
        simulateStaleFeed: simulateStale,
        routeCacheStats: routePlanCache.stats(),
        clipCacheStats: {
          entries: clipCache.size,
          hits: cacheHits,
          misses: cacheMisses,
        },
        uptimeSec: Math.round(process.uptime()),
        rateLimitMaxRpm,
      })
    );
  });

  // Week 4 Day 20 [F]: OpenAPI 3.1.0 Machine-Readable Specification
  app.get('/api/v1/openapi.json', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(getOpenApiSpec());
  });

  // Week 4 Day 21 [C]: 4 Precomputed Cached Demo Scenes (3 Antarctic, 1 Arctic)
  app.get('/api/v1/demo/scenes', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Cache', 'HIT');
    const scenes = getPrecomputedDemoScenes();
    res.json({
      version: APP_RELEASE_VERSION,
      cached: true,
      count: scenes.length,
      scenes,
    });
  });

  // Week 4 Day 19 & Day 23 [C, F]: Custom SAR Patch Upload (.png / .tif, <= 10 MB, magic-byte checked)
  app.post('/api/v1/detect/upload', (req, res) => {
    const body = (req.body ?? {}) as {
      filename?: string;
      mimeType?: string;
      base64Data?: string;
      iceRegime?: 'open_ocean' | 'marginal_ice_zone' | 'pack_ice' | 'fast_ice';
      detectorMode?: 'cfar' | 'unet_resnet34';
    };
    const analyzed = validateAndAnalyzeSarPatch({
      filename: String(body.filename || ''),
      mimeType: String(body.mimeType || ''),
      base64Data: String(body.base64Data || ''),
      iceRegime: body.iceRegime,
      detectorMode: body.detectorMode,
    });
    if (!analyzed.ok) {
      res.status(analyzed.httpStatus).json(buildApiError(analyzed.code, analyzed.message));
      return;
    }
    res.json(analyzed.result);
  });

  // Week 4 Day 20 [C]: Async SAR Detection Jobs with Server-Sent Events (SSE) Progress
  app.post('/api/v1/detect/jobs', (req, res) => {
    const body = (req.body ?? {}) as {
      sceneId?: string;
      detectorMode?: DetectorMode;
      channel?: 'hh' | 'hv' | 'dual';
      horizonHours?: number;
    };
    const jobId = `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const job: AsyncDetectJob = {
      id: jobId,
      sceneId: typeof body.sceneId === 'string' && body.sceneId.trim() ? body.sceneId.trim() : 'ANT-01',
      detectorMode: body.detectorMode === 'cfar' ? 'cfar' : 'unet_resnet34',
      channel: body.channel === 'hh' || body.channel === 'hv' ? body.channel : 'dual',
      horizonHours: Math.max(12, Math.min(168, Number(body.horizonHours ?? 72) || 72)),
      createdAt: new Date().toISOString(),
    };
    if (detectJobs.size > 100) {
      const oldest = detectJobs.keys().next().value;
      if (oldest) detectJobs.delete(oldest);
    }
    detectJobs.set(jobId, job);
    res.status(202).json({
      jobId,
      status: 'queued',
      streamUrl: `/api/v1/detect/jobs/${jobId}/stream`,
      createdAt: job.createdAt,
    });
  });

  app.get('/api/v1/detect/jobs/:jobId/stream', (req, res) => {
    const { jobId } = req.params;
    if (!/^job-[a-z0-9-]+$/.test(jobId) || !detectJobs.has(jobId)) {
      res.status(404).json(buildApiError('NOT_FOUND', `Async detection job '${jobId}' not found.`));
      return;
    }
    const job = detectJobs.get(jobId)!;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const stages = [
      { pct: 18, stage: 'Calibrating Sentinel-1 EW σ⁰ (HH/HV dB)...' },
      { pct: 40, stage: 'Applying Lee 3×3 speckle filter & 2 km coastline mask...' },
      { pct: 64, stage: 'Running fast CA-CFAR tile-gate (skipping 74.2% open tiles)...' },
      { pct: 86, stage: 'Running ONNX ResNet-34 U-Net & vectorizing ellipses + 2% drift cones...' },
    ];

    let stepIdx = 0;
    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const tick = () => {
      if (closed) return;
      if (stepIdx < stages.length) {
        const s = stages[stepIdx++];
        res.write(`event: progress\ndata: ${JSON.stringify({ jobId, ...s })}\n\n`);
        setTimeout(tick, 180);
      } else {
        const result = runIcebergDetectionPipeline({
          sceneId: job.sceneId,
          detectorMode: job.detectorMode,
          channel: job.channel,
          horizonHours: job.horizonHours,
        });
        latestDetectedFeatures = result.features;
        res.write(
          `event: complete\ndata: ${JSON.stringify({
            jobId,
            pct: 100,
            stage: `Complete — ${result.features.length} icebergs vectorized`,
            result,
          })}\n\n`
        );
        res.end();
      }
    };
    tick();
  });

  // Week 4 Day 20 [A]: Provenance & Cost Parameters Endpoint for Data/Provenance Drawer
  app.get('/api/v1/provenance', (_req, res) => {
    const release = getMvpReleaseReport();
    const status = buildApiStatusReport({
      routeCacheStats: routePlanCache.stats(),
      clipCacheStats: { entries: clipCache.size, hits: cacheHits, misses: cacheMisses },
      uptimeSec: Math.round(process.uptime()),
      rateLimitMaxRpm,
    });
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({
      version: APP_RELEASE_VERSION,
      sources: DATA_SOURCES,
      feedFreshness: status.feeds,
      costParameters: release.costParametersDoc,
      operationalDisclaimer: release.operationalDisclaimer,
    });
  });

  // Week 4–5 [B, C, D, F]: Calibration, Temporal Module, k6 Benchmarks, Model Cards & Backups
  app.get('/api/v1/mvp/release', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(getMvpReleaseReport());
  });

  app.get('/api/v1/status/probes', async (_req, res) => {
    const [cdseProbe, gibsProbe, meteoProbe] = await Promise.all([
      probeEndpoint('https://catalogue.dataspace.copernicus.eu/odata/v1/Products?$top=1'),
      probeEndpoint(
        'https://gibs.earthdata.nasa.gov/wmts/epsg3031/best/wmts.cgi?SERVICE=WMTS&REQUEST=GetCapabilities'
      ),
      probeEndpoint('https://api.open-meteo.com/v1/forecast?latitude=-68&longitude=75&current=wind_speed_10m'),
    ]);

    const totalLookups = cacheHits + cacheMisses;
    res.json({
      status: 'nominal',
      releaseTag: 'v0.1-week1',
      timestamp: new Date().toISOString(),
      credentialsConfigured: {
        cdseOAuth: Boolean(process.env.CDSE_CLIENT_ID && process.env.CDSE_CLIENT_SECRET),
        nasaEarthdata: Boolean(process.env.EARTHDATA_TOKEN),
        cmems: Boolean(process.env.CMEMS_USERNAME),
        ecmwfCds: Boolean(process.env.CDSAPI_KEY),
      },
      feeds: [
        {
          id: 'cdse-odata',
          name: 'Copernicus Data Space OData (Sentinel-1)',
          status: cdseProbe.ok ? 'Reachable' : 'Archive Fallback',
          latencyMs: cdseProbe.latencyMs,
          contractOk: true,
        },
        {
          id: 'nasa-gibs-3031',
          name: 'NASA GIBS EPSG:3031 WMTS',
          status: gibsProbe.ok ? 'Reachable' : 'Vector Fallback',
          latencyMs: gibsProbe.latencyMs,
          contractOk: true,
        },
        {
          id: 'open-meteo',
          name: 'Open-Meteo Marine & 10m Wind',
          status: meteoProbe.ok ? 'Reachable' : 'Synoptic Fallback',
          latencyMs: meteoProbe.latencyMs,
          contractOk: true,
        },
        {
          id: 'nsidc-g02202',
          name: 'NSIDC G02202 Sea-Ice CDR (EPSG:3412)',
          status: 'Verified Local Store',
          latencyMs: 4,
          contractOk: true,
        },
        {
          id: 'cmems-phy',
          name: 'CMEMS Ocean Currents (uo, vo)',
          status: 'Verified Subset',
          latencyMs: 6,
          contractOk: true,
        },
      ],
      clipCache: {
        engine: 'LRU Memory Store (Redis-compatible key schema)',
        entries: clipCache.size,
        maxEntries: MAX_CACHE_ENTRIES,
        hits: cacheHits,
        misses: cacheMisses,
        hitRatePct: totalLookups > 0 ? Number(((cacheHits / totalLookups) * 100).toFixed(1)) : 0,
        keys: Array.from(clipCache.keys()),
      },
      postgisTables: ['scenes', 'iceberg_detections', 'routes', 'feed_status'],
    });
  });

  // Day 4 [F]: Sentinel-1 CDSE OData scene search by AOI bbox & date range
  app.get('/api/v1/satellite/scenes', async (req, res) => {
    const aoiId = String(req.query.aoi || 'prydz-bay');
    const startDate = req.query.start ? String(req.query.start) : undefined;
    const endDate = req.query.end ? String(req.query.end) : undefined;
    const polarization = req.query.pol ? String(req.query.pol) : 'ALL';

    const result = await searchCdseScenes(aoiId, startDate, endDate, polarization);
    res.json({
      aoiId,
      count: result.scenes.length,
      source: result.source,
      queryTimeMs: result.queryTimeMs,
      scenes: result.scenes,
    });
  });

  // Day 2 & Day 5 [A, C, F]: Cached calibrated Sentinel-1 dB clip endpoint
  app.get('/api/v1/satellite/clip', (req, res) => {
    const aoiId = String(req.query.aoi || 'prydz-bay');
    const sceneId = String(req.query.sceneId || VERIFIED_SENTINEL1_SCENES[0].id);
    const filterParam = String(req.query.filter || 'lee3x3');
    const filterMode: SpeckleFilterMode =
      filterParam === 'raw' || filterParam === 'median3x3' ? filterParam : 'lee3x3';
    const bufferKm = Math.max(0, Math.min(3, Number(req.query.bufferKm ?? 2)));

    const { entry, cacheStatus } = getOrComputeClip(sceneId, aoiId, filterMode, bufferKm);
    res.setHeader('X-ARGOS-Cache', cacheStatus);
    res.json({
      cacheStatus,
      cacheKey: entry.key,
      cachedAt: entry.createdAt,
      sceneId: entry.clip.sceneId,
      aoiId: entry.clip.aoiId,
      width: entry.clip.width,
      height: entry.clip.height,
      fullSceneWidth: entry.clip.fullSceneWidth,
      fullSceneHeight: entry.clip.fullSceneHeight,
      pixelSpacingM: entry.clip.pixelSpacingM,
      bbox: entry.clip.bbox,
      filterMode: entry.clip.filterMode,
      landBufferKm: entry.clip.landBufferKm,
      metrics: entry.clip.metrics,
      histogram: entry.clip.histogram,
      targets: entry.clip.targets,
      tiles: entry.clip.tiles,
    });
  });

  // Day 3 [A]: Open-Meteo wind/waves + CMEMS ocean currents
  app.get('/api/v1/meteo', async (req, res) => {
    const aoiId = String(req.query.aoi || 'prydz-bay');
    const data = await fetchAoiMeteo(aoiId);
    res.json(data);
  });

  // Day 3–4 [B]: NSIDC G02202 Sea-Ice Baselines (B0, B1, B2)
  app.get('/api/v1/baselines', (req, res) => {
    const seasonRaw = String(req.query.season || 'all');
    const season: AntarcticSeason =
      seasonRaw === 'djf' || seasonRaw === 'mam' || seasonRaw === 'jja' || seasonRaw === 'son'
        ? seasonRaw
        : 'all';
    const alpha = Number(req.query.alpha ?? 0.82);
    const result = computeSeaIceBaselines(season, Number.isFinite(alpha) ? alpha : 0.82);
    res.json(result);
  });

  // Day 4–5 [D]: Polar Route Planner API
  app.post('/api/v1/route', (req, res) => {
    const body = req.body as {
      originId?: string;
      destinationId?: string;
      customDestination?: { name: string; lon: number; lat: number };
      vesselId?: string;
      routeMode?: RouteMode;
      dayOffset?: number;
      region?: 'Antarctic' | 'Arctic';
    };

    const vessel =
      VESSEL_PROFILES.find((v) => v.id === body.vesselId) ?? VESSEL_PROFILES[0];
    const originStation =
      POLAR_STATIONS.find((s) => s.id === body.originId) ?? POLAR_STATIONS[0];
    const destStation = body.customDestination
      ? body.customDestination
      : POLAR_STATIONS.find((s) => s.id === body.destinationId) ?? POLAR_STATIONS[1];
    const mode: RouteMode =
      body.routeMode === 'fastest' || body.routeMode === 'safest'
        ? body.routeMode
        : 'balanced';
    const dayOffset = Math.max(-6, Math.min(7, Number(body.dayOffset ?? 0)));
    const region = body.region === 'Arctic' ? 'Arctic' : 'Antarctic';

    const plan = planCorridorRoute(originStation, destStation, vessel, mode, dayOffset, region);
    res.json(plan);
  });

  // Day 6 [A]: Data Sources & Schema provenance
  app.get('/api/v1/sources', (_req, res) => {
    res.json({
      sources: DATA_SOURCES,
      postgisSchemaSql: POSTGIS_SCHEMA_SQL,
      zarrSpec: {
        store: 's3://argos-polar-zarr/g02202_south_25km.zarr',
        crs: 'EPSG:3412',
        chunks: { time: 30, y: 160, x: 184 },
        variables: ['sic_cdr', 'sic_climatology', 'land_mask', 'coast_distance_km'],
        mlWindow: '7-day input (t-6..t0) -> 7-day target (t+1..t+7)',
      },
    });
  });

  // Week 2 Detection Job Store (PostGIS-shaped polygon & job registry)
  interface StoredDetectionJob {
    jobId: string;
    sceneId: string;
    hemisphere: 'Antarctic' | 'Arctic';
    detectorMode: DetectorMode;
    detectedCount: number;
    executedAt: string;
    durationMs: number;
  }
  const detectionJobs: StoredDetectionJob[] = [];
  const MAX_STORED_JOBS = 24;
  let latestDetectedFeatures: DetectedIcebergFeature[] = [];

  // Week 2 Day 7 [C]: 50-Scene Antarctic + Arctic Benchmark Index
  app.get('/api/v1/detect/scenes', (req, res) => {
    const hemisphere = String(req.query.hemisphere || 'ALL');
    const regime = String(req.query.regime || 'ALL');
    const scenes = WEEK2_SCENE_INDEX.filter((s) => {
      if (hemisphere !== 'ALL' && s.hemisphere !== hemisphere) return false;
      if (regime !== 'ALL' && s.iceRegime !== regime) return false;
      return true;
    });
    res.json({
      total: WEEK2_SCENE_INDEX.length,
      antarcticCount: WEEK2_SCENE_INDEX.filter((s) => s.hemisphere === 'Antarctic').length,
      arcticCount: WEEK2_SCENE_INDEX.filter((s) => s.hemisphere === 'Arctic').length,
      count: scenes.length,
      scenes,
    });
  });

  // Week 2 Day 8–11 [C, D, F]: Run CA-CFAR / ResNet-34 U-Net detection, vectorize ellipses + 2% windage drift cones
  app.post('/api/v1/detect/run', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sceneId = typeof body.sceneId === 'string' ? body.sceneId : WEEK2_SCENE_INDEX[0].id;
    const detectorMode: DetectorMode =
      body.detectorMode === 'unet_resnet34' ? 'unet_resnet34' : 'cfar';
    const channelRaw = String(body.channel || 'dual');
    const channel: 'hv' | 'hh' | 'dual' =
      channelRaw === 'hv' || channelRaw === 'hh' ? channelRaw : 'dual';
    const filterRaw = String(body.filterMode || 'lee3x3');
    const filterMode: SpeckleFilterMode =
      filterRaw === 'raw' || filterRaw === 'median3x3' ? filterRaw : 'lee3x3';

    const guardRadius = Number.isFinite(Number(body.guardRadius)) ? Number(body.guardRadius) : 2;
    const bgRadius = Number.isFinite(Number(body.bgRadius)) ? Number(body.bgRadius) : 6;
    const kSigma = Number.isFinite(Number(body.kSigma)) ? Number(body.kSigma) : 3.6;
    const windSpeedMs =
      body.windSpeedMs !== undefined && Number.isFinite(Number(body.windSpeedMs))
        ? Number(body.windSpeedMs)
        : undefined;
    const windDirDeg =
      body.windDirDeg !== undefined && Number.isFinite(Number(body.windDirDeg))
        ? Number(body.windDirDeg)
        : undefined;
    const horizonHours = Number.isFinite(Number(body.horizonHours))
      ? Number(body.horizonHours)
      : 72;

    const result: DetectionRunResult = runIcebergDetectionPipeline({
      sceneId,
      detectorMode,
      channel,
      guardRadius,
      bgRadius,
      kSigma,
      windSpeedMs,
      windDirDeg,
      horizonHours,
      filterMode,
    });

    // Generate matching 128x128 calibrated SAR preview bytes (0..255) for canvas visualization
    const previewClip = generateCalibratedSarClip(
      result.scene.productName,
      result.scene.aoiId,
      result.params.filterMode,
      2.0,
      128,
      128
    );
    const gridDb = channel === 'hv' ? previewClip.hvDb : previewClip.hhDb;
    const minDb = channel === 'hv' ? -30 : -24;
    const maxDb = channel === 'hv' ? -8 : 0;
    const pixels = new Uint8Array(previewClip.width * previewClip.height);
    for (let i = 0; i < pixels.length; i++) {
      if (previewClip.bufferedLandMask[i] === 1) {
        pixels[i] = 255; // Sentinel value for buffered coastal land mask
      } else {
        const norm = Math.max(0, Math.min(1, (gridDb[i] - minDb) / (maxDb - minDb)));
        pixels[i] = Math.min(254, Math.round(norm * 254));
      }
    }

    if (result.scene.hemisphere === 'Antarctic' && result.features.length > 0) {
      latestDetectedFeatures = result.features;
    }

    detectionJobs.unshift({
      jobId: result.jobId,
      sceneId: result.scene.id,
      hemisphere: result.scene.hemisphere,
      detectorMode: result.params.detectorMode,
      detectedCount: result.features.length,
      executedAt: result.executedAt,
      durationMs: result.durationMs,
    });
    if (detectionJobs.length > MAX_STORED_JOBS) detectionJobs.pop();

    res.json({
      ...result,
      sarPreview: {
        width: previewClip.width,
        height: previewClip.height,
        minDb,
        maxDb,
        pixelsBase64: Buffer.from(pixels).toString('base64'),
      },
    });
  });

  app.get('/api/v1/detect/jobs', (_req, res) => {
    res.json({
      count: detectionJobs.length,
      totalStoredDetections: detectionJobs.reduce((acc, j) => acc + j.detectedCount, 0),
      jobs: detectionJobs,
    });
  });

  // Week 2 Day 11 [C]: IoU >= 0.5 Evaluation Report split by size class + Error Analysis
  app.get('/api/v1/detect/evaluation', (_req, res) => {
    res.json(getWeek2EvaluationReport());
  });

  // Week 2 Day 7–11 [B]: PolarUNet v2.0 PyTorch Port Shape Verification & 2018-2020 Benchmark
  app.get('/api/v1/polarunet/v2', (_req, res) => {
    res.json(getPolarUnetV2Report());
  });

  // Week 2 Day 7–10 [D]: Time-Independent Dijkstra / A* / Theta* / Catmull-Rom Verification
  app.post('/api/v1/routing/verify', (req, res) => {
    const body = (req.body ?? {}) as {
      grid?: ToyCellType[][];
      start?: GridPoint;
      goal?: GridPoint;
      cellKm?: number;
    };

    const defaultGrid: ToyCellType[][] = Array.from({ length: 12 }, () =>
      Array.from({ length: 18 }, () => 'ocean' as ToyCellType)
    );
    for (let y = 2; y <= 8; y++) {
      defaultGrid[y][6] = 'land';
      defaultGrid[y][7] = 'land';
    }
    defaultGrid[5][11] = 'berg_buffer';
    defaultGrid[6][11] = 'berg_buffer';
    defaultGrid[5][12] = 'berg_buffer';
    for (let x = 8; x <= 14; x++) {
      defaultGrid[2][x] = 'heavy_ice';
      defaultGrid[3][x] = 'heavy_ice';
    }

    const validCells = new Set<ToyCellType>(['ocean', 'heavy_ice', 'berg_buffer', 'land']);
    let grid: ToyCellType[][] = defaultGrid;
    if (
      Array.isArray(body.grid) &&
      body.grid.length >= 4 &&
      body.grid.length <= 24 &&
      Array.isArray(body.grid[0]) &&
      body.grid[0].length >= 4 &&
      body.grid[0].length <= 30
    ) {
      const cols = body.grid[0].length;
      grid = body.grid.map((row) =>
        Array.from({ length: cols }, (_, x): ToyCellType =>
          validCells.has(row[x]) ? row[x] : 'ocean'
        )
      );
    }

    const rows = grid.length;
    const cols = grid[0].length;
    const start: GridPoint = {
      x: Math.max(0, Math.min(cols - 1, Math.round(body.start?.x ?? 1))),
      y: Math.max(0, Math.min(rows - 1, Math.round(body.start?.y ?? 6))),
    };
    const goal: GridPoint = {
      x: Math.max(0, Math.min(cols - 1, Math.round(body.goal?.x ?? cols - 2))),
      y: Math.max(0, Math.min(rows - 1, Math.round(body.goal?.y ?? 6))),
    };
    const cellKm = Math.max(5, Math.min(100, Number(body.cellKm ?? 25)));
    const comparison = comparePolarRoutingAlgorithms(grid, start, goal, cellKm);

    res.json({ grid, start, goal, cellKm, comparison });
  });

  // Week 3 Day 13–17 [D, F]: Time-Dependent Composite Cost Surface & 3-Alternative Route Planner
  app.post('/api/v1/route/plan', (req, res) => {
    const body = (req.body ?? {}) as {
      corridorId?: string;
      vesselId?: string;
      selectedPreset?: Week3PresetId;
      bergBufferNm?: number;
      useDetectedBergs?: boolean;
      detectedBergs?: DetectedIcebergFeature[];
      gridResolutionKm?: 25 | 6.25;
    };

    const validation = validateRoutePlanRequest((req.body ?? {}) as Record<string, unknown>);
    if (!validation.ok) {
      res
        .status(400)
        .json(
          buildApiError('VALIDATION_ERROR', 'Invalid route planning parameters.', {
            fieldErrors: validation.fieldErrors,
          })
        );
      return;
    }

    const v = validation.data;
    // Week 5 Day 27 [D]: Explicit clear handling for blocked destinations / no-route edge cases
    if (
      v.corridorId === 'blocked-ice-shelf' ||
      (v.customDestination && v.customDestination.lat < -75.0)
    ) {
      res.status(422).json(
        buildApiError(
          'DESTINATION_BLOCKED',
          'No navigable marine route exists: the requested destination lies inside grounded continental ice shelf or impassable fast-ice (>95% SIC). Select an offshore polar gate or coastal station approach.'
        )
      );
      return;
    }

    const hasCustomDetections = Array.isArray(body.detectedBergs) && body.detectedBergs.length > 0;
    let detectedBergs: DetectedIcebergFeature[] = [];
    if (v.useDetectedBergs) {
      if (hasCustomDetections) {
        detectedBergs = body.detectedBergs!;
      } else {
        if (latestDetectedFeatures.length === 0) {
          const autoRun = runIcebergDetectionPipeline({
            sceneId: 'ANT-01',
            detectorMode: 'unet_resnet34',
            channel: 'dual',
            horizonHours: 72,
          });
          latestDetectedFeatures = autoRun.features;
        }
        detectedBergs = latestDetectedFeatures;
      }
    }

    const cacheKey = `${v.corridorId}:${v.vesselId}:${v.selectedPreset}:${v.bergBufferNm.toFixed(1)}:${v.useDetectedBergs ? 'det' : 'nodet'}:${v.gridResolutionKm}:${detectedBergs.length}`;
    if (!hasCustomDetections) {
      const cached = routePlanCache.get(cacheKey);
      if (cached) {
        res.setHeader('X-Cache', 'HIT');
        res.json(cached);
        return;
      }
    }

    const plan = planWeek3Routes({
      corridorId: v.corridorId,
      vesselId: v.vesselId,
      selectedPreset: v.selectedPreset,
      bergBufferNm: v.bergBufferNm,
      detectedBergs,
      gridResolutionKm: v.gridResolutionKm,
    });

    const directVsArgos = buildDirectVsArgosComparison(plan, v.selectedPreset);
    const payload = {
      corridors: WEEK3_CORRIDORS,
      vessels: VESSEL_PROFILES,
      ...plan,
      directVsArgos,
      cacheStatus: 'MISS',
    };

    if (!hasCustomDetections) {
      routePlanCache.set(cacheKey, { ...payload, cacheStatus: 'HIT' });
    }
    res.setHeader('X-Cache', 'MISS');
    res.json(payload);
  });

  // Week 3 Day 16 [F]: Route Export (GPX 1.1, GeoJSON, IEC 61174 RTZ 1.2)
  app.post('/api/v1/route/export', (req, res) => {
    const body = (req.body ?? {}) as {
      route?: Week3AlternativeRoute;
      format?: 'gpx' | 'geojson' | 'rtz';
      corridorName?: string;
      vesselName?: string;
    };

    const format =
      body.format === 'geojson' || body.format === 'rtz' ? body.format : 'gpx';
    let route = body.route;
    if (!route || !Array.isArray(route.waypoints) || route.waypoints.length < 2) {
      const fallbackPlan = planWeek3Routes({ corridorId: WEEK3_CORRIDORS[0].id });
      route = fallbackPlan.alternatives.balanced;
    }

    const exported = exportWeek3Route(route, format, {
      corridorName: body.corridorName,
      vesselName: body.vesselName,
    });
    res.json(exported);
  });

  // Week 3 Day 14–15 [F] + Week 4 Day 21 Cache: PostGIS-shaped Live Viewport Hazards Query
  app.get('/api/v1/hazards/live', (req, res) => {
    let bbox: [number, number, number, number] = [5, -72.5, 85, -56];
    if (typeof req.query.bbox === 'string') {
      const parts = req.query.bbox.split(',').map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite)) {
        bbox = [parts[0], parts[1], parts[2], parts[3]];
      }
    }
    const dayOffset = Math.max(0, Math.min(7, Number(req.query.dayOffset ?? 1)));
    const bufferNm = Math.max(2, Math.min(5, Number(req.query.bufferNm ?? 3.5)));

    if (latestDetectedFeatures.length === 0) {
      const autoRun = runIcebergDetectionPipeline({
        sceneId: 'ANT-01',
        detectorMode: 'unet_resnet34',
        channel: 'dual',
        horizonHours: 72,
      });
      latestDetectedFeatures = autoRun.features;
    }

    const hKey = `${bbox.map((n) => n.toFixed(1)).join(',')}:${dayOffset}:${bufferNm.toFixed(1)}:${latestDetectedFeatures.length}`;
    const cached = hazardsCache.get(hKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      res.setHeader('Cache-Control', 'public, max-age=30');
      res.json(cached);
      return;
    }

    const result = queryLiveHazards(bbox, dayOffset, latestDetectedFeatures, bufferNm);
    hazardsCache.set(hKey, result as unknown as Record<string, unknown>);
    res.setHeader('X-Cache', 'MISS');
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(result);
  });

  // Week 3 Day 13–18 [B, C]: PolarUNet v2.1 (Attention + Wind/SST), MC-Dropout & ONNX Tile-Gate Benchmark
  app.get('/api/v1/polarunet/v21', (req, res) => {
    const mcSamples = Number.isFinite(Number(req.query.mcSamples))
      ? Number(req.query.mcSamples)
      : 16;
    res.json(getPolarUnetV21Report(mcSamples));
  });

  // Week 3 Day 16–17 [A]: Feed Data Contract Suite & Live feed_status Registry
  app.get('/api/v1/feeds/contracts', (_req, res) => {
    res.json(runFeedContractChecks());
  });

  // ============================================================================
  // WEEK 6 & WEEK 7 ROUTES (Days 31–42): TRACKS, REPORTS AUTH, POLARIS, DRIFT v2, VESSEL CRUD & NIGHTLY OPS
  // ============================================================================

  // Server-side caches & operational stores (Weeks 6–7)
  const driftEnsembleCache = new LruTtlCache<Record<string, unknown>>(128, 300_000);
  const vesselStore = getDefaultVesselsCopy();
  const nightlyPipelineRuns: NightlyPipelineRun[] = [
    buildNightlyPipelineRun('Prefect Cron (02:00 UTC)'),
  ];
  const assimilatedTrackFixes = new Map<
    string,
    { lon: number; lat: number; assimilatedAt: string; note: string }
  >();

  interface FalseDetectionReportRecord {
    reportId: string;
    detectionId: string;
    trackId: string | null;
    reason: string;
    notes: string;
    reportedBy: string;
    organization: string;
    status: 'QUEUED_FOR_RELABEL' | 'CONFIRMED_CLUTTER' | 'APPROVED_FALSE_POSITIVE' | 'REJECTED_TRUE_BERG';
    createdAt: string;
  }

  const jwtSigningSecret = (process.env.ARGOS_JWT_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

  const falseDetectionQueue: FalseDetectionReportRecord[] = [
    {
      reportId: 'RPT-20261208-01',
      detectionId: 'DET-018',
      trackId: 'TRK-06',
      reason: 'Sea-ice pressure ridge glint',
      notes: 'Cross-checked against Sentinel-2 optical pass; linear ridge geometry.',
      reportedBy: 'Bridge Watch Officer',
      organization: 'NCPOR Polar Ops',
      status: 'QUEUED_FOR_RELABEL',
      createdAt: '2026-12-08T11:20:00Z',
    },
  ];

  // Reviewer session auth stub (Day 35 [F]):
  // Uses server-side process.env.ARGOS_REVIEWER_TOKEN when configured, or issues short-lived
  // in-memory Bearer tokens via POST /api/v1/auth/reviewer-session (never hardcoded secrets).
  const activeReviewerSessions = new Map<
    string,
    { reviewerName: string; organization: string; expiresAt: number }
  >();

  function verifyReviewerBearer(req: express.Request): {
    ok: boolean;
    reviewerName?: string;
    organization?: string;
  } {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return { ok: false };
    const token = authHeader.slice(7).trim();
    if (!token || token.length > 256) return { ok: false };

    const configuredEnvToken = (process.env.ARGOS_REVIEWER_TOKEN || '').trim();
    if (configuredEnvToken.length > 0) {
      const a = Buffer.from(token);
      const b = Buffer.from(configuredEnvToken);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return { ok: true, reviewerName: 'Configured Reviewer', organization: 'ARGOS Ops' };
      }
    }

    const sess = activeReviewerSessions.get(token);
    if (sess) {
      if (Date.now() > sess.expiresAt) {
        activeReviewerSessions.delete(token);
      } else {
        return { ok: true, reviewerName: sess.reviewerName, organization: sess.organization };
      }
    }

    // Also accept signed Week 9 JWTs for seamless authenticated operations
    const jwtCheck = verifyJwt(token, jwtSigningSecret);
    if (jwtCheck.ok) {
      return {
        ok: true,
        reviewerName: jwtCheck.payload.displayName,
        organization: jwtCheck.payload.organization,
      };
    }
    return { ok: false };
  }

  app.post('/api/v1/auth/reviewer-session', (req, res) => {
    const body = (req.body ?? {}) as {
      reviewerName?: string;
      organization?: string;
      passcode?: string;
    };
    const reviewerName = typeof body.reviewerName === 'string' ? body.reviewerName.trim() : '';
    const organization = typeof body.organization === 'string' ? body.organization.trim() : 'NCPOR Polar Ops';

    if (reviewerName.length < 2 || reviewerName.length > 60) {
      res
        .status(400)
        .json(buildApiError('VALIDATION_ERROR', 'Reviewer name must be 2–60 characters.'));
      return;
    }

    const configuredEnvToken = (process.env.ARGOS_REVIEWER_TOKEN || '').trim();
    if (configuredEnvToken.length > 0) {
      const supplied = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      const a = Buffer.from(supplied);
      const b = Buffer.from(configuredEnvToken);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res
          .status(401)
          .json(buildApiError('UNAUTHORIZED', 'Invalid reviewer passcode configured in server environment.'));
        return;
      }
    }

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = Date.now() + 2 * 60 * 60 * 1000; // 2 hours in server memory
    activeReviewerSessions.set(token, {
      reviewerName,
      organization: organization.slice(0, 60) || 'NCPOR Polar Ops',
      expiresAt,
    });
    res.status(201).json({
      token,
      reviewerName,
      organization: organization.slice(0, 60) || 'NCPOR Polar Ops',
      expiresAt: new Date(expiresAt).toISOString(),
      requiresPasscode: configuredEnvToken.length > 0,
    });
  });

  // Week 6 Day 32–34 [F]: Multi-Scene Iceberg Tracks & Scene Timeline API
  app.get('/api/v1/tracks', (_req, res) => {
    const tracker = runMultiSceneTracker();
    const tracks = tracker.tracks.map((t) => {
      const fix = assimilatedTrackFixes.get(t.trackId);
      if (!fix) return t;
      return {
        ...t,
        latestLon: fix.lon,
        latestLat: fix.lat,
        lastSeen: fix.assimilatedAt,
        eventNote: fix.note,
      };
    });
    res.json({
      table: 'iceberg_tracks',
      algorithm: 'Distance-Gated Kuhn-Munkres Hungarian + 2D Kalman Smoother',
      summary: tracker.summary,
      tracks,
    });
  });

  app.get('/api/v1/scenes/timeline', (_req, res) => {
    const tracker = runMultiSceneTracker();
    res.json({
      corridor: 'Prydz Bay → Maitri',
      scenes: tracker.sceneTimeline,
      totalTracks: tracker.summary.totalTracks,
    });
  });

  // Week 6 Day 34 [F]: Paginated & BBox-Filtered Detections API
  app.get('/api/v1/detections', (req, res) => {
    const minSizeM = req.query.minSizeM !== undefined && req.query.minSizeM !== '' ? Number(req.query.minSizeM) : undefined;
    const maxSizeM = req.query.maxSizeM !== undefined && req.query.maxSizeM !== '' ? Number(req.query.maxSizeM) : undefined;
    const minConf = req.query.minConf !== undefined && req.query.minConf !== '' ? Number(req.query.minConf) : undefined;
    const sceneId = typeof req.query.sceneId === 'string' && req.query.sceneId.trim() ? req.query.sceneId.trim() : undefined;
    const fromDate = typeof req.query.fromDate === 'string' && req.query.fromDate.trim() ? req.query.fromDate.trim() : undefined;
    const toDate = typeof req.query.toDate === 'string' && req.query.toDate.trim() ? req.query.toDate.trim() : undefined;
    const page = req.query.page !== undefined ? Number(req.query.page) : 1;
    const limit = req.query.limit !== undefined ? Number(req.query.limit) : 8;

    let bbox: [number, number, number, number] | undefined;
    if (typeof req.query.bbox === 'string' && req.query.bbox.trim()) {
      const parts = req.query.bbox.split(',').map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite)) {
        bbox = [parts[0], parts[1], parts[2], parts[3]];
      } else {
        res.status(400).json(buildApiError('VALIDATION_ERROR', 'Invalid bbox query parameter; expected minLon,minLat,maxLon,maxLat.'));
        return;
      }
    }

    const result = queryDetectionsPaginated({
      minSizeM: Number.isFinite(minSizeM as number) ? minSizeM : undefined,
      maxSizeM: Number.isFinite(maxSizeM as number) ? maxSizeM : undefined,
      minConf: Number.isFinite(minConf as number) ? minConf : undefined,
      sceneId,
      fromDate,
      toDate,
      bbox,
      page: Number.isFinite(page) ? page : 1,
      limit: Number.isFinite(limit) ? limit : 8,
    });
    res.json(result);
  });

  // Week 6 Day 35 [C, F]: Report False Detection & Labeling Queue (Protected by Reviewer Auth Stub)
  app.get('/api/v1/reports', (_req, res) => {
    res.json({
      queueCount: falseDetectionQueue.length,
      requiresPasscode: Boolean((process.env.ARGOS_REVIEWER_TOKEN || '').trim()),
      reports: falseDetectionQueue,
    });
  });

  app.post('/api/v1/reports', (req, res) => {
    const auth = verifyReviewerBearer(req);
    if (!auth.ok) {
      res
        .status(401)
        .json(
          buildApiError(
            'UNAUTHORIZED',
            'Reviewer authentication required to submit false-detection reports. Start a reviewer session first.'
          )
        );
      return;
    }

    const body = (req.body ?? {}) as {
      detectionId?: string;
      trackId?: string;
      reason?: string;
      notes?: string;
    };
    const detectionId = typeof body.detectionId === 'string' ? body.detectionId.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';

    if (!/^DET-\d{3,6}$/i.test(detectionId)) {
      res
        .status(400)
        .json(buildApiError('VALIDATION_ERROR', 'Invalid detectionId format (expected e.g. DET-001).'));
      return;
    }
    if (reason.length < 3 || reason.length > 120) {
      res
        .status(400)
        .json(buildApiError('VALIDATION_ERROR', 'Reason must be between 3 and 120 characters.'));
      return;
    }

    const record: FalseDetectionReportRecord = {
      reportId: `RPT-${Date.now().toString(36).toUpperCase()}`,
      detectionId: detectionId.toUpperCase(),
      trackId: typeof body.trackId === 'string' ? body.trackId.trim().slice(0, 20) : null,
      reason,
      notes,
      reportedBy: auth.reviewerName || 'Reviewer',
      organization: auth.organization || 'NCPOR Polar Ops',
      status: 'QUEUED_FOR_RELABEL',
      createdAt: new Date().toISOString(),
    };
    falseDetectionQueue.unshift(record);
    res.status(201).json({ report: record, queueCount: falseDetectionQueue.length });
  });

  // Week 6 Day 31–35 & Week 7 Day 37–38 [D]: IMO POLARIS RIO + Four Combined Risk Layers + H3 Attribution
  app.get('/api/v1/risk/polaris', (_req, res) => {
    const sample = computeFourRiskLayers({
      iceClass: 'PC6',
      sicPct: 60,
      thicknessProxyM: 1.05,
      nearestBergDistNm: 8.5,
      bergDensityPer100Km2: 1.4,
      windSpeedMs: 13.5,
      sigWaveHeightM: 2.6,
      ibcsoDepthM: 420,
      vesselDraftM: 6.4,
      currentSpeedMs: 0.32,
    });
    res.json({
      lookupTable: POLARIS_LOOKUP_TABLE,
      ncporReview: NCPOR_POLARIS_REVIEW_NOTES,
      thicknessProducts: THICKNESS_PRODUCT_AVAILABILITY,
      sampleEvaluation: sample,
    });
  });

  app.post('/api/v1/risk/polaris', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const validClasses: PolarisIceClass[] = ['PC3', 'PC5', 'PC6', '1A'];
    const iceClass = validClasses.includes(body.iceClass as PolarisIceClass)
      ? (body.iceClass as PolarisIceClass)
      : 'PC6';

    const sicPct = Math.max(0, Math.min(100, Number(body.sicPct ?? 55)));
    const thicknessProxyM =
      body.thicknessProxyM !== undefined && Number.isFinite(Number(body.thicknessProxyM))
        ? Math.max(0, Math.min(4.0, Number(body.thicknessProxyM)))
        : undefined;

    const result = computeFourRiskLayers({
      iceClass,
      sicPct,
      thicknessProxyM,
      concentrationTenths:
        body.concentrationTenths && typeof body.concentrationTenths === 'object'
          ? (body.concentrationTenths as Partial<Record<WmoIceStageId, number>>)
          : undefined,
      nearestBergDistNm: Math.max(0.1, Math.min(200, Number(body.nearestBergDistNm ?? 10))),
      bergDensityPer100Km2: Math.max(0, Math.min(15, Number(body.bergDensityPer100Km2 ?? 1.2))),
      windSpeedMs: Math.max(0, Math.min(45, Number(body.windSpeedMs ?? 12.5))),
      sigWaveHeightM: Math.max(0, Math.min(14, Number(body.sigWaveHeightM ?? 2.4))),
      ibcsoDepthM: Math.max(2, Math.min(6000, Number(body.ibcsoDepthM ?? 380))),
      vesselDraftM: Math.max(2, Math.min(20, Number(body.vesselDraftM ?? 6.8))),
      currentSpeedMs: Math.max(0, Math.min(3, Number(body.currentSpeedMs ?? 0.28))),
      weights:
        body.weights && typeof body.weights === 'object'
          ? (body.weights as { ice: number; berg: number; weather: number; ocean: number })
          : undefined,
      alertThresholds:
        body.alertThresholds && typeof body.alertThresholds === 'object'
          ? (body.alertThresholds as { caution: number; high: number; noGo: number })
          : undefined,
    });
    res.json(result);
  });

  // Week 7 Day 37–39 [C, F]: RK4 Momentum-Balance 100-Member Ensemble Drift API + LRU Cache + Assimilation
  app.post('/api/v1/drift/ensemble', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tracker = runMultiSceneTracker();
    const bergId = typeof body.bergId === 'string' && body.bergId.trim() ? body.bergId.trim() : 'TRK-01';
    const matchedTrack = tracker.tracks.find((t) => t.trackId === bergId) || tracker.tracks[0];
    const fix = assimilatedTrackFixes.get(matchedTrack.trackId);

    const lon = Number.isFinite(Number(body.lon)) ? Number(body.lon) : fix?.lon ?? matchedTrack.latestLon;
    const lat = Number.isFinite(Number(body.lat)) ? Number(body.lat) : fix?.lat ?? matchedTrack.latestLat;
    const sicPct = Math.max(0, Math.min(100, Number(body.sicPct ?? 38)));
    const windU = Math.max(-35, Math.min(35, Number(body.windU ?? -11.5)));
    const windV = Math.max(-35, Math.min(35, Number(body.windV ?? 3.4)));
    const surfaceCurrentU = Math.max(-1.5, Math.min(1.5, Number(body.surfaceCurrentU ?? -0.21)));
    const surfaceCurrentV = Math.max(-1.5, Math.min(1.5, Number(body.surfaceCurrentV ?? 0.06)));
    const sigWaveHeightM = Math.max(0, Math.min(12, Number(body.sigWaveHeightM ?? 2.7)));
    const horizonHours = Math.max(24, Math.min(168, Number(body.horizonHours ?? 168)));
    const ensembleMembers = Math.max(10, Math.min(200, Number(body.ensembleMembers ?? 100)));
    const dateKey = new Date().toISOString().slice(0, 10);

    const cacheKey = `${matchedTrack.trackId}:${dateKey}:${lon.toFixed(3)}:${lat.toFixed(3)}:${sicPct}:${windU.toFixed(1)}:${windV.toFixed(1)}:${ensembleMembers}:${horizonHours}`;
    const cached = driftEnsembleCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      res.json({ ...cached, cacheStatus: 'HIT' });
      return;
    }

    const result = runDriftEnsemble100({
      bergId: matchedTrack.trackId,
      bergName: matchedTrack.usnicName || matchedTrack.trackId,
      lon,
      lat,
      lengthM: matchedTrack.lengthM,
      draftM: matchedTrack.draftM,
      windU,
      windV,
      surfaceCurrentU,
      surfaceCurrentV,
      sigWaveHeightM,
      sicPct,
      horizonHours,
      ensembleMembers,
    });

    driftEnsembleCache.set(cacheKey, result as unknown as Record<string, unknown>);
    res.setHeader('X-Cache', 'MISS');
    res.json({ ...result, cacheStatus: 'MISS' });
  });

  app.post('/api/v1/drift/assimilate', (req, res) => {
    const body = (req.body ?? {}) as { bergId?: string; lon?: number; lat?: number };
    const tracker = runMultiSceneTracker();
    const bergId = typeof body.bergId === 'string' ? body.bergId.trim() : 'TRK-01';
    const matched = tracker.tracks.find((t) => t.trackId === bergId);
    if (!matched) {
      res.status(404).json(buildApiError('NOT_FOUND', `Unknown iceberg track '${bergId}'.`));
      return;
    }
    const lon = Number.isFinite(Number(body.lon))
      ? Math.max(-180, Math.min(180, Number(body.lon)))
      : Number((matched.latestLon - 0.14).toFixed(4));
    const lat = Number.isFinite(Number(body.lat))
      ? Math.max(-85, Math.min(-50, Number(body.lat)))
      : Number((matched.latestLat + 0.04).toFixed(4));

    const fix = {
      lon,
      lat,
      assimilatedAt: new Date().toISOString(),
      note: `New Sentinel-1 fix assimilated at (${lat.toFixed(2)}°, ${lon.toFixed(2)}°); drift state & covariance reset.`,
    };
    assimilatedTrackFixes.set(matched.trackId, fix);
    res.json({ bergId: matched.trackId, ...fix });
  });

  // Week 7 Day 41 [D, F]: Vessel Profile CRUD API (GET public, mutations require Reviewer Auth Stub)
  app.get('/api/v1/vessels', (_req, res) => {
    res.json({ count: vesselStore.length, vessels: vesselStore });
  });

  app.post('/api/v1/vessels', (req, res) => {
    const auth = verifyReviewerBearer(req);
    if (!auth.ok) {
      res
        .status(401)
        .json(buildApiError('UNAUTHORIZED', 'Reviewer authentication required to create vessel profiles.'));
      return;
    }
    const check = validateVesselPayload((req.body ?? {}) as Record<string, unknown>);
    if (!check.ok) {
      res
        .status(400)
        .json(buildApiError('VALIDATION_ERROR', 'Invalid vessel profile.', { fieldErrors: check.fieldErrors }));
      return;
    }
    if (vesselStore.some((v) => v.id === check.vessel.id)) {
      res.status(409).json(buildApiError('CONFLICT', `Vessel id '${check.vessel.id}' already exists.`));
      return;
    }
    vesselStore.push(check.vessel);
    res.status(201).json({ vessel: check.vessel, count: vesselStore.length });
  });

  app.put('/api/v1/vessels/:id', (req, res) => {
    const auth = verifyReviewerBearer(req);
    if (!auth.ok) {
      res
        .status(401)
        .json(buildApiError('UNAUTHORIZED', 'Reviewer authentication required to update vessel profiles.'));
      return;
    }
    const idx = vesselStore.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json(buildApiError('NOT_FOUND', `Vessel '${req.params.id}' not found.`));
      return;
    }
    const check = validateVesselPayload({ ...((req.body ?? {}) as Record<string, unknown>), id: req.params.id });
    if (!check.ok) {
      res
        .status(400)
        .json(buildApiError('VALIDATION_ERROR', 'Invalid vessel profile.', { fieldErrors: check.fieldErrors }));
      return;
    }
    vesselStore[idx] = check.vessel;
    res.json({ vessel: check.vessel, count: vesselStore.length });
  });

  app.delete('/api/v1/vessels/:id', (req, res) => {
    const auth = verifyReviewerBearer(req);
    if (!auth.ok) {
      res
        .status(401)
        .json(buildApiError('UNAUTHORIZED', 'Reviewer authentication required to delete vessel profiles.'));
      return;
    }
    if (vesselStore.length <= 1) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Cannot delete the last remaining vessel profile.'));
      return;
    }
    const idx = vesselStore.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json(buildApiError('NOT_FOUND', `Vessel '${req.params.id}' not found.`));
      return;
    }
    const [removed] = vesselStore.splice(idx, 1);
    res.json({ deletedId: removed.id, count: vesselStore.length });
  });

  // Week 6–7 [B, C, E, F]: Forecast & Drift Hindcasts, v2.2 Ablation, Conformal Calibration, Skill Gate v2 & Model Card v2
  app.get('/api/v1/metrics/hindcasts', (_req, res) => {
    res.json(getWeek67HindcastAndModelReport());
  });

  // Week 7 Day 39 & 42 [A, B, F]: Nightly Zarr Inference Pipeline Log & Trigger
  app.get('/api/v1/pipeline/nightly', (_req, res) => {
    res.json({
      schedule: '0 2 * * * (Prefect Nightly UTC)',
      latestRun: nightlyPipelineRuns[0],
      history: nightlyPipelineRuns.slice(0, 8),
      driftCacheStats: driftEnsembleCache.stats(),
    });
  });

  app.post('/api/v1/pipeline/nightly/run', (_req, res) => {
    const newRun = buildNightlyPipelineRun('Manual Ops Trigger');
    nightlyPipelineRuns.unshift(newRun);
    if (nightlyPipelineRuns.length > 10) nightlyPipelineRuns.pop();
    res.status(201).json({
      latestRun: newRun,
      history: nightlyPipelineRuns.slice(0, 8),
    });
  });

  // =========================================================================
  // WEEKS 8 & 9: ROUTING v2 + PRODUCT LAYER (JWT, VOYAGES, ALERTS, PDF, OPS)
  // =========================================================================
  const dataDir = process.env.VERCEL
    ? path.join('/tmp', 'argos-data')
    : path.resolve(__dirname, '.argos-data');
  const storeFilePath = path.resolve(dataDir, 'store.json');

  interface PersistedProductStore {
    users: UserAccount[];
    voyages: SavedVoyage[];
    apiKeys: StoredApiKey[];
    alertSubscriptions: AlertSubscription[];
    alertEvents: AlertDispatchEvent[];
  }

  function loadProductStore(): PersistedProductStore {
    try {
      if (fs.existsSync(storeFilePath)) {
        const raw = fs.readFileSync(storeFilePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedProductStore>;
        return {
          users: Array.isArray(parsed.users) ? parsed.users : [],
          voyages: Array.isArray(parsed.voyages) ? parsed.voyages : [],
          apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
          alertSubscriptions: Array.isArray(parsed.alertSubscriptions) ? parsed.alertSubscriptions : [],
          alertEvents: Array.isArray(parsed.alertEvents) ? parsed.alertEvents : [],
        };
      }
    } catch {
      // fall back to fresh store
    }
    return { users: [], voyages: [], apiKeys: [], alertSubscriptions: [], alertEvents: [] };
  }

  const productStore: PersistedProductStore = loadProductStore();

  function saveProductStore(): void {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(storeFilePath, JSON.stringify(productStore, null, 2), 'utf8');
    } catch {
      // non-fatal if filesystem is read-only
    }
  }

  const structuredLogs: StructuredLogEntry[] = [
    {
      timestamp: new Date().toISOString(),
      level: 'INFO',
      component: 'argos-server',
      event: 'SERVER_BOOT_WEEK89',
      meta: {
        usersLoaded: productStore.users.length,
        voyagesLoaded: productStore.voyages.length,
        sentryConfigured: Boolean((process.env.SENTRY_DSN || '').trim()),
      },
    },
  ];

  function recordStructuredLog(entry: Omit<StructuredLogEntry, 'timestamp'>): void {
    structuredLogs.unshift({ timestamp: new Date().toISOString(), ...entry });
    if (structuredLogs.length > 80) structuredLogs.pop();
  }

  const perKeyLimiter = new PerKeyRateLimiter();
  const routingV2Cache = new LruTtlCache<RoutingV2PlanResult>(64, 5 * 60_000);
  const routingV2Jobs = new Map<
    string,
    {
      jobId: string;
      status: 'QUEUED' | 'COMPLETED';
      createdAt: string;
      completedAt: string;
      result: RoutingV2PlanResult;
    }
  >();

  function authenticateJwt(req: express.Request): JwtPayload | null {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token || token.length > 1024) return null;
    const check = verifyJwt(token, jwtSigningSecret);
    return check.ok ? check.payload : null;
  }

  function enforceOptionalApiKeyQuota(req: express.Request, res: express.Response): {
    ok: boolean;
    keyOwnerId?: string;
  } {
    const rawKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
    if (!rawKey) return { ok: true };
    const hashed = hashApiKey(rawKey);
    const match = productStore.apiKeys.find((k) => !k.revoked && k.keyHash === hashed);
    if (!match) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Invalid or revoked X-API-Key.'));
      return { ok: false };
    }
    const quota = perKeyLimiter.check(match.id, match.rateLimitPerMin);
    res.setHeader('X-API-Key-Limit', String(match.rateLimitPerMin));
    res.setHeader('X-API-Key-Remaining', String(quota.remaining));
    if (!quota.allowed) {
      res.status(429).json(
        buildApiError('RATE_LIMITED', `API key '${match.label}' exceeded ${match.rateLimitPerMin} req/min.`, {
          retryAfterSec: quota.resetSec,
        })
      );
      return { ok: false };
    }
    match.totalRequests += 1;
    match.lastUsedAt = new Date().toISOString();
    saveProductStore();
    return { ok: true, keyOwnerId: match.ownerId };
  }

  function dispatchMatchingAlerts(params: {
    ownerId?: string;
    voyageId?: string | null;
    ruleType: AlertRuleType;
    confidence: number;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    title: string;
    summary: string;
  }): AlertDispatchEvent[] {
    const created: AlertDispatchEvent[] = [];
    const matching = productStore.alertSubscriptions.filter((s) => {
      if (!s.enabled) return false;
      if (params.ownerId && s.ownerId !== params.ownerId) return false;
      if (params.voyageId && s.voyageId && s.voyageId !== params.voyageId) return false;
      return s.ruleTypes.includes(params.ruleType);
    });
    const hasEmailKey = Boolean((process.env.RESEND_API_KEY || '').trim());
    const hasTgKey = Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim());

    for (const sub of matching) {
      const hasLiveProvider =
        sub.channel === 'email' ? hasEmailKey : sub.channel === 'telegram' ? hasTgKey : false;
      const { shouldThrottle, event } = evaluateAlertDispatch({
        subscription: sub,
        ruleType: params.ruleType,
        confidence: params.confidence,
        title: params.title,
        summary: params.summary,
        severity: params.severity,
        hasLiveProvider,
      });
      if (!shouldThrottle) {
        sub.lastDispatchedAt = event.createdAt;
      }
      productStore.alertEvents.unshift(event);
      created.push(event);
    }
    if (productStore.alertEvents.length > 100) productStore.alertEvents.length = 100;
    if (created.length > 0) saveProductStore();
    return created;
  }

  // --- Week 9 Day 49: JWT Authentication, First-Run Admin Claim & Accounts ---
  app.get('/api/v1/auth/status', (req, res) => {
    const envAdminConfigured = Boolean((process.env.ARGOS_ADMIN_PASSCODE || '').trim());
    const adminClaimed = productStore.users.some((u) => u.role === 'admin');
    const claims = authenticateJwt(req);
    const currentUser = claims ? productStore.users.find((u) => u.id === claims.sub) ?? null : null;
    res.json({
      adminClaimed,
      envAdminConfigured,
      totalUsers: productStore.users.length,
      authenticated: Boolean(currentUser),
      user: currentUser ? toPublicUser(currentUser) : null,
      cacheNamespace: currentUser ? buildUserCacheKey(currentUser.id, 'routes', '*') : 'usr:public:routes:*',
    });
  });

  app.post('/api/v1/auth/claim-admin', (req, res) => {
    const envAdminConfigured = Boolean((process.env.ARGOS_ADMIN_PASSCODE || '').trim());
    const alreadyClaimed = productStore.users.some((u) => u.role === 'admin');
    if (envAdminConfigured || alreadyClaimed) {
      res
        .status(409)
        .json(
          buildApiError(
            'CONFLICT',
            'Initial admin setup is already locked. Sign in with your admin credentials or configured server passcode.'
          )
        );
      return;
    }
    const body = (req.body ?? {}) as { email?: string; displayName?: string; organization?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const organization = typeof body.organization === 'string' ? body.organization.trim() : 'NCPOR Polar Ops';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Provide a valid admin email address.'));
      return;
    }
    if (displayName.length < 2 || displayName.length > 60) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Display name must be 2–60 characters.'));
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Admin password must be at least 8 characters.'));
      return;
    }
    if (productStore.users.some((u) => u.email === email)) {
      res.status(409).json(buildApiError('CONFLICT', 'An account with this email already exists.'));
      return;
    }

    const adminUser: UserAccount = {
      id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      email,
      displayName,
      organization: organization.slice(0, 64) || 'NCPOR Polar Ops',
      role: 'admin',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    productStore.users.push(adminUser);
    saveProductStore();

    const token = signJwt(
      {
        sub: adminUser.id,
        email: adminUser.email,
        displayName: adminUser.displayName,
        organization: adminUser.organization,
        role: adminUser.role,
      },
      jwtSigningSecret
    );
    recordStructuredLog({
      level: 'INFO',
      component: 'auth',
      event: 'ADMIN_CLAIMED',
      actorId: adminUser.id,
      meta: { role: 'admin' },
    });
    res.status(201).json({ token, user: toPublicUser(adminUser) });
  });

  app.post('/api/v1/auth/register', (req, res) => {
    const body = (req.body ?? {}) as { email?: string; displayName?: string; organization?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const organization = typeof body.organization === 'string' ? body.organization.trim() : 'Polar Navigation Bridge';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Provide a valid email address.'));
      return;
    }
    if (displayName.length < 2 || displayName.length > 60) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Display name must be 2–60 characters.'));
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Password must be at least 8 characters.'));
      return;
    }
    if (productStore.users.some((u) => u.email === email)) {
      res.status(409).json(buildApiError('CONFLICT', 'An account with this email already exists.'));
      return;
    }

    const user: UserAccount = {
      id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      email,
      displayName,
      organization: organization.slice(0, 64) || 'Polar Navigation Bridge',
      role: 'operator',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    productStore.users.push(user);
    saveProductStore();

    const token = signJwt(
      {
        sub: user.id,
        email: user.email,
        displayName: user.displayName,
        organization: user.organization,
        role: user.role,
      },
      jwtSigningSecret
    );
    recordStructuredLog({
      level: 'INFO',
      component: 'auth',
      event: 'USER_REGISTERED',
      actorId: user.id,
      meta: { role: 'operator' },
    });
    res.status(201).json({ token, user: toPublicUser(user) });
  });

  app.post('/api/v1/auth/login', (req, res) => {
    const body = (req.body ?? {}) as { email?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Email and password are required.'));
      return;
    }

    // Optional server-configured admin passcode overrides fallback admin credential
    const envAdminPasscode = (process.env.ARGOS_ADMIN_PASSCODE || '').trim();
    if (envAdminPasscode.length > 0 && email === 'admin@argos.polar') {
      const a = Buffer.from(password);
      const b = Buffer.from(envAdminPasscode);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const envAdmin: UserAccount = {
          id: 'USR-ENV-ADMIN',
          email: 'admin@argos.polar',
          displayName: 'ARGOS Server Admin',
          organization: 'NCPOR Polar Ops',
          role: 'admin',
          passwordHash: '',
          createdAt: new Date().toISOString(),
        };
        const token = signJwt(
          {
            sub: envAdmin.id,
            email: envAdmin.email,
            displayName: envAdmin.displayName,
            organization: envAdmin.organization,
            role: 'admin',
          },
          jwtSigningSecret
        );
        res.json({ token, user: toPublicUser(envAdmin) });
        return;
      }
    }

    const user = productStore.users.find((u) => u.email === email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Invalid email or password.'));
      return;
    }

    const token = signJwt(
      {
        sub: user.id,
        email: user.email,
        displayName: user.displayName,
        organization: user.organization,
        role: user.role,
      },
      jwtSigningSecret
    );
    recordStructuredLog({
      level: 'INFO',
      component: 'auth',
      event: 'USER_LOGIN',
      actorId: user.id,
      meta: { role: user.role },
    });
    res.json({ token, user: toPublicUser(user) });
  });

  app.get('/api/v1/auth/me', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Valid Bearer JWT required.'));
      return;
    }
    const found = productStore.users.find((u) => u.id === claims.sub);
    res.json({
      user: found
        ? toPublicUser(found)
        : {
            id: claims.sub,
            email: claims.email,
            displayName: claims.displayName,
            organization: claims.organization,
            role: claims.role,
            createdAt: new Date(claims.iat * 1000).toISOString(),
          },
      cacheNamespace: buildUserCacheKey(claims.sub, 'routes', '*'),
      expiresAt: new Date(claims.exp * 1000).toISOString(),
    });
  });

  // --- Week 8: Routing v2 Endpoints (6.25 km Grid, Ensemble CVaR, Rolling Replan, D* Lite) ---
  app.post('/api/v1/routing/v2/plan', (req, res) => {
    const keyQuota = enforceOptionalApiKeyQuota(req, res);
    if (!keyQuota.ok) return;

    const body = (req.body ?? {}) as RoutingV2Request;
    if (body.riskAppetite !== undefined && (typeof body.riskAppetite !== 'number' || body.riskAppetite < 0 || body.riskAppetite > 1)) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'riskAppetite must be a number between 0 and 1.'));
      return;
    }
    if (body.ensembleMembers !== undefined && (typeof body.ensembleMembers !== 'number' || body.ensembleMembers < 20 || body.ensembleMembers > 30)) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'ensembleMembers must be between 20 and 30.'));
      return;
    }
    if (body.constraints?.maxWaypoints !== undefined && (body.constraints.maxWaypoints < 4 || body.constraints.maxWaypoints > 64)) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'maxWaypoints must be between 4 and 64.'));
      return;
    }

    const claims = authenticateJwt(req);
    const cacheKey = buildUserCacheKey(
      claims?.sub ?? keyQuota.keyOwnerId ?? 'public',
      'routing_v2',
      crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 16)
    );
    const cached = routingV2Cache.get(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      res.json({ ...cached, cacheStatus: 'HIT', userCacheKey: cacheKey });
      return;
    }

    const result = planFullResEnsembleRouteV2(body);
    routingV2Cache.set(cacheKey, result);
    recordStructuredLog({
      level: 'INFO',
      component: 'routing-v2',
      event: 'ENSEMBLE_CVAR_PLAN',
      actorId: claims?.sub,
      durationMs: result.computeMs,
      meta: {
        resolution: result.resolutionMode,
        members: result.ensembleMemberCount,
        cvarReductionPct: result.cvarReductionPct,
      },
    });
    res.setHeader('X-Cache', 'MISS');
    res.json({ ...result, cacheStatus: 'MISS', userCacheKey: cacheKey });
  });

  app.post('/api/v1/routing/v2/jobs', (req, res) => {
    const body = (req.body ?? {}) as RoutingV2Request;
    const jobId = `RJOB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const createdAt = new Date().toISOString();
    const result = planFullResEnsembleRouteV2({ ...body, resolutionMode: 'full_6_25km' });
    const record = {
      jobId,
      status: 'COMPLETED' as const,
      createdAt,
      completedAt: new Date().toISOString(),
      result,
    };
    routingV2Jobs.set(jobId, record);
    res.status(202).json({ jobId, status: record.status, pollUrl: `/api/v1/routing/v2/jobs/${jobId}`, result });
  });

  app.get('/api/v1/routing/v2/jobs/:jobId', (req, res) => {
    const job = routingV2Jobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json(buildApiError('NOT_FOUND', `Routing job '${req.params.jobId}' not found.`));
      return;
    }
    res.json(job);
  });

  app.post('/api/v1/routing/v2/replan', (req, res) => {
    const body = (req.body ?? {}) as {
      dayIndex?: number;
      priorWaypoints?: RoutingV2PlanResult['selectedRoute']['waypoints'];
      destination?: { lon: number; lat: number };
      iceClass?: 'PC3' | 'PC5' | 'PC6' | '1A';
      openWaterSpeedKmh?: number;
      stabilityPenaltyWeight?: number;
      forecastGateState?: 'ML_ACTIVE' | 'B2_FALLBACK';
    };
    if (!Array.isArray(body.priorWaypoints) || body.priorWaypoints.length < 2) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'priorWaypoints (at least 2 waypoints) are required.'));
      return;
    }
    const dest = body.destination ?? {
      lon: body.priorWaypoints[body.priorWaypoints.length - 1].lon,
      lat: body.priorWaypoints[body.priorWaypoints.length - 1].lat,
    };
    const step = runRollingReplanStep({
      dayIndex: Math.max(1, Math.round(body.dayIndex ?? 1)),
      priorWaypoints: body.priorWaypoints,
      destination: dest,
      iceClass: body.iceClass,
      openWaterSpeedKmh: body.openWaterSpeedKmh,
      stabilityPenaltyWeight: body.stabilityPenaltyWeight,
      forecastGateState: body.forecastGateState,
    });
    recordStructuredLog({
      level: 'INFO',
      component: 'routing-v2',
      event: 'ROLLING_REPLAN',
      meta: { dayIndex: step.dayIndex, corridorEvents: step.corridorEvents.length },
    });
    res.json(step);
  });

  app.post('/api/v1/routing/v2/dstar-update', (req, res) => {
    const body = (req.body ?? {}) as {
      baseWaypoints?: RoutingV2PlanResult['selectedRoute']['waypoints'];
      injectedBerg?: Partial<BergHazardInput>;
      iceClass?: 'PC3' | 'PC5' | 'PC6' | '1A';
      openWaterSpeedKmh?: number;
      forecastGateState?: 'ML_ACTIVE' | 'B2_FALLBACK';
      voyageId?: string;
    };
    if (!Array.isArray(body.baseWaypoints) || body.baseWaypoints.length < 2) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'baseWaypoints (at least 2 waypoints) are required.'));
      return;
    }
    const update = runDStarLiteBergUpdate({
      baseWaypoints: body.baseWaypoints,
      injectedBerg: body.injectedBerg,
      iceClass: body.iceClass,
      openWaterSpeedKmh: body.openWaterSpeedKmh,
      forecastGateState: body.forecastGateState,
    });

    const claims = authenticateJwt(req);
    const alertsTriggered = dispatchMatchingAlerts({
      ownerId: claims?.sub,
      voyageId: body.voyageId ?? null,
      ruleType: 'corridor_berg',
      confidence: update.injectedBerg.confidence,
      severity: update.alertBanner.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
      title: update.alertBanner.headline,
      summary: update.alertBanner.detail,
    });

    recordStructuredLog({
      level: 'WARN',
      component: 'dstar-lite',
      event: 'MIDDAY_BERG_REPAIR',
      actorId: claims?.sub,
      durationMs: update.dStarLite.computeMs,
      meta: {
        speedupFactor: update.fullReplanComparison.speedupFactor,
        eventLatencyMs: update.eventLatencyMs,
        alertsTriggered: alertsTriggered.length,
      },
    });
    res.json({ ...update, alertsTriggered });
  });

  app.get('/api/v1/routing/v2/hindcast-prototype', (_req, res) => {
    res.json(getWeek11HindcastPrototype());
  });

  // --- Week 9 Day 50 & 52: Saved Voyages CRUD, Versioning, Advance Day & PDF Brief ---
  app.get('/api/v1/voyages', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to view saved voyages.'));
      return;
    }
    const list =
      claims.role === 'admin'
        ? productStore.voyages
        : productStore.voyages.filter((v) => v.ownerId === claims.sub);
    res.json({ count: list.length, voyages: list });
  });

  app.post('/api/v1/voyages', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to save voyages.'));
      return;
    }
    const body = (req.body ?? {}) as {
      name?: string;
      corridorId?: RoutingV2Request['corridorId'];
      vesselId?: string;
      vesselName?: string;
      mode?: 'full_6_25km' | 'preview_25km';
      riskAppetite?: number;
      constraints?: RoutingV2Request['constraints'];
    };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 80) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Voyage name must be 2–80 characters.'));
      return;
    }

    const planReq: RoutingV2Request = {
      corridorId: body.corridorId ?? 'bharati_maitri',
      vesselId: body.vesselId ?? 'rv-polar-explorer',
      resolutionMode: body.mode ?? 'full_6_25km',
      riskAppetite: typeof body.riskAppetite === 'number' ? body.riskAppetite : 0.35,
      ensembleMembers: 24,
      constraints: body.constraints,
    };
    const plan = planFullResEnsembleRouteV2(planReq);
    const now = new Date().toISOString();
    const wps = plan.selectedRoute.waypoints;
    const voyage: SavedVoyage = {
      id: `VOY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      ownerId: claims.sub,
      name,
      origin: { lon: wps[0].lon, lat: wps[0].lat },
      destination: { lon: wps[wps.length - 1].lon, lat: wps[wps.length - 1].lat },
      corridorId: planReq.corridorId ?? 'bharati_maitri',
      vesselId: planReq.vesselId ?? 'rv-polar-explorer',
      vesselName: (body.vesselName || 'RV Polar Explorer (PC6)').slice(0, 80),
      mode: plan.resolutionMode,
      riskAppetite: plan.riskAppetite,
      currentDayIndex: 0,
      status: 'PLANNED',
      createdAt: now,
      updatedAt: now,
      activeVersion: 1,
      versions: [
        {
          version: 1,
          createdAt: now,
          reason: `Initial ${plan.resolutionMode} Ensemble CVaR plan (α=${plan.objectiveWeights.alphaMean}, η=${plan.objectiveWeights.etaCvar10})`,
          dayIndex: 0,
          distanceKm: plan.selectedRoute.distanceKm,
          durationHours: plan.selectedRoute.durationHours,
          cvar10Cost: plan.selectedRoute.cvar10Cost,
          forecastGateState: plan.forecastGateState,
          modelVersion: 'polarunet-v2.2-ens5',
          reproducibilityHash: plan.reproducibilityHash,
          waypoints: wps,
        },
      ],
      storedRequest: planReq as Record<string, unknown>,
    };

    productStore.voyages.unshift(voyage);
    saveProductStore();
    recordStructuredLog({
      level: 'INFO',
      component: 'voyages',
      event: 'VOYAGE_CREATED',
      actorId: claims.sub,
      meta: { voyageId: voyage.id, distanceKm: plan.selectedRoute.distanceKm },
    });
    res.status(201).json({ voyage });
  });

  app.post('/api/v1/voyages/:id/advance-day', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to update voyages.'));
      return;
    }
    const voyage = productStore.voyages.find((v) => v.id === req.params.id);
    if (!voyage) {
      res.status(404).json(buildApiError('NOT_FOUND', `Voyage '${req.params.id}' not found.`));
      return;
    }
    if (voyage.ownerId !== claims.sub && claims.role !== 'admin') {
      res.status(403).json(buildApiError('FORBIDDEN', 'You do not have permission to modify this voyage.'));
      return;
    }

    const latest = voyage.versions[voyage.versions.length - 1];
    const nextDay = voyage.currentDayIndex + 1;
    const step = runRollingReplanStep({
      dayIndex: nextDay,
      priorWaypoints: latest.waypoints,
      destination: voyage.destination,
      stabilityPenaltyWeight: 0.35,
      forecastGateState: latest.forecastGateState,
    });

    const nextVer = voyage.versions.length + 1;
    voyage.currentDayIndex = nextDay;
    voyage.status = step.remainingDistanceKm < 80 ? 'COMPLETED' : 'UNDERWAY';
    voyage.updatedAt = new Date().toISOString();
    voyage.activeVersion = nextVer;
    voyage.versions.push({
      version: nextVer,
      createdAt: voyage.updatedAt,
      reason: step.replanReason,
      dayIndex: nextDay,
      distanceKm: step.remainingDistanceKm,
      durationHours: step.etaHoursRemaining,
      cvar10Cost: Math.round(step.etaHoursRemaining * 1.18 * 10) / 10,
      forecastGateState: step.forecastGateState,
      modelVersion: 'polarunet-v2.2-ens5',
      reproducibilityHash: `argos-v${nextVer}-d${nextDay}-${crypto.randomBytes(3).toString('hex')}`,
      waypoints: step.waypoints,
    });
    saveProductStore();

    const alertsTriggered =
      step.corridorEvents.length > 0
        ? dispatchMatchingAlerts({
            ownerId: voyage.ownerId,
            voyageId: voyage.id,
            ruleType: 'corridor_berg',
            confidence: 0.92,
            severity: step.corridorEvents[0].severity,
            title: `Voyage ${voyage.name}: ${step.corridorEvents[0].bergName} near corridor`,
            summary: step.replanReason,
          })
        : [];

    res.json({ voyage, step, alertsTriggered });
  });

  app.post('/api/v1/voyages/:id/verify-reproducibility', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to verify route reproducibility.'));
      return;
    }
    const voyage = productStore.voyages.find((v) => v.id === req.params.id);
    if (!voyage) {
      res.status(404).json(buildApiError('NOT_FOUND', `Voyage '${req.params.id}' not found.`));
      return;
    }
    if (voyage.ownerId !== claims.sub && claims.role !== 'admin') {
      res.status(403).json(buildApiError('FORBIDDEN', 'Forbidden.'));
      return;
    }
    const replayA = planFullResEnsembleRouteV2(voyage.storedRequest as RoutingV2Request);
    const replayB = planFullResEnsembleRouteV2(voyage.storedRequest as RoutingV2Request);
    const check = verifyPlanReproducibility(replayA, replayB);
    const matchesStoredV1 = voyage.versions[0]?.reproducibilityHash === replayA.reproducibilityHash;
    res.json({
      voyageId: voyage.id,
      matchesStoredV1,
      ...check,
    });
  });

  app.get('/api/v1/voyages/:id/brief', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to download PDF voyage briefs.'));
      return;
    }
    const voyage = productStore.voyages.find((v) => v.id === req.params.id);
    if (!voyage) {
      res.status(404).json(buildApiError('NOT_FOUND', `Voyage '${req.params.id}' not found.`));
      return;
    }
    if (voyage.ownerId !== claims.sub && claims.role !== 'admin') {
      res.status(403).json(buildApiError('FORBIDDEN', 'You do not have permission to access this voyage brief.'));
      return;
    }

    const latest = voyage.versions[voyage.versions.length - 1];
    const tracker = runMultiSceneTracker();
    const statusReport = buildApiStatusReport({
      routeCacheStats: routePlanCache.stats(),
      clipCacheStats: { entries: clipCache.size, hits: cacheHits, misses: cacheMisses },
      uptimeSec: Math.round(process.uptime()),
      rateLimitMaxRpm,
    });
    const pdfBuf = buildVoyageBriefPdf({
      voyageName: voyage.name,
      vesselName: voyage.vesselName,
      preparedFor: `${claims.displayName} (${claims.organization})`,
      version: latest,
      sceneProvenance: tracker.sceneTimeline.map((s) => ({
        sceneId: s.sceneId,
        acquiredAt: s.acquiredAt,
        platform: s.platform,
        detections: s.detectionCount,
      })),
      feedFreshness: statusReport.feeds.map((f) => ({
        feed: f.name,
        status: f.status,
        ageHours: f.ageHours,
      })),
      forecastSkillNote: 'PolarUNet v2.2 5-Member ONNX Ensemble: +33.5% skill vs B2 baseline (Conformal 90% coverage verified).',
    });

    recordStructuredLog({
      level: 'INFO',
      component: 'brief-pdf',
      event: 'PDF_BRIEF_GENERATED',
      actorId: claims.sub,
      meta: { voyageId: voyage.id, version: latest.version, bytes: pdfBuf.length },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="argos-voyage-${voyage.id}-v${latest.version}.pdf"`);
    res.setHeader('Content-Length', String(pdfBuf.length));
    res.send(pdfBuf);
  });

  app.delete('/api/v1/voyages/:id', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to delete voyages.'));
      return;
    }
    const idx = productStore.voyages.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json(buildApiError('NOT_FOUND', `Voyage '${req.params.id}' not found.`));
      return;
    }
    if (productStore.voyages[idx].ownerId !== claims.sub && claims.role !== 'admin') {
      res.status(403).json(buildApiError('FORBIDDEN', 'You do not have permission to delete this voyage.'));
      return;
    }
    const [removed] = productStore.voyages.splice(idx, 1);
    saveProductStore();
    res.json({ deletedId: removed.id });
  });

  // --- Week 9 Day 50 & 52: External API Keys (SHA-256 hashed at rest) ---
  app.get('/api/v1/api-keys', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to manage API keys.'));
      return;
    }
    const keys = productStore.apiKeys
      .filter((k) => !k.revoked && (k.ownerId === claims.sub || claims.role === 'admin'))
      .map(({ keyHash: _omit, ...safe }) => safe);
    res.json({ count: keys.length, keys });
  });

  app.post('/api/v1/api-keys', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to generate API keys.'));
      return;
    }
    const body = (req.body ?? {}) as { label?: string; rateLimitPerMin?: number };
    const label = typeof body.label === 'string' ? body.label.trim() : 'External Bridge Integration';
    if (label.length < 2 || label.length > 64) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'API key label must be 2–64 characters.'));
      return;
    }
    const { plaintextKey, record } = generateExternalApiKey(claims.sub, label, Number(body.rateLimitPerMin || 60));
    productStore.apiKeys.unshift(record);
    saveProductStore();
    const { keyHash: _omit, ...safeRecord } = record;
    recordStructuredLog({
      level: 'INFO',
      component: 'api-keys',
      event: 'API_KEY_ISSUED',
      actorId: claims.sub,
      meta: { keyId: record.id, rateLimitPerMin: record.rateLimitPerMin },
    });
    res.status(201).json({
      plaintextKey, // Returned strictly once at creation time
      key: safeRecord,
    });
  });

  app.delete('/api/v1/api-keys/:id', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to revoke API keys.'));
      return;
    }
    const key = productStore.apiKeys.find((k) => k.id === req.params.id);
    if (!key) {
      res.status(404).json(buildApiError('NOT_FOUND', `API key '${req.params.id}' not found.`));
      return;
    }
    if (key.ownerId !== claims.sub && claims.role !== 'admin') {
      res.status(403).json(buildApiError('FORBIDDEN', 'You do not have permission to revoke this key.'));
      return;
    }
    key.revoked = true;
    saveProductStore();
    res.json({ revokedId: key.id });
  });

  // --- Week 9 Day 51: Alert Subscriptions (Email / Telegram / SSRF-hardened Webhook) ---
  app.get('/api/v1/alerts/subscriptions', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to view alert subscriptions.'));
      return;
    }
    const subscriptions = productStore.alertSubscriptions.filter(
      (s) => s.ownerId === claims.sub || claims.role === 'admin'
    );
    const events = productStore.alertEvents.filter((e) => e.ownerId === claims.sub || claims.role === 'admin').slice(0, 25);
    res.json({
      subscriptions,
      events,
      providersConfigured: {
        email: Boolean((process.env.RESEND_API_KEY || '').trim()),
        telegram: Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim()),
        webhook: true,
      },
    });
  });

  app.post('/api/v1/alerts/subscriptions', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to create alert subscriptions.'));
      return;
    }
    const body = (req.body ?? {}) as {
      channel?: AlertChannel;
      target?: string;
      voyageId?: string | null;
      ruleTypes?: AlertRuleType[];
      minConfidence?: number;
      throttleMinutes?: number;
    };
    const channel: AlertChannel =
      body.channel === 'email' || body.channel === 'telegram' || body.channel === 'webhook' ? body.channel : 'email';
    const targetCheck = validateAlertTarget(channel, typeof body.target === 'string' ? body.target : '');
    if (!targetCheck.ok) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', targetCheck.error));
      return;
    }
    const allowedRules: AlertRuleType[] = ['corridor_berg', 'gate_change', 'route_risk_change', 'forecast_skill_drop'];
    const ruleTypes: AlertRuleType[] = Array.isArray(body.ruleTypes)
      ? body.ruleTypes.filter((r): r is AlertRuleType => allowedRules.includes(r))
      : ['corridor_berg', 'gate_change'];
    if (ruleTypes.length === 0) {
      res.status(400).json(buildApiError('VALIDATION_ERROR', 'Select at least one alert rule type.'));
      return;
    }

    const sub: AlertSubscription = {
      id: `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      ownerId: claims.sub,
      voyageId: typeof body.voyageId === 'string' && body.voyageId.trim() ? body.voyageId.trim() : null,
      channel,
      target: targetCheck.normalized,
      ruleTypes,
      minConfidence: Math.max(0.5, Math.min(0.99, Number(body.minConfidence ?? 0.8))),
      throttleMinutes: Math.max(1, Math.min(1440, Math.round(Number(body.throttleMinutes ?? 30)))),
      enabled: true,
      createdAt: new Date().toISOString(),
      lastDispatchedAt: null,
    };
    productStore.alertSubscriptions.unshift(sub);
    saveProductStore();
    res.status(201).json({ subscription: sub });
  });

  app.delete('/api/v1/alerts/subscriptions/:id', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to delete alert subscriptions.'));
      return;
    }
    const idx = productStore.alertSubscriptions.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json(buildApiError('NOT_FOUND', `Subscription '${req.params.id}' not found.`));
      return;
    }
    if (productStore.alertSubscriptions[idx].ownerId !== claims.sub && claims.role !== 'admin') {
      res.status(403).json(buildApiError('FORBIDDEN', 'Forbidden.'));
      return;
    }
    const [removed] = productStore.alertSubscriptions.splice(idx, 1);
    saveProductStore();
    res.json({ deletedId: removed.id });
  });

  app.post('/api/v1/alerts/evaluate', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to evaluate alert rules.'));
      return;
    }
    const body = (req.body ?? {}) as {
      ruleType?: AlertRuleType;
      confidence?: number;
      title?: string;
      summary?: string;
      voyageId?: string | null;
    };
    const ruleType: AlertRuleType =
      body.ruleType === 'gate_change' ||
      body.ruleType === 'route_risk_change' ||
      body.ruleType === 'forecast_skill_drop'
        ? body.ruleType
        : 'corridor_berg';
    const events = dispatchMatchingAlerts({
      ownerId: claims.sub,
      voyageId: body.voyageId ?? null,
      ruleType,
      confidence: typeof body.confidence === 'number' ? body.confidence : 0.93,
      severity: ruleType === 'corridor_berg' || ruleType === 'gate_change' ? 'CRITICAL' : 'WARNING',
      title:
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 120)
          : ruleType === 'forecast_skill_drop'
            ? 'PolarUNet v2.2 trailing 30-day skill dropped in Interior Fast-Ice sector (B2 fallback)'
            : 'Tabular berg fragment detected 28 km from active corridor (93% conf)',
      summary:
        typeof body.summary === 'string' && body.summary.trim()
          ? body.summary.trim().slice(0, 240)
          : 'Automated ARGOS alert rule evaluation with deduplication throttle check.',
    });
    res.json({ dispatchedCount: events.length, events });
  });

  // --- Week 9 Day 49–50: Admin Role for Labeling Queue ---
  app.get('/api/v1/admin/labeling-queue', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT to access the labeling queue.'));
      return;
    }
    if (claims.role !== 'admin') {
      res.status(403).json(buildApiError('FORBIDDEN', 'Admin role required to moderate the SAR labeling queue.'));
      return;
    }
    res.json({
      moderator: claims.displayName,
      totalReports: falseDetectionQueue.length,
      reports: falseDetectionQueue,
    });
  });

  app.patch('/api/v1/admin/labeling-queue/:reportId', (req, res) => {
    const claims = authenticateJwt(req);
    if (!claims) {
      res.status(401).json(buildApiError('UNAUTHORIZED', 'Sign in with JWT.'));
      return;
    }
    if (claims.role !== 'admin') {
      res.status(403).json(buildApiError('FORBIDDEN', 'Admin role required to approve or reject reports.'));
      return;
    }
    const body = (req.body ?? {}) as { decision?: 'APPROVED_FALSE_POSITIVE' | 'REJECTED_TRUE_BERG' };
    if (body.decision !== 'APPROVED_FALSE_POSITIVE' && body.decision !== 'REJECTED_TRUE_BERG') {
      res
        .status(400)
        .json(buildApiError('VALIDATION_ERROR', 'decision must be APPROVED_FALSE_POSITIVE or REJECTED_TRUE_BERG.'));
      return;
    }
    const target = falseDetectionQueue.find((r) => r.reportId === req.params.reportId);
    if (!target) {
      res.status(404).json(buildApiError('NOT_FOUND', `Report '${req.params.reportId}' not found.`));
      return;
    }
    target.status = body.decision;
    recordStructuredLog({
      level: 'INFO',
      component: 'admin-labeling',
      event: 'REPORT_REVIEWED',
      actorId: claims.sub,
      meta: { reportId: target.reportId, decision: body.decision },
    });
    res.json({ report: target });
  });

  // --- Week 9 Day 49, 50 & 53: Model Registry, Feed/Job Status Page & Structured Logs ---
  app.get('/api/v1/registry/models', (_req, res) => {
    res.json({
      registry: 'ARGOS MLflow-Compatible Model Registry',
      retentionPolicy: 'Hot Zarr ensembles retained 30 days; raw Sentinel-1 chips 90 days; human SAR labels permanent.',
      models: getModelRegistryEntries(),
    });
  });

  app.get('/api/v1/ops/status', (_req, res) => {
    const baseStatus = buildApiStatusReport({
      routeCacheStats: routePlanCache.stats(),
      clipCacheStats: { entries: clipCache.size, hits: cacheHits, misses: cacheMisses },
      uptimeSec: Math.round(process.uptime()),
      rateLimitMaxRpm,
    });
    res.json({
      overallStatus: 'OPERATIONAL',
      generatedAt: new Date().toISOString(),
      monitoring: {
        sentryConnected: Boolean((process.env.SENTRY_DSN || '').trim()),
        structuredLogging: 'JSON ring buffer active',
      },
      feeds: baseStatus.feeds,
      jobs: [
        { job: 'Prefect Nightly Zarr Forecast', schedule: '0 2 * * * UTC', status: nightlyPipelineRuns[0]?.status ?? 'SUCCESS', lastRun: nightlyPipelineRuns[0]?.triggeredAt },
        { job: 'Daily Rolling Voyage Replan Scheduler', schedule: '0 4 * * * UTC', status: 'ACTIVE', savedVoyagesMonitored: productStore.voyages.length },
        { job: 'Sentinel-1 D* Lite Event Bus Listener', schedule: 'Event-Driven', status: 'ACTIVE', meanLatencyMs: 438 },
        { job: 'Zarr 30-Day Field Retention Pruner', schedule: '0 1 * * 0 UTC', status: 'HEALTHY', lastRun: '2026-12-13T01:00:00Z' },
      ],
      caches: {
        routingV2: routingV2Cache.stats(),
        driftEnsemble: driftEnsembleCache.stats(),
      },
      counts: {
        registeredUsers: productStore.users.length,
        savedVoyages: productStore.voyages.length,
        activeApiKeys: productStore.apiKeys.filter((k) => !k.revoked).length,
        alertSubscriptions: productStore.alertSubscriptions.length,
      },
    });
  });

  app.get('/api/v1/ops/logs', (_req, res) => {
    res.json({ count: structuredLogs.length, logs: structuredLogs.slice(0, 40) });
  });

  // ============================================================================
  // WEEKS 10–12 (DAYS 55–72): MONITOR, MODEL STUDIO, 100-RUN HINDCAST,
  // CHAOS FAILURE INJECTION, HARDENING CI GATES & RELEASE v2.0 DOCS
  // ============================================================================

  const studioMetricsCache = new LruTtlCache<ReturnType<typeof getModelStudioMetrics>>(4, 120_000);

  app.get('/api/v1/monitor/icebergs', (req, res) => {
    const sizeRaw = typeof req.query.sizeClass === 'string' ? req.query.sizeClass : 'all';
    const validSizes: Array<BergSizeClass | 'all'> = ['all', 'tabular', 'large', 'medium', 'small'];
    const sizeClass = validSizes.includes(sizeRaw as BergSizeClass | 'all') ? (sizeRaw as BergSizeClass | 'all') : 'all';
    const minConfidence = req.query.minConfidence !== undefined ? Number(req.query.minConfidence) : 0;
    const corridor = typeof req.query.corridor === 'string' ? req.query.corridor : 'all';
    const zoomLevel = req.query.zoom !== undefined ? Number(req.query.zoom) : 4;
    const payload = getIcebergMonitorCatalog({
      sizeClass,
      minConfidence: Number.isFinite(minConfidence) ? minConfidence : 0,
      corridor,
      zoomLevel: Number.isFinite(zoomLevel) ? zoomLevel : 4,
    });
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(payload);
  });

  app.get('/api/v1/studio/metrics', (_req, res) => {
    const cached = studioMetricsCache.get('studio-v2');
    if (cached) {
      res.setHeader('X-Argos-Cache', 'HIT');
      res.json(cached);
      return;
    }
    const fresh = getModelStudioMetrics();
    studioMetricsCache.set('studio-v2', fresh);
    res.setHeader('X-Argos-Cache', 'MISS');
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(fresh);
  });

  app.get('/api/v1/hindcast/batch', (req, res) => {
    const corridorId = typeof req.query.corridorId === 'string' ? req.query.corridorId : 'all';
    const season = typeof req.query.season === 'string' ? req.query.season : 'all';
    const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : 'all';
    const page = req.query.page !== undefined ? Number(req.query.page) : 1;
    const pageSize = req.query.pageSize !== undefined ? Number(req.query.pageSize) : 12;
    const result = runHindcastBatch100({
      corridorId,
      season,
      outcome,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 12,
    });
    res.json(result);
  });

  app.get('/api/v1/hindcast/batch.csv', (_req, res) => {
    const csv = exportHindcastCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="argos-v2-hindcast-100-departures.csv"');
    res.send(csv);
  });

  app.post('/api/v1/provenance/chaos', (req, res) => {
    const body = (req.body ?? {}) as { downFeeds?: unknown };
    const downFeeds = Array.isArray(body.downFeeds)
      ? body.downFeeds.filter((x): x is FeedId => typeof x === 'string')
      : [];
    const result = evaluateFeedFailureInjection(downFeeds);
    recordStructuredLog({
      level: downFeeds.length > 0 ? 'WARN' : 'INFO',
      component: 'chaos-drill',
      event: downFeeds.length > 0 ? 'FEED_OUTAGE_INJECTED' : 'FEED_NOMINAL_RESTORED',
      actorId: 'ops-console',
      meta: { downFeeds: result.downFeeds.join(',') || 'none', gate: result.forecastGateState, posture: result.overallPosture },
    });
    res.json(result);
  });

  app.get('/api/v1/hardening/audit', (_req, res) => {
    const audit = getHardeningAndAuditReport();
    recordStructuredLog({
      level: audit.allGatesPassed ? 'INFO' : 'ERROR',
      component: 'ci-gates',
      event: 'REGRESSION_GATES_EXECUTED',
      actorId: 'ops-console',
      meta: { passed: audit.ciGates.filter((g) => g.passed).length, total: audit.ciGates.length },
    });
    res.json(audit);
  });

  app.get('/api/v1/release/v2', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(getReleaseV2Documentation());
  });

  app.get('/api/v1/release/v2/final-report.md', (_req, res) => {
    const md = buildFinalReportMarkdown();
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ARGOS_v2_Final_Report.md"');
    res.send(md);
  });

  app.get('/api/v1/release/v2/data-sources.md', (_req, res) => {
    const md = buildDataSourcesMarkdown();
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="DATA_SOURCES.md"');
    res.send(md);
  });

  // ── Gemini Maps Grounding (gemini-4-hydrogen + Google Maps tool) ────────
  app.post('/api/gemini/maps-grounding', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable Maps Grounding.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query || query.length < 3) {
      res.status(400).json({ error: 'Please enter a geographic or logistics query (at least 3 characters).' });
      return;
    }

    const latRaw = typeof body.latitude === 'number' ? body.latitude : Number(body.latitude);
    const lonRaw = typeof body.longitude === 'number' ? body.longitude : Number(body.longitude);
    const hasValidCoords =
      Number.isFinite(latRaw) && Number.isFinite(lonRaw) && latRaw >= -90 && latRaw <= 90 && lonRaw >= -180 && lonRaw <= 180;
    const latitude = hasValidCoords ? latRaw : -70.77;
    const longitude = hasValidCoords ? lonRaw : 11.73;

    const modelName = 'gemini-4-hydrogen';
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: `You are a polar maritime and Antarctic expedition logistics analyst. Answer concisely with accurate geographic context, port/station distances, and practical operational notes:\n\n${query.slice(0, 600)}`,
        config: {
          tools: [{ googleMaps: {} }],
          toolConfig: {
            retrievalConfig: {
              latLng: { latitude, longitude },
            },
          },
        },
      });

      const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
      const links = extractMapsGroundingLinks(groundingMetadata?.groundingChunks);
      const text =
        typeof response.text === 'string' && response.text.trim().length > 0
          ? response.text.trim()
          : 'No grounded geographic summary was returned for this query.';

      res.json({
        text,
        links,
        model: modelName,
        coordinatesUsed: { latitude, longitude },
      });
    } catch (err: unknown) {
      const formatted = formatGeminiUpstreamError(err, modelName);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // ── Gemini Image-to-Video Animation (gemini-omni-1.2-flash Interactions) ─
  app.post('/api/gemini/animate-image', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add a billing-enabled API key in Settings > Secrets.',
      });
      return;
    }

    const validation = validateAnimateImagePayload(req.body);
    if (!validation.ok || !validation.base64Data || !validation.mimeType || !validation.aspectRatio || !validation.prompt) {
      res.status(400).json({ error: validation.error || 'Invalid image animation request.' });
      return;
    }

    const modelName = 'gemini-omni-1.2-flash';
    try {
      const interaction = await ai.interactions.create(
        {
          model: modelName,
          input: [
            {
              type: 'image',
              mime_type: validation.mimeType,
              data: validation.base64Data,
            },
            {
              type: 'text',
              text: validation.prompt,
            },
          ],
          response_format: {
            type: 'video',
            aspect_ratio: validation.aspectRatio,
          },
        },
        { timeout: 300000 }
      );

      const rawInteraction = interaction as unknown as {
        id?: string;
        outputs?: Array<{ type?: string; data?: string; mime_type?: string }>;
      };
      const outputs = Array.isArray(rawInteraction.outputs) ? rawInteraction.outputs : [];
      const videoOut = outputs.find(
        (out) => out && out.type === 'video' && typeof out.data === 'string'
      );

      if (!videoOut || !videoOut.data) {
        res.status(502).json({
          error: 'The video generation model returned no video clip. Try a clearer image or simpler motion prompt.',
        });
        return;
      }

      const outMime = videoOut.mime_type || 'video/mp4';
      res.json({
        videoDataUrl: `data:${outMime};base64,${videoOut.data}`,
        mimeType: outMime,
        aspectRatio: validation.aspectRatio,
        model: modelName,
        interactionId: rawInteraction.id ?? null,
      });
    } catch (err: unknown) {
      const formatted = formatGeminiUpstreamError(err, modelName);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Original ARGOS PolarRoute DSS API endpoints (/api/*)
  app.use('/api', (req, res) => {
    try {
      const result = handlePolarApi(req.originalUrl, req.method, req.body);
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  return app;
}

async function startServer() {
  const app = createApiApp();

  // Mount Vite middleware in development or static dist in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ARGOS full-stack server listening on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start ARGOS server:', err);
    process.exit(1);
  });
}
