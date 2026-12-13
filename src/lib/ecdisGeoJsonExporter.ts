/**
 * Offline ECDIS Navigation GeoJSON Exporter (RFC 7946 / WGS84 EPSG:4326)
 * Packages the active ship navigation corridor, annotated waypoints, live own-ship position,
 * tracked tabular icebergs (USNIC/BYU), and Sentinel-1 SAR detected iceberg polygons + drift cones
 * into a standards-compliant GeoJSON FeatureCollection for offline marine ECDIS systems.
 */

export type LonLat = [number, number];

export interface EcdisRouteInput {
  corridorId?: string;
  forecastDateD0?: string;
  vesselName?: string;
  vesselIceClass?: string;
  riskWeightLambda?: number;
  /** Optional projector from projected map XY (e.g. EPSG:3412 meters) to WGS84 [lon, lat]. */
  projectXyToLonLat?: (xy: ReadonlyArray<number>) => LonLat;
  /** Active optimal route from main console (routeData.forecast_aware) */
  forecastAwareRoute?: {
    xy?: ReadonlyArray<ReadonlyArray<number>>;
    metrics?: {
      distance_km?: number;
      hours?: number;
      heavy_ice_hours?: number;
      max_sic?: number;
      ml_mean_pct?: number;
      ml_peak_pct?: number;
      waypoints?: ReadonlyArray<{
        code?: string;
        label?: string;
        lat: number;
        lon: number;
        hour?: number;
        day?: number;
        cog_deg?: number;
        speed_kmh?: number;
        sic?: number;
      }>;
    };
  } | null;
  /** Optional Week 8 Ensemble CVaR route (takes precedence as primary if present & non-empty) */
  week8SelectedRoute?: {
    corridorId?: string;
    distanceKm?: number;
    durationHours?: number;
    expectedCost?: number;
    cvar10Cost?: number;
    waypoints?: ReadonlyArray<{ lon: number; lat: number; etaHours?: number }>;
  } | null;
  /** Optional naive climatology baseline route for bridge comparison */
  baselineRoute?: {
    xy?: ReadonlyArray<ReadonlyArray<number>>;
    metrics?: {
      distance_km?: number;
      hours?: number;
      heavy_ice_hours?: number;
    };
  } | null;
  /** Live vessel position & kinematics */
  activeShip?: {
    lon?: number;
    lat?: number;
    x_m?: number;
    y_m?: number;
    cog_deg?: number;
    speed_kmh?: number;
    sic?: number;
    hour?: number;
  } | null;
  /** USNIC/BYU tracked Antarctic tabular icebergs */
  trackedIcebergs?: ReadonlyArray<{
    id: string;
    name?: string;
    lon: number;
    lat: number;
    size_nm?: string;
    length_km?: number;
    width_km?: number;
    ml_caution?: {
      caution_level?: string;
      caution_short?: string;
      probability_pct?: number;
      recommended_action?: string;
    };
    track?: ReadonlyArray<{ lon: number; lat: number; lead_days?: number }>;
  }> | null;
  /** Sentinel-1 SAR detected iceberg polygons & 2% windage drift cones */
  sarDetections?: {
    scene?: { id?: string; sector?: string; productName?: string };
    params?: { detectorMode?: string; channel?: string; horizonHours?: number };
    features?: ReadonlyArray<{
      id: string;
      sizeClass?: string;
      label?: string;
      colorHex?: string;
      centroid?: ReadonlyArray<number>;
      polygonCoords?: ReadonlyArray<ReadonlyArray<number>>;
      driftConeCoords?: ReadonlyArray<ReadonlyArray<number>>;
      cfarRatio?: number;
      classifierProbBerg?: number;
      peakHhDb?: number;
      peakHvDb?: number;
      ellipse?: { lengthM?: number; widthM?: number; orientationDeg?: number };
      driftVector?: {
        speedKmh?: number;
        bearingDeg?: number;
        displacementKm?: number;
        horizonHours?: number;
      };
    }>;
  } | null;
  generatedAtIso?: string;
}

