# Week 3 (Days 13–18): Routing Engine and Model v2.1

**Goal:** a tested routing engine that plans over real detections, plus a stronger sea-ice model.

**Exit criteria (end of Day 18)**
- Cost surface with land, berg buffers, SIC limits, Gaussian berg proximity and weather.
- Time-dependent edge cost, three presets, three alternatives.
- Tests prove routes never clip land or buffers and a smoothed route is never longer than the raw one.
- Detector exported to ONNX with measured CPU latency.
- v2.1 scored against B2.

## Day 13: Cost surface
- [D] Build the cost surface: C(n) = w_d·D + w_ice·R_ice + w_berg·R_berg + w_wx·R_weather. Hard obstacles for land and berg buffers (default 2–5 NM, configurable).
- [C] Label 70 more scenes. Track disagreement between labelers.
- [B] Implement v2.1: 4-level residual U-Net with attention gates and GroupNorm.
- [A] Ingest GFS wind forecasts and align them with ERA5 variables.
- [F] `POST /api/v1/route/plan` schema and stub.
- [E] Connect route-mode toggles to the API.

## Day 14: Time dependence
- [D] Evaluate edges at arrival time using the forecast stack. Use geodesic distance over max speed as the heuristic.
- [C] Retrain the U-Net on the human-corrected labels.
- [B] Add wind and SST channels to the model.
- [A] Ingest SST and CMEMS currents.
- [F] PostGIS spatial queries for `hazards/live`.
- [E] Hazards layer driven by the map viewport.

## Day 15: Presets and export
- [D] Map Fastest, Balanced and Safest to the α, β, γ, λ weights. Return three alternatives.
- [C] Export the detector to ONNX. Measure CPU latency per tile and per scene. Measure how much the CFAR gate saves.
- [B] Train v2.1 on the long record.
- [F] `GET /api/v1/hazards/live`.
- [E] Route Summary card: distance in NM, detour %, time, bergs avoided, safety index.

## Day 16: Tests
- [D] Tests: never clip land or buffers; smoothed ≤ raw; Theta* against Dijkstra on small grids; property-based tests.
- [C] Compare the 2% drift baseline against Open-Meteo and ERA5 winds on known bergs.
- [B] Skeleton for MC-dropout ensembles.
- [A] Data contract tests for every feed.
- [F] `POST /api/v1/route/export` (GPX, GeoJSON, RTZ).
- [E] Export buttons.

## Day 17: Performance
- [D] Profile the planner. Add numba. Target a few seconds on the 6.25 km grid.
- [C] End-to-end tile-gate pipeline: clip, CFAR gate, model, polygons.
- [B] Score v2.1 against B2 by lead day.
- [A] Write `feed_status` updates from each ingest job.
- [F] Integration tests: detect output feeds route input.
- [E] Load existing vessel presets in the selector.

## Day 18: Review
- [All] Demo: planned route across detected bergs, three alternatives, GPX file.
- [B] Present v2.1 numbers. Decide whether wind inputs help.
- [All] Retro and plan Week 4.

**If behind:** use the 25 km grid only, and skip RTZ export and alternatives until Week 4.
