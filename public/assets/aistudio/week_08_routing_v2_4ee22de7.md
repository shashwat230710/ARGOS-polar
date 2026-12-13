# Week 8 (Days 43–48): Routing v2

**Goal:** routing that uses the full-resolution grid, forecast uncertainty and live updates.

**Exit criteria (end of Day 48)**
- 6.25 km planning grid with 16-neighbour Theta* and numba speed.
- Ensemble routing with an expected-cost plus CVaR objective.
- Daily rolling replans and D* Lite for mid-day berg updates.
- ETA windows, no-go polygons, escort mode and an open-ocean leg.

## Day 43: Full-resolution grid
- [D] Plan on the 6.25 km domain with 16 neighbours and time-dependent Theta*. Keep a 25 km preview mode.
- [A] Ingest AMSR2 ASI at 6.25 km and align it to the grid.
- [B] Export the uncertainty (sigma) field per lead day.
- [C] Rasterise berg tracks and drift ensembles into a hazard layer.
- [F] Background job for long routing computations.
- [E] Toggle between preview and full-resolution routes.

## Day 44: Ensemble routing
- [D] Route on 20–30 forecast members. Choose the route that minimises α·mean cost + η·CVaR at the worst 10%.
- [B] Provide the ensemble fields for the routing window.
- [C] Check hazard-layer values on known berg positions.
- [A] Cache member fields in Zarr by date.
- [F] Record the compute time per request.
- [E] Risk-appetite slider (0 to 1) wired to the API.

## Day 45: Rolling replans
- [D] Replan daily and on new berg detections, starting from the ship's current position, with a stability penalty against flip-flopping.
- [F] Scheduler triggers replan jobs for saved voyages.
- [E] Voyage progress UI with an Advance Day control.
- [C] Event when a detection falls inside a route corridor.
- [A] Provide the latest forecast to the replanner.
- [B] Confirm the forecast gate state in route metadata.

## Day 46: D* Lite
- [D] D* Lite for within-day berg updates. Compare its result with a full replan; log differences.
- [C] New detections raise an update event.
- [F] Event bus or webhook plumbing.
- [E] Alert banner on the route when it changes.
- [A] Monitor event latency from scene arrival to route update.
- [B] Review whether uncertainty inflation behaves sensibly after a gate fail.

## Day 47: Constraints
- [D] ETA window, escort mode with a speed floor, user no-go polygons, minimum turn radius, waypoint cap.
- [D] Open-ocean leg from Cape Town to the 56°S gate with a wave-aware cost.
- [A] Wave forecast ingestion for that leg.
- [E] No-go polygon drawing tool.
- [F] Validation tests for the new request fields.
- [C] Support the planner with berg standoff defaults per size class.

## Day 48: Review
- [All] Demo: ensemble route against single-forecast route, rolling replan, D* Lite update.
- [D] Prototype the hindcast harness for Week 11.
- [All] Retro and plan Week 9.

**If behind:** skip D* Lite and use full replans, and keep CVaR on a reduced ensemble.
