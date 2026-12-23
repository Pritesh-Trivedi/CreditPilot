from datetime import date, datetime
from typing import Literal

from pydantic import Field, JsonValue

from ..schemas import Schema, Source


class Factor(Schema):
    factor_id: str
    status: str
    metrics: dict[str, JsonValue]
    explanation: str
    affected_account_keys: list[str]
    data_completeness: Literal["complete", "partial", "missing", "not_applicable"]


class Analysis(Schema):
    snapshot_id: int
    profile_id: int
    observation_date: date
    source: Source
    rule_version: str = "1"
    thresholds: dict[str, int]
    factors: dict[str, Factor]


class ProgressUpdate(Schema):
    status: Literal["pending", "user_completed"]


class Action(ProgressUpdate):
    action_key: str
    category: str
    priority: int
    title: str
    explanation: str
    evidence: dict[str, JsonValue]
    suggested_action: str
    target_amount_paise: int | None = None
    timeframe: str
    affected_account_keys: list[str]
    status: Literal["pending", "user_completed"] = "pending"
    completed_at: datetime | None = None
    financially_verified: Literal[False] = False
    research_reference: str


class ActionPlan(Schema):
    snapshot_id: int
    profile_id: int
    source: Source
    financial_goal: str
    capacity: dict[str, JsonValue]
    actions: list[Action] = Field(default_factory=list)
