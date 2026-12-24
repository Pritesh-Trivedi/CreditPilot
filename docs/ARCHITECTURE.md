# CreditPilot architecture

## Implemented backend

One local FastAPI process owns a file-backed SQLite engine. The application lifespan creates missing tables and disposes the engine on shutdown. A connection hook enables SQLite foreign keys on every connection. Each request gets one SQLAlchemy session. Service functions own write transactions. Schema changes to existing databases will require migrations in a later phase.

| File under backend/app | Responsibility |
| --- | --- |
| main.py, config.py | Application factory, process environment, lifespan, CORS and error envelopes |
| db.py, models.py | Session dependency, engine configuration, profile and observation tables, analysis context and action-progress persistence |
| schemas.py | Nested input validation, output serialization and typed success envelopes |
| services.py | Atomic creation, profile updates and profile-scoped snapshot queries |
| api.py | HTTP routes, validated fixture loading and server-assigned provenance |
| demo/templates.json | Fictional three-card, overdue, thin-file and home-buyer personas |

## Persistence and interpretation

- A profile owns many credit snapshots and action-progress rows. Source is assigned on creation and immutable through the API. Creation timestamps use UTC. Display name and financial goal are editable.
- A credit snapshot owns many account observations. Each profile can record one observation per calendar date. Reads sort newest observation first, including when backfilling older dates. History and latest reads both include provenance, account rows and nullable values.
- Each account row gets a new database ID. Reuse a local account key within the same profile across observations to track the same account. Unique constraints enforce one account key per snapshot and one action key per profile. The roadmap reads the recommendation status and optional completion timestamp.
- Money is stored as integer INR paise. Interest rates are annual percentages. A supplied CIBIL score requires a dated source and must be in the range 300–900. All supplied scores require a bureau name and score observation date. A missing score remains null.
- Payment history is an optional JSON summary with a 12-month window, payments due and payments on time. Enquiries use a six-month window. Both windows end on the observation date. Counts include obligations across accounts. Unknown summaries stay null.
- Only credit cards and credit lines can carry a limit. Over-limit balances are valid. Revolving utilization selects open revolving account types and excludes installment balances. The optimizer uses budget, annual rates, overdue amounts, minimums, EMIs, due dates and days past due.

## REST contract

All paths are relative to `/api/v1`. Successful responses wrap their payload in `data`. Errors carry `error.code` and `error.message`. Validation errors include field locations. Unknown resources return 404, duplicate observation dates return 409 and invalid inputs return 422. Swagger at `/docs` provides interactive request and success schemas.

| Method | Path | Request and response |
| --- | --- | --- |
| GET | /health | Check database connectivity and return status |
| GET | /demo-templates | Return the four labelled synthetic templates and their example observations |
| POST | /profiles | Supply display_name, financial_goal and optional initial_snapshot. Return profile metadata, 201 |
| GET | /profiles | List profile metadata in ID order |
| GET | /profiles/{profile_id} | Read profile metadata |
| PATCH | /profiles/{profile_id} | Supply display_name or financial_goal or both. Return updated metadata |
| GET | /profiles/{profile_id}/snapshots | Read newest-first history including accounts. Empty history returns an empty list |
| GET | /profiles/{profile_id}/snapshots/latest | Read the latest observation or return 404 for empty history |
| POST | /profiles/{profile_id}/snapshots | Append a complete dated observation including its accounts. Return the saved snapshot, 201 |
| POST | /profiles/from-demo/{template_id} | Copy a validated fixture into a new synthetic profile, 201. Optional query `fresh=true` rebases the new observation to the server's local calendar date. Default is the original dated fixture. |
| GET | /profiles/{profile_id}/analysis | Six explained factors, snapshot provenance, thresholds and rule version |
| GET | /profiles/{profile_id}/actions | Ordered actions with evidence, progress and a shared capacity comparison |
| PATCH | /profiles/{profile_id}/actions/{action_key} | Set status to `pending` or `user_completed` and return the action |
| POST | /profiles/{profile_id}/repayment-plans/compare | JSON body with optional integer `budget_paise` and `horizon_days` (1–365, default 30). Empty object uses the saved monthly budget once. Optional `snapshot_id` query. Returns four strategies. |
| GET | /profiles/{profile_id}/roadmap | Optional `snapshot_id`, `budget_paise` and `strategy` query parameters. Returns goal, funding position, recommendations and three dated milestones. |

A manual creation request passes through Pydantic validation before any insert. The service builds the profile, optional snapshot and associated accounts as one object graph. SQLAlchemy orders the inserts and commits them together. A failed insert rolls back the transaction. Repeating demo creation produces independent synthetic profiles.

