# Week 10 (Days 55–60): Iceberg Monitor, Model Studio and Dashboards

**Goal:** the analytical pages that make the science visible, then a feature freeze.

**Exit criteria (end of Day 60)**
- Iceberg Monitor, Model Studio, Hindcast dashboard and Data and Provenance pages complete.
- Failure injection tests pass.
- 3D view updated with bergs, tracks and routes at acceptable frame rates.
- Feature freeze declared for Track B (fixes only).

## Day 55: Iceberg Monitor
- [E] Finish the page: map, table, filters by size and confidence, scene timeline, track history, drift cones.
- [C] Tune the API payloads for speed and size.
- [F] Vector tiles for bergs and risk.
- [D] Link a berg to routes it affects.
- [A] Backfill detections for the demo corridor.
- [B] Review the page with the model-uncertainty overlays.

## Day 56: Model Studio
- [E] Model versions, skill against every baseline per lead day, reliability diagrams, feature maps. Training stays offline; the page is read-only.
- [B] Metrics endpoint with all numbers and dates.
- [C] Detector metrics by size class and ice regime.
- [F] Cache model metrics.
- [D] Add routing metrics (planning time, success rate).
- [A] Add data-version stamps.

## Day 57: Hindcast dashboard
- [E] Route comparison dashboard: ARGOS route against static and straight-line baselines.
- [D] Hindcast results table API.
- [B] Provide forecast hindcasts by date.
- [C] Provide berg-exposure counts.
- [F] Pagination and export (CSV).
- [A] Check dates and data gaps shown honestly.

## Day 58: Data and provenance
- [E] Data and Provenance page with feed status badges, last update, latency, licences and citations.
- [A] Staleness tests and fallbacks for every feed.
- [F] Failure injection: take each feed down and confirm graceful behaviour.
- [D] Confirm routing handles a stale-field state.
- [C] Confirm detection handles missing scenes.
- [B] Confirm the gate handles missing inputs.

## Day 59: 3D and performance
- [E] Update the 3D view with bergs, tracks and the route. Add level of detail.
- [F] Lighthouse and bundle-size audit. Fix the biggest regressions.
- [D] Check route geometry in 3D matches 2D.
- [A] Reduce payload sizes (float16, tiling).
- [C] Reduce berg-layer feature counts at low zoom.
- [B] Confirm feature maps render without blocking.

## Day 60: Review and freeze
- [All] Full walkthrough of every page. Log defects.
- [All] Declare the feature freeze for Track B. Only fixes from now on.
- [All] Retro and plan Week 11.

**If behind:** merge Model Studio and Hindcast into one page, and skip vector tiles.
