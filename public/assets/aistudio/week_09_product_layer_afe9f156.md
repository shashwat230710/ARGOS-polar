# Week 9 (Days 49–54): Product Layer

**Goal:** accounts, saved voyages, alerts and shareable briefs.

**Exit criteria (end of Day 54)**
- Sign-in with JWT checked by the API.
- Voyages and custom vessels saved per user.
- Alerts by email and at least one other channel.
- PDF voyage brief with map, route summary, risks and disclaimer.

## Day 49: Authentication
- [F] Add auth (Supabase, Auth.js or Clerk). Verify JWTs in FastAPI. Create the users table.
- [E] Login and account UI.
- [D] Voyage data model: origin, destination, vessel, mode, versions.
- [A] Prepare per-user cache keys.
- [B] Registry for model versions (MLflow or Weights & Biases).
- [C] Admin role for the labeling queue.

## Day 50: Saved voyages
- [F] CRUD for voyages and vessels. API keys for external users.
- [E] Saved voyages list and custom vessel form.
- [D] Route versioning: store each replan with a reason.
- [C] Admin page for the labeling queue.
- [A] Retention policy for old fields.
- [B] Tie model version to every stored forecast run.

## Day 51: Alerts
- [F] Alert subscriptions with email (Resend or SMTP), Telegram and webhooks.
- [D] Alert rules: new berg in a corridor, forecast gate change, route risk change.
- [E] Alerts UI.
- [C] Detection-confidence thresholds for alerts.
- [A] Throttle alerts to avoid duplicates.
- [B] Notify when forecast skill drops.

## Day 52: Limits and briefs
- [F] Rate limiting per key and usage metrics.
- [E] PDF voyage brief export.
- [D] Brief content: route summary, hazards, risk profile along the route, assumptions, disclaimer.
- [C] Add detection provenance (scene IDs and dates) to the brief.
- [A] Add data-freshness stamps to the brief.
- [B] Add forecast skill note to the brief.

## Day 53: Monitoring and polish
- [E] Responsive polish. Optional English/Hindi toggle.
- [F] Sentry and structured logging.
- [A] Status page data for every feed and job.
- [D] Test route reproducibility from stored requests.
- [C] Spot-check the monitor data under real accounts.
- [B] Document the model registry workflow.

## Day 54: Review
- [All] Demo: sign in, save a voyage, receive an alert, download the brief.
- [F] Security checklist for auth and uploads.
- [All] Retro and plan Week 10.

**If behind:** ship email alerts only and skip the Hindi toggle.
