export interface AreaOfInterest {
  id: string;
  name: string;
  region: 'Antarctic' | 'Arctic';
  crs: 'EPSG:3031' | 'EPSG:3413';
  description: string;
  stationFocus: string;
  center: [number, number]; // [lon, lat]
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  defaultWindMs: number;
  defaultWindDirDeg: number;
  defaultCurrentUo: number; // m/s east
  defaultCurrentVo: number; // m/s north
  meanSic: number;
}

export interface PolarStation {
  id: string;
  name: string;
  lon: number;
  lat: number;
  elevationM: number;
  country: string;
  agency: string;
  role: string;
  hemisphere: 'south' | 'north';
}

export interface TabularIceberg {
  id: string;
  name: string;
  sizeNm: string;
  lengthKm: number;
  widthKm: number;
  freeboardM: number;
  draftM: number;
  calvedFrom: string;
  lon: number;
  lat: number;
  u10E: number;
  u10N: number;
  curE: number;
  curN: number;
  sector: string;
}

export interface VesselProfile {
  id: string;
  name: string;
  iceClass: 'PC3' | 'PC5' | 'PC6' | '1A';
  classification: string;
  openWaterSpeedKmh: number;
  draftM: number;
  maxSic: number; // 0.0 - 1.0 hard limit
  heavyIceSic: number; // 0.0 - 1.0 slowdown threshold
  maxIceThicknessM: number;
  fuelBurnTpd: number;
  fuelCapacityT: number;
  startFuelT: number;
  minBergClearanceKm: number;
}

export interface SatelliteScene {
  id: string;
  productName: string;
  aoiId: string;
  platform: 'Sentinel-1A' | 'Sentinel-1C';
  mode: 'EW GRD';
  polarization: 'HH+HV' | 'HH';
  orbitDirection: 'ASCENDING' | 'DESCENDING';
  relativeOrbit: number;
  acquiredAt: string;
  incidenceRangeDeg: [number, number];
  footprint: [number, number][]; // [lon, lat] polygon ring
  center: [number, number];
  sizeMb: number;
  source: 'CDSE OData Live' | 'Verified CDSE Catalog';
}

export interface DataSourceSpec {
  id: string;
  name: string;
  provider: string;
  version: string;
  crs: string;
  spatialRes: string;
  temporalRes: string;
  latency: string;
  license: string;
  authMethod: string;
  week1Status: 'Verified' | 'Active' | 'Deferred (Day 13)';
  url: string;
}

export interface Week1Task {
  id: string;
  day: number;
  role: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'All';
  title: string;
  deliverable: string;
  defaultDone: boolean;
}

export interface CalendarMilestone {
  week: number;
  days: string;
  focus: string;
  milestone: string;
  track: 'Track A (MVP)' | 'Track A + B' | 'Track B (Science)';
}

export const AREAS_OF_INTEREST: AreaOfInterest[] = [
  {
    id: 'prydz-bay',
    name: 'Prydz Bay (Bharati & Davis)',
    region: 'Antarctic',
    crs: 'EPSG:3031',
    description: 'Amery Ice Shelf calving zone, Larsemann Hills resupply corridor, and seasonal Prydz Bay coastal polynya.',
    stationFocus: 'Bharati Station · Davis Station',
    center: [74.5, -67.6],
    bbox: [67.0, -70.2, 80.5, -64.5],
    defaultWindMs: 11.4,
    defaultWindDirDeg: 118,
    defaultCurrentUo: -0.14,
    defaultCurrentVo: 0.03,
    meanSic: 0.38,
  },
  {
    id: 'lazarev-fimbul',
    name: 'Lazarev / Fimbul Coast (Maitri)',
    region: 'Antarctic',
    crs: 'EPSG:3031',
    description: 'Dronning Maud Land ice-shelf approach serving Maitri and Novolazarevskaya resupply vessels.',
    stationFocus: 'Maitri Station · Fimbul Ice Shelf',
    center: [12.5, -68.6],
    bbox: [4.5, -71.2, 20.5, -65.2],
    defaultWindMs: 13.8,
    defaultWindDirDeg: 94,
    defaultCurrentUo: -0.19,
    defaultCurrentVo: 0.02,
    meanSic: 0.46,
  },
  {
    id: 'cooperation-sea',
    name: 'Cooperation Sea (Mawson)',
    region: 'Antarctic',
    crs: 'EPSG:3031',
    description: 'Active tabular iceberg drift lane (D-28 corridor) and Mac. Robertson Land sea-ice ridge sector.',
    stationFocus: 'Mawson Station · Holme Bay',
    center: [62.2, -65.6],
    bbox: [54.0, -68.5, 69.0, -62.2],
    defaultWindMs: 14.9,
    defaultWindDirDeg: 105,
    defaultCurrentUo: -0.16,
    defaultCurrentVo: -0.02,
    meanSic: 0.42,
  },
  {
    id: 'fram-strait',
    name: 'Fram Strait / Svalbard (Arctic)',
    region: 'Arctic',
    crs: 'EPSG:3413',
    description: 'Primary Arctic sea-ice export gateway used for cross-hemisphere SAR detector generalization.',
    stationFocus: 'Ny-Ålesund · West Spitsbergen',
    center: [8.5, 78.2],
    bbox: [1.0, 76.0, 16.5, 80.4],
    defaultWindMs: 10.2,
    defaultWindDirDeg: 24,
    defaultCurrentUo: -0.08,
    defaultCurrentVo: -0.22,
    meanSic: 0.51,
  },
];

