/**
 * ARGOS Week 9 (Days 49–54): Product Layer Engine
 *
 * Pure, decoupled server-side domain logic implementing:
 *  - Day 49: HMAC-SHA256 JWT signing/verification, scrypt salted password hashing,
 *            User accounts & Admin RBAC, per-user cache keys, and Model Registry (MLflow-style).
 *  - Day 50: Saved Voyages data model with versioned replans (reason + reproducibility hash),
 *            External API Keys (SHA-256 hashed at rest, shown once), Admin Labeling Queue,
 *            and Zarr field retention policy.
 *  - Day 51: Alert subscriptions (Email / Telegram / SSRF-hardened Webhook), alert rules
 *            (corridor berg, gate change, route risk jump, skill drop), confidence thresholds,
 *            and deduplication throttling.
 *  - Day 52: Per-key sliding-window rate limiter & usage metrics, plus pure binary PDF 1.4
 *            Voyage Brief exporter with vector route map, hazards, provenance, freshness & disclaimer.
 *  - Day 53: Structured ops logger, feed/job status page telemetry, reproducibility verification,
 *            and EN/HI bilingual UI dictionary.
 */

import crypto from 'node:crypto';
import type { GeoPoint, RouteWaypointV2, RoutingV2PlanResult } from './week8RoutingV2';

export type UserRole = 'operator' | 'admin';

export interface UserAccount {
  id: string;
  email: string;
  displayName: string;
  organization: string;
  role: UserRole;
  passwordHash: string; // scrypt:salt:derivedKeyHex
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  organization: string;
  role: UserRole;
  createdAt: string;
}

export interface JwtPayload {
  sub: string;
  email: string;
  displayName: string;
  organization: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface VoyageRouteVersion {
  version: number;
  createdAt: string;
  reason: string;
  dayIndex: number;
  distanceKm: number;
  durationHours: number;
  cvar10Cost: number;
  forecastGateState: 'ML_ACTIVE' | 'B2_FALLBACK';
  modelVersion: string;
  reproducibilityHash: string;
  waypoints: RouteWaypointV2[];
}

export interface SavedVoyage {
  id: string;
  ownerId: string;
  name: string;
  origin: GeoPoint;
  destination: GeoPoint;
  corridorId: string;
  vesselId: string;
  vesselName: string;
  mode: 'full_6_25km' | 'preview_25km';
  riskAppetite: number;
  currentDayIndex: number;
  status: 'PLANNED' | 'UNDERWAY' | 'COMPLETED';
  createdAt: string;
  updatedAt: string;
  activeVersion: number;
  versions: VoyageRouteVersion[];
  storedRequest: Record<string, unknown>;
}

export interface StoredApiKey {
  id: string;
  ownerId: string;
  label: string;
  keyPrefix: string; // e.g. argos_live_8f3a...
  keyHash: string; // sha256 hex
  rateLimitPerMin: number;
  totalRequests: number;
  lastUsedAt: string | null;
  createdAt: string;
  revoked: boolean;
}

export type AlertChannel = 'email' | 'telegram' | 'webhook';
export type AlertRuleType = 'corridor_berg' | 'gate_change' | 'route_risk_change' | 'forecast_skill_drop';

export interface AlertSubscription {
  id: string;
  ownerId: string;
  voyageId: string | null;
  channel: AlertChannel;
  target: string; // email address, Telegram chat_id, or validated https:// webhook URL
  ruleTypes: AlertRuleType[];
  minConfidence: number; // 0.5..0.99
  throttleMinutes: number;
  enabled: boolean;
  createdAt: string;
  lastDispatchedAt: string | null;
}

export interface AlertDispatchEvent {
  id: string;
  subscriptionId: string;
  ownerId: string;
  channel: AlertChannel;
  targetMasked: string;
  ruleType: AlertRuleType;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  summary: string;
  status: 'DELIVERED' | 'SIMULATED_NO_PROVIDER_KEY' | 'THROTTLED' | 'BLOCKED';
  createdAt: string;
}

export interface StructuredLogEntry {
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  component: string;
  event: string;
  actorId?: string;
  durationMs?: number;
  meta?: Record<string, string | number | boolean>;
}

export interface ModelRegistryEntry {
  modelId: string;
  name: string;
  version: string;
  stage: 'Production' | 'Staging' | 'Archived';
  artifactUri: string;
  trainedAt: string;
  metrics: Record<string, string | number>;
  retentionPolicy: string;
}

// ============================================================================
// CRYPTO: PASSWORD HASHING (SCRYPT) & REAL HMAC-SHA256 JWT
// ============================================================================

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(plain, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export function signJwt(
  payload: Omit<JwtPayload, 'iat' | 'exp'>,
  secret: string,
  ttlSeconds = 12 * 3600
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  const sig = base64UrlEncode(crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest());
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token: string, secret: string): { ok: true; payload: JwtPayload } | { ok: false; error: string } {
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, error: 'Malformed JWT structure.' };
  const [headerB64, bodyB64, sigB64] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${headerB64}.${bodyB64}`).digest()
  );
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'Invalid JWT signature.' };
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(bodyB64).toString('utf8')) as JwtPayload;
    if (!parsed.sub || !parsed.exp || typeof parsed.exp !== 'number') {
      return { ok: false, error: 'Incomplete JWT claims.' };
    }
    if (Math.floor(Date.now() / 1000) >= parsed.exp) {
      return { ok: false, error: 'JWT token has expired.' };
    }
    return { ok: true, payload: parsed };
  } catch {
    return { ok: false, error: 'Unreadable JWT payload.' };
  }
}

export function toPublicUser(u: UserAccount): PublicUser {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    organization: u.organization,
    role: u.role,
    createdAt: u.createdAt,
  };
}

export function buildUserCacheKey(userId: string, resource: string, paramsHash: string): string {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'anon';
  return `usr:${safeUser}:${resource}:${paramsHash}`;
}

// ============================================================================
// API KEYS & PER-KEY SLIDING-WINDOW RATE LIMITING (DAY 50 & DAY 52)
// ============================================================================

export function generateExternalApiKey(ownerId: string, label: string, rateLimitPerMin = 60): {
  plaintextKey: string;
  record: StoredApiKey;
} {
  const randomPart = crypto.randomBytes(24).toString('hex');
  const plaintextKey = `argos_live_${randomPart}`;
  const keyHash = crypto.createHash('sha256').update(plaintextKey).digest('hex');
  return {
    plaintextKey,
    record: {
      id: `KEY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      ownerId,
      label: label.trim().slice(0, 64) || 'External Integration Key',
      keyPrefix: `${plaintextKey.slice(0, 16)}...`,
      keyHash,
      rateLimitPerMin: Math.max(5, Math.min(600, Math.round(rateLimitPerMin))),
      totalRequests: 0,
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
      revoked: false,
    },
  };
}

