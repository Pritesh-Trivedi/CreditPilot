# CreditPilot project context

**Understand your credit. Improve it. Unlock better borrowing opportunities.**

## Product brief

Sure Financials (Vittancial Technovations Private Limited) set the following Product Engineer / Full Stack Developer internship assignment.

> Create a solution that helps users improve their credit score.

A developed, working solution receives bonus consideration. Submission is due **24 December 2026 at 12:00 PM IST**. Prioritize a reliable, polished local demonstration. Design the experience as a consumer fintech product with clear explanations, actionable next steps and visible progress.

## User journey and required capabilities

1. Start with manual credit-profile inputs or a preconfigured, explicitly synthetic demo profile.
2. See credit health at a glance, including the source and date of any bureau score.
3. Inspect payment history, credit utilization, credit age, credit enquiries and credit mix. Explain each assessment using the user's inputs.
4. Receive a prioritized, personalized action plan tied to the factors behind each recommendation.
5. Use the implemented budget-aware, multi-account optimizer to compare Obligations First, Debt Avalanche, Debt Snowball and Utilization Optimizer. Follow a personalized 90-day improvement roadmap. Scenario budgets apply once across the selected horizon. Keep hypothetical results separate from saved observations.
6. Compare loan EMIs and total interest under explicit borrowing assumptions to understand potential savings.
7. Return to saved progress, action completion and dated credit score history.
8. Optionally ask an AI assistant to explain the application's calculated results. Access Groq through the backend only. The core demo must work without an API key.

## Architecture and development rules

- Use a single Git workspace on Windows with PowerShell. Build the frontend with React, TypeScript, Vite, Tailwind CSS, Lucide React and Recharts. Build the backend with Python, FastAPI, SQLAlchemy, SQLite and Pydantic. Test it with Pytest.
- Keep four independent, testable backend engines for credit health, recommendations, financial simulation and loan savings. All financial calculations and recommendation logic belong in the backend. The frontend collects inputs and presents results.
- Never implement or claim to reproduce proprietary CIBIL scoring. Accept only user-provided or clearly labelled synthetic bureau scores. Display internal credit health as a separate indicator. Never invent score predictions or guarantee increases, rates or loan approvals.
- Keep synthetic demo data distinguishable from actual user data in every view. Label scenario assumptions and preserve the distinction between hypothetical results and saved history.
- Validate inputs on the server and use consistent API responses. Keep credentials in environment variables. Exclude private local data and credentials from Git.
- Favor readable modules, minimal dependencies and simple local setup. Defer complex authentication and external financial integrations. Retain clear boundaries for eventual deployment and preserve working functionality as features land.
- The local backend persists profiles, append-only observations, account-level terms and synthetic templates. Store monetary values as integer paise, allow unknowns to remain null, and retain caller-selected account aliases across observations. The six-month enquiry and 12-month payment windows are application-defined. See the [architecture and API](docs/ARCHITECTURE.md) and [research notes](docs/RESEARCH.md).
- The implemented credit health and recommendation engines explain snapshot-level factors and prioritize obligations ahead of hypothetical paydowns. Freeze goals and thresholds for historical analysis. Track user-reported completion per snapshot and keep it distinct from verified financial outcomes.
- Treat this file and [the development checklist](TASKS.md) as persistent context. Update both when requirements, decisions or phase status change. Keep architecture and setup documentation aligned with delivered behavior.
- The financial simulation backend supports fixed-rate loan comparisons, custom discretionary revolving repayments and opt-in fresh demo observations. Frontend integration should use the versioned API, its OpenAPI schema and the [captured contract examples](docs/API_EXAMPLES.json).
