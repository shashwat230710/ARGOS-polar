# Week 11 (Days 61–66): Validation and Hardening

**Goal:** evidence that ARGOS works, honest limits, and a system that survives load and failure.

**Exit criteria (end of Day 66)**
- Hindcast study over about 100 past departures with results against two baselines.
- Final model cards with test-set numbers.
- Load tests, security review and scientific review completed.
- Regression tests in CI that fail if forecast skill or routing safety drops.

## Day 61: Hindcast setup
- [D] Build the hindcast batch: about 100 past departures from the Cape Town gate to Bharati, Maitri, Davis, Mawson and Syowa.
- [A] Check data availability for each date. Drop dates with gaps and record why.
- [B] Produce archived forecasts for those dates.
- [F] Parallelise the batch across workers.
- [C] Provide berg detections or tracks for the corridor and dates where available.
- [E] Mock the results layout for the dashboard.

## Day 62: Run the study
- [D] Run the batch. Metrics: voyage time, heavy-ice hours, fuel proxy, risk exposure. Baselines: static-climatology route and straight line.
- [B] Final evaluation on the test years (2021 onward): MAE, IIEE, CRPS by lead day, season and region.
- [C] Final detector report by size class and ice regime, with false alarms per 1,000 km².
- [F] Store all results with code and data versions.
- [A] Freeze data versions used.
- [E] Plot results in the dashboard.

## Day 63: Analysis
- [All] Review the hindcast results together. Write down where ARGOS wins, ties and loses.
- [D] Sensitivity runs: weights, berg buffers, SIC limits.
- [B] Check forecast-gate behaviour in the failure cases.
- [C] Link detection misses to routing failures, if any.
- [E] Add charts and plain-language takeaways.
- [A] Document known data limitations.

## Day 64: Load, security, scientific review
- [F] Load tests (k6 or Locust), dependency audit, secrets scan, rate-limit checks.
- [B] Final model cards with limits and intended use.
- [C] Final detector model card.
- [D] Scientific review session with an NCPOR or polar-science reviewer: POLARIS mapping, buffers, SIC limits.
- [A] Backup and restore drill.
- [E] Accessibility re-check.

## Day 65: Fixes and CI gates
- [F] Add regression gates: forecast skill against B2 above a threshold, routes never clip land or buffers, API contract tests.
- [D] Fix issues from the scientific review.
- [B] Fix issues from the failure analysis.
- [C] Fix top false-alarm sources.
- [E] Fix the defect list from Day 60.
- [A] Write runbooks for feed outages.

## Day 66: Review
- [All] Demo the full system. Confirm every claim in the README has a number or a source.
- [All] Retro and plan Week 12.

**If behind:** cut the hindcast to 40 departures and clearly state the sample size.