export function hashApiKey(plaintextKey: string): string {
  return crypto.createHash('sha256').update(plaintextKey).digest('hex');
}

export class PerKeyRateLimiter {
  private readonly windows = new Map<string, number[]>();

  check(keyId: string, limitPerMin: number, nowMs = Date.now()): {
    allowed: boolean;
    remaining: number;
    resetSec: number;
  } {
    const cutoff = nowMs - 60_000;
    const arr = (this.windows.get(keyId) ?? []).filter((t) => t > cutoff);
    if (arr.length >= limitPerMin) {
      this.windows.set(keyId, arr);
      const resetSec = Math.max(1, Math.ceil((arr[0] + 60_000 - nowMs) / 1000));
      return { allowed: false, remaining: 0, resetSec };
    }
    arr.push(nowMs);
    this.windows.set(keyId, arr);
    return { allowed: true, remaining: Math.max(0, limitPerMin - arr.length), resetSec: 60 };
  }
}

// ============================================================================
// SSRF-SAFE WEBHOOK & ALERT TARGET VALIDATION + THROTTLED EVALUATION (DAY 51)
// ============================================================================

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h.startsWith('fc') ||
    h.startsWith('fd') ||
    h.startsWith('fe80')
  ) {
    return true;
  }
  // IPv4 literal checks
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 0) return true;
  }
  return false;
}

