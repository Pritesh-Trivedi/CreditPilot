# Credit health and recommendations

1. **How does a missing limit affect utilization?** Both the balance and limit of that account are excluded from the covered ratio. The response still lists the account and marks the assessment partial or missing.
2. **Why use integer arithmetic for paydown targets?** Flooring the allowed balance in paise gives the smallest whole-paise repayment that reaches the hypothetical percentage. A 101-paise limit at 30% permits 30 paise of balance.
3. **How is a monthly budget protected from double counting?** The plan compares one budget with combined per-account lower bounds. A minimum payment can include arrears and can also reduce utilization. The comparison never assigns that budget to separate actions.
4. **What happens if an overdue account reappears after completion?** The category recurs with a new snapshot-specific key and pending status. The prior timestamp remains attached to the earlier self-report.
5. **How do historical results survive goal or setting changes?** Each snapshot captures its goal and thresholds. The engines evaluate its dated observations under those settings. User completion is read separately from financial evidence.

## Repayment optimizer and roadmap

1. **Why can ₹6,400 overdue plus ₹8,000 upcoming imply a lower bound of ₹8,000 for Arun?** His scheduled payment on each account may include that account's arrears. The engine sums the per-account maxima and marks the overlap for lender confirmation.
2. **How is minimax optimality verified?** The feasibility search separates every attainable balance-to-limit ratio. Tests enumerate every feasible paise allocation for small portfolios and compare exact fractions, including a separate large-limit near-tie case.
3. **Can one strategy spend more than another?** Each has the same budget and required-payment allocation. Obligations First retains the surplus, and missing rates or limits can leave surplus ineligible for a particular strategy.
4. **What does the illustrated interest reduction measure?** The payment times its known annual percentage rate divided by 1,200 estimates one month's exposure reduction. Fees, billing dates, statement rules and future spending affect actual charges.
5. **How does a roadmap use completed actions?** It reads progress for the selected snapshot and asks the user to verify claimed completion against a statement. The day-60 review can compare actual receipts with a selected scenario. Only a newly recorded observation supplies new financial evidence.

## Financial simulations

1. **How do you verify the EMI independently?** Tests discount a stream of unit payments using exact fractions and divide principal by its present value. They also check every posted interest and principal component.
2. **Why adjust the final instalment?** Monthly paise rounding can leave a small residual. The last payment settles the exact remaining principal and that month's rounded interest.
3. **How do fees affect break-even?** Fees are paid at inception. Accumulated differences between actual scheduled payments recover them. A negative full-term net saving yields a null break-even month.
4. **How do custom payments respect other commitments?** The simulator reserves the known contractual lower bound, then validates each extra payment and the combined discretionary budget. Only requested amounts change the preview.
5. **How does a fresh demo preserve historical meaning?** A copied fixture shifts its observation and related dates together. Opening dates receive a boundary correction if needed to preserve completed-month age. The historical fixture and existing profiles remain independent.

## Credit Copilot

1. **Why build financial context on the server instead of trusting the client?** Recomputing analysis, obligations, strategy comparisons, and loan savings server-side prevents stale or tampered client figures and guarantees snapshot ownership checks.
2. **How are LLM-generated numbers prevented from misleading the user?** The backend builds a canonical `evidence_catalog` with exact INR-formatted values; the UI renders `evidence_items` directly from that server catalog rather than trusting numbers inside LLM prose.
3. **How are personal (manual) profiles protected?** Manual profiles default to local deterministic guidance unless `external_ai_consent=true` is explicitly sent, and `display_name` plus `lender_alias` are stripped from the anonymized Groq payload.
4. **What happens when Groq is unconfigured, times out, or returns invalid JSON?** `assistant_service.py` catches HTTP/timeout/Pydantic errors and returns clearly labelled `mode="deterministic"` guidance with the exact `fallback_reason`.
5. **How is prompt injection mitigated?** System instructions mark user questions and goals as untrusted data, common override/key-exfiltration patterns are intercepted locally, and the copilot has no write/mutation tools.

## Public Demo & Production Readiness

1. **How does public demo mode isolate visitors without user accounts?** When `PUBLIC_DEMO_MODE=true`, the backend issues a high-entropy `HttpOnly`, `SameSite=Lax` session cookie and scopes every profile query and service lookup (`get_profile`) to `Profile.session_id == demo_session_id`, returning 404 for cross-session IDs and 403 for manual profile creation.
2. **Why bundle DejaVu Sans TTF in `backend/app/fonts/`?** ReportLab's built-in Helvetica lacks the Unicode `₹` (U+20B9) glyph, and Windows system fonts do not exist in Linux containers. Bundling DejaVu Sans with its license guarantees identical INR PDF rendering across Linux and Windows.