export interface EcdisGeoJsonFeature {
  type: 'Feature';
  id: string;
  geometry:
    | { type: 'Point'; coordinates: LonLat }
    | { type: 'LineString'; coordinates: LonLat[] }
    | { type: 'Polygon'; coordinates: LonLat[][] };
  properties: Record<string, unknown>;
}

export interface EcdisGeoJsonCollection {
  type: 'FeatureCollection';
  bbox?: [number, number, number, number];
  properties: {
    schema: string;
    standard: string;
    crs: string;
    generatedAtUtc: string;
    forecastDateD0: string;
    corridorId: string;
    vesselName: string;
    vesselIceClass: string;
    featureCounts: {
      total: number;
      routeLines: number;
      waypoints: number;
      trackedIcebergs: number;
      sarIcebergPolygons: number;
      driftCones: number;
    };
  };
  features: EcdisGeoJsonFeature[];
}

function isValidLonLat(pt: ReadonlyArray<number> | null | undefined): pt is LonLat {
  if (!pt || pt.length < 2) return false;
  const lon = Number(pt[0]);
  const lat = Number(pt[1]);
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

function roundCoord(lon: number, lat: number): LonLat {
  return [Number(lon.toFixed(5)), Number(lat.toFixed(5))];
}

function normalizeRing(raw: ReadonlyArray<ReadonlyArray<number>> | undefined): LonLat[] | null {
  if (!raw || raw.length < 3) return null;
  const coords: LonLat[] = [];
  for (const pt of raw) {
    if (isValidLonLat(pt)) {
      coords.push(roundCoord(pt[0], pt[1]));
    }
  }
  if (coords.length < 3) return null;
  const first = coords[0];
  const last = coords[coords.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    coords.push([first[0], first[1]]);
  }
  return coords.length >= 4 ? coords : null;
}

function updateBbox(bbox: [number, number, number, number], pt: LonLat): void {
  if (pt[0] < bbox[0]) bbox[0] = pt[0];
  if (pt[1] < bbox[1]) bbox[1] = pt[1];
  if (pt[0] > bbox[2]) bbox[2] = pt[0];
  if (pt[1] > bbox[3]) bbox[3] = pt[1];
}

export function formatEcdisFilename(corridorId = 'antarctic_corridor', dateStr = ''): string {
  const safeCorridor = String(corridorId || 'antarctic_corridor')
    .toLowerCase()
    .replace(/->/g, '_to_')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const safeDate = String(dateStr || new Date().toISOString().slice(0, 10))
    .replace(/[^0-9-]/g, '')
    .slice(0, 10);
  return `argos_ecdis_${safeCorridor || 'route'}_${safeDate || 'export'}.geojson`;
}

/**
 * Builds a complete offline ECDIS-ready RFC 7946 GeoJSON FeatureCollection
 * combining the active ship route, waypoints, own-ship fix, USNIC tracked icebergs,
 * and Sentinel-1 SAR detected iceberg polygons + windage drift cones.
 */
export function buildEcdisNavigationGeoJson(input: EcdisRouteInput): EcdisGeoJsonCollection {
  const features: EcdisGeoJsonFeature[] = [];
  const bbox: [number, number, number, number] = [180, 90, -180, -90];
  let hasCoords = false;

  const trackCoord = (pt: LonLat) => {
    hasCoords = true;
    updateBbox(bbox, pt);
  };

  let routeLines = 0;
  let waypoints = 0;
  let trackedIcebergsCount = 0;
  let sarIcebergPolygons = 0;
  let driftCones = 0;

  const projectPoints = (pts?: ReadonlyArray<ReadonlyArray<number>>): LonLat[] => {
    if (!pts || pts.length === 0) return [];
    const out: LonLat[] = [];
    for (const p of pts) {
      if (!p || p.length < 2) continue;
      let ll: LonLat | null = null;
      if (Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90 && !input.projectXyToLonLat) {
        ll = [p[0], p[1]];
      } else if (input.projectXyToLonLat) {
        const projected = input.projectXyToLonLat(p);
        if (isValidLonLat(projected)) ll = projected;
      } else if (isValidLonLat(p)) {
        ll = [p[0], p[1]];
      }
      if (ll && isValidLonLat(ll)) {
        const rounded = roundCoord(ll[0], ll[1]);
        out.push(rounded);
      }
    }
    return out;
  };

  // 1. Active Optimal Ship Route LineString (Forecast-Aware A*)
  const fcCoords = projectPoints(input.forecastAwareRoute?.xy);
  if (fcCoords.length >= 2) {
    fcCoords.forEach(trackCoord);
    const m = input.forecastAwareRoute?.metrics;
    const distKm = m?.distance_km ?? null;
    features.push({
      type: 'Feature',
      id: 'argos-active-ship-route',
      geometry: {
        type: 'LineString',
        coordinates: fcCoords,
      },
      properties: {
        featureType: 'active_ship_route',
        ecdisLayer: 'ROUTE_LEG',
        name: `${input.vesselName || 'RV Polar Explorer'} — Active Optimal Avoidance Route`,
        corridorId: input.corridorId || 'bharati->maitri',
        planner: 'ARGOS U-Net Forecast-Aware A*',
        riskWeightLambda: input.riskWeightLambda ?? 0.45,
        distanceKm: distKm,
        distanceNm: distKm != null ? Number((distKm / 1.852).toFixed(1)) : null,
        durationHours: m?.hours ?? null,
        heavyIceHours: m?.heavy_ice_hours ?? 0,
        peakSicPct: m?.max_sic != null ? Math.round(m.max_sic * 100) : null,
        mlMeanRiskPct: m?.ml_mean_pct ?? null,
        mlPeakRiskPct: m?.ml_peak_pct ?? null,
        waypointCount: fcCoords.length,
        stroke: '#22d3ee',
        'stroke-width': 3,
      },
    });
    routeLines++;
  }

  // 1b. Optional Week 8 Ensemble CVaR Route LineString if active
  if (input.week8SelectedRoute?.waypoints && input.week8SelectedRoute.waypoints.length >= 2) {
    const w8Coords: LonLat[] = [];
    for (const wp of input.week8SelectedRoute.waypoints) {
      if (isValidLonLat([wp.lon, wp.lat])) {
        const r = roundCoord(wp.lon, wp.lat);
        w8Coords.push(r);
        trackCoord(r);
      }
    }
    if (w8Coords.length >= 2) {
      features.push({
        type: 'Feature',
        id: 'argos-cvar-v2-route',
        geometry: { type: 'LineString', coordinates: w8Coords },
        properties: {
          featureType: 'ensemble_cvar_route',
          ecdisLayer: 'ROUTE_ALTERNATE',
          name: `Ensemble CVaR Theta* Route (${input.week8SelectedRoute.corridorId || input.corridorId || 'Polar'})`,
          distanceKm: input.week8SelectedRoute.distanceKm ?? null,
          durationHours: input.week8SelectedRoute.durationHours ?? null,
          expectedCost: input.week8SelectedRoute.expectedCost ?? null,
          cvar10Cost: input.week8SelectedRoute.cvar10Cost ?? null,
          stroke: '#38bdf8',
          'stroke-width': 2.5,
        },
      });
      routeLines++;
    }
  }

  // 1c. Annotated Route Waypoints (ECDIS Waypoint Table)
  const rawWps = input.forecastAwareRoute?.metrics?.waypoints || [];
  for (let i = 0; i < rawWps.length; i++) {
    const wp = rawWps[i];
    if (!isValidLonLat([wp.lon, wp.lat])) continue;
    const coord = roundCoord(wp.lon, wp.lat);
    trackCoord(coord);
    features.push({
      type: 'Feature',
      id: `waypoint-${wp.code || i}`,
      geometry: { type: 'Point', coordinates: coord },
      properties: {
        featureType: 'route_waypoint',
        ecdisLayer: 'WAYPOINT',
        sequence: i + 1,
        code: wp.code || `WP-${i}`,
        name: wp.label || `Waypoint ${i + 1}`,
        etaHours: wp.hour != null ? Math.round(wp.hour) : null,
        leadDay: wp.day ?? null,
        courseOverGroundDeg: wp.cog_deg ?? null,
        speedKmh: wp.speed_kmh ?? null,
        speedKnots: wp.speed_kmh != null ? Number((wp.speed_kmh / 1.852).toFixed(1)) : null,
        forecastSicPct: wp.sic != null ? Number((wp.sic * 100).toFixed(1)) : null,
      },
    });
    waypoints++;
  }

  // 2. Live Own-Ship Position Fix
  if (input.activeShip) {
    let shipCoord: LonLat | null = null;
    if (
      typeof input.activeShip.lon === 'number' &&
      typeof input.activeShip.lat === 'number' &&
      isValidLonLat([input.activeShip.lon, input.activeShip.lat])
    ) {
      shipCoord = roundCoord(input.activeShip.lon, input.activeShip.lat);
    } else if (
      typeof input.activeShip.x_m === 'number' &&
      typeof input.activeShip.y_m === 'number' &&
      input.projectXyToLonLat
    ) {
      const p = input.projectXyToLonLat([input.activeShip.x_m, input.activeShip.y_m]);
      if (isValidLonLat(p)) shipCoord = roundCoord(p[0], p[1]);
    }
    if (shipCoord) {
      trackCoord(shipCoord);
      features.push({
        type: 'Feature',
        id: 'own-ship-position',
        geometry: { type: 'Point', coordinates: shipCoord },
        properties: {
          featureType: 'vessel_position',
          ecdisLayer: 'OWN_SHIP',
          name: input.vesselName || 'RV Polar Explorer',
          iceClass: input.vesselIceClass || 'PC6',
          courseOverGroundDeg: input.activeShip.cog_deg ?? null,
          speedKmh: input.activeShip.speed_kmh ?? null,
          localSicPct:
            input.activeShip.sic != null ? Number((input.activeShip.sic * 100).toFixed(1)) : null,
          voyageHour: input.activeShip.hour != null ? Math.round(input.activeShip.hour) : 0,
        },
      });
    }
  }

  // 3. Tracked USNIC/BYU Tabular Icebergs + 7-Day Forecast Tracks
  for (const berg of input.trackedIcebergs || []) {
    if (!isValidLonLat([berg.lon, berg.lat])) continue;
    const coord = roundCoord(berg.lon, berg.lat);
    trackCoord(coord);
    features.push({
      type: 'Feature',
      id: `tracked-berg-${berg.id}`,
      geometry: { type: 'Point', coordinates: coord },
      properties: {
        featureType: 'tracked_iceberg',
        ecdisLayer: 'ICE_HAZARD',
        icebergId: berg.id,
        name: berg.name || `Tabular Iceberg ${berg.id}`,
        source: 'USNIC / BYU Scatterometer',
        sizeNm: berg.size_nm ?? null,
        lengthKm: berg.length_km ?? null,
        widthKm: berg.width_km ?? null,
        mlCautionLevel: berg.ml_caution?.caution_level ?? null,
        mlCautionShort: berg.ml_caution?.caution_short ?? null,
        mlHazardProbPct: berg.ml_caution?.probability_pct ?? null,
        recommendedAction: berg.ml_caution?.recommended_action ?? null,
      },
    });
    trackedIcebergsCount++;

    if (berg.track && berg.track.length >= 2) {
      const trkCoords: LonLat[] = [];
      for (const pt of berg.track) {
        if (isValidLonLat([pt.lon, pt.lat])) {
          const r = roundCoord(pt.lon, pt.lat);
          trkCoords.push(r);
          trackCoord(r);
        }
      }
      if (trkCoords.length >= 2) {
        features.push({
          type: 'Feature',
          id: `tracked-berg-drift-${berg.id}`,
          geometry: { type: 'LineString', coordinates: trkCoords },
          properties: {
            featureType: 'iceberg_drift_track',
            ecdisLayer: 'ICE_DRIFT_TRACK',
            icebergId: berg.id,
            name: `${berg.id} Forecast Drift Track`,
            stroke: '#f59e0b',
          },
        });
      }
    }
  }

  // 4. Sentinel-1 SAR Detected Iceberg Polygons & 2% Windage Danger Cones
  const sarSceneId = input.sarDetections?.scene?.id || 'SAR-SCENE';
  const sarDetector = input.sarDetections?.params?.detectorMode || 'cfar';
  for (const det of input.sarDetections?.features || []) {
    const polyRing = normalizeRing(det.polygonCoords);
    if (polyRing) {
      polyRing.forEach(trackCoord);
      features.push({
        type: 'Feature',
        id: `sar-berg-${det.id}`,
        geometry: { type: 'Polygon', coordinates: [polyRing] },
        properties: {
          featureType: 'sar_detected_iceberg',
          ecdisLayer: 'SAR_ICEBERG_POLYGON',
          detectionId: det.id,
          sceneId: sarSceneId,
          detectorMode: sarDetector,
          sizeClass: det.sizeClass || 'medium',
          label: det.label || 'iceberg',
          lengthM: det.ellipse?.lengthM ?? null,
          widthM: det.ellipse?.widthM ?? null,
          orientationDeg: det.ellipse?.orientationDeg ?? null,
          cfarSigma: det.cfarRatio ?? null,
          probIceberg: det.classifierProbBerg ?? null,
          peakHhDb: det.peakHhDb ?? null,
          peakHvDb: det.peakHvDb ?? null,
          driftSpeedKmh: det.driftVector?.speedKmh ?? null,
          driftBearingDeg: det.driftVector?.bearingDeg ?? null,
          fill: det.colorHex || '#f59e0b',
          stroke: det.colorHex || '#f59e0b',
        },
      });
      sarIcebergPolygons++;
    } else if (det.centroid && isValidLonLat(det.centroid)) {
      const c = roundCoord(det.centroid[0], det.centroid[1]);
      trackCoord(c);
      features.push({
        type: 'Feature',
        id: `sar-berg-pt-${det.id}`,
        geometry: { type: 'Point', coordinates: c },
        properties: {
          featureType: 'sar_detected_iceberg',
          ecdisLayer: 'SAR_ICEBERG_POINT',
          detectionId: det.id,
          sceneId: sarSceneId,
          sizeClass: det.sizeClass || 'medium',
          cfarSigma: det.cfarRatio ?? null,
        },
      });
      sarIcebergPolygons++;
    }

    const coneRing = normalizeRing(det.driftConeCoords);
    if (coneRing) {
      coneRing.forEach(trackCoord);
      features.push({
        type: 'Feature',
        id: `sar-drift-cone-${det.id}`,
        geometry: { type: 'Polygon', coordinates: [coneRing] },
        properties: {
          featureType: 'sar_drift_cone',
          ecdisLayer: 'ICE_DRIFT_CONE',
          detectionId: det.id,
          sceneId: sarSceneId,
          horizonHours: det.driftVector?.horizonHours ?? input.sarDetections?.params?.horizonHours ?? 72,
          displacementKm: det.driftVector?.displacementKm ?? null,
          bearingDeg: det.driftVector?.bearingDeg ?? null,
          stroke: '#38bdf8',
          'fill-opacity': 0.14,
        },
      });
      driftCones++;
    }
  }

  const collection: EcdisGeoJsonCollection = {
    type: 'FeatureCollection',
    properties: {
      schema: 'ARGOS-ECDIS-GeoJSON-1.0',
      standard: 'IHO S-57 / IEC 61174 Offline Navigation Package',
      crs: 'EPSG:4326',
      generatedAtUtc: input.generatedAtIso || new Date().toISOString(),
      forecastDateD0: input.forecastDateD0 || '',
      corridorId: input.corridorId || 'bharati->maitri',
      vesselName: input.vesselName || 'RV Polar Explorer',
      vesselIceClass: input.vesselIceClass || 'PC6',
      featureCounts: {
        total: features.length,
        routeLines,
        waypoints,
        trackedIcebergs: trackedIcebergsCount,
        sarIcebergPolygons,
        driftCones,
      },
    },
    features,
  };

  if (hasCoords) {
    collection.bbox = [
      Number(bbox[0].toFixed(5)),
      Number(bbox[1].toFixed(5)),
      Number(bbox[2].toFixed(5)),
      Number(bbox[3].toFixed(5)),
    ];
  }

  return collection;
}
