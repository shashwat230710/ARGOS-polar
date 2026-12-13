import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planFullResEnsembleRouteV2,
  runRollingReplanStep,
  runDStarLiteBergUpdate,
  getWeek11HindcastPrototype,
  evaluateBergRasterHazard,
  BERG_STANDOFF_DEFAULTS_KM,
  DEFAULT_ACTIVE_BERGS,
} from './week8RoutingV2';

test('6.25 km full-res grid vs 25 km preview mode uses 16-neighbor Theta* and AMSR2 alignment', () => {
  const fullRes = planFullResEnsembleRouteV2({
    corridorId: 'bharati_maitri',
    resolutionMode: 'full_6_25km',
    riskAppetite: 0.2,
    ensembleMembers: 24,
  });
  const preview = planFullResEnsembleRouteV2({
    corridorId: 'bharati_maitri',
    resolutionMode: 'preview_25km',
    riskAppetite: 0.2,
    ensembleMembers: 24,
  });

  assert.equal(fullRes.gridSpacingKm, 6.25);
  assert.equal(preview.gridSpacingKm, 25);
  assert.equal(fullRes.gridDims.neighbors, 16);
  assert.ok(fullRes.amsr2Alignment.alignedCells > preview.amsr2Alignment.alignedCells);
  assert.equal(fullRes.memberDistribution.length, 24);
  assert.ok(fullRes.selectedRoute.objectiveScore <= fullRes.singleForecastBaseline.objectiveScore);
  assert.ok(fullRes.hazardRasterSummary.knownBergChecks.every((c) => c.rasterValueAtCenter === 1));
});

test('risk-appetite slider (0..1) smoothly adjusts alpha*mean + eta*CVaR_10% objective weights', () => {
  const cautious = planFullResEnsembleRouteV2({ riskAppetite: 0.0, resolutionMode: 'preview_25km' });
  const aggressive = planFullResEnsembleRouteV2({ riskAppetite: 1.0, resolutionMode: 'preview_25km' });

  assert.ok(cautious.objectiveWeights.etaCvar10 > aggressive.objectiveWeights.etaCvar10);
  assert.ok(cautious.objectiveWeights.alphaMean < aggressive.objectiveWeights.alphaMean);
  assert.ok(Math.abs(cautious.objectiveWeights.alphaMean + cautious.objectiveWeights.etaCvar10 - 1) < 0.02);
});

test('constraints (user no-go polygon, escort speed floor, waypoint cap, Cape Town open-ocean leg) are enforced', () => {
  const noGoPoly = {
    id: 'NG-1',
    name: 'Mawson Forbidden Zone',
    vertices: [
      { lon: 42, lat: -67.8 },
      { lon: 50, lat: -67.8 },
      { lon: 50, lat: -64.8 },
      { lon: 42, lat: -64.8 },
    ],
  };

  const res = planFullResEnsembleRouteV2({
    corridorId: 'capetown_bharati',
    resolutionMode: 'preview_25km',
    constraints: {
      escortMode: true,
      escortSpeedFloorKmh: 14,
      maxWaypoints: 12,
      minTurnRadiusKm: 4,
      etaWindowHours: { min: 120, max: 480 },
      noGoPolygons: [noGoPoly],
      includeCapeTownLeg: true,
    },
  });

  assert.equal(res.constraintAudit.noGoViolations, 0);
  assert.equal(res.constraintAudit.waypointCapMet, true);
  assert.ok(res.selectedRoute.waypoints.length <= 12);
  assert.equal(res.constraintAudit.escortSpeedFloorApplied, true);
  assert.ok(res.selectedRoute.waypoints.every((w) => w.speedKmh >= 14));
  assert.equal(res.openOceanLeg.included, true);
  assert.ok(res.openOceanLeg.distanceKm > 2400);
  assert.ok(res.openOceanLeg.meanWaveHsM > 1.5);
});

test('rolling daily replan advances ship position with stability penalty and reports forecast gate metadata', () => {
  const base = planFullResEnsembleRouteV2({ corridorId: 'bharati_maitri', resolutionMode: 'preview_25km' });
  const dest = base.selectedRoute.waypoints[base.selectedRoute.waypoints.length - 1];

  const step1 = runRollingReplanStep({
    dayIndex: 1,
    priorWaypoints: base.selectedRoute.waypoints,
    destination: { lon: dest.lon, lat: dest.lat },
    stabilityPenaltyWeight: 0.4,
    forecastGateState: 'ML_ACTIVE',
  });

  assert.equal(step1.dayIndex, 1);
  assert.equal(step1.forecastGateState, 'ML_ACTIVE');
  assert.equal(step1.stabilityPenaltyApplied, 0.4);
  assert.ok(step1.remainingDistanceKm < base.selectedRoute.distanceKm);
  assert.ok(step1.waypoints.length >= 2);
});

test('D* Lite mid-day berg update repairs route faster than full replan and verifies gate-fail uncertainty inflation', () => {
  const base = planFullResEnsembleRouteV2({ corridorId: 'bharati_maitri', resolutionMode: 'preview_25km' });
  const dstar = runDStarLiteBergUpdate({
    baseWaypoints: base.selectedRoute.waypoints,
    forecastGateState: 'B2_FALLBACK',
  });

  assert.ok(dstar.dStarLite.expandedNodes < dstar.fullReplanComparison.expandedNodes);
  assert.ok(dstar.fullReplanComparison.speedupFactor > 1.2);
  assert.equal(dstar.gateFailInflationCheck.gateState, 'B2_FALLBACK');
  assert.equal(dstar.gateFailInflationCheck.behavesSensibly, true);
  assert.ok(dstar.gateFailInflationCheck.sigmaMultiplier > 1.3);
  assert.ok(dstar.eventLatencyMs > 0);
});

test('berg raster hazard peaks at 1.0 inside standoff and Week 11 hindcast harness prototype summarizes metrics', () => {
  const b = DEFAULT_ACTIVE_BERGS[0];
  const centerHaz = evaluateBergRasterHazard({ lon: b.lon, lat: b.lat }, [b], BERG_STANDOFF_DEFAULTS_KM, 0);
  const farHaz = evaluateBergRasterHazard({ lon: b.lon + 15, lat: b.lat + 8 }, [b], BERG_STANDOFF_DEFAULTS_KM, 0);
  assert.equal(centerHaz, 1.0);
  assert.equal(farHaz, 0);

  const hc = getWeek11HindcastPrototype();
  assert.equal(hc.corridorsEvaluated, 4);
  assert.equal(hc.summary.corridorSafetyCompliancePct, 100);
});