## Analysis and recommendations

The three insights routes accept an optional integer `snapshot_id`. Omitting it selects the most recent observation date. A supplied ID must belong to the path profile. Unknown snapshots and action keys return 404. A stale key cannot update the latest plan. Use the historical snapshot ID to update its progress.

`insights.py` selects the observation and passes a validated snapshot to `engines/credit_health.py`. Each factor exposes status, observed metrics, explanation, affected account keys and completeness. `engines/recommendations.py` combines those findings with the captured goal and monthly budget. Neither engine requires HTTP, a database session or today's date. `engines/contracts.py` defines the response models.

Snapshot creation saves the financial goal and thresholds transactionally in a one-to-one `analysis_contexts` row. Startup fills missing contexts for earlier databases using the goal and settings available at upgrade. The original goal cannot be recovered for those legacy observations. Subsequent goal or settings changes apply to new observations. Historical evidence and targets reproduce under rule version 1. Progress is a separately editable overlay.

### Rule version 1

| Factor | Interpretation |
| --- | --- |
| Payment history | Any positive overdue amount or DPD flags arrears. Compare payments on time with payments due in the 12-month summary. Show dated obligations from day 0 through day 30 inclusive. A stale due date prompts a statement check. Unknown amounts stay unknown. |
| Utilization | Include open revolving accounts with a reported limit. Divide the sum of covered balances by the sum of their limits. Report excluded keys and covered count. Band exact fractions before rounding display percentages. Upper bounds are 30% healthy, 50% moderate, 75% high and 100% very high. Above 100% is over limit. |
| Credit age | Use completed calendar months for every observed account. Show oldest and arithmetic average. Oldest under 12 months indicates short observed history. |
| Enquiries | Three or more reported lender enquiries during six months trigger review. Missing counts remain unknown. |
| Mix | Describe revolving and installment balances. Home and auto loans are typically secured and personal loans typically unsecured. Actual collateral is unobserved. Other types retain unknown security. |
| Completeness | Report absent inputs needed for these rules, missing limits, schedule gaps and contradictory arrears or closed-account balances. An absent bureau score is disclosed separately and carries no penalty. |

To change thresholds for new snapshots, set integer process variables with prefix `CREDITPILOT_` and suffix `HEALTHY_PCT`, `MODERATE_PCT`, `HIGH_PCT`, `DUE_DAYS`, `FREQUENT_ENQUIRIES` or `THIN_MONTHS` before launch. These application settings are independent of bureau scoring.

### Priority, targets and progress

Ordered categories cover arrears, upcoming payments, earlier missed payments, utilization, enquiries, short history, data review and maintenance. Each category produces at most one action per snapshot. Stable keys combine snapshot ID and category. SQLite upserts progress under the existing profile/key constraint. Repeating a completion keeps its timestamp. A later recurrence starts pending. Completion is user-reported and financial verification remains false.

For each eligible account the hypothetical paydown in paise is `max(0, balance - floor(limit × target_percent / 100))`. The plan compares the budget once. For each account it takes the maximum of reported arrears, scheduled payment in the window and hypothetical paydown, then sums across accounts. Omitting the hypothetical component gives the contractual lower bound. This assumes maximal overlap within an account. Actual billed costs may be higher, and a zero lower-bound shortfall is insufficient evidence of affordability. Amounts on separate action cards must never be added as payment instructions.

## Repayment comparison and 90-day roadmap

`engines/repayment_optimizer.py` reuses the payment-window, overlap and utilization rules. The contractual lower bound takes the greater of overdue and scheduled amounts on each account. If funds are insufficient, the hypothetical priority is arrears by descending DPD, then remaining requirements by earliest due date. Ties use account key. Each allocation is capped at outstanding balance. Unmet contractual amounts block discretionary payments, including when a statement amount exceeds its recorded balance.

All strategies share this starting point. Obligations First retains cash. Avalanche sorts eligible residual balances by descending known APR. Snowball sorts them by ascending remaining balance. The utilization optimizer considers open revolving accounts with a positive known limit. Installment accounts can receive contractual payments only.

For minimax, binary search finds the smallest feasible ceiling on the ratio grid with denominator `S = L² + 1`, where `L` is the largest covered limit in paise. A ceiling `t/S` requires the sum of `max(0, balance - floor(t × limit / S))`. Different attainable ratios differ by at least `1/L²`, so the grid separates every distinct attainable maximum. The resulting maximum is exactly optimal at whole-paise precision. Remaining tied paise are distributed by account key. Display percentages are rounded to two decimal places only after allocation.

