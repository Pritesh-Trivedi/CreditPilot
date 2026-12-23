from datetime import date, datetime

from sqlalchemy import ForeignKey, JSON, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class Profile(Base):
    __tablename__ = "profiles"

    id: Mapped[int] = mapped_column(primary_key=True)
    display_name: Mapped[str]
    source: Mapped[str]
    financial_goal: Mapped[str]
    session_id: Mapped[str | None] = mapped_column(default=None, index=True)
    created_at: Mapped[datetime] = mapped_column(default=datetime.utcnow)


class CreditSnapshot(Base):
    __tablename__ = "credit_snapshots"
    __table_args__ = (UniqueConstraint("profile_id", "observation_date"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("profiles.id"))
    profile: Mapped[Profile] = relationship()
    observation_date: Mapped[date]
    bureau_score: Mapped[int | None]
    bureau_name: Mapped[str | None]
    score_observation_date: Mapped[date | None]
    monthly_repayment_budget_paise: Mapped[int | None]
    enquiries_last_6_months: Mapped[int | None]
    payment_history: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    accounts: Mapped[list["AccountSnapshot"]] = relationship(order_by="AccountSnapshot.id")
    analysis_context: Mapped["AnalysisContext"] = relationship()

    @property
    def source(self):
        return self.profile.source


class AnalysisContext(Base):
    __tablename__ = "analysis_contexts"

    snapshot_id: Mapped[int] = mapped_column(ForeignKey("credit_snapshots.id"), primary_key=True)
    financial_goal: Mapped[str]
    thresholds: Mapped[dict] = mapped_column(JSON)


class AccountSnapshot(Base):
    __tablename__ = "account_snapshots"
    __table_args__ = (UniqueConstraint("snapshot_id", "account_key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    snapshot_id: Mapped[int] = mapped_column(ForeignKey("credit_snapshots.id"))
    account_key: Mapped[str]
    lender_alias: Mapped[str]
    account_type: Mapped[str]
    account_status: Mapped[str]
    opening_date: Mapped[date]
    outstanding_balance_paise: Mapped[int]
    credit_limit_paise: Mapped[int | None]
    annual_interest_rate_pct: Mapped[float | None]
    overdue_amount_paise: Mapped[int | None]
    minimum_payment_paise: Mapped[int | None]
    emi_paise: Mapped[int | None]
    next_payment_due_date: Mapped[date | None]
    days_past_due: Mapped[int | None]
    date_reported: Mapped[date | None]


class ActionProgress(Base):
    __tablename__ = "action_progress"
    __table_args__ = (UniqueConstraint("profile_id", "action_key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("profiles.id"))
    action_key: Mapped[str]
    status: Mapped[str]
    completed_at: Mapped[datetime | None]
