# Week 5 (Days 25–30): Frontend Integration and MVP Release

**Goal:** a polished, reliable MVP that a stranger can use in two minutes.

**Exit criteria (end of Day 30)**
- Tag `v1.0-mvp` deployed to production (frontend on Vercel, API on the chosen host).
- Mission Planner, Inspector drawer, route comparison, GPX export and sandbox all working.
- README with architecture diagram, setup steps and API docs.
- Demo video recorded.

## Day 25: Layers
- [E] Wire all layers in OpenLayers: GIBS EPSG:3031 imagery, SAR overlay, bergs, drift cones, routes.
- [A] Produce PNG overlays with bounds from cached clips for the SAR layer.
- [D] Route comparison: direct route against the ARGOS route, with metrics.
- [C] Inspector data: backscatter signature chart and confidence.
- [F] Performance: gzip, cache headers, lazy loading.
- [B] Document the sea-ice model status for the Model drawer.

## Day 26: Animation and presets
- [E] Animate the vessel along the route in 2D and 3D.
- [E] Preset corridors: Cape Town to Bharati, Maitri, Davis, Mawson, Syowa, Antarctic Peninsula.
- [D] Connect counterfactual metrics to the route comparison.
- [F] Production environment variables and domain setup.
- [C] Plain-language confidence copy for detections.
- [A] Check feed freshness shown in the UI.

## Day 27: Sandbox and edge cases
- [E] Finish sandbox mode: cached scenes plus custom patch upload.
- [F] End-to-end tests with Playwright for the main flow.
- [D] Clear messages for blocked destinations and no-route cases.
- [C] Add the disclaimer banner text and limits of detection.
- [A] Wire the Data and Provenance drawer to `/status`.
- [B] Prepare the baseline-comparison figure for the README.

## Day 28: Bug bash
- [All] One-hour bug bash with each person testing someone else's area.
- [E] Accessibility: contrast, keyboard use, focus order. Mobile layout check.
- [F] Fix the top bugs and retest on staging.
- [D] Verify route tests still pass on the production grid.
- [C] Re-run detection metrics on the frozen validation set.
- [A] Verify backups.

## Day 29: Docs
- [All] Write the README: what ARGOS does, architecture diagram, setup, env vars, API reference, limitations.
- [E] Take screenshots and record the demo video.
- [F] Release notes and changelog.
- [B] Add the model card for PolarUNet.
- [D] Document route modes and cost weights.
- [A] Final `DATA_SOURCES.md`.

## Day 30: MVP release
- [F] Tag `v1.0-mvp`. Deploy to production. Run smoke tests.
- [All] Rehearse the demo twice, including a failure case (API slow, switch to cached scenes).
- [All] Retro. Decide which Track B items to cut using the rules in the overview.

**If behind:** release with cached scenes and CFAR-only detection. State the gaps in the README.
