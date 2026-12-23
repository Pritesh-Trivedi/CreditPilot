# CreditPilot

**Understand your credit. Improve it. Unlock better borrowing opportunities.**

## Problem and proposed solution

Sure Financials' internship assignment asks for a solution that helps users improve their credit score. CreditPilot helps a consumer move from a credit profile to an action they can take. For example, someone carrying a card balance could see how much of their limit they use, explore a repayment and save an action to track over time.

The planned MVP supports manual entry and synthetic demo profiles, a five-factor credit health dashboard, personalized actions, repayment simulations, loan EMI and interest comparisons, and persistent progress history. Bureau scores carry their source and date. CreditPilot's own assessment describes credit health separately.

## Technology

| Component | Planned stack |
| --- | --- |
| Web client | React, TypeScript, Vite, Tailwind CSS, Lucide React, Recharts |
| Local API and storage | Python, FastAPI, Pydantic, SQLAlchemy, SQLite |
| Backend tests | Pytest |
| Optional assistant | Groq API accessed by the backend |

## Project status

The backend and responsive React frontend are implemented and integrated. The application supports four synthetic demo personas (with optional `fresh=true` date rebasing), manual profile and observation entry, six-factor credit health analysis, persistent self-reported action tracking, a 90-day roadmap, the Repayment Lab (four-strategy comparison + custom revolving repayment simulator), a fixed-rate loan comparison calculator, dated observation history, an AI Credit Copilot (Groq + deterministic fallback), and downloadable personalized Credit Improvement Report PDFs (`GET /api/v1/profiles/{profile_id}/report`).

### Run the backend locally

From the repository root in PowerShell with Python 3.10:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m pytest -q backend/tests
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

### Run the frontend locally

In a second PowerShell terminal (Node.js 20+):

```powershell
cd frontend
npm install
npm run dev -- --host localhost --port 5173
```

Set `VITE_API_BASE_URL` if the backend runs on a non-default origin (defaults to `http://localhost:8000/api/v1`). To verify frontend typechecking, linting, and production build:

```powershell
cd frontend
npm run typecheck
npm run lint
npm run build
```

### Public Demo Mode vs Local Mode

- **Local Mode (`PUBLIC_DEMO_MODE=false`, default):** Allows creating personal manual profiles and synthetic demo profiles in a single-user local SQLite database.
- **Public Demo Mode (`PUBLIC_DEMO_MODE=true`):** Blocks `POST /api/v1/profiles` (HTTP 403), restricts onboarding to the four synthetic demo personas, and isolates each visitor's demo profiles, snapshots, actions, assistant calls, and PDF reports behind an `HttpOnly`, `SameSite=Lax` session cookie (`DEMO_SESSION_COOKIE_NAME`, `COOKIE_SECURE=true` over HTTPS, capped at `DEMO_MAX_PROFILES_PER_SESSION`).

### Production Startup & SQLite Persistence

Build the static frontend (`npm run build` in `frontend/`) and run the FastAPI backend with Uvicorn behind an HTTPS reverse proxy (or host `frontend/dist` on a static CDN with `VITE_API_BASE_URL` pointing to the API origin):

```bash
export DATABASE_URL=sqlite:////data/creditpilot.db
export CORS_ORIGINS=https://your-frontend.example.com
export PUBLIC_DEMO_MODE=true
export COOKIE_SECURE=true
export AI_ENABLED=true
export GROQ_MODEL=openai/gpt-oss-20b
# export GROQ_API_KEY=gsk_...
uvicorn backend.app.main:app --host 0.0.0.0 --port 8000
```

**SQLite limitations:** SQLite is a single-node file-backed database. Production deployments must mount a persistent volume (e.g., `/data/creditpilot.db`) and run a single backend worker process (`--workers 1`) to avoid SQLite write lock contention. Schema changes in future phases will require formal migrations (e.g. Alembic).

### Known Limitations

- Single-node SQLite storage and in-memory per-profile assistant rate limiting assume one backend worker process.
- CreditPilot does not import bureau PDFs, integrate live bank/bureau APIs, or predict bureau score changes.

Open [Swagger UI](http://127.0.0.1:8000/docs). To exercise a complete flow in a second PowerShell terminal:

```powershell
$api = 'http://127.0.0.1:8000/api/v1'
Invoke-RestMethod "$api/health"
$demo = Invoke-RestMethod -Method Post "$api/profiles/from-demo/three-cards"
Invoke-RestMethod "$api/profiles/$($demo.data.id)/snapshots/latest"
Invoke-RestMethod "$api/profiles/$($demo.data.id)/analysis"
Invoke-RestMethod "$api/profiles/$($demo.data.id)/actions"
Invoke-RestMethod -Method Post "$api/profiles/$($demo.data.id)/repayment-plans/compare" -ContentType 'application/json' -Body '{"budget_paise":1800000,"horizon_days":30}'
Invoke-RestMethod "$api/profiles/$($demo.data.id)/roadmap?strategy=utilization_optimizer"
```

SQLite creates `creditpilot.db` in the launch directory. To override settings, set `$env:DATABASE_URL` to a file-backed SQLite URL and `$env:CORS_ORIGINS` to comma-separated origins before launch. For optional Groq AI Credit Copilot support, set `$env:GROQ_API_KEY`, `$env:GROQ_MODEL` (default `openai/gpt-oss-20b`), and `$env:AI_ENABLED` (default `true`); without a key, the copilot serves grounded deterministic guidance. The app reads process environment variables. Tests use temporary databases. Enter aliases only and omit personal identification and account numbers.

- [Project requirements and constraints](PROJECT_CONTEXT.md)
- [Development phases and acceptance checks](TASKS.md)
- [Implemented architecture and API](docs/ARCHITECTURE.md)
- [Complete frontend request and response examples](docs/API_EXAMPLES.json)
- [Research references](docs/RESEARCH.md)

The simulation backend now includes custom revolving repayments and fixed-rate loan comparisons. Append `?fresh=true` to demo creation to open a new synthetic profile dated today. The default demo remains dated for reproducibility.

```powershell
Invoke-RestMethod -Method Post "$api/profiles/$($demo.data.id)/simulations/utilization" -ContentType 'application/json' -Body '{"repayments_paise":{"daily":300000,"travel":200000}}'
Invoke-RestMethod -Method Post "$api/calculators/loan-comparison" -ContentType 'application/json' -Body '{"principal_paise":10000000,"current_annual_rate_pct":"12","alternative_annual_rate_pct":"9","tenure_months":24,"switching_cost_paise":60000,"processing_cost_paise":40000}'
```