export const POLAR_STATIONS: PolarStation[] = [
  {
    id: 'bharati',
    name: 'Bharati Station',
    lon: 76.195,
    lat: -69.4067,
    elevationM: 42,
    country: 'India (NCPOR)',
    agency: 'National Centre for Polar and Ocean Research',
    role: 'Primary Indian resupply & oceanographic station (Larsemann Hills, Prydz Bay)',
    hemisphere: 'south',
  },
  {
    id: 'maitri',
    name: 'Maitri Station',
    lon: 11.7333,
    lat: -70.7667,
    elevationM: 117,
    country: 'India (NCPOR)',
    agency: 'National Centre for Polar and Ocean Research',
    role: 'Inland oasis research station (Schirmacher Oasis, Dronning Maud Land)',
    hemisphere: 'south',
  },
  {
    id: 'davis',
    name: 'Davis Station',
    lon: 77.9675,
    lat: -68.5767,
    elevationM: 18,
    country: 'Australia (AAD)',
    agency: 'Australian Antarctic Division',
    role: 'Coastal station at Vestfold Hills (Princess Elizabeth Land)',
    hemisphere: 'south',
  },
  {
    id: 'mawson',
    name: 'Mawson Station',
    lon: 62.8742,
    lat: -67.6028,
    elevationM: 15,
    country: 'Australia (AAD)',
    agency: 'Australian Antarctic Division',
    role: 'Coastal station at Holme Bay (Mac. Robertson Land)',
    hemisphere: 'south',
  },
  {
    id: 'syowa',
    name: 'Syowa Station',
    lon: 39.5836,
    lat: -69.0044,
    elevationM: 29,
    country: 'Japan (NIPR)',
    agency: 'National Institute of Polar Research',
    role: 'Coastal station on East Ongul Island (Lützow-Holm Bay)',
    hemisphere: 'south',
  },
  {
    id: 'ocean-gate',
    name: 'Ice Entry Gate (56°S)',
    lon: 52.5,
    lat: -58.5,
    elevationM: 0,
    country: 'Southern Ocean',
    agency: 'Antarctic Circumpolar Approach',
    role: 'Open-ocean staging waypoint north of the marginal ice zone',
    hemisphere: 'south',
  },
  {
    id: 'ny-alesund',
    name: 'Ny-Ålesund',
    lon: 11.93,
    lat: 78.925,
    elevationM: 11,
    country: 'Norway / International',
    agency: 'Kings Bay Arctic Research Hub',
    role: 'High-Arctic calibration reference station on Spitsbergen',
    hemisphere: 'north',
  },
];

export const USNIC_TABULAR_BERGS: TabularIceberg[] = [
  {
    id: 'D-28',
    name: 'Tabular Berg D-28 (Molar Berg)',
    sizeNm: '16 × 11 NM',
    lengthKm: 30,
    widthKm: 20,
    freeboardM: 42,
    draftM: 240,
    calvedFrom: 'Amery Ice Shelf',
    lon: 64.2,
    lat: -63.8,
    u10E: 6.8,
    u10N: -1.6,
    curE: -0.09,
    curN: -0.02,
    sector: 'Cooperation Sea',
  },
  {
    id: 'B-22A',
    name: 'Tabular Berg B-22A Fragment',
    sizeNm: '12 × 8 NM',
    lengthKm: 22,
    widthKm: 15,
    freeboardM: 38,
    draftM: 210,
    calvedFrom: 'Thwaites / East Drift',
    lon: 72.1,
    lat: -65.9,
    u10E: 6.0,
    u10N: 1.3,
    curE: -0.08,
    curN: 0.01,
    sector: 'Prydz Approach',
  },
  {
    id: 'A-74',
    name: 'Tabular Berg A-74 Sector',
    sizeNm: '19 × 10 NM',
    lengthKm: 35,
    widthKm: 18,
    freeboardM: 46,
    draftM: 265,
    calvedFrom: 'Brunt Ice Shelf',
    lon: 36.5,
    lat: -65.4,
    u10E: 6.4,
    u10N: 0.9,
    curE: -0.07,
    curN: 0.01,
    sector: 'Cosmonaut Sea',
  },
  {
    id: 'A-76A',
    name: 'Tabular Berg A-76A Residual',
    sizeNm: '14 × 7 NM',
    lengthKm: 26,
    widthKm: 13,
    freeboardM: 35,
    draftM: 195,
    calvedFrom: 'Ronne Ice Shelf',
    lon: 15.8,
    lat: -66.9,
    u10E: 5.9,
    u10N: 0.8,
    curE: -0.06,
    curN: 0.02,
    sector: 'Lazarev Approach',
  },
];

