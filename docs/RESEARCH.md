# Research notes

| Official reference | Relevance to the implementation |
| --- | --- |
| [CIBIL FAQ on understanding scores and reports](https://www.cibil.com/faq/understand-your-credit-score-and-report) | CIBIL describes the 300–900 numeric range. The input validator applies that range to a supplied CIBIL score. A missing score remains null. |
| [CIBIL walkthrough of accounts and enquiries](https://www.cibil.com/blog/walk-through-reading-accounts-enquiries-sections-in-your-cibil-report) | The separate account and enquiry sections informed the choice to store dated account observations alongside a snapshot-level enquiry count. Local account aliases support comparisons without collecting full account numbers. |
| [CIBIL free score and report](https://www.cibil.com/freecibilscore) | A consumer can obtain their own score and report from CIBIL. CreditPilot supports manual entry of selected observations, with bureau name and date on a supplied score. |
| [FastAPI relational database tutorial](https://fastapi.tiangolo.com/tutorial/sql-databases/) | The tutorial demonstrates a yielded session dependency for each request and SQLite access across request threads. CreditPilot applies this lifecycle using SQLAlchemy 2.x. |
| [SQLAlchemy SQLite dialect](https://docs.sqlalchemy.org/en/20/dialects/sqlite.html#foreign-key-support) | SQLite requires foreign-key enforcement on each connection. The engine connect hook enables it before table creation or application queries. |

CreditPilot defines six months for enquiry counts and twelve months for payment summaries as its own analytical windows. These windows do not represent official bureau scoring rules. Demo scores and account observations are fictional.

## Verified principles for the two engines

- Consumers can review their reported accounts, history and lender enquiries. CreditPilot preserves the provenance of the input observations. [Free CIBIL score and report](https://www.cibil.com/freecibilscore)
- Timely payments and managing revolving balances are relevant credit habits. These principles support the due-date reminders and hypothetical balance-reduction scenarios. [CIBIL guidance on credit scores](https://www.cibil.com/blog/all-you-need-to-know-about-cibil-score)
- Days past due, account status and lender enquiries help interpret a report. Comparing unfamiliar entries with statements or applications can surface discrepancies. [Accounts and enquiries walkthrough](https://www.cibil.com/blog/walk-through-reading-accounts-enquiries-sections-in-your-cibil-report)
- A report can contain history even when a new borrower has insufficient history for a numeric score. CreditPilot treats absent scores as unknown. [CIBIL score and report comparison](https://www.cibil.com/blog/cibil-score-vs-report)
- Payment history, utilization, length of history, mix and new credit are relevant dimensions. CreditPilot describes observations in each dimension without assigning bureau weights. [CIBIL overview of credit scores](https://www.cibil.com/blog/what-is-cibil-score)
- Consumers can raise disputes about reported details. Corrections involve confirmation by the reporting credit institution. A local completion checkbox records only the user's action. [CIBIL disputes FAQ](https://www.cibil.com/faq/loan-rejections-disputes)

## Application-defined heuristics

### Repayment planning references

- CIBIL provides consumers access to a score and credit report. Roadmap reviews ask for newly observed account evidence when available. [Free CIBIL score and report](https://www.cibil.com/freecibilscore)
- CIBIL discusses timely payments, the cost of carrying balances while paying only minimums, and reviewing multiple applications. These principles inform the contractual-first comparison and enquiry checkpoints. [Common credit mistakes](https://www.cibil.com/blog/some-of-the-common-credit-mistakes-to-avoid)
- The CFPB describes highest-interest-first and smallest-balance-first repayment and their different objectives. CreditPilot applies these ordering principles to discretionary payments on eligible revolving balances. [CFPB debt reduction guide](https://www.consumerfinance.gov/archive/blog/how-reduce-your-debt/)
- The supplied RBI directions apply to urban co-operative banks. Their terms-disclosure provisions cover grace periods, finance charges, overdue charges and minimum amounts payable. These are reasons to verify statements and treat APR divided by twelve as illustrative. [RBI card issuance and conduct directions, chapter VII](https://rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13027)

### Fixed-rate loan comparison

- Sure's calculator catalogue presents monthly EMI and total interest as consumer-facing outputs. CreditPilot exposes both for user-supplied current and alternative rates, with posted schedules available for reconciliation. [Sure calculators](https://www.sure.financial/calculators)
- RBI's Key Facts Statement circular defines APR as the annual cost of credit including applicable charges and discusses a separate amortisation schedule. CreditPilot compares hypothetical nominal fixed-rate payment streams and separately subtracts entered upfront costs. It does not calculate regulatory APR, quote lender terms or determine refinancing eligibility. [RBI Key Facts Statement for Loans & Advances, April 15, 2024](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12663&Mode=)

### CreditPilot design choices

Minimizing the maximum covered card utilization under a single integer-paise budget is CreditPilot's own objective. Its optimality concerns that mathematical measure alone. The overlap lower bound, tie order, partial funding example and 30/60/90-day review schedule are also application choices.

The utilization bands, 30% hypothetical target, 30-day upcoming window, three-enquiry review trigger, 12-month short-history threshold, action order and capacity comparisons are CreditPilot design decisions. Their purpose is to organize evidence and prompt review. They cannot predict a bureau score change or determine approval. [Exact rules and limitations](ARCHITECTURE.md)

## Credit Copilot (Groq) references

- [Groq Quickstart](https://console.groq.com/docs/quickstart) and [Groq Models](https://console.groq.com/docs/models): OpenAI-compatible Chat Completions endpoint (`https://api.groq.com/openai/v1/chat/completions`) and `llama-3.3-70b-versatile` model availability.
- [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs): `response_format` JSON mode paired with server-side Pydantic validation.
- [Groq Rate Limits](https://console.groq.com/docs/rate-limits), [Your Data](https://console.groq.com/docs/your-data), and [Security Onboarding](https://console.groq.com/docs/production-readiness/security-onboarding): Server-side key isolation, request timeouts, rate limiting, data minimization, and explicit consent for personal profiles.
