# Week 1 (Days 1–6): Foundations and Data Pipeline

**Goal:** a working repo skeleton, verified credentials, one calibrated Sentinel-1 clip on the map, and the baseline scores any model must beat.

**Exit criteria (end of Day 6)**
- Every data account verified by one successful API call.
- One Sentinel-1 clip fetched through the Process API, preprocessed, and shown in the app.
- B0, B1, B2 sea-ice baselines scored on 2021 onward.
- CI green; backend skeleton and PostGIS schema merged.

## Day 1: Setup
- [All] Kickoff. Confirm roles, one canonical demo URL, create the board with the 12 weekly milestones.
- [F] Create `backend/app/{api,services,ml,routing,db}`, Dockerfile, `pyproject.toml`, pre-commit, GitHub Actions (lint + tests).
- [A] Create accounts: NASA Earthdata, Copernicus Data Space (with a Sentinel Hub OAuth client), Copernicus Marine, ECMWF CDS. Store secrets in `.env` and a team secret manager.
- [B] Download one month of G02202 from the NSIDC server. Open it in xarray and plot SIC on EPSG:3412.
- [C] Read the Sentinel-1 EW GRD docs. Pick 3 Antarctic areas of interest (for example Prydz Bay, the Lazarev/Fimbul coast, Cooperation Sea) and 1 Arctic one.
- [D] Write the vessel-profile JSON schema (speed, ice class, draft, max SIC) from the existing presets.
- [E] Audit `src/`: list components to keep, remove dead code, list the new UI modules needed.

## Day 2: First satellite pull
- [A] Fetch the first Sentinel-1 clip (HH, HV) for area 1 through the Process API. Save a GeoTIFF. Write `services/sentinel_hub.py`.
- [C] Open the clip in rasterio. Check georeferencing, nodata and whether incidence angle is available.
- [F] PostGIS schema v0 (`scenes`, `iceberg_detections`, `routes`, `feed_status`), Alembic migrations, docker-compose with Postgres and Redis.
- [B] Resumable script to download G02202 from 1979 to now, with a checksum log.
- [D] Write the cost-grid spec: layers, grid sizes (25 km and 6.25 km), projection, array layout.
- [E] Build a map-layer abstraction in React. Prototype the NASA GIBS EPSG:3031 WMTS layer.

## Day 3: SAR preprocessing
- [C] Implement calibrated sigma0 to dB, a speckle filter (compare Lee and 3×3 median), and the land mask with a 1–2 km buffer. Add unit tests on one scene.
- [A] CMEMS client: subset currents (uo, vo) for one area. Open-Meteo client for wind and waves.
- [B] Compute the daily climatology. Implement baselines B0 (persistence), B1 (seasonal tendency), B2 (damped anomaly persistence).
- [F] FastAPI skeleton: `/api/v1/status`, health check, Pydantic settings.
- [D] Build the land/ocean mask on the 25 km grid from the existing datasets.
- [E] Static layout of the Mission Planner sidebar.

## Day 4: Scoring and storage
- [B] Score B0–B2 on 2021 onward by lead day (MAE, IIEE at 15%). Save the table; it is the bar for every model.
- [C] Tile clips at 512×512 with 64-pixel overlap. Build the 3-channel stack (HH, HV, ratio or incidence angle).
- [A] Define the Zarr layout with provenance attributes. Convert the first G02202 batch.
- [F] `GET /api/v1/satellite/scenes` (CDSE OData search by bbox and dates).
- [D] Edge-cost function v0 with unit tests (speed against SIC, hard limits).
- [E] Vessel class selector and route-mode toggle components.

## Day 5: Integrate
- [F] Redis cache keyed by area and date for clips. Add a clip endpoint.
- [A] ERA5 download for the Southern Ocean box (one-month test). Test reading GFS GRIB2.
- [C] Visualise a preprocessed clip. Confirm bright targets are visible. Manually list 20 candidate bergs.
- [B] Set up PyTorch Lightning. Write the dataset class: 7-day input, 7-day target.
- [D] Run a route through a toy grid with land blocks.
- [E] Connect the sidebar to `/satellite/scenes` and draw scene footprints on the map.

## Day 6: Review
- [All] Demo: scene search, clip, dB image on the map. Retro. Update the board.
- [F] Tag `v0.1`. Fix any CI failures.
- [A] Write `DATA_SOURCES.md` with each feed, version, latency and licence.
- [B] Share the baseline table with the team.

**If behind:** skip ERA5 and GFS this week (move to Day 13) and keep only the clip, G02202 and baselines.
