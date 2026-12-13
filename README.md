# ARGOS — Polar Sea-Ice Forecasting, SAR Iceberg Detection & Autonomous Ship Routing (`v1.0-mvp`)

ARGOS is a decision-support and research platform for Antarctic and Arctic maritime navigation. It couples Sentinel-1 Synthetic Aperture Radar (SAR) iceberg detection, PolarUNet v2.1 sea-ice concentration (SIC) forecasting, 2% wind-leeway + geostrophic drift modeling, and an anisotropic ice-class A* ship routing engine inside an interactive 3D/2D polar operations console.

> **Operational Disclaimer**: ARGOS `v1.0-mvp` is a research and decision-support prototype. Outputs must **not** be used as a sole source of maritime navigation. Official ice charts (NIC/DMI/AARI), marine radar, and shipboard watchkeeping remain mandatory under the IMO Polar Code.

---

## System Architecture

```text
+---------------------------------------------------------------------------------+
|                         EXTERNAL POLAR DATA FEEDS                               |
|  Sentinel-1 SAR (CDSE) | NSIDC SIC | ERA5 Wind | CMEMS Currents | NIC | GEBCO   |
+---------------------------------------+-----------------------------------------+
                                        |
                                        v
+---------------------------------------------------------------------------------+
|                   ARGOS EXPRESS API + ROUTING/ML ENGINE (Port 3000)             |
|  - CORS Allowlist + Sliding-Window Rate Limiter + Gzip Compression              |
|  - LRU + TTL Response Cache (X-Cache: HIT|MISS, Redis-compatible keys)          |
|  - /api/v1/satellite/scenes   | /api/v1/detect/run & /detect/upload (<=10 MB)   |
|  - /api/v1/detect/jobs + SSE  | /api/v1/demo/scenes (3 Antarctic + 1 Arctic)    |
|  - /api/v1/hazards/live       | /api/v1/route/plan (Direct vs ARGOS + 422)      |
|  - /api/v1/route/export       | /api/v1/status (?simulateStale=1) & OpenAPI 3.1 |
+---------------------------------------+-----------------------------------------+
                                        |
                                        v
+---------------------------------------------------------------------------------+
|                      REACT + OPENLAYERS / 3D POLAR CONSOLE                      |
|  - 3D Interactive Polar Globe & 2D OpenLayers EPSG:3031/3413 Navigational Chart |
|  - SAR Footprint Overlay, Iceberg Detections, 2% Drift Cones & 3-Mode Routes    |
|  - Backscatter Signature Inspector + Plain-Language Confidence Ratings          |
|  - Sandbox & MVP Drawer: Custom SAR Upload, Direct vs ARGOS, Calibration, Ops   |
+---------------------------------------------------------------------------------+
```

---

## Quickstart

### Local Development
```bash
npm install
cp .env.example .env
npm run dev
```
The server serves both the React/Vite UI and the `/api/v1/*` API on `http://localhost:3000`.

### Production Build & Container
```bash
npm run build
docker build -t argos:v1.0-mvp .
docker run -p 3000:3000 --env-file .env argos:v1.0-mvp
```

### Verification & Unit Tests
```bash
npm run lint
npm run build
npx --yes tsx --test src/lib/*.test.ts
```

---

## Environment Variables

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `APP_URL` | No | `http://localhost:3000` | Public base URL for self-referential links |
| `VITE_API_BASE_URL` | No | `""` (same-origin) | Optional remote API base URL for decoupled frontend deploys |
| `ALLOWED_ORIGINS` | No | `http://localhost:3000,https://argos-six-pied.vercel.app` | Comma-separated CORS allowlist |
| `RATE_LIMIT_MAX_RPM` | No | `240` | Per-IP sliding-window requests per minute |
| `CDSE_CLIENT_ID` / `CDSE_CLIENT_SECRET` | Optional | `""` | Copernicus Data Space Ecosystem Sentinel-1 OData/Process API |
| `EARTHDATA_TOKEN` | Optional | `""` | NASA Earthdata NSIDC G02202 CDR sea-ice feed |
| `CMEMS_USERNAME` / `CMEMS_PASSWORD` | Optional | `""` | Copernicus Marine Service ocean currents (`uo`/`vo`) |
| `CDSAPI_KEY` | Optional | `""` | ECMWF ERA5 10 m wind reanalysis |
| `DATABASE_URL` / `REDIS_URL` | Optional | Local defaults | PostGIS & Redis backing store URIs for production scale-out |

---

## API Reference (OpenAPI 3.1.0)

