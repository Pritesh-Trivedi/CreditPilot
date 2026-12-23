from datetime import date
from typing import Annotated, Literal

from pydantic import Field

from ..schemas import Count, Schema, Source
from .contracts import Action


StrategyName = Literal["obligations_first", "debt_avalanche", "debt_snowball", "utilization_optimizer"]


class CompareRequest(Schema):
    budget_paise: Count | None = None
    horizon_days: Annotated[int, Field(strict=True, ge=1, le=365)] = 30


class Allocation(Schema):
    account_key: str
    before_balance_paise: int
    after_balance_paise: int
    reported_overdue_paise: int | None
    days_past_due: int | None
    next_payment_due_date: date | None
    due_in_window: bool
    upcoming_payment_paise: int | None
    known_obligation_paise: int
    contractual_payment_paise: int
    discretionary_payment_paise: int
    remaining_known_obligation_paise: int
    monthly_interest_reduction_paise: int | None


class UtilizationView(Schema):
    individual_percent: dict[str, float | None]
    aggregate_percent: float | None
    maximum_percent: float | None
    covered_count: int
    eligible_count: int


class Strategy(Schema):
    strategy: StrategyName
    explanation: str
    conditional: bool
    limitations: list[str]
    allocations: list[Allocation]
    contractual_payment_paise: int
    discretionary_payment_paise: int
    allocated_paise: int
    unallocated_paise: int
    remaining_known_obligations_paise: int
    budget_shortfall_paise: int
    before_utilization: UtilizationView
    after_utilization: UtilizationView
    estimated_monthly_interest_reduction_paise: int | None
    missing_apr_keys: list[str]
    hypothetically_cleared_keys: list[str]


class Comparison(Schema):
    profile_id: int
    snapshot_id: int
    source: Source
    observation_date: date
    budget_paise: int
    horizon_days: int
    assessment: Literal["shortfall", "conditional", "known_obligations_covered"]
    known_contractual_obligations_paise: int
    budget_shortfall_paise: int
    discretionary_capacity_paise: int
    potentially_overlapping_keys: list[str]
    obligation_data_issues: list[str]
    guidance: str
    assumptions: list[str]
    strategies: list[Strategy]


class Milestone(Schema):
    day: Literal[30, 60, 90]
    review_date: date
    target: str
    suggested_actions: list[str]
    depends_on: list[str]
    review_checkpoint: str
    linked_action_keys: list[str]


class Roadmap(Schema):
    profile_id: int
    snapshot_id: int
    source: Source
    observation_date: date
    financial_goal: str
    budget_paise: int | None
    contractual_lower_bound_paise: int
    shortfall_at_least_paise: int | None
    recommendations: list[Action]
    selected_strategy: StrategyName | None
    milestones: list[Milestone]
