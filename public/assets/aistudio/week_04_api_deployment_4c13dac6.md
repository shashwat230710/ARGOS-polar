# Week 4 (Days 19–24): API and Deployment

**Goal:** the five core endpoints running on a public staging URL, with caching, validation and demo-safe fallbacks.

**Exit criteria (end of Day 24)**
- `satellite/scenes`, `detect/run`, `hazards/live`, `route/plan`, `route/export` live on staging.
- Redis caching, Pydantic validation and rate limiting in place.
- Frontend can talk to staging through an environment variable.
- Cached demo scenes and custom patch upload working.

## Day 19: Staging deploy
- [F] Finalise the Dockerfile. Deploy to Render, Railway or Hugging Face Spaces. Set secrets. Configure CORS for the Vercel domain.
- [A] Nightly pipeline on cron or Prefect: ingest, process, store.
- [C] `detect/run` accepts an uploaded .tif or .png as well as a clip request.
- [D] Wire `route/plan` to the real cost grid and the latest detections.
- [E] Point the frontend at staging through an env var.
- [B] Calibration and reliability-diagram code.

## Day 20: Validation and jobs
- [F] Request validation, an error model, rate limiting, OpenAPI docs.
- [C] Async detection jobs with server-sent progress.
- [E] Progress UI for long jobs.
- [D] Fuel proxy v0 (open-water resistance plus a Lindqvist-type ice term), labelled as a proxy.
- [A] Expose provenance through the API for the Data drawer.
- [B] Try the temporal module (ConvLSTM or 3D-conv bottleneck).

## Day 21: Demo safety
- [F] Redis cache for repeated areas and repeated route requests.
- [E] Upload Custom SAR Patch UI.
- [C] Pick 4 cached demo scenes (3 Antarctic, 1 Arctic) and precompute results. Add `GET /api/v1/demo/scenes`.
- [D] Return 3 route alternatives with summary metrics.
- [A] Staleness fallbacks: last good field plus wider uncertainty.
- [B] Train ensemble members.

## Day 22: Load and thresholds
- [F] Load-test `/route` and `/detect` with k6. Record p50 and p95.
- [D] Define the 0–100 risk score and document it.
- [E] Sandbox switcher between live and cached scenes.
- [C] Tune detection thresholds per ice regime to cut false alarms.
- [A] Backup and restore for the database and the Zarr store.
- [B] Evaluate the temporal module.

## Day 23: Security and docs
- [F] Secrets review, file-size and type limits on uploads, dependency scan.
- [E] Loading, empty and error states in every panel.
- [C] Model card v1 for the detector.
- [D] Document every cost parameter and default.
- [A] `GET /api/v1/status` shows feed freshness.
- [B] Write up the temporal-module result.

## Day 24: Review
- [All] End-to-end run on staging: scan area, detect, plan, export.
- [F] Triage the bug list for Week 5.
- [All] Retro and plan Week 5.

**If behind:** skip async jobs (keep synchronous with a small timeout) and ship cached scenes as the primary demo.
