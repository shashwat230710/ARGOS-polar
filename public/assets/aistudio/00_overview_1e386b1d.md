# ARGOS Day-wise Plan: Overview

72 working days (12 weeks × 6 days). Day 1 is your start date; shift everything if you take rest days differently.
This plan implements the merged completion plan. **Track A** (Weeks 1–5) is the MVP. **Track B** (Weeks 2–12) adds the science upgrades. Both run in parallel across six people.

## Roles (rename to your team)

| Tag | Role | Owns |
|---|---|---|
| A | Data engineering | Feeds, APIs, Zarr store, nightly pipelines, provenance |
| B | Sea-ice ML | PolarUNet v2, baselines, ensembles, calibration, model cards |
| C | SAR and iceberg ML | Preprocessing, CFAR, segmentation, tracking, drift, labeling |
| D | Routing and risk | Cost surface, Theta*, smoothing, POLARIS, ensemble routing, hindcast |
| E | Frontend | React app, OpenLayers 2D, Three.js 3D, planner, inspector, sandbox |
| F | Backend, DevOps, QA | FastAPI, PostGIS, Redis, Docker, CI/CD, auth, tests, monitoring |

## Calendar

| Week | Days | Focus | Milestone at end of week |
|---|---|---|---|
| 1 | 1–6 | Foundations and data | First Sentinel-1 clip processed and shown on the map |
| 2 | 7–12 | Iceberg detection baseline, PolarUNet port | CFAR + segmentation baseline with numbers; v2.0 model scored |
| 3 | 13–18 | Routing engine, model v2.1 | Routes planned over detected bergs; tests pass |
| 4 | 19–24 | API and deployment | Five core endpoints live on staging |
| 5 | 25–30 | Frontend integration, MVP release | **MVP v1.0 released (Day 30)** |
| 6 | 31–36 | Wind-aware forecast, POLARIS, tracker | Risk layers v2, tracker on real scenes |
| 7 | 37–42 | Ensembles, drift v2, hindcasts | Drift and forecast hindcast numbers |
| 8 | 43–48 | Routing v2 | Ensemble routing, rolling replans, D* Lite |
| 9 | 49–54 | Product layer | Accounts, saved voyages, alerts, PDF brief |
| 10 | 55–60 | Monitor, Model Studio, dashboards | Feature freeze for Track B |
| 11 | 61–66 | Validation and hardening | Hindcast study, load tests, scientific review |
| 12 | 67–72 | Docs, report, release | **Release v2.0 (Day 71)** |

## Daily routine

- 09:30 stand-up (15 min): yesterday, today, blockers. Write it in the board comment.
- Work in small PRs. Open a PR by midday and merge by end of day when tests pass.
- 18:00 push everything; update the board.
- Day 6 of each week is a review: demo what works, record numbers, run a 20-minute retro, and plan next week.

## Conventions

- Branches: `feat/<area>-<short-name>`. Commits are imperative. No secrets in the repo; `.env` stays gitignored.
- Every ingested file passes a contract test (CRS, units, NaN mask, shape).
- Every model result goes in a table with its baseline, split and date. No number is quoted without its baseline.
- Done means: code merged, tests passing, documented in the README or a docstring, and demoed on Day 6.

## Critical path

1. Credentials and first clip (Days 1–2) gate everything in SAR.
2. Labeled SAR scenes (Days 9–14) gate the detector quality.
3. Detection output (Day 12) and cost surface (Day 13) gate routing.
4. Deployed API (Day 19–24) gates frontend integration.
5. G02202 download (Day 2) gates all sea-ice training.

## If you fall behind

- Cut in this order: Hindi toggle, 3D polish, alerts via Telegram, D* Lite, YOLO-style fast mode, Arctic extras.
- Never cut: baselines B0–B2, tests that routes avoid land and berg buffers, the status page, the disclaimer banner.
- Fallback for ML: if the U-Net underperforms, ship CFAR on giant bergs plus USNIC/BYU tracks, and label ML detection as roadmap.

## Files

| File | Days |
|---|---|
| week_01_foundations_data.md | 1–6 |
| week_02_detection_baseline.md | 7–12 |
| week_03_routing_engine.md | 13–18 |
| week_04_api_deployment.md | 19–24 |
| week_05_mvp_release.md | 25–30 |
| week_06_risk_tracking.md | 31–36 |
| week_07_ensembles_drift.md | 37–42 |
| week_08_routing_v2.md | 43–48 |
| week_09_product_layer.md | 49–54 |
| week_10_monitor_dashboards.md | 55–60 |
| week_11_validation_hardening.md | 61–66 |
| week_12_docs_release.md | 67–72 |