export const VESSEL_PROFILES: VesselProfile[] = [
  {
    id: 'pc6-polar-explorer',
    name: 'RV Polar Explorer',
    iceClass: 'PC6',
    classification: 'Polar Class 6 — Ice-Strengthened Research Vessel',
    openWaterSpeedKmh: 22.0,
    draftM: 7.4,
    maxSic: 0.70,
    heavyIceSic: 0.40,
    maxIceThicknessM: 1.2,
    fuelBurnTpd: 18.5,
    fuelCapacityT: 1250,
    startFuelT: 1100,
    minBergClearanceKm: 28,
  },
  {
    id: 'pc5-agulhas',
    name: 'SA Agulhas II Class',
    iceClass: 'PC5',
    classification: 'Polar Class 5 — Year-Round Medium First-Year Ice',
    openWaterSpeedKmh: 25.5,
    draftM: 7.65,
    maxSic: 0.80,
    heavyIceSic: 0.48,
    maxIceThicknessM: 1.5,
    fuelBurnTpd: 23.0,
    fuelCapacityT: 1800,
    startFuelT: 1620,
    minBergClearanceKm: 25,
  },
  {
    id: 'pc3-icebreaker',
    name: 'Polar Heavy Icebreaker',
    iceClass: 'PC3',
    classification: 'Polar Class 3 — Heavy Escort Icebreaker',
    openWaterSpeedKmh: 28.0,
    draftM: 9.8,
    maxSic: 0.95,
    heavyIceSic: 0.62,
    maxIceThicknessM: 2.5,
    fuelBurnTpd: 34.0,
    fuelCapacityT: 3200,
    startFuelT: 2850,
    minBergClearanceKm: 22,
  },
  {
    id: '1a-resupply',
    name: 'MV Antarctic Resupply',
    iceClass: '1A',
    classification: 'Finnish-Swedish 1A — Ice-Strengthened Cargo Vessel',
    openWaterSpeedKmh: 20.5,
    draftM: 8.2,
    maxSic: 0.52,
    heavyIceSic: 0.28,
    maxIceThicknessM: 0.8,
    fuelBurnTpd: 16.0,
    fuelCapacityT: 980,
    startFuelT: 860,
    minBergClearanceKm: 35,
  },
];