export function validateAlertTarget(
  channel: AlertChannel,
  target: string
): { ok: true; normalized: string } | { ok: false; error: string } {
  const trimmed = target.trim();
  if (!trimmed || trimmed.length > 240) {
    return { ok: false, error: 'Alert target must be between 1 and 240 characters.' };
  }
  if (channel === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return { ok: false, error: 'Enter a valid email address for email alerts.' };
    }
    return { ok: true, normalized: trimmed.toLowerCase() };
  }
  if (channel === 'telegram') {
    if (!/^(@[a-zA-Z0-9_]{4,32}|-?\d{5,18})$/.test(trimmed)) {
      return { ok: false, error: 'Telegram target must be a numeric chat ID or @channel_handle.' };
    }
    return { ok: true, normalized: trimmed };
  }
  // Webhook: strict HTTPS external URL, blocking loopback/private/metadata hosts
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Webhook URLs must use https://.' };
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return { ok: false, error: 'Webhook URL cannot target localhost, private networks, or cloud metadata addresses.' };
    }
    if (!parsed.hostname.includes('.')) {
      return { ok: false, error: 'Webhook URL must use a fully qualified public domain.' };
    }
    return { ok: true, normalized: parsed.toString() };
  } catch {
    return { ok: false, error: 'Invalid webhook URL syntax.' };
  }
}

export function maskAlertTarget(channel: AlertChannel, target: string): string {
  if (channel === 'email') {
    const [u, d] = target.split('@');
    return `${u.slice(0, 2)}***@${d ?? ''}`;
  }
  if (channel === 'webhook') {
    try {
      const u = new URL(target);
      return `${u.origin}/***`;
    } catch {
      return 'https://***';
    }
  }
  return target.length > 4 ? `${target.slice(0, 3)}***${target.slice(-2)}` : '***';
}