For `n` accounts and highest initial covered ratio `U`, contractual preparation and sorted strategies take O(n log n). Minimax adds O(n log(2 + ceil(U × S))) integer operations. Working space is O(n) for a fixed number of strategies. Interest exposure uses exact fractions of the input decimal APR and rounds the aggregate once to the nearest paise, ties to even.

Both routes read the selected snapshot under its profile. Budget overrides, hypothetical payment components, balances and scenario choices remain in memory. A comparison needs a known budget (422 if absent). A roadmap can still identify information to gather when the budget is missing. A requested strategy needs a budget. Roadmap milestones use observed inputs and self-reported progress, and can compare receipts with one selected hypothetical strategy. A future billing cycle requires fresh evidence.

## Frontend simulation contracts

Captured requests and responses for the original 17 operations, including both demo modes and representative 404, 409 and 422 errors, are in [API_EXAMPLES.json](API_EXAMPLES.json). The keys identify operations, and each example contains the HTTP method, path, optional JSON body, HTTP status and actual response. IDs and timestamps are illustrative. Use IDs from your own responses. The running backend serves the machine-readable type contract at `/openapi.json`.

| Method and path relative to /api/v1 | Request | Response inside data |
| --- | --- | --- |
| POST /calculators/loan-comparison | Required positive `principal_paise`, nonnegative `current_annual_rate_pct`, `alternative_annual_rate_pct` and integer `tenure_months` from 1 to 600. Optional nonnegative integer `switching_cost_paise` and `processing_cost_paise` default to zero. | Two loan summaries with regular EMI and complete monthly schedules, signed differences, upfront fees, alternative outlay including fees, break-even month and assumptions. Rate outputs are decimal strings. |
| POST /profiles/{profile_id}/simulations/utilization | Required `repayments_paise` object mapping snapshot account keys to nonnegative integer extra payments. Optional `budget_paise` overrides the saved total budget. Optional `horizon_days` (1–365) sets the reserve window. Omitting it uses the snapshot rules. Optional query `snapshot_id` selects history. | Before/after balances and utilization, known contractual reserve, discretionary capacity, submitted total, illustrative monthly interest reduction and coverage. |

### Loan comparison

Both schedules start with the same principal in paise, nominal fixed annual percentage rate supplied for that scenario, and the same remaining term. The periodic rate is the annual percentage divided by 1,200. With monthly rate r and n months, regular EMI equals P × r × (1+r)^n / ((1+r)^n − 1). At zero rate it equals P/n. Use decimal strings for exact rate input. The contract accepts up to 15 digits with up to eight fractional digits.

The engine uses 60-digit Decimal precision and rounds EMI and monthly opening-balance interest half-up to a whole paise. Principal paid is payment less interest, capped at the balance. The last row settles the exact remaining principal and posted interest. Very small principals can be exhausted early or produce a zero rounded regular EMI. All scheduled months are returned. Total repayment sums the posted cash flows.

Differences are current less alternative. Gross savings equals the difference in total interest. Net savings subtracts the two upfront charges. Break-even is the first month's cumulative scheduled payment savings to cover the fees, provided the full-term net savings are nonnegative. Zero represents immediate recovery with zero costs. Null indicates no full-term recovery. The calculator uses undiscounted cash flows. It produces neither a regulatory APR nor a lender quote.

### Custom revolving repayment

The engine reserves overlap-aware obligations across accounts. The request may override the captured window. The Lab passes the applied comparison period explicitly. It validates each extra payment against its open revolving account's remaining principal after that reserve. When a total budget is available, extra payments must also fit the remaining discretionary capacity. With no saved or supplied budget, account constraints still apply and capacity is null. An empty repayment map provides a baseline. Only the submitted extra payments are applied to the displayed balances. The contractual reserve is not posted as another payment.

The simulator uses the optimizer's covered-utilization and APR/12 exposure helpers. Missing limits are excluded from covered ratios and missing APRs are listed. Monthly exposure reductions use exact fractions of known rates and round the aggregate once to the nearest paise, ties to even. Read-only scenarios select a snapshot under its profile and return the normal validation envelope for ineligible accounts, excessive amounts or a budget violation.

### Fresh synthetic dates

The default demo path copies the dated template. Fresh mode copies the template before shifting its observation, score, report and due dates by the observation-date offset. Opening dates use the same shift with a calendar-boundary correction when needed to preserve completed-month credit age. Reporting windows, payment counts, DPD, source and all financial amounts carry through. Each call creates a separate profile.

