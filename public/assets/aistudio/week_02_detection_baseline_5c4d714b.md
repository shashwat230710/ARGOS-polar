# Week 2 (Days 7–12): Iceberg Detection Baseline and PolarUNet Port

**Goal:** a measured CFAR and segmentation baseline for bergs, polygons with drift cones on the map, and PolarUNet running in PyTorch.

**Exit criteria (end of Day 12)**
- Precision, recall, F1 and false alarms per 1,000 km² reported, split by size class.
- Detections become polygons with a 2% drift cone and appear on the map.
- PolarUNet v2.0 (PyTorch port) trained and scored against B0–B2.
- A* and Dijkstra agree on test grids.

## Day 7: Datasets
- [C] Build the scene index: 30 Antarctic and 20 Arctic clips around known bergs.
- [A] Get the CMEMS Arctic iceberg shapefiles (check coverage first) and the USNIC/BYU position tables.
- [B] Port PolarUNet to PyTorch with identical shapes (10-channel input). Unit-test a forward pass.
- [F] Pydantic request and response schemas for `/detect/run`.
- [D] Time-independent A* on the grid, with a Dijkstra cross-check.
- [E] Iceberg layer component (GeoJSON, red / amber / cyan by size).

## Day 8: CFAR
- [C] Cell-averaging CFAR on HV and HH. Tune window and guard cells. Output candidate polygons.
- [B] Training loop with masked L1. Smoke-test on a small year range.
- [A] Download the Kaggle C-CORE iceberg-vs-ship set for the classifier warm-up.
- [D] Check the heuristic is admissible. Add tests on toy maps.
- [F] Store detections in PostGIS.
- [E] Inspector drawer shell.

## Day 9: Labeling
- [C] Set up Label Studio or CVAT. Label the first 30 scenes starting from CFAR candidates. Classes: iceberg, ship, ambiguous.
- [A] Build an ice-regime mask (open water, marginal ice zone, pack) per scene from AMSR2 or G02202.
- [B] Full v2.0 training run on a GPU (Colab, Kaggle or Modal) over 1979–2017.
- [D] Theta* with line-of-sight checks.
- [F] Unit tests for detection input and output.
- [E] Route layer on the map.

## Day 10: Segmentation baseline
- [C] U-Net with a ResNet-34 encoder (segmentation_models_pytorch). Train on weak labels (CFAR + USNIC) with Dice + focal loss.
- [B] Evaluate v2.0 on 2018–2020 against B0–B2 by lead day.
- [D] Smoothing pipeline: line-of-sight pruning, Douglas-Peucker, Catmull-Rom, with an obstacle re-check.
- [A] Convert all ingested data to Zarr with provenance.
- [F] Job queue (RQ or Celery) for detection.
- [E] Time-slider skeleton.

## Day 11: Evaluation and polygons
- [C] Score the detectors: precision, recall, F1 (IoU ≥ 0.5), false alarms per 1,000 km², by size class. Error analysis on ice edges and wind streaks.
- [C] Vectorise masks with `rasterio.features.shapes()` and shapely. Fit ellipses for length and width.
- [B] Write the v2.0 results note (what to beat in v2.1).
- [D] Implement the 2% windage drift vector and danger cone.
- [A] Nightly ingest script skeleton.
- [E] Draw drift cones.

## Day 12: Review
- [All] Demo: clip, detect, polygons and cones on the map (cached data is fine).
- [C] Present detector numbers honestly, including weak size classes.
- [B] Present v2.0 against B0–B2.
- [All] Retro and plan Week 3.

**If behind:** keep CFAR only for this week and move the U-Net to Day 13–15. Drop the Arctic data until Week 3.