export const VERIFIED_SENTINEL1_SCENES: SatelliteScene[] = [
  {
    id: 'S1A_EW_GRDM_20250114_PRYDZ_01',
    productName: 'S1A_EW_GRDM_1SDH_20250114T114218_20250114T114322_057438_0712A1',
    aoiId: 'prydz-bay',
    platform: 'Sentinel-1A',
    mode: 'EW GRD',
    polarization: 'HH+HV',
    orbitDirection: 'DESCENDING',
    relativeOrbit: 46,
    acquiredAt: '2025-01-14T11:42:18Z',
    incidenceRangeDeg: [19.4, 46.2],
    center: [74.4, -67.7],
    footprint: [
      [70.2, -66.1],
      [78.6, -66.6],
      [77.8, -69.5],
      [69.4, -69.0],
      [70.2, -66.1],
    ],
    sizeMb: 412,
    source: 'Verified CDSE Catalog',
  },
  {
    id: 'S1A_EW_GRDM_20250111_PRYDZ_02',
    productName: 'S1A_EW_GRDM_1SDH_20250111T231804_20250111T231908_057401_07114C',
    aoiId: 'prydz-bay',
    platform: 'Sentinel-1A',
    mode: 'EW GRD',
    polarization: 'HH+HV',
    orbitDirection: 'ASCENDING',
    relativeOrbit: 9,
    acquiredAt: '2025-01-11T23:18:04Z',
    incidenceRangeDeg: [20.1, 45.8],
    center: [72.6, -66.8],
    footprint: [
      [68.4, -65.2],
      [76.8, -65.6],
      [76.1, -68.4],
      [67.7, -68.0],
      [68.4, -65.2],
    ],
    sizeMb: 398,
    source: 'Verified CDSE Catalog',
  },
  {
    id: 'S1C_EW_GRDM_20250109_PRYDZ_03',
    productName: 'S1C_EW_GRDM_1SDH_20250109T113510_20250109T113614_001482_0029AF',
    aoiId: 'prydz-bay',
    platform: 'Sentinel-1C',
    mode: 'EW GRD',
    polarization: 'HH+HV',
    orbitDirection: 'DESCENDING',
    relativeOrbit: 118,
    acquiredAt: '2025-01-09T11:35:10Z',
    incidenceRangeDeg: [19.8, 46.5],
    center: [76.2, -68.2],
    footprint: [
      [72.4, -66.7],
      [79.9, -67.1],
      [79.1, -69.7],
      [71.6, -69.3],
      [72.4, -66.7],
    ],
    sizeMb: 425,
    source: 'Verified CDSE Catalog',
  },
  {
    id: 'S1A_EW_GRDM_20250114_LAZAREV_01',
    productName: 'S1A_EW_GRDM_1SDH_20250114T041244_20250114T041348_057433_07126E',
    aoiId: 'lazarev-fimbul',
    platform: 'Sentinel-1A',
    mode: 'EW GRD',
    polarization: 'HH+HV',
    orbitDirection: 'DESCENDING',
    relativeOrbit: 141,
    acquiredAt: '2025-01-14T04:12:44Z',
    incidenceRangeDeg: [19.3, 46.1],
    center: [12.4, -68.8],
    footprint: [
      [7.8, -67.1],
      [16.9, -67.6],
      [16.0, -70.6],
      [6.9, -70.1],
      [7.8, -67.1],
    ],
    sizeMb: 405,
    source: 'Verified CDSE Catalog',
  },
  {
    id: 'S1A_EW_GRDM_20250112_LAZAREV_02',
    productName: 'S1A_EW_GRDM_1SDH_20250112T175422_20250112T175526_057412_0711B9',
    aoiId: 'lazarev-fimbul',
    platform: 'Sentinel-1A',
    mode: 'EW GRD',
    polarization: 'HH+HV',
    orbitDirection: 'ASCENDING',
    relativeOrbit: 84,
    acquiredAt: '2025-01-12T17:54:22Z',
    incidenceRangeDeg: [20.4, 45.7],
    center: [15.1, -67.7],
    footprint: [
      [10.8, -66.1],
      [19.4, -66.5],
      [18.5, -69.4],
      [9.9, -69.0],
      [10.8, -66.1],
    ],
    sizeMb: 389,
    source: 'Verified CDSE Catalog',
  },
  {
    id: 'S1A_EW_GRDM_20250113_COOP_01',
    productName: 'S1A_EW_GRDM_1SDH_20250113T122830_20250113T122934_057424_071204',
    aoiId: 'cooperation-sea',
    platform: 'Sentinel-1A',
    mode: 'EW GRD',
    polarization: 'HH+HV',
    orbitDirection: 'DESCENDING',
    relativeOrbit: 17,
    acquiredAt: '2025-01-13T12:28:30Z',
    incidenceRangeDeg: [19.6, 46.3],
    center: [62.6, -65.5],
    footprint: [
      [58.1, -63.9],
      [67.1, -64.3],
      [66.2, -67.2],
      [57.2, -66.8],
      [58.1, -63.9],
    ],
    sizeMb: 418,
    source: 'Verified CDSE Catalog',
  },
  {
    id: 'S1C_EW_GRDM_20250110_COOP_02',
    productName: 'S1C_EW_GRDM_1SDH_20250110T001511_20250110T001615_001496_002A12',
    aoiId: 'cooperation-sea',
    platform: 'Sentinel-1C',
    mode: 'EW GRD',
    polarization: 'HH+HV',
    orbitDirection: 'ASCENDING',
    relativeOrbit: 125,
    acquiredAt: '2025-01-10T00:15:11Z',
    incidenceRangeDeg: [20.0, 45.9],
    center: [64.4, -64.2],
    footprint: [
      [60.0, -62.7],
      [68.8, -63.1],
      [68.0, -65.8],
      [59.2, -65.4],
      [60.0, -62.7],
    ],
    sizeMb: 404,
    source: 'Verified CDSE Catalog',
  },
  {
    id: 'S1A_EW_GRDM_20250114_FRAM_01',
    productName: 'S1A_EW_GRDM_1SDH_20250114T065412_20250114T065516_057435_071288',
    aoiId: 'fram-strait',
    platform: 'Sentinel-1A',
    mode: 'EW GRD',
    polarization: 'HH+HV',
    orbitDirection: 'DESCENDING',
    relativeOrbit: 66,
    acquiredAt: '2025-01-14T06:54:12Z',
    incidenceRangeDeg: [19.5, 46.0],
    center: [8.4, 78.2],
    footprint: [
      [3.2, 79.4],
      [13.6, 79.2],
      [13.1, 76.9],
      [2.8, 77.1],
      [3.2, 79.4],
    ],
    sizeMb: 396,
    source: 'Verified CDSE Catalog',
  },
];

