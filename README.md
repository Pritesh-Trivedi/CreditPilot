
# CreditPilot

### Understand your credit. Improve it. Unlock better borrowing opportunities.

CreditPilot is an intelligent credit improvement platform that helps individuals understand their credit health, identify financial priorities, optimize debt repayments, and build a personalized improvement plan.

Developed for the **Sure Financials (Vittancial Technovations) Internship Assignment**, CreditPilot goes beyond displaying credit scores by helping users understand what actions they can take to improve their financial position.

![React](https://img.shields.io/badge/React-Frontend-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Language-3178C6?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-Backend-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-REST_API-009688?logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Database-003B57?logo=sqlite&logoColor=white)
![Tests](https://img.shields.io/badge/Backend_Tests-86_Passed-success)
![Playwright](https://img.shields.io/badge/Playwright-2_E2E_Passed-success)

---

## Product Demonstration

Watch the full **2-minute 55-second** walkthrough of CreditPilot covering onboarding, six-factor credit health, action tracking, the four-strategy Smart Repayment Lab, custom what-if simulation, loan savings, AI Credit Copilot, PDF reports, and responsible shortfall handling:

- **Watch Product Demo**: [CreditPilot Product Demo (2m 55s)](https://drive.google.com/file/d/1EMp58fhoHm31k8HV7gb8VnSoNbBe2z2R/view?usp=drive_link)

[![CreditPilot Product Demonstration Thumbnail](submission/CreditPilot_Demo_Thumbnail.png)](https://drive.google.com/file/d/1EMp58fhoHm31k8HV7gb8VnSoNbBe2z2R/view?usp=drive_link)

---

## The Problem

Knowing your credit score is not the same as knowing how to improve it.

Consumers often struggle to understand which financial behaviours affect their credit profile, how to prioritize repayments across multiple accounts, and whether their available budget is sufficient to meet upcoming obligations.

CreditPilot addresses this gap by turning financial information into personalized, practical and measurable improvement actions.

## Our Solution

CreditPilot follows a continuous financial improvement journey:

**Understand → Plan → Simulate → Act → Track**

Instead of predicting future credit scores, the platform evaluates observable financial factors and helps users make informed decisions based on their actual financial circumstances.

---

## Key Features

| Feature | Description |
|---|---|
| Credit Overview | Reported credit score, account balances, utilization and financial priorities |
| Credit Health | Six-factor analysis with personalized explanations |
| My Plan | Prioritized improvement actions with persistent progress tracking |
| Repayment Lab | Budget-aware comparison of four repayment strategies |
| What-if Simulator | Explore hypothetical credit card repayments without modifying financial records |
| Loan Savings | Compare EMIs, interest costs, switching fees and potential savings |
| 90-Day Roadmap | Personalized financial improvement checkpoints |
| Credit Journey | Track financial changes across historical observations |
| AI Credit Copilot | Context-aware financial explanations powered by Groq |
| PDF Reports | Download personalized credit improvement and repayment reports |
| Profile Management | Manual financial profiles and synthetic demonstration personas |

---

## Credit Health Engine

The platform evaluates six financial dimensions:

- Payment history
- Credit utilization
- Credit age
- Recent credit enquiries
- Credit mix
- Data completeness

Each dimension contributes to a transparent financial assessment and actionable recommendations.

Reported bureau scores remain separate from CreditPilot's internal assessment. The application does not attempt to reproduce proprietary credit bureau scoring algorithms.

## Smart Repayment Optimization

CreditPilot reserves funds for known contractual obligations before allocating discretionary repayments.

Four strategies allow users to compare different financial objectives:

| Strategy | Objective |
|---|---|
| Obligations First | Prioritize contractual payments and preserve remaining cash |
| Debt Avalanche | Prioritize accounts with the highest known interest rates |
| Debt Snowball | Prioritize accounts with smaller outstanding balances |
| Utilization Optimizer | Minimize the highest individual credit card utilization |

The Utilization Optimizer applies a binary-search-based minimax allocation algorithm to distribute repayments across eligible revolving credit accounts.

Users can compare repayment allocations, aggregate utilization, maximum individual utilization and illustrative interest savings.

When the available budget cannot cover known contractual obligations, discretionary repayments are restricted and the funding shortfall is highlighted.

## AI Credit Copilot

CreditPilot integrates **OpenAI GPT-OSS 20B through the Groq API** to provide personalized financial explanations.

Unlike a standalone chatbot, the Copilot receives structured context from CreditPilot's financial engines, including:

- Credit health analysis
- Account and repayment summaries
- Personalized improvement actions
- Active repayment strategies
- Custom simulation results
- Financial roadmap and loan scenarios

Financial calculations remain the responsibility of the deterministic backend rather than the language model.

The assistant includes evidence validation, sensitive-information redaction, consent controls and request rate limiting.

If the external AI provider is unavailable, CreditPilot automatically switches to grounded deterministic guidance.

---

## System Architecture

```mermaid
flowchart TD
    U[User] --> F[React and TypeScript Frontend]
    F --> A[FastAPI REST API]

    A --> C[Credit Health Engine]
    A --> R[Repayment Optimizer]
    A --> L[Financial Calculators]
    A --> P[Action Plan and Roadmap]
    A --> AI[Credit Copilot]
    A --> PDF[PDF Report Generator]

    C --> D[(SQLite Database)]
    R --> D
    P --> D

    C --> AI
    R --> AI
    L --> AI
    P --> AI

    AI --> G[Groq GPT-OSS 20B]
    AI --> DF[Deterministic Fallback]
```

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Styling | Tailwind CSS, Lucide React |
| Data Visualization | Recharts |
| Backend | Python, FastAPI |
| Validation | Pydantic |
| Database | SQLite, SQLAlchemy |
| AI Integration | Groq API, GPT-OSS 20B |
| PDF Generation | ReportLab |
| Testing | Pytest, Playwright |
| Version Control | Git, GitHub |

---

## Demonstration Profiles

CreditPilot includes four synthetic financial personas that demonstrate different credit improvement scenarios.

| Persona | Financial Scenario |
|---|---|
| Mira | High credit card utilization across multiple accounts |
| Arun | Contractual payment shortfall and financial stress |
| Diya | Limited credit history and no reported credit score |
| Kabir | Healthy credit profile with future home loan goals |

Synthetic profiles allow the application to be evaluated without providing real personal financial information.

## Getting Started

### Prerequisites

- Python 3.10
- Node.js 20+
- npm
- Git

### 1. Clone the repository

```bash
git clone https://github.com/Pritesh-Trivedi/CreditPilot.git
cd CreditPilot
```

### 2. Start the backend

Open PowerShell in the project directory:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

Backend API:

http://127.0.0.1:8000

Interactive API documentation:

http://127.0.0.1:8000/docs

### 3. Start the frontend

Open a second terminal:

```powershell
cd frontend
npm ci
npm run dev -- --host localhost --port 5173
```

Open the application:

http://localhost:5173

Select a demonstration profile to explore CreditPilot.

### 4. Enable the AI Copilot (Optional)

The application works without an external API key.

To enable live AI responses, configure the following environment variables before starting the backend:

```powershell
$env:AI_ENABLED='true'
$env:GROQ_MODEL='openai/gpt-oss-20b'
$env:GROQ_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Groq API Key' -AsSecureString)).Password
```

Obtain an API key from:

https://console.groq.com/keys

Without valid credentials, the Copilot provides deterministic financial guidance.

---

## Testing and Reliability

CreditPilot has been verified through backend regression tests, frontend checks and automated browser tests.

| Verification | Recorded Result |
|---|---|
| Backend Pytest | 86 passed |
| Playwright E2E | 2 passed |
| TypeScript Typecheck | Passed |
| ESLint | 0 errors, 0 warnings |
| Production Build | Passed |
| REST API Operations | 20 |
| PDF Generation | Four demo personas verified |

### Run backend tests

```powershell
.\.venv\Scripts\python.exe -m pytest -q backend/tests
```

### Run frontend checks

```powershell
cd frontend
npm run typecheck
npm run lint
npm run build
```

### End-to-end testing

The Playwright smoke suite covers onboarding, profile switching, financial analysis, repayment simulations, action tracking, loan comparisons, PDF downloads, assistant fallback, mobile navigation and demo session isolation.

Refer to `frontend/playwright.config.ts` for the expected test environment, and see [Release QA](docs/RELEASE_QA.md) for the complete verification audit.

## Privacy and Security

CreditPilot supports two operating modes:

**Local Mode**

A single-user development environment supporting manual financial profiles and synthetic demonstration data.

**Public Demo Mode**

A restricted demonstration environment that disables manual profile creation and uses server-side session scoping to isolate visitor records.

Additional safeguards include:

- API credentials stored in environment variables.
- Server-side profile and snapshot validation.
- HttpOnly session cookies in public demo mode.
- Sensitive-information redaction before external AI requests.
- Explicit consent controls for manual-profile AI requests.
- Read-only hypothetical financial simulations.
- In-memory PDF generation.
- Deterministic fallback during AI provider failures.

These safeguards are designed for an assignment prototype and do not replace a comprehensive production security audit.

---

## Limitations

- CreditPilot does not access live bank or credit bureau systems.
- Credit scores are manually provided or taken from synthetic demonstration profiles.
- The platform does not predict or guarantee future credit scores.
- Loan comparisons and interest savings are illustrative calculations, not lender quotations.
- AI-generated explanations may require verification.
- SQLite and in-memory rate limiting are intended for a single-worker application.
- The current release is a functional prototype rather than a production-certified financial service.

## Technical Documentation

- [Release QA](docs/RELEASE_QA.md)
- [Project Requirements](PROJECT_CONTEXT.md)
- [Development Phases](TASKS.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [API Request and Response Examples](docs/API_EXAMPLES.json)
- [Research and Financial References](docs/RESEARCH.md)

---

## Future Scope

- Consent-based credit bureau integration.
- Credit report import and validation.
- Automated statement synchronization.
- Payment reminders and notifications.
- Long-term financial trend analysis.
- Production-grade authentication and scalable storage.

---

## Developer

**Pritesh Trivedi**

Final Year Information Technology Student  
St. Francis Institute of Technology, Mumbai

GitHub: [Pritesh-Trivedi](https://github.com/Pritesh-Trivedi)

---

*CreditPilot is an educational financial technology prototype developed for the Sure Financials internship assignment. It is intended to support financial understanding and planning, not provide regulated financial advice or guarantee credit improvement.*
