from datetime import date, datetime, timezone
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator, model_validator

Count = Annotated[int, Field(strict=True, ge=0, le=2**63 - 1)]
Alias = Annotated[str, Field(min_length=1, max_length=80)]
Goal = Annotated[str, Field(min_length=1, max_length=240)]
Source = Literal["manual", "synthetic"]
REVOLVING_TYPES = {"credit_card", "credit_line"}


def calendar_date(value):
    if type(value) is date:
        return value
    if isinstance(value, str) and len(value) == 10:
        return date.fromisoformat(value)
    raise ValueError("Use a calendar date in YYYY-MM-DD format")


Day = Annotated[date, BeforeValidator(calendar_date)]


class Schema(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True, str_strip_whitespace=True)


class PaymentHistory(Schema):
    window_months: Literal[12] = 12
    payments_due: Count
    payments_on_time: Count

    @model_validator(mode="after")
    def check_counts(self):
        if self.payments_on_time > self.payments_due:
            raise ValueError("On-time payments exceed payments due")
        return self


class AccountInput(Schema):
    account_key: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_-]{0,47}$",
                                      description="Stable local alias, e.g. everyday-card")]
    lender_alias: Alias
    account_type: Literal["credit_card", "credit_line", "personal_loan", "home_loan",
                          "auto_loan", "education_loan", "other_installment"]
    account_status: Literal["open", "closed"]
    opening_date: Day
    outstanding_balance_paise: Count
    credit_limit_paise: Count | None = None
    annual_interest_rate_pct: Annotated[float, Field(ge=0, allow_inf_nan=False)] | None = None
    overdue_amount_paise: Count | None = None
    minimum_payment_paise: Count | None = None
    emi_paise: Count | None = None
    next_payment_due_date: Day | None = None
    days_past_due: Count | None = None
    date_reported: Day | None = None

    @model_validator(mode="after")
    def check_terms(self):
        if self.credit_limit_paise is not None:
            if self.account_type not in REVOLVING_TYPES or self.credit_limit_paise == 0:
                raise ValueError("Credit limits apply only to revolving accounts and must be positive")
        for day in (self.date_reported, self.next_payment_due_date):
            if day and day < self.opening_date:
                raise ValueError("Account dates cannot precede opening")
        return self


class SnapshotInput(Schema):
    observation_date: Day
    bureau_name: Alias | None = None
    bureau_score: Count | None = None
    score_observation_date: Day | None = None
    monthly_repayment_budget_paise: Count | None = None
    enquiries_last_6_months: Count | None = None
    payment_history: PaymentHistory | None = None
    accounts: list[AccountInput]

    @model_validator(mode="after")
    def check_observation(self):
        if self.observation_date > date.today():
            raise ValueError("Observations cannot be in the future")
        if self.bureau_score is not None:
            if not self.bureau_name or not self.score_observation_date:
                raise ValueError("A score requires its bureau name and observation date")
            if "cibil" in self.bureau_name.casefold() and not 300 <= self.bureau_score <= 900:
                raise ValueError("CIBIL scores must be between 300 and 900")
        if self.score_observation_date and self.score_observation_date > self.observation_date:
            raise ValueError("Score date cannot follow observation")
        if len({a.account_key for a in self.accounts}) != len(self.accounts):
            raise ValueError("Account keys must be unique within an observation")
        for account in self.accounts:
            if (account.date_reported or account.opening_date) > self.observation_date:
                raise ValueError("Account opening and reporting must precede or match observation")
        return self


class AccountRead(AccountInput):
    id: int
    snapshot_id: int


class SnapshotRead(SnapshotInput):
    id: int
    profile_id: int
    source: Source
    accounts: list[AccountRead]


class ProfileCreate(Schema):
    display_name: Alias
    financial_goal: Goal
    initial_snapshot: SnapshotInput | None = None


class ProfilePatch(Schema):
    display_name: Alias | None = None
    financial_goal: Goal | None = None

    @model_validator(mode="after")
    def check_updates(self):
        if not self.model_fields_set or None in self.model_dump(exclude_unset=True).values():
            raise ValueError("Supply a non-null display name or financial goal")
        return self


class ProfileRead(Schema):
    id: int
    display_name: Alias
    financial_goal: Goal
    source: Source
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def include_utc_offset(cls, value):
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


class DemoTemplate(ProfileCreate):
    template_id: str
    source: Literal["synthetic"] = "synthetic"
    initial_snapshot: SnapshotInput


T = TypeVar("T")


class Result(BaseModel, Generic[T]):
    data: T


class FieldError(BaseModel):
    location: list[str | int]
    message: str


class ErrorDetail(BaseModel):
    code: str
    message: str
    fields: list[FieldError] | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail
