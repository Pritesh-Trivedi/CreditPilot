# Development checklist

**Delivery target** — 24 December 2026 at 12:00 PM IST. Work through a complete local demo before taking on the optional assistant.

## Phase 0 — Repository initialization

- [x] Inspect workspace and verify Python, Node.js, npm and Git.
- [x] Initialize Git and reserve backend, frontend and documentation directories.
- [x] Record scope, architecture proposal, environment example and ignore rules.

## Phase 1 — Architecture review and first persisted profile

- [x] Review the API, snapshot fields, score provenance, reporting windows and validation cases.
- [x] Bootstrap FastAPI, SQLAlchemy, Pydantic and SQLite. Provide PowerShell setup and launch commands.
- [x] Implement readiness, profile creation, four demo templates and dated account-level snapshots.
- [x] Verify manual and synthetic profile persistence, independent histories, nested validation and transaction rollback. Smoke-test Swagger and Uvicorn across process restart.

## Phase 2 — Credit health and recommendations

- [x] Implement explainable payment, utilization, age, enquiry, mix and completeness analysis with configurable application thresholds.
- [x] Implement and test deterministic recommendations, contractual priorities, hypothetical targets and shared capacity comparisons.
- [x] Expose analysis, recommendation and progress routes. Verify recurrence, historical reproduction, profile isolation and restart persistence.

## Phase 3 — Consumer dashboard and progress

- [x] Set up Vite, React, TypeScript, Tailwind CSS, Lucide React and Recharts.
- [x] Deliver manual and demo onboarding, profile selection and field-level errors.
- [x] Connect dashboard, factor explanations, action completion and dated progress views to the API.
- [x] Check mobile widths, keyboard use, empty history, missing scores and synthetic data labels.

## Phase 4 — What-if tools

- [x] Compare four strategies under the same budget, identify contractual shortfalls and expose account-level allocations and coverage.
- [x] Generate a personalized 90-day roadmap with an optional strategy comparison, dependencies, evidence checkpoints and existing action progress.

- [x] Verify zero, partial and full repayment, invalid amounts, missing rates and limits, simulation isolation and discrete minimax optimality.
- [x] Implement and verify same-tenure EMI, amortization, interest savings, upfront costs and cash-flow break-even against independent references.
- [x] Expose validated custom revolving repayment simulations and opt-in fresh synthetic onboarding.
- [x] Capture request and response examples for every frontend-facing backend operation.
- [x] Connect interactive inputs and results. Verify simulations leave saved history intact and display assumptions.

## Phase 5 — Demo and submission

- [x] Run Pytest and the frontend production build. Test startup from a clean checkout using the README.
- [x] Rehearse demo onboarding, factor review, action completion, both calculators and progress after restart.
- [x] Verify bureau score attribution, hypothetical loan wording and empty or failed request states.
- [x] Update setup instructions, architecture, project context and this checklist. Prepare the submission before the deadline.
- [x] Implement downloadable personalized Credit Improvement Report PDF (`GET /api/v1/profiles/{profile_id}/report`) with ReportLab and frontend download controls.
- [x] Implement public demo session isolation (`PUBLIC_DEMO_MODE=true`), portable DejaVu Sans PDF fonts, Playwright smoke suite, and production configuration hardening.

- [x] Refine the release interface, verify the regression suites, and capture synthetic demo screenshots. See [release QA](docs/RELEASE_QA.md).

## Optional extension — Grounded assistant

- [x] Proceed only if the core demo is ready. Route Groq calls through the backend with a server-side environment key.
- [x] Ground answers in calculated results and test key absence, provider failure and unsupported predictions.
