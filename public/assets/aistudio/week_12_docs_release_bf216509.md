# Week 12 (Days 67–72): Docs, Report and Release

**Goal:** a documented, rehearsed, tagged release.

**Exit criteria (end of Day 72)**
- Release `v2.0` tagged and deployed (Day 71).
- API reference, methodology, limitations and citations published.
- Final report, demo script, presentation and demo video complete.
- Roadmap for the next phase written.

## Day 67: Documentation
- [F] API reference from OpenAPI plus examples.
- [E] Docs and About pages in the app: methodology, limitations, citations, disclaimer.
- [B] Methodology notes for the sea-ice model.
- [C] Methodology notes for detection, tracking and drift.
- [D] Methodology notes for risk and routing.
- [A] Final `DATA_SOURCES.md` with versions, licences and DOIs.

## Day 68: Report
- [All] Write the final report: problem, data, methods, results against baselines, limitations, future work.
- [D] Figures: route comparison, hindcast distributions.
- [B] Figures: skill by lead day, reliability.
- [C] Figures: detections, size-stratified metrics, tracks.
- [E] Screenshots.
- [A] Data lineage diagram.

## Day 69: Demo
- [All] Write the demo script (about 5 minutes) with a fallback path for each live step.
- [E] Record the demo video.
- [F] Production hardening: warm instances, health checks, rollback plan.
- [D] Prepare three showcase routes with known good outputs.
- [C] Prepare two showcase scenes.
- [B] Prepare the forecast showcase.

## Day 70: Buffer and dry run
- [All] Fix remaining defects.
- [All] Dry run with someone outside the team. Note every confusing moment and fix the top five.
- [F] Rehearse an API failure and a switch to cached scenes.
- [E] Final visual polish.
- [A] Verify all feeds fresh.
- [B] Check that no stale model is deployed.

## Day 71: Release v2.0
- [F] Tag `v2.0`. Deploy. Smoke tests. Archive code, data versions and model weights.
- [A] Publish data lineage and versions.
- [B] Publish model cards.
- [C] Publish detector card and labeling guidelines.
- [D] Publish route evaluation notes.
- [E] Publish the demo video.

## Day 72: Retro and roadmap
- [All] Final retro: what worked, what slipped, what to change.
- [All] Write the roadmap: operator feedback, real vessel performance data, thickness products, higher-resolution SAR coverage, wider regions, certification path.

**If behind:** release `v2.0` with fewer docs pages and finish them in the following week. Never skip the limitations page or the disclaimer.