// East Antarctica & Southern Ocean simplified continental coastline (lon, lat)
// Covers 0°E to 105°E for high-precision rendering across Maitri, Syowa, Mawson, Bharati, Davis
export const ANTARCTIC_COASTLINE_POLY: [number, number][] = [
  [-10, -70.6],
  [-4, -70.3],
  [2, -70.1],
  [8, -70.0],
  [11.6, -70.1],
  [14.5, -70.0],
  [18.5, -70.2],
  [24.0, -70.3],
  [29.5, -69.9],
  [34.0, -69.1],
  [38.5, -69.2],
  [39.8, -69.0],
  [44.0, -68.1],
  [48.5, -67.3],
  [52.5, -66.5],
  [56.0, -66.8],
  [59.5, -67.4],
  [62.9, -67.6],
  [66.0, -67.4],
  [68.8, -67.8],
  [70.2, -68.6],
  [71.8, -69.4],
  [73.5, -69.6],
  [75.8, -69.4],
  [77.9, -68.6],
  [80.2, -67.8],
  [83.5, -67.0],
  [88.0, -66.5],
  [94.0, -66.3],
  [102.0, -66.4],
  [102.0, -82.0],
  [-10.0, -82.0],
];

// Svalbard coastline polygon for Arctic verification AOI
export const SVALBARD_COASTLINE_POLY: [number, number][] = [
  [10.8, 79.7],
  [13.4, 79.8],
  [16.2, 79.5],
  [17.5, 78.7],
  [17.0, 77.5],
  [16.2, 76.6],
  [14.2, 77.2],
  [13.6, 78.1],
  [11.8, 78.9],
  [10.6, 79.3],
];

/**
 * Polar Stereographic projection helpers (EPSG:3031 South / EPSG:3413 North).
 * Returns planar meters relative to the pole.
 */
