# Week 6 (Days 31–36): Wind-aware Forecast, POLARIS Risk and Berg Tracking

**Goal:** better ice forecasts, defensible ice risk, and tracks that link detections over time.

**Exit criteria (end of Day 36)**
- v2.2 (wind and temporal) scored against B2, with the GFS-versus-ERA5 mismatch measured.
- POLARIS risk function with a reviewed lookup table.
- Tracker working on real multi-scene sequences.
- Four risk layers visible in the app.

## Day 31: Inputs and tables
- [B] Train v2.2 with ERA5 wind and the temporal module. Plan the ablations.
- [C] Extract object features: area, elongation, HH/HV backscatter, texture, distance to the ice edge.
- [D] Draft the POLARIS lookup tables for PC6, PC5, PC3 and FSICR 1A. Send them to an NCPOR reviewer.
- [A] Ingest sea-ice motion (OSI SAF or NSIDC Polar Pathfinder).
- [F] `iceberg_tracks` table and indexes.
- [E] Iceberg Monitor page skeleton.

## Day 32: Ablations and RIO
- [B] Run the ablations. Measure the GFS-forecast versus ERA5-training degradation.
- [C] Train the object classifier (LightGBM or XGBoost).
- [D] Implement the Risk Index Outcome function with unit tests. Map SIC plus a thickness proxy to ice type, and label it a proxy.
- [A] Check availability of thickness products (CryoSat-2, SMOS, ICESat-2) over the study area.
- [F] Track API endpoints.
- [E] Detections table with filters (size, confidence, date).

## Day 33: Tracker
- [B] Train 5 ensemble members with different seeds.
- [C] Tracker: gate by distance, Hungarian assignment, Kalman smoothing. Test on synthetic tracks.
- [D] Ice risk layer from RIO.
- [A] Ingest named USNIC/BYU icebergs and write the matcher.
- [F] Scene timeline API.
- [E] Scene timeline UI.

## Day 34: Calibration and real tracks
- [B] Conformal calibration per lead day. Reliability diagrams.
- [C] Run the tracker on real multi-scene sequences in one corridor. Flag merges and splits.
- [D] Static iceberg risk layer.
- [A] Ingest wave data (CMEMS or GFS-wave).
- [F] Pagination and bbox filters for detections.
- [E] Track history drawn on the map.

## Day 35: Gate and weather
- [B] Gate v2: use the forecast only where trailing 30-day skill against B2 is positive.
- [C] Backend for the Report false detection button and the labeling queue.
- [D] Weather and ocean risk layers, including under-keel clearance from IBCSO.
- [A] Prepare the bathymetry draft-check grid.
- [F] Auth stub on report endpoints.
- [E] Report button UI.

## Day 36: Review
- [All] Demo: four risk layers, tracks across scenes, forecast gate.
- [B] Present v2.2 and the ensemble against B2.
- [D] Record NCPOR feedback on POLARIS tables.
- [All] Retro and plan Week 7.

**If behind:** drop wave data and thickness products. Use the labelled seasonal proxy and say so.