Live machine-readable specification: `GET /api/v1/openapi.json`

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Service liveness and release tag (`v1.0-mvp`) |
| `GET` | `/api/v1/status` | Live feed freshness across 6 polar feeds, cache stats, rate-limit status (`?simulateStale=1` triggers `1.35×` uncertainty widening) |
| `GET` | `/api/v1/provenance` | Dataset attributions, update cadences, and fallback rules |
| `GET` | `/api/v1/demo/scenes` | 4 precomputed cached demo SAR scenes (3 Antarctic, 1 Arctic) |
| `GET` | `/api/v1/satellite/scenes` | Sentinel-1 IW GRD scene catalog (CDSE live or deterministic archive) |
| `POST` | `/api/v1/detect/run` | Run SAR iceberg detection pipeline on a scene |
| `POST` | `/api/v1/detect/upload` | Analyze custom `.png` / `.tif` SAR patch (<= 10 MB, magic-byte verified) |
| `POST` | `/api/v1/detect/jobs` | Create async detection job (`jobId`) |
| `GET` | `/api/v1/detect/jobs/:jobId/stream` | Server-Sent Events (`text/event-stream`) progress stream (`0% → 100%`) |
| `GET` | `/api/v1/hazards/live` | Combined iceberg detections, NIC polygons, and drift cones (LRU cached) |
| `POST` | `/api/v1/route/plan` | Multi-mode A* route planner with `directVsArgos` counterfactual, 0–100 risk score, Lindqvist Fuel Proxy v0, and `422 DESTINATION_BLOCKED` guard |
| `POST` | `/api/v1/route/export` | Export planned route as GeoJSON, GPX, or CSV |
| `GET` | `/api/v1/mvp/release` | Calibration reliability curve, temporal ablation (ConvLSTM vs 3D-Conv vs v2.1), Model Cards v1, cost weights, k6 `p50`/`p95` benchmarks, and backup status |

---

## Model & Baseline Comparison (Weeks 1–5)

| Model / Stage | Domain | Metric | Result | Notes |
| :--- | :--- | :--- | :--- | :--- |
| CA-CFAR Classical Baseline | SAR Iceberg Detection | F1 / Precision / Recall | `0.67 / 0.62 / 0.73` | Elevated false alarms in rough brash & high sea state |
| **ARGOS-BergNet v1.0** | SAR Iceberg Detection | F1 / Precision / Recall | `0.86 / 0.88 / 0.84` | Dual-pol HH/HV backscatter + sea-state adaptive thresholding |
| Persistence Baseline (24h) | Sea-Ice Concentration | RMSE / MAE / ECE | `8.42% / 5.91% / 0.068` | Stationary lead-time persistence |
| **PolarUNet v2.1** | Sea-Ice Concentration | RMSE / MAE / ECE | `4.18% / 2.84% / 0.024` | Deployed default; best latency-accuracy frontier |
| PolarUNet + ConvLSTM (Exp) | Temporal Sea-Ice | RMSE / MAE / ECE | `4.09% / 2.79% / 0.021` | +0.09% RMSE gain at 2.1× inference latency — deferred post-MVP |
| PolarUNet + 3D-Conv (Exp) | Temporal Sea-Ice | RMSE / MAE / ECE | `4.14% / 2.82% / 0.023` | Marginal gain; PolarUNet v2.1 retained for `v1.0-mvp` |

---

## Route Modes, Cost Weights & Fuel Proxy

ARGOS evaluates corridors across **7 Antarctic presets** (Cape Town → Bharati, Bharati → Maitri, 56°S Gate → Bharati, 56°S Gate → Maitri, Davis → Mawson, Syowa → Maitri, Drake Passage → Antarctic Peninsula) plus an explicit blocked-shelf test (`422 DESTINATION_BLOCKED`):

| Route Mode | Distance Weight (`α`) | Ice Resistance (`β`) | Iceberg & Drift Risk (`γ`) | Weather / Wind Penalty (`λ`) |
| :--- | :---: | :---: | :---: | :---: |
| **Fastest Transit** | `1.00` | `0.45` | `0.85` | `0.25` |
| **Balanced Safety (Default)** | `0.72` | `1.15` | `1.80` | `0.65` |
| **Safest Ice-Free** | `0.48` | `2.35` | `3.40` | `1.25` |

- **Composite Risk Score (0–100)**: Weighted combination of Sea-Ice Concentration exposure (35%), Iceberg & 2% drift-cone proximity (35%), Forecast/SAR uncertainty (15%), and Bathymetry/ice-shelf clearance margin (15%).
- **Lindqvist Fuel Proxy v0**: Clearly labeled proxy model estimating open-water + crushing/bending/submergence ice resistance power (`kW`) and fuel burn (`tonnes`) by IMO Polar Class (`PC3`, `PC5`, `PC6`, `PC7`, `Open Water`). Not a substitute for vessel-specific sea-trial curves.

---

## Known Limitations & Operational Safeguards
1. **SAR Revisit Cadence**: Sentinel-1 IW passes over East Antarctica occur every 12–36 hours; during stale feed windows (`> 36h`), ARGOS automatically widens drift/risk uncertainty envelopes by `1.35×` and flags degraded freshness in `/api/v1/status` and the Provenance drawer.
2. **Growlers & Bergy Bits**: Sub-resolution ice fragments (< 25 m) may not exceed Sentinel-1 GRD noise floors in high wind states (`> 14 m/s`).
3. **Bathymetry & Fast-Ice Masking**: Coastal fast-ice tongues shift seasonally; destinations inside impassable grounded shelf ice return `422 DESTINATION_BLOCKED` with nearest navigable waypoint guidance.