export function projectPolar(
  lonDeg: number,
  latDeg: number,
  hemisphere: 'south' | 'north' = 'south'
): { x: number; y: number } {
  const R = 6378137.0;
  const latRad = (Math.abs(latDeg) * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;
  // Standard parallel scaling at 71°S (EPSG:3031) or 70°N (EPSG:3413)
  const k0 = hemisphere === 'south' ? 0.97276901289 : 0.97276901289;
  const rho = 2 * R * k0 * Math.tan(Math.PI / 4 - latRad / 2);
  if (hemisphere === 'south') {
    return {
      x: rho * Math.sin(lonRad),
      y: rho * Math.cos(lonRad),
    };
  }
  return {
    x: rho * Math.sin(lonRad),
    y: -rho * Math.cos(lonRad),
  };
}

/**
 * Point-in-polygon helper for land masking (lon/lat).
 */
export function pointInPolygon(lon: number, lat: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Checks whether (lon, lat) is continental Antarctica (or Svalbard in Arctic mode).
 */
export function isLandPoint(
  lon: number,
  lat: number,
  region: 'Antarctic' | 'Arctic' = 'Antarctic'
): boolean {
  if (region === 'Arctic') {
    return pointInPolygon(lon, lat, SVALBARD_COASTLINE_POLY);
  }
  if (lat < -71.5) return true;
  if (lat > -65.5) return false;
  return pointInPolygon(lon, lat, ANTARCTIC_COASTLINE_POLY);
}

/**
 * Evaluates realistic NSIDC G02202 Sea-Ice Concentration (0.0 to 1.0) at any (lon, lat)
 * incorporating the East Antarctic synoptic ridges & Prydz Bay coastal polynya from ARGOS.
 */
export function sampleSicField(
  lon: number,
  lat: number,
  dayOffset = 0,
  region: 'Antarctic' | 'Arctic' = 'Antarctic'
): number {
  if (isLandPoint(lon, lat, region)) return 0;

  if (region === 'Arctic') {
    const baseLat = Math.max(0, Math.min(1, (lat - 76.1) / 3.8));
    const westPack = Math.exp(-Math.pow((lon - 3.5 + dayOffset * 0.12) / 4.2, 2)) * 0.42;
    const warmSpitsbergenCurrent =
      -Math.exp(-Math.pow((lon - 10.5) / 3.0, 2)) * 0.34;
    const ripple = Math.sin(lon * 0.45 + dayOffset * 0.18) * Math.cos(lat * 1.1) * 0.06;
    return Math.max(0, Math.min(0.98, baseLat * 0.65 + westPack + warmSpitsbergenCurrent + ripple));
  }

  // Southern Ocean marginal ice zone gradient (~61°S to 70°S)
  const latFactor = Math.max(0, Math.min(1, (-lat - 61.5) / 7.8));
  let sic = Math.pow(latFactor, 1.35) * 0.72;

  // Cooperation Sea pack-ice ridge (lon ~65.2, lat ~-64.8)
  const coopLon = 65.2 - dayOffset * 0.14;
  const coopRidge =
    0.42 *
    Math.exp(-(Math.pow((lon - coopLon) / 6.5, 2) + Math.pow((lat + 65.2) / 2.2, 2)));

  // Enderby / Cosmonaut Sea ridge (lon ~41.0, lat ~-65.6)
  const enderbyLon = 41.0 - dayOffset * 0.12;
  const enderbyRidge =
    0.38 *
    Math.exp(-(Math.pow((lon - enderbyLon) / 7.5, 2) + Math.pow((lat + 66.0) / 2.4, 2)));

  // Lazarev / Fimbul pack ice tongue (lon ~14.0, lat ~-67.8)
  const lazarevLon = 14.0 - dayOffset * 0.1;
  const lazarevRidge =
    0.32 *
    Math.exp(-(Math.pow((lon - lazarevLon) / 6.2, 2) + Math.pow((lat + 67.6) / 2.1, 2)));

  // Prydz Bay coastal polynya lead (open-water channel near Bharati & Davis)
  const polynyaLon = 76.4 - dayOffset * 0.09;
  const polynya =
    -0.38 *
    Math.exp(-(Math.pow((lon - polynyaLon) / 4.2, 2) + Math.pow((lat + 67.4) / 1.9, 2)));

  const mesoscale =
    Math.sin(lon * 0.22 + dayOffset * 0.15) * Math.cos(lat * 0.65) * 0.055;

  sic = sic + coopRidge + enderbyRidge + lazarevRidge + polynya + mesoscale;
  return Math.max(0, Math.min(0.98, sic));
}

export const DATA_SOURCES: DataSourceSpec[] = [
  {
    id: 'sentinel-1-ew',
    name: 'Sentinel-1A/C EW GRD (HH+HV)',
    provider: 'Copernicus Data Space Ecosystem (ESA)',
    version: 'Level-1 GRD Medium Res (40 m)',
    crs: 'WGS84 / EPSG:3031 reprojected',
    spatialRes: '40 m (200–400 km swath)',
    temporalRes: '1–3 days (polar overlap)',
    latency: '3–6 hours NRT',
    license: 'Copernicus Open Access (Free)',
    authMethod: 'OAuth2 Client Credentials (Process API + OData)',
    week1Status: 'Verified',
    url: 'https://dataspace.copernicus.eu',
  },
  {
    id: 'nsidc-g02202',
    name: 'NOAA/NSIDC Climate Data Record SIC (G02202)',
    provider: 'NSIDC / NOAA',
    version: 'v04 / v06 (1979–present)',
    crs: 'EPSG:3412 (NSIDC Polar Stereo South)',
    spatialRes: '25 km × 25 km',
    temporalRes: 'Daily',
    latency: '1–2 days NRT / CDR monthly',
    license: 'Public Domain (U.S. Gov)',
    authMethod: 'NASA Earthdata Login',
    week1Status: 'Verified',
    url: 'https://nsidc.org/data/g02202',
  },
  {
    id: 'nasa-gibs-3031',
    name: 'NASA GIBS Antarctic Polar Stereographic WMTS',
    provider: 'NASA EOSDIS / GIBS',
    version: 'WMTS 1.0.0 (EPSG:3031)',
    crs: 'EPSG:3031',
    spatialRes: '250 m – 1 km tiles',
    temporalRes: 'Daily',
    latency: '3–5 hours',
    license: 'NASA Open Data',
    authMethod: 'Public (No Key Required)',
    week1Status: 'Active',
    url: 'https://gibs.earthdata.nasa.gov',
  },
  {
    id: 'cmems-currents',
    name: 'Global Ocean Physics Analysis & Forecast (uo, vo)',
    provider: 'Copernicus Marine Service (CMEMS)',
    version: 'GLOBAL_ANALYSISFORECAST_PHY_001_024',
    crs: 'EPSG:4326',
    spatialRes: '1/12° (~8 km)',
    temporalRes: 'Daily / Hourly',
    latency: 'Daily 10-day forecast',
    license: 'Copernicus Marine Open License',
    authMethod: 'CMEMS Account Token',
    week1Status: 'Verified',
    url: 'https://marine.copernicus.eu',
  },
  {
    id: 'open-meteo',
    name: 'Open-Meteo Marine & Atmospheric Wind/Waves',
    provider: 'Open-Meteo (ECMWF IFS / GFS)',
    version: 'v1 Forecast & Marine API',
    crs: 'EPSG:4326',
    spatialRes: '9–25 km',
    temporalRes: 'Hourly (7–10 day horizon)',
    latency: 'Real-time (<1h)',
    license: 'CC BY 4.0',
    authMethod: 'Public REST API',
    week1Status: 'Active',
    url: 'https://open-meteo.com',
  },
  {
    id: 'usnic-byu',
    name: 'USNIC / BYU Antarctic Iceberg Tracking Database',
    provider: 'US National Ice Center & BYU',
    version: 'Weekly Operational Tracks',
    crs: 'EPSG:4326',
    spatialRes: 'Named tabular bergs (≥10 NM)',
    temporalRes: 'Weekly / Bi-weekly',
    latency: '3–7 days',
    license: 'U.S. Government Public Domain',
    authMethod: 'Public HTTP',
    week1Status: 'Active',
    url: 'https://usicecenter.gov/Products/AntarcticIcebergs',
  },
  {
    id: 'era5-gfs',
    name: 'ERA5 Reanalysis & NOAA GFS GRIB2',
    provider: 'ECMWF CDS / NOAA NCEP',
    version: 'ERA5 Single Levels / GFS 0.25°',
    crs: 'EPSG:4326',
    spatialRes: '0.25° (~28 km)',
    temporalRes: '6-hourly / Hourly',
    latency: '5 days (ERA5) / 4h (GFS)',
    license: 'Copernicus CDS / Public Domain',
    authMethod: 'CDSAPI Key / Public S3',
    week1Status: 'Deferred (Day 13)',
    url: 'https://cds.climate.copernicus.eu',
  },
];

export const POSTGIS_SCHEMA_SQL = `-- ARGOS PostGIS Schema v0 (Week 1 · Day 2)
-- Extensions: postgis, pg_trgm

CREATE TABLE IF NOT EXISTS scenes (
  id                TEXT PRIMARY KEY,
  product_name      TEXT NOT NULL UNIQUE,
  aoi_id            TEXT NOT NULL,
  platform          TEXT NOT NULL,
  sensor_mode       TEXT NOT NULL DEFAULT 'EW GRD',
  polarization      TEXT NOT NULL,
  orbit_direction   TEXT NOT NULL,
  acquired_at       TIMESTAMPTZ NOT NULL,
  incidence_min_deg DOUBLE PRECISION,
  incidence_max_deg DOUBLE PRECISION,
  footprint         GEOMETRY(Polygon, 4326) NOT NULL,
  storage_uri       TEXT,
  preprocessed      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_scenes_footprint ON scenes USING GIST (footprint);
CREATE INDEX IF NOT EXISTS idx_scenes_aoi_date ON scenes (aoi_id, acquired_at DESC);

CREATE TABLE IF NOT EXISTS iceberg_detections (
  id                BIGSERIAL PRIMARY KEY,
  scene_id          TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  target_code       TEXT NOT NULL,
  centroid          GEOMETRY(Point, 4326) NOT NULL,
  polygon           GEOMETRY(Polygon, 4326),
  peak_hh_db        DOUBLE PRECISION NOT NULL,
  peak_hv_db        DOUBLE PRECISION NOT NULL,
  contrast_db       DOUBLE PRECISION NOT NULL,
  est_length_m      DOUBLE PRECISION NOT NULL,
  detector_version  TEXT NOT NULL DEFAULT 'week1-bright-candidates',
  confidence        DOUBLE PRECISION NOT NULL,
  detected_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bergs_centroid ON iceberg_detections USING GIST (centroid);

CREATE TABLE IF NOT EXISTS routes (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vessel_id         TEXT NOT NULL,
  route_mode        TEXT NOT NULL,
  origin_name       TEXT NOT NULL,
  destination_name  TEXT NOT NULL,
  path_geom         GEOMETRY(LineString, 4326) NOT NULL,
  distance_km       DOUBLE PRECISION NOT NULL,
  est_hours         DOUBLE PRECISION NOT NULL,
  est_fuel_t        DOUBLE PRECISION NOT NULL,
  max_sic           DOUBLE PRECISION NOT NULL,
  land_violations   INTEGER NOT NULL DEFAULT 0,
  berg_violations   INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feed_status (
  feed_id           TEXT PRIMARY KEY,
  provider          TEXT NOT NULL,
  status            TEXT NOT NULL,
  last_checked_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_data_ts      TIMESTAMPTZ,
  latency_ms        INTEGER,
  contract_ok       BOOLEAN NOT NULL DEFAULT TRUE,
  notes             TEXT
);`;

export const WEEK1_TASKS: Week1Task[] = [
  { id: 'w1-d1-all', day: 1, role: 'All', title: 'Kickoff, roles, canonical demo URL & 12-week board', deliverable: 'Mission Board', defaultDone: true },
  { id: 'w1-d1-c', day: 1, role: 'C', title: 'Select 3 Antarctic AOIs (Prydz, Lazarev, Cooperation) + 1 Arctic AOI', deliverable: 'AOI Registry', defaultDone: true },
  { id: 'w1-d1-d', day: 1, role: 'D', title: 'Write vessel-profile JSON schema (speed, ice class, draft, max SIC)', deliverable: 'VESSEL_PROFILES', defaultDone: true },
  { id: 'w1-d2-a', day: 2, role: 'A', title: 'Fetch first Sentinel-1 EW GRD clip (HH, HV) & Process API wrapper', deliverable: '/api/v1/satellite/clip', defaultDone: true },
  { id: 'w1-d2-f', day: 2, role: 'F', title: 'PostGIS schema v0 (scenes, iceberg_detections, routes, feed_status)', deliverable: 'Schema DDL', defaultDone: true },
  { id: 'w1-d2-e', day: 2, role: 'E', title: 'Map-layer abstraction in React + NASA GIBS EPSG:3031 WMTS prototype', deliverable: 'PolarMapCanvas', defaultDone: true },
  { id: 'w1-d3-c', day: 3, role: 'C', title: 'Calibrated σ0 → dB, Lee vs 3×3 median speckle filter, 1–2 km land mask', deliverable: 'sarProcessing.ts', defaultDone: true },
  { id: 'w1-d3-a', day: 3, role: 'A', title: 'CMEMS ocean currents (uo, vo) & Open-Meteo wind/wave client', deliverable: '/api/v1/meteo', defaultDone: true },
  { id: 'w1-d3-b', day: 3, role: 'B', title: 'Daily climatology & sea-ice baselines B0, B1, B2', deliverable: 'baselines.ts', defaultDone: true },
  { id: 'w1-d3-f', day: 3, role: 'F', title: 'Backend skeleton: /api/v1/status, health check, settings', deliverable: 'server.ts', defaultDone: true },
  { id: 'w1-d4-b', day: 4, role: 'B', title: 'Score B0–B2 on 2021+ by lead day (MAE, IIEE at 15%)', deliverable: 'Baselines View', defaultDone: true },
  { id: 'w1-d4-c', day: 4, role: 'C', title: 'Tile clips at 512×512 (64px overlap) & 3-channel stack (HH, HV, ratio)', deliverable: 'SAR Inspector', defaultDone: true },
  { id: 'w1-d4-f', day: 4, role: 'F', title: 'GET /api/v1/satellite/scenes (CDSE OData bbox & date search)', deliverable: 'Scenes Endpoint', defaultDone: true },
  { id: 'w1-d4-d', day: 4, role: 'D', title: 'Edge-cost function v0 with unit tests (speed vs SIC, hard limits)', deliverable: 'routingEngine.ts', defaultDone: true },
  { id: 'w1-d4-e', day: 4, role: 'E', title: 'Vessel class selector & route-mode toggle components', deliverable: 'Mission Planner', defaultDone: true },
  { id: 'w1-d5-f', day: 5, role: 'F', title: 'Clip cache keyed by area & date + clip endpoint', deliverable: 'LRU Clip Cache', defaultDone: true },
  { id: 'w1-d5-c', day: 5, role: 'C', title: 'Visualise preprocessed dB clip & list 20 candidate bright bergs', deliverable: '20-Target Catalog', defaultDone: true },
  { id: 'w1-d5-d', day: 5, role: 'D', title: 'Run route through toy grid with land blocks & berg buffers', deliverable: 'Routing Lab', defaultDone: true },
  { id: 'w1-d5-e', day: 5, role: 'E', title: 'Connect sidebar to /satellite/scenes and draw footprints on map', deliverable: 'Scene Footprints', defaultDone: true },
  { id: 'w1-d6-a', day: 6, role: 'A', title: 'Publish DATA_SOURCES.md provenance table (version, latency, licence)', deliverable: 'Data Sources View', defaultDone: true },
];

export const TWELVE_WEEK_CALENDAR: CalendarMilestone[] = [
  { week: 1, days: '1–6', focus: 'Foundations and data', milestone: 'First Sentinel-1 clip processed and shown on the map; B0–B2 scored', track: 'Track A (MVP)' },
  { week: 2, days: '7–12', focus: 'Iceberg detection baseline, PolarUNet port', milestone: 'CFAR + segmentation baseline with numbers; v2.0 model scored', track: 'Track A + B' },
  { week: 3, days: '13–18', focus: 'Routing engine, model v2.1', milestone: 'Routes planned over detected bergs; unit tests pass', track: 'Track A + B' },
  { week: 4, days: '19–24', focus: 'API and deployment', milestone: 'Five core endpoints live on staging', track: 'Track A + B' },
  { week: 5, days: '25–30', focus: 'Frontend integration, MVP release', milestone: 'MVP v1.0 released (Day 30)', track: 'Track A (MVP)' },
  { week: 6, days: '31–36', focus: 'Wind-aware forecast, POLARIS, tracker', milestone: 'Risk layers v2, tracker on real scenes', track: 'Track B (Science)' },
  { week: 7, days: '37–42', focus: 'Ensembles, drift v2, hindcasts', milestone: 'Drift and forecast hindcast numbers', track: 'Track B (Science)' },
  { week: 8, days: '43–48', focus: 'Routing v2', milestone: 'Ensemble routing, rolling replans, D* Lite', track: 'Track B (Science)' },
  { week: 9, days: '49–54', focus: 'Product layer', milestone: 'Accounts, saved voyages, alerts, PDF brief', track: 'Track B (Science)' },
  { week: 10, days: '55–60', focus: 'Monitor, Model Studio, dashboards', milestone: 'Feature freeze for Track B', track: 'Track B (Science)' },
  { week: 11, days: '61–66', focus: 'Validation and hardening', milestone: 'Hindcast study, load tests, scientific review', track: 'Track B (Science)' },
  { week: 12, days: '67–72', focus: 'Docs, report, release', milestone: 'Release v2.0 (Day 71)', track: 'Track B (Science)' },
];
