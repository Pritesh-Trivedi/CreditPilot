# CreditPilot release QA

## Visual audit

Baseline Chromium captures are in `.pytest_cache/before/`. The final synthetic demo captures use a 1440 × 900 viewport. The two PDF images preserve A4 proportions. See the [screenshot index](screenshots/README.md).

| Area | Before | After |
| --- | --- | --- |
| Overview | Score provenance appeared twice. Budget and utilization details competed with the next action. | The reported score and repayment capacity share one panel. The highlighted priority includes the next due dates and known amounts. Missing usage has no chart, and the score dial uses the CIBIL range only for CIBIL records. |
| Credit Health | Six factors ran down one long column. Status colors missed some backend states. | The factors fit two columns where space permits. Status and coverage remain explicit, with expanded explanations and a distinct bureau score. Target markers use the selected observation's rules. |
| My Plan | Generic checklist language and an assumed 30% target obscured payment priorities. | Upcoming payments show account names and dates. Completion stays self-reported and the day 30, 60 and 90 reviews direct users back to statements. |
| Repayment Lab | Crowded strategy cards and two charts repeated results, and missing ratios could appear as zero. | Aligned comparisons show extra payments, overall usage, highest-account usage and estimated monthly interest reductions. Both usage bars share a zero-based scale that extends for over-limit values. Selecting a strategy reveals its allocations. Funding shortfalls are called out beside the budget summary and custom controls. |
| Custom scenario | Copilot could receive draft payments and the reserve could use a different period. | The comparison period applies to the reserve and only a completed preview supplies custom payments to Copilot. Editing a payment clears the preview. |
| Loan Savings | EMI and interest totals were spread across summaries and disclosures. The chart rounded paise and skipped some months. | The comparison table shows both EMIs and total interest alongside the net result and fee break-even. The amortization chart reads every posted balance in paise and uses INR tooltips. |
| Credit Journey | Missing scores could be skipped by a connecting line and the new-observation form copied the previous score. | Isolated points show reported scores. Earlier dates and unavailable values remain visible in the history. A new observation starts with an empty score field. |
| Profiles and onboarding | A promotional hero, repeated badges and prefilled manual financial amounts diluted the four personas. | Each synthetic persona shows a distinct financial situation. Manual amounts start blank. Invalid optional payment amounts and incomplete payment counts produce errors. Profiles explain how goal changes affect future observations. |
| Credit Copilot | The side panel squeezed controls, and dense evidence values were hard to scan. | The full-screen mobile panel and desktop column preserve control access. Replies separate evidence from prose and show whether the answer came from live AI or deterministic guidance. Escape closes the panel and restores focus. |
| PDF | Strategy rows split across pages and unavailable ratios could appear as `None%`. | The four-row table stays together. Reports suppress unavailable utilization charts, use the selected period for the budget summary, and retain limitations and INR typography. |

## Engineering and financial review

- Reviewed all 20 operations across the profile, observation, insights, simulation, assistant and report routers. Confirmed the count against the running OpenAPI schema. The regression suite covers account and profile validation, observation ownership, persistence, public session isolation, and representative error envelopes.
- Reviewed integer paise amounts, known-limit utilization, per-account overlap between arrears and scheduled payments, budget and balance caps, read-only previews, and same-tenure amortization. The four optimizer objectives use the existing allocation rules. The custom simulation request now accepts an optional period and keeps the captured window as its default.
- Aligned Copilot and PDF evidence with the applied scenario. Copilot uses persisted progress for the selected observation and recommends the next pending action. PDF generation reuses the same progress lookup. Nullable ratios and amounts retain their unavailable state.
- The provider configuration uses `openai/gpt-oss-20b`, structured JSON, low reasoning effort and hidden reasoning. Mocked tests exercised the request parameters, manual consent, redaction, malformed responses, provider errors and unsupported claims. The app now filters provider error codes before logging and redacts known lender aliases from derived text as well as questions. Redaction is pattern-based. Personal users should continue using nicknames and leaving identifiers out of free-text fields.
- Verified fallback for Mira's utilization and strategy trade-offs, Arun's funding gap, Diya's missing score, Kabir's loan comparison, a selected strategy with a custom scenario, and score prediction requests. The running app reported that no Groq key was configured, so live inference could not be reverified.

## Verification results

| Check | Result |
| --- | --- |
| Backend regression | **86 passed**, with one existing Starlette/AnyIO deprecation warning. |
| TypeScript and ESLint | `npm run typecheck` and `npm run lint` completed successfully. |
| Production build | `npm run build` completed successfully. |
| Playwright | **2 passed** with public demo mode enabled. The existing suite covered the main journey and isolated browser sessions. |
| Chromium layout | Reviewed all major routes at 1440, 1280, 1024, 390 and 360 px, including the Repayment Lab with Copilot open. The final sweep reported no page overflow, overlap with the Copilot column, console errors or unexpected failed requests. Wide allocation and amortization tables scroll within their regions. |
| Manual and error states | Exercised local profile creation, invalid optional amounts, missing limits and scores, deterministic Copilot, mobile keyboard focus restoration, and recovery after an intentionally failed request. |
| PDF | Generated all four synthetic persona reports. Checked page bounds, extracted INR glyphs, missing scores, shortfall language and limitations. Visually inspected Mira's two pages and captured both. Arun's report spans three pages, with a short final page for limitations. |

## Release state

The checkout began clean. The working tree contains uncommitted frontend pages, shared layout and form changes, backend assistant, simulator and report changes, backend regression tests, setup and architecture documentation, and synthetic screenshots. Git history was left intact.

QA used isolated SQLite databases and Chromium. Cross-browser and full assistive-technology conformance testing were outside the verification completed here.
