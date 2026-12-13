# Week 7 (Days 37–42): Ensembles, Drift v2 and Hindcasts

**Goal:** a physically based drift model with ensemble cones, and measured forecast and drift performance.

**Exit criteria (end of Day 42)**
- Momentum-balance drift model with 100-member ensembles and percentile cones.
- Drift hindcast against constant-velocity and 2% baselines.
- Nightly inference writing forecast fields and uncertainty.
- Model card v2.

## Day 37: Drift model
- [C] Implement the momentum-balance drift model (Coriolis, air drag, water drag, wave force, sea-surface slope) with RK4.
- [D] Combine the four risk layers. Make thresholds configurable per vessel.
- [B] Export the ensemble to ONNX.
- [A] Depth-averaged currents over each berg's draft from CMEMS 3D fields.
- [F] Drift API endpoint.
- [E] Draw cones as percentile ellipses.

## Day 38: Ensemble drift
- [C] Monte Carlo: 100 members with perturbed wind, current and drag coefficients. Compute percentile cones.
- [B] Benchmark ensemble inference on CPU.
- [D] Update the H3 aggregation. Show the top contributing factor per cell.
- [A] Contract tests for the new feeds.
- [F] Cache drift results per berg and date.
- [E] H3 inspector explanation panel.

## Day 39: Assimilation and pipeline
- [C] Reset the drift state when a new detection matches a track. Use the ice-drift product where SIC is above about 85%.
- [B] Nightly inference job writes Zarr.
- [D] Calibration notes with an NCPOR scientist on risk weights.
- [A] Full nightly pipeline with Prefect or cron: ingest, forecast, detect, drift, risk, publish.
- [F] Alert on pipeline failure (email or chat).
- [E] Model status indicators in the UI.

## Day 40: Hindcasts
- [C] Drift hindcast on tracked bergs: 1–7 day position error against constant velocity and the 2% rule.
- [B] Forecast hindcast by season and region.
- [D] Check route sensitivity to drift uncertainty.
- [A] Verify data completeness for the hindcast dates.
- [F] Store metrics in the `forecast_runs` table.
- [E] Metrics endpoint consumed by the Model page.

## Day 41: Small bergs
- [C] Hard-negative mining and multi-scale tiles for small bergs. Report size-stratified recall.
- [B] Write model card v2 for PolarUNet.
- [D] Vessel profile editor backend.
- [A] Optional: ingest Sentinel-2 for confirmation of doubtful detections.
- [F] Tests for vessel CRUD.
- [E] Vessel editor UI.

## Day 42: Review
- [All] Demo: ensemble cones, hindcast tables, nightly pipeline log.
- [C] Report where drift or detection is weak.
- [All] Retro and plan Week 8.

**If behind:** use 30 ensemble members and a single wind source. Keep the 2% rule as the fallback.
