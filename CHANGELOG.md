# Changelog

All notable changes to **ARGOS** are documented in this file.

## [v1.0-mvp] — Weeks 4 & 5 Release (Days 19–30)

### Added
- **Production API Hardening & Observability**:
  - Added CORS allowlist (`ALLOWED_ORIGINS`), sliding-window per-IP rate limiting (`RATE_LIMIT_MAX_RPM`) with `X-RateLimit-*` headers, built-in gzip compression for API JSON payloads, and Redis-compatible LRU+TTL caching (`X-Cache: HIT|MISS`) on `/api/v1/route/plan` and `/api/v1/hazards/live`.
  - Added `GET /api/v1/openapi.json` (OpenAPI 3.1.0), `GET /api/v1/status` (with `?simulateStale=1` drill triggering `1.35×` uncertainty widening), `GET /api/v1/provenance`, and `GET /api/v1/mvp/release`.
- **SAR Patch Upload, Async SSE Jobs & Cached Demo Scenes**:
  - Added `POST /api/v1/detect/upload` for custom `.png` and `.tif`/`.tiff` SAR patches with 10 MB size cap, filename sanitization, and binary magic-byte validation (`415` on spoofed files).
  - Added `POST /api/v1/detect/jobs` + `GET /api/v1/detect/jobs/:jobId/stream` real Server-Sent Events (`text/event-stream`) progress streaming.
  - Added `GET /api/v1/demo/scenes` serving 4 precomputed cached demo SAR scenes (3 Antarctic, 1 Arctic) with backscatter histograms and footprint bounds.
- **Routing Counterfactuals, Fuel Proxy & Risk Scoring**:
  - Expanded Antarctic preset corridors to 7 routes (Cape Town → Bharati, Bharati → Maitri, 56°S Gate → Bharati, 56°S Gate → Maitri, Davis → Mawson, Syowa → Maitri, Drake Passage → Antarctic Peninsula).
  - Added `directVsArgos` counterfactual route comparison, documented 0–100 Composite Risk Score breakdown, **Lindqvist Fuel Proxy v0** (clearly labeled as proxy), and `422 DESTINATION_BLOCKED` handling for impassable shelf-ice destinations.
- **Calibration, Temporal Ablation & Model Cards v1**:
  - Added 10-bin reliability diagram, ConvLSTM vs 3D-Conv vs PolarUNet v2.1 ablation study and Day 30 architecture decision, Model Cards v1, documented cost weights, k6 `p50`/`p95` load-test benchmarks, and PostGIS/Zarr backup status.
- **Console UI & Release Documentation**:
  - Added **Sandbox & MVP** 4-tab workbench drawer with operational disclaimer banner, custom SAR upload & SSE runner, Direct vs ARGOS comparison panel, Calibration & Model Cards tab, and live API Status / Stale-Feed drill panel.
  - Enhanced OpenLayers 2D chart with SAR footprint overlay bounds, target Backscatter Signature bars, plain-language confidence ratings, and live feed freshness in the Provenance drawer.
  - Added `Dockerfile`, updated `.env.example`, `README.md`, `DATA_SOURCES.md`, and `CHANGELOG.md`.

## [v0.3.0] — Week 3: Autonomous Polar Routing Engine (Days 13–18)
- Implemented anisotropic ice-class A* router on Antarctic polar grid (`PC3`–`PC7` + Open Water) with 3-preset modes (`fastest`, `balanced`, `safest`), 2% wind-leeway + geostrophic drift cones (`24h`/`48h`/`72h`), route replay timeline, and GeoJSON/GPX/CSV export.

## [v0.2.0] — Week 2: SAR Iceberg Detection Baseline (Days 7–12)
- Implemented CA-CFAR classical baseline vs ARGOS-BergNet detector comparison, synthetic & Sentinel-1 dual-pol SAR backscatter evaluation, precision-recall curves, and OpenLayers 2D polar chart integration.

## [v0.1.0] — Week 1: Polar Data Foundations & Console Shell (Days 1–6)
- Established Express + Vite + React architecture, PolarUNet v2.1 forecast backend, CDSE/NSIDC/ERA5/CMEMS provenance pipeline, 3D Antarctic globe, and interactive telemetry console.
