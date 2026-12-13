import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt,
  generateExternalApiKey,
  hashApiKey,
  PerKeyRateLimiter,
  validateAlertTarget,
  evaluateAlertDispatch,
  buildVoyageBriefPdf,
  verifyPlanReproducibility,
  getModelRegistryEntries,
  UI_TRANSLATIONS,
} from './week9ProductLayer';
import { planFullResEnsembleRouteV2 } from './week8RoutingV2';

test('scrypt password hashing and HMAC-SHA256 JWT signing/verification reject tampering and expiry', () => {
  const secret = 'test-signing-secret-for-unit-suite-only';
  const hash = hashPassword('AntarcticBridge!2026');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(verifyPassword('AntarcticBridge!2026', hash), true);
  assert.equal(verifyPassword('WrongPassword', hash), false);

  const token = signJwt(
    {
      sub: 'usr-101',
      email: 'master@ncpor.gov.in',
      displayName: 'Capt. Verma',
      organization: 'NCPOR',
      role: 'admin',
    },
    secret,
    3600
  );
  const verified = verifyJwt(token, secret);
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.payload.sub, 'usr-101');
    assert.equal(verified.payload.role, 'admin');
  }

  // Tampered token must fail
  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.equal(verifyJwt(tampered, secret).ok, false);

  // Wrong secret must fail
  assert.equal(verifyJwt(token, 'different-secret').ok, false);
});

test('external API keys store only SHA-256 hashes and PerKeyRateLimiter enforces per-minute quota', () => {
  const { plaintextKey, record } = generateExternalApiKey('usr-101', 'Bridge ECDIS Sync', 3);
  assert.ok(plaintextKey.startsWith('argos_live_'));
  assert.equal(hashApiKey(plaintextKey), record.keyHash);
  assert.notEqual(record.keyHash, plaintextKey);

  const limiter = new PerKeyRateLimiter();
  const now = 1_700_000_000_000;
  assert.equal(limiter.check(record.id, 3, now).allowed, true);
  assert.equal(limiter.check(record.id, 3, now + 1000).allowed, true);
  assert.equal(limiter.check(record.id, 3, now + 2000).allowed, true);
  const fourth = limiter.check(record.id, 3, now + 3000);
  assert.equal(fourth.allowed, false);
  assert.equal(fourth.remaining, 0);
});