## Implemented frontend

The React + TypeScript + Vite frontend lives under `frontend/src/` and communicates with `/api/v1` via a centralized typed client (`src/api/client.ts`) configured by `VITE_API_BASE_URL`.

| Module under `frontend/src` | Responsibility |
| --- | --- |
| `types/api.ts`, `lib/format.ts` | TypeScript contracts matching backend schemas, `en-IN` currency formatting, and rupee-to-paise parsing |
| `api/client.ts` | Centralized fetch wrapper for all 20 REST operations with `AbortSignal` support and typed `ApiError` field errors |
| `context/WorkspaceContext.tsx` | In-memory active profile, observation snapshot selection, abort-safe refetches, and mutation invalidation (no sensitive storage persistence) |
| `components/layout/AppShell.tsx` | Responsive desktop sidebar, mobile drawer, top-bar profile switcher, and observation date selector |
| `components/ui/*` | Design-system primitives (`Button`, `Badge`, `ProvenanceBanner`, `RupeeInput`, `LoadingSkeleton`, `ErrorBanner`, `EmptyState`) |
| `pages/OnboardingPage.tsx` | Four synthetic personas (`fresh=true` default) and manual profile + initial observation builder |
| `pages/OverviewPage.tsx` | Reported bureau score attribution, utilization, capacity, next priority action, and 90-day roadmap preview |
| `pages/CreditHealthPage.tsx` | Six analysis factors, missing-data explanations, rule thresholds, and account-level breakdown |
| `pages/ImprovePage.tsx` | Prioritized recommendations with persistent self-reported completion and 90-day roadmap with strategy comparison |
| `pages/RepaymentLabPage.tsx` | Four-strategy comparison, aligned strategy metrics with shared-scale utilization bars, account allocations, and custom revolving repayment simulator |
| `pages/LoanOpportunitiesPage.tsx` | Fixed-rate EMI comparison, upfront fees, net savings, break-even month, Recharts amortization chart, and schedule table |
| `pages/CreditJourneyPage.tsx` | Historical observation timeline, Recharts balance and utilization trends, individual reported score points, and new dated observation entry |
| `pages/ProfileManagementPage.tsx` | Profile switching, goal/name editing, and historical snapshot selection |
| `components/copilot/CopilotPanel.tsx` | Context-aware Credit Copilot (desktop collapsible right panel, mobile full-screen overlay) |

## Credit Copilot (Groq + deterministic fallback)

The backend exposes `GET /api/v1/assistant/status` and `POST /api/v1/profiles/{profile_id}/assistant` via `assistant_router.py`. `assistant_context.py` builds server-side financial context from existing engines (`credit_health`, `recommendations`, `repayment_optimizer`, `roadmap`, `utilization_simulator`, `loan_savings`) while omitting account keys and redacting known names, lender aliases and common identifiers from outbound text. `assistant_service.py` enforces per-profile rate limiting, explicit opt-in consent for manual profiles, prompt-injection checks, Pydantic validation of Groq JSON responses, and deterministic contextual fallback when `GROQ_API_KEY` is absent, disabled, timed out, rate-limited, or malformed.

## Public Demo Mode & Session Isolation

When `PUBLIC_DEMO_MODE=true`, `api.py` blocks manual profile creation (`403 public_demo_restricted`) and issues a random `secrets.token_urlsafe(32)` `HttpOnly`, `SameSite=Lax` cookie (`creditpilot_demo_session`). `db.py` injects `demo_session_id` into `session.info`, and `services.py` / `insights.py` enforce `Profile.session_id == demo_session_id` on all profile, snapshot, action, simulation, assistant, and report operations, returning `404` for cross-session access. `report_service.py` bundles `DejaVuSans.ttf` and `DejaVuSans-Bold.ttf` (`backend/app/fonts/LICENSE`) for portable Linux/Windows `₹` rendering.

## Credit Improvement Report PDF

`report_router.py` exposes `GET /api/v1/profiles/{profile_id}/report` (with optional `snapshot_id`, `strategy`, `budget_paise`, and `horizon_days`). `report_service.py` recomputes all observed factors, actions, repayment comparisons, and 30/60/90-day milestones server-side and renders an in-memory A4 PDF using ReportLab (bundled DejaVu Sans fonts for `₹`), omitting personal identifiers, API keys, and AI conversation history. Frontend download controls with loading, error, and retry states are exposed in `ImprovePage.tsx` and `RepaymentLabPage.tsx` via `ReportDownloadButton.tsx`.