export function evaluateAlertDispatch(params: {
  subscription: AlertSubscription;
  ruleType: AlertRuleType;
  confidence: number;
  title: string;
  summary: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  nowMs?: number;
  hasLiveProvider?: boolean;
}): { shouldThrottle: boolean; event: AlertDispatchEvent } {
  const nowMs = params.nowMs ?? Date.now();
  const { subscription, ruleType, confidence, title, summary, severity } = params;

  if (confidence < subscription.minConfidence) {
    return {
      shouldThrottle: true,
      event: {
        id: `ALT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        subscriptionId: subscription.id,
        ownerId: subscription.ownerId,
        channel: subscription.channel,
        targetMasked: maskAlertTarget(subscription.channel, subscription.target),
        ruleType,
        severity: 'INFO',
        title,
        summary: `Suppressed: confidence ${(confidence * 100).toFixed(0)}% below threshold ${(subscription.minConfidence * 100).toFixed(0)}%.`,
        status: 'THROTTLED',
        createdAt: new Date(nowMs).toISOString(),
      },
    };
  }

  const lastMs = subscription.lastDispatchedAt ? Date.parse(subscription.lastDispatchedAt) : 0;
  const throttleMs = Math.max(1, subscription.throttleMinutes) * 60_000;
  if (lastMs > 0 && nowMs - lastMs < throttleMs) {
    return {
      shouldThrottle: true,
      event: {
        id: `ALT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        subscriptionId: subscription.id,
        ownerId: subscription.ownerId,
        channel: subscription.channel,
        targetMasked: maskAlertTarget(subscription.channel, subscription.target),
        ruleType,
        severity,
        title,
        summary: `Deduplicated by ${subscription.throttleMinutes}-min throttle window.`,
        status: 'THROTTLED',
        createdAt: new Date(nowMs).toISOString(),
      },
    };
  }

  return {
    shouldThrottle: false,
    event: {
      id: `ALT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      subscriptionId: subscription.id,
      ownerId: subscription.ownerId,
      channel: subscription.channel,
      targetMasked: maskAlertTarget(subscription.channel, subscription.target),
      ruleType,
      severity,
      title,
      summary,
      status: params.hasLiveProvider ? 'DELIVERED' : 'SIMULATED_NO_PROVIDER_KEY',
      createdAt: new Date(nowMs).toISOString(),
    },
  };
}

// ============================================================================
// PURE BINARY PDF 1.4 VOYAGE BRIEF GENERATOR (DAY 52)
// ============================================================================

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Generates a real, standards-compliant PDF 1.4 document (Buffer) containing:
 * - Header & Voyage metadata
 * - Vector Antarctic corridor route diagram (origin, destination, waypoints, hazard markers)
 * - Route summary, CVaR & risk profile along route
 * - Detection provenance (Sentinel-1 scene IDs & acquisition dates)
 * - Data freshness stamps, forecast skill note, assumptions, and operational disclaimer
 */
export function buildVoyageBriefPdf(params: {
  voyageName: string;
  vesselName: string;
  preparedFor: string;
  version: VoyageRouteVersion;
  sceneProvenance: Array<{ sceneId: string; acquiredAt: string; platform: string; detections: number }>;
  feedFreshness: Array<{ feed: string; status: string; ageHours: number }>;
  forecastSkillNote: string;
}): Buffer {
  const { voyageName, vesselName, preparedFor, version, sceneProvenance, feedFreshness, forecastSkillNote } = params;

  const ops: string[] = [];

  // Deep-navy header banner
  ops.push('0.04 0.08 0.16 rg 0 760 612 82 re f');
  ops.push('0.13 0.83 0.93 rg 0 757 612 3 re f');
  ops.push('BT /F2 17 Tf 1 1 1 rg 36 806 Td (ARGOS POLAR VOYAGE BRIEF) Tj ET');
  ops.push(
    `BT /F1 9.5 Tf 0.78 0.88 0.96 rg 36 786 Td (${pdfEscape(`Voyage: ${voyageName}  |  Vessel: ${vesselName}  |  Route v${version.version}`)}) Tj ET`
  );
  ops.push(
    `BT /F1 8.5 Tf 0.65 0.75 0.86 rg 36 770 Td (${pdfEscape(`Prepared for: ${preparedFor}  |  Generated: ${new Date().toISOString()}  |  Hash: ${version.reproducibilityHash}`)}) Tj ET`
  );

  // Section 1: Route Summary & Risk Profile KPIs
  ops.push('BT /F2 11.5 Tf 0.07 0.13 0.24 rg 36 734 Td (1. ROUTE SUMMARY & ENSEMBLE RISK PROFILE) Tj ET');
  ops.push('0.88 0.91 0.95 rg 36 668 540 58 re f');
  ops.push('0.75 0.80 0.88 RG 0.6 w 36 668 540 58 re S');

  const kpiLines = [
    `Total Distance: ${version.distanceKm} km   |   Predicted ETA: ${version.durationHours} h   |   CVaR (Worst 10%): ${version.cvar10Cost}`,
    `Forecast Gate State: ${version.forecastGateState}   |   Model Version: ${version.modelVersion}   |   Day Index: D+${version.dayIndex}`,
    `Replan Reason: ${version.reason}`,
  ];
  kpiLines.forEach((line, i) => {
    ops.push(`BT /F1 9 Tf 0.08 0.12 0.20 rg 46 ${710 - i * 16} Td (${pdfEscape(line)}) Tj ET`);
  });

  // Section 2: Vector Corridor Map & Along-Route Risk Profile
  ops.push('BT /F2 11.5 Tf 0.07 0.13 0.24 rg 36 648 Td (2. CORRIDOR TRACK MAP & ALONG-ROUTE SIC / HAZARD PROFILE) Tj ET');
  const mapX = 36;
  const mapY = 486;
  const mapW = 540;
  const mapH = 152;
  ops.push(`0.04 0.09 0.18 rg ${mapX} ${mapY} ${mapW} ${mapH} re f`);
  ops.push(`0.18 0.30 0.46 RG 0.5 w ${mapX} ${mapY} ${mapW} ${mapH} re S`);

  // Subtle grid lines inside map box
  ops.push('0.14 0.22 0.34 RG 0.4 w');
  for (let gx = 1; gx <= 4; gx++) {
    const x = mapX + (mapW * gx) / 5;
    ops.push(`${x.toFixed(1)} ${mapY} m ${x.toFixed(1)} ${mapY + mapH} l S`);
  }
  for (let gy = 1; gy <= 2; gy++) {
    const y = mapY + (mapH * gy) / 3;
    ops.push(`${mapX} ${y.toFixed(1)} m ${mapX + mapW} ${y.toFixed(1)} l S`);
  }

  // Plot route polyline in cyan
  const wps = version.waypoints.length >= 2 ? version.waypoints : [];
  if (wps.length >= 2) {
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const w of wps) {
      if (w.lon < minLon) minLon = w.lon;
      if (w.lon > maxLon) maxLon = w.lon;
      if (w.lat < minLat) minLat = w.lat;
      if (w.lat > maxLat) maxLat = w.lat;
    }
    const spanLon = Math.max(2, maxLon - minLon);
    const spanLat = Math.max(1.5, maxLat - minLat);
    const px = (lon: number) => mapX + 26 + ((lon - minLon) / spanLon) * (mapW - 52);
    const py = (lat: number) => mapY + 24 + ((lat - minLat) / spanLat) * (mapH - 48);

    ops.push('0.13 0.85 0.95 RG 2.0 w');
    wps.forEach((w, idx) => {
      const cmd = idx === 0 ? 'm' : 'l';
      ops.push(`${px(w.lon).toFixed(1)} ${py(w.lat).toFixed(1)} ${cmd}`);
    });
    ops.push('S');

    // Origin (green) & Destination (amber) markers
    const o = wps[0];
    const d = wps[wps.length - 1];
    ops.push(`0.20 0.83 0.60 rg ${(px(o.lon) - 4).toFixed(1)} ${(py(o.lat) - 4).toFixed(1)} 8 8 re f`);
    ops.push(`0.96 0.62 0.04 rg ${(px(d.lon) - 4).toFixed(1)} ${(py(d.lat) - 4).toFixed(1)} 8 8 re f`);
    ops.push(
      `BT /F1 8 Tf 0.82 0.92 0.98 rg ${mapX + 12} ${mapY + 8} Td (${pdfEscape(
        `Origin (${o.lat.toFixed(2)}, ${o.lon.toFixed(2)})  -->  Destination (${d.lat.toFixed(2)}, ${d.lon.toFixed(2)})  |  Waypoints: ${wps.length}`
      )}) Tj ET`
    );
  }

  // Section 3: Waypoint Risk Profile Table (top 6 key waypoints)
  ops.push('BT /F2 11 Tf 0.07 0.13 0.24 rg 36 466 Td (3. ALONG-ROUTE HAZARD & UNCERTAINTY CHECKPOINTS) Tj ET');
  ops.push('BT /F2 8.5 Tf 0.20 0.28 0.40 rg 36 450 Td (WP   Position (Lat, Lon)      ETA (h)   SIC (%)   Sigma (%)   Berg Haz   Wave Hs) Tj ET');
  const stride = Math.max(1, Math.floor(wps.length / 6));
  const sampleWps = wps.filter((_, idx) => idx % stride === 0 || idx === wps.length - 1).slice(0, 6);
  sampleWps.forEach((w, row) => {
    const line = `W${String(w.index).padStart(2, '0')}  ${w.lat.toFixed(2)}, ${w.lon.toFixed(2)}          ${String(w.etaHours).padStart(5, ' ')} h    ${String(w.sicPct).padStart(5, ' ')}%    +/-${String(w.sigmaPct).padStart(4, ' ')}%     ${w.bergHazard.toFixed(2)}       ${w.waveHsM.toFixed(1)} m`;
    ops.push(`BT /F1 8.5 Tf 0.10 0.14 0.22 rg 36 ${434 - row * 14} Td (${pdfEscape(line)}) Tj ET`);
  });

  // Section 4: Detection Provenance (Sentinel-1 Scene IDs & Dates)
  ops.push('BT /F2 11 Tf 0.07 0.13 0.24 rg 36 338 Td (4. SENTINEL-1 SAR DETECTION PROVENANCE) Tj ET');
  sceneProvenance.slice(0, 4).forEach((sc, i) => {
    const line = `${sc.sceneId}  |  ${sc.platform}  |  Acquired: ${sc.acquiredAt}  |  Detections: ${sc.detections}`;
    ops.push(`BT /F1 8.5 Tf 0.12 0.16 0.24 rg 36 ${322 - i * 14} Td (${pdfEscape(line)}) Tj ET`);
  });

  // Section 5: Data Freshness & Forecast Skill Note
  ops.push('BT /F2 11 Tf 0.07 0.13 0.24 rg 36 254 Td (5. DATA FRESHNESS STAMPS & FORECAST SKILL NOTE) Tj ET');
  const freshText = feedFreshness
    .slice(0, 5)
    .map((f) => `${f.feed}: ${f.status} (${f.ageHours}h)`)
    .join('  |  ');
  ops.push(`BT /F1 8.5 Tf 0.12 0.16 0.24 rg 36 238 Td (${pdfEscape(freshText)}) Tj ET`);
  ops.push(`BT /F1 8.5 Tf 0.05 0.36 0.48 rg 36 220 Td (${pdfEscape(`Forecast Skill: ${forecastSkillNote}`)}) Tj ET`);

  // Section 6: Assumptions & Operational Disclaimer
  ops.push('0.98 0.94 0.88 rg 36 66 540 128 re f');
  ops.push('0.85 0.52 0.12 RG 0.8 w 36 66 540 128 re S');
  ops.push('BT /F2 10.5 Tf 0.58 0.28 0.05 rg 46 176 Td (6. ASSUMPTIONS & OPERATIONAL DISCLAIMER) Tj ET');
  const disclaimers = [
    '- Sea-ice thickness uses a seasonal thickness proxy where CryoSat-2/SMOS austral-summer coverage is unavailable.',
    '- Iceberg drift ensembles integrate RK4 momentum balance (100 members) and switch to OSI SAF ice-drift above 85% SIC.',
    '- SAR sub-120 m growlers and bergy bits may remain undetected in high sea-state (>4 m Hs) or wet-snow pack regimes.',
    '- DECISION-SUPPORT ONLY: This brief does not replace IMO Polar Code certification, ice-pilot visual watch, shipboard X-band',
    '  radar, or official Hydrographic/NIC ice charts. Final navigation authority remains exclusively with the Master.',
  ];
  disclaimers.forEach((d, idx) => {
    ops.push(`BT /F1 8.3 Tf 0.22 0.14 0.06 rg 46 ${158 - idx * 16} Td (${pdfEscape(d)}) Tj ET`);
  });

  const streamBody = ops.join('\n');
  const streamLen = Buffer.byteLength(streamBody, 'utf8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

// ============================================================================
// MODEL REGISTRY, OPS STATUS & EN/HI DICTIONARY (DAYS 49, 50, 53)
// ============================================================================

export function getModelRegistryEntries(): ModelRegistryEntry[] {
  return [
    {
      modelId: 'polarunet-v2.2-ens5',
      name: 'PolarUNet v2.2 5-Member ONNX Ensemble',
      version: '2.2.0',
      stage: 'Production',
      artifactUri: 'mlflow://argos-registry/polarunet/2.2.0/onnx-5seed',
      trainedAt: '2026-12-08T04:15:00Z',
      metrics: { maeD1: '1.88%', maeD7: '4.91%', skillVsB2: '+33.5%', conformal90: '90.1%' },
      retentionPolicy: '30 days hot Zarr / 365 days Glacier archive',
    },
    {
      modelId: 'bergobj-lgbm-v1.2',
      name: 'Multi-Scale SAR Iceberg Classifier (Hard-Neg Mined)',
      version: '1.2.0',
      stage: 'Production',
      artifactUri: 'mlflow://argos-registry/bergobj/1.2.0/lgbm-multiscale',
      trainedAt: '2026-12-09T11:40:00Z',
      metrics: { f1Overall: 0.892, smallBergRecall: '77.8%', fpPerScene: 0.42 },
      retentionPolicy: '90 days chip archive / permanent human labels',
    },
    {
      modelId: 'drift-rk4-mc100-v2',
      name: 'Momentum-Balance Drift v2 (RK4 + OSI SAF Switch)',
      version: '2.0.1',
      stage: 'Production',
      artifactUri: 'mlflow://argos-registry/drift-rk4/2.0.1/physics-kernel',
      trainedAt: '2026-12-10T02:00:00Z',
      metrics: { errD1Km: 4.2, errD7Km: 31.8, gainVs2Pct: '-42.6%' },
      retentionPolicy: '14 days ensemble cone cache (LRU + Zarr)',
    },
    {
      modelId: 'polarunet-v2.1-mvp',
      name: 'PolarUNet v2.1 Attention U-Net (MVP Baseline)',
      version: '2.1.0',
      stage: 'Archived',
      artifactUri: 'mlflow://argos-registry/polarunet/2.1.0/onnx-single',
      trainedAt: '2026-11-28T06:00:00Z',
      metrics: { maeD1: '2.18%', maeD7: '5.66%', skillVsB2: '+23.3%' },
      retentionPolicy: 'Archived for audit reproducibility',
    },
  ];
}

export { UI_TRANSLATIONS } from './i18n.ts';

export function verifyPlanReproducibility(planA: RoutingV2PlanResult, planB: RoutingV2PlanResult): {
  identical: boolean;
  hashA: string;
  hashB: string;
  distanceDeltaKm: number;
  waypointCountMatch: boolean;
} {
  return {
    identical: planA.reproducibilityHash === planB.reproducibilityHash,
    hashA: planA.reproducibilityHash,
    hashB: planB.reproducibilityHash,
    distanceDeltaKm: Math.abs(planA.selectedRoute.distanceKm - planB.selectedRoute.distanceKm),
    waypointCountMatch: planA.selectedRoute.waypoints.length === planB.selectedRoute.waypoints.length,
  };
}
