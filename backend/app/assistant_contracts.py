from datetime import date
from typing import Annotated, Literal

from pydantic import Field

from .engines.loan_savings import LoanRequest
from .engines.planning_contracts import StrategyName
from .schemas import Count, Schema, Source

AppPage = Literal[
    "overview",
    "health",
    "improve",
    "repayment_lab",
    "loans",
    "journey",
    "profiles",
    "onboarding",
]

AppRoute = Literal[
    "/overview",
    "/health",
    "/improve",
    "/repayment-lab",
    "/loans",
    "/journey",
    "/profiles",
]


class ConversationTurn(Schema):
    role: Literal["user", "assistant"]
    content: Annotated[str, Field(min_length=1, max_length=600)]


class AssistantRequest(Schema):
    question: Annotated[str, Field(min_length=1, max_length=800)]
    snapshot_id: int | None = None
    current_page: AppPage = "overview"
    selected_strategy: StrategyName | None = None
    scenario_budget_paise: Count | None = None
    scenario_horizon_days: Annotated[int, Field(strict=True, ge=1, le=365)] = 30
    custom_repayments_paise: dict[str, Count] | None = None
    loan_scenario: LoanRequest | None = None
    history: Annotated[list[ConversationTurn], Field(max_length=6)] = Field(default_factory=list)
    external_ai_consent: bool = False


class EvidenceItem(Schema):
    id: str
    label: str
    value: str
    route: AppRoute


class SuggestedLink(Schema):
    title: str
    route: AppRoute
    reason: str


class AssistantStatus(Schema):
    ai_enabled: bool
    provider_configured: bool
    model: str
    mode_for_demo: Literal["groq", "deterministic"]
    manual_consent_required: Literal[True] = True
    public_demo_mode: bool = False


class LlmStructuredReply(Schema):
    answer: Annotated[str, Field(min_length=1, max_length=1600)]
    supporting_evidence_ids: list[str] = Field(default_factory=list, max_length=8)
    suggested_next_actions: list[SuggestedLink] = Field(default_factory=list, max_length=3)
    follow_up_questions: list[str] = Field(default_factory=list, max_length=3)
    limitations: list[str] = Field(default_factory=list, max_length=4)


class AssistantResponse(Schema):
    mode: Literal["groq", "deterministic"]
    fallback_reason: str | None = None
    model: str | None = None
    privacy_notice: str
    snapshot_id: int | None = None
    observation_date: date | None = None
    source: Source
    answer: str
    evidence_items: list[EvidenceItem]
    supporting_evidence_ids: list[str]
    suggested_next_actions: list[SuggestedLink]
    follow_up_questions: list[str]
    limitations: list[str]