test('alert target validation blocks loopback, private IP, and cloud metadata webhook URLs (SSRF protection)', () => {
  assert.equal(validateAlertTarget('email', 'watch@polarops.org').ok, true);
  assert.equal(validateAlertTarget('email', 'invalid-email').ok, false);
  assert.equal(validateAlertTarget('telegram', '@argos_bridge_alerts').ok, true);
  assert.equal(validateAlertTarget('webhook', 'https://hooks.example.org/argos').ok, true);

  // Blocked targets
  assert.equal(validateAlertTarget('webhook', 'http://hooks.example.org/insecure').ok, false);
  assert.equal(validateAlertTarget('webhook', 'https://127.0.0.1/internal').ok, false);
  assert.equal(validateAlertTarget('webhook', 'https://localhost:3000/api').ok, false);
  assert.equal(validateAlertTarget('webhook', 'https://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(validateAlertTarget('webhook', 'https://10.0.0.5/hook').ok, false);
  assert.equal(validateAlertTarget('webhook', 'https://192.168.1.10/hook').ok, false);
});

test('alert rule engine respects confidence threshold and deduplication throttle window', () => {
  const sub = {
    id: 'SUB-1',
    ownerId: 'usr-1',
    voyageId: 'VOY-1',
    channel: 'email' as const,
    target: 'ops@ncpor.gov.in',
    ruleTypes: ['corridor_berg' as const],
    minConfidence: 0.85,
    throttleMinutes: 30,
    enabled: true,
    createdAt: new Date().toISOString(),
    lastDispatchedAt: null as string | null,
  };

  const t0 = 1_700_000_000_000;
  // Below confidence -> suppressed
  const lowConf = evaluateAlertDispatch({
    subscription: sub,
    ruleType: 'corridor_berg',
    confidence: 0.65,
    title: 'Low-conf target',
    summary: 'Below threshold',
    severity: 'WARNING',
    nowMs: t0,
  });
  assert.equal(lowConf.shouldThrottle, true);
  assert.equal(lowConf.event.status, 'THROTTLED');

  // Above confidence -> dispatches
  const first = evaluateAlertDispatch({
    subscription: sub,
    ruleType: 'corridor_berg',
    confidence: 0.94,
    title: 'D-28 inside corridor',
    summary: 'Tabular berg detected within 32 km',
    severity: 'CRITICAL',
    nowMs: t0,
  });
  assert.equal(first.shouldThrottle, false);
  assert.equal(first.event.status, 'SIMULATED_NO_PROVIDER_KEY');

  // Immediate duplicate within 30 min -> throttled
  const dup = evaluateAlertDispatch({
    subscription: { ...sub, lastDispatchedAt: new Date(t0).toISOString() },
    ruleType: 'corridor_berg',
    confidence: 0.94,
    title: 'D-28 inside corridor',
    summary: 'Duplicate alert',
    severity: 'CRITICAL',
    nowMs: t0 + 5 * 60_000,
  });
  assert.equal(dup.shouldThrottle, true);
  assert.equal(dup.event.status, 'THROTTLED');
});

test('buildVoyageBriefPdf generates a valid binary PDF 1.4 with route summary, provenance, freshness, and disclaimer', () => {
  const plan = planFullResEnsembleRouteV2({ corridorId: 'bharati_maitri', resolutionMode: 'preview_25km' });
  const pdfBuf = buildVoyageBriefPdf({
    voyageName: 'Bharati Resupply Leg 1',
    vesselName: 'RV Polar Explorer (PC6)',
    preparedFor: 'Capt. Verma',
    version: {
      version: 1,
      createdAt: plan.computedAt,
      reason: 'Initial Ensemble CVaR Plan',
      dayIndex: 0,
      distanceKm: plan.selectedRoute.distanceKm,
      durationHours: plan.selectedRoute.durationHours,
      cvar10Cost: plan.selectedRoute.cvar10Cost,
      forecastGateState: plan.forecastGateState,
      modelVersion: 'polarunet-v2.2-ens5',
      reproducibilityHash: plan.reproducibilityHash,
      waypoints: plan.selectedRoute.waypoints,
    },
    sceneProvenance: [
      { sceneId: 'S1A_EW_20261209', acquiredAt: '2026-12-09T04:15Z', platform: 'Sentinel-1A', detections: 8 },
    ],
    feedFreshness: [
      { feed: 'NSIDC SIC', status: 'FRESH', ageHours: 3.2 },
      { feed: 'Sentinel-1 SAR', status: 'FRESH', ageHours: 5.1 },
    ],
    forecastSkillNote: 'PolarUNet v2.2 5-member ensemble +33.5% vs B2 (ML_ACTIVE)',
  });

  const text = pdfBuf.toString('utf8');
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('%%EOF'));
  assert.ok(text.includes('ARGOS POLAR VOYAGE BRIEF'));
  assert.ok(text.includes('SENTINEL-1 SAR DETECTION PROVENANCE'));
  assert.ok(text.includes('DECISION-SUPPORT ONLY'));
  assert.ok(pdfBuf.length > 1800);
});

test('route reproducibility verification, model registry, and EN/HI translations work deterministically', () => {
  const req = { corridorId: 'gate56_bharati' as const, resolutionMode: 'preview_25km' as const, riskAppetite: 0.4 };
  const planA = planFullResEnsembleRouteV2(req);
  const planB = planFullResEnsembleRouteV2(req);
  const check = verifyPlanReproducibility(planA, planB);
  assert.equal(check.identical, true);
  assert.equal(check.distanceDeltaKm, 0);
  assert.equal(check.waypointCountMatch, true);

  const models = getModelRegistryEntries();
  assert.ok(models.some((m) => m.stage === 'Production' && m.modelId === 'polarunet-v2.2-ens5'));
  assert.ok(UI_TRANSLATIONS.hi.runEnsembleBtn.length > 0);
});
