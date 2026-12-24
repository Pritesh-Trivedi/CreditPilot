from dataclasses import replace
from datetime import date
from typing import Annotated

from pydantic import Field
from fractions import Fraction

from ..schemas import Count, REVOLVING_TYPES, Schema, SnapshotRead, Source
from .credit_health import Rules, payments
from .planning_contracts import UtilizationView
from .recommendations import obligation_lower_bound
from .repayment_optimizer import monthly_interest, ratios


class UtilizationRequest(Schema):
    horizon_days: Annotated[int, Field(strict=True, ge=1, le=365)] | None = None
    repayments_paise: dict[str, Count]
    budget_paise: Count | None = None


class BalanceChange(Schema):
    account_key: str
    before_balance_paise: int
    repayment_paise: int
    after_balance_paise: int
    monthly_interest_reduction_paise: int | None


class UtilizationSimulation(Schema):
    profile_id: int
    snapshot_id: int
    source: Source
    observation_date: date
    budget_paise: int | None
    known_contractual_reserve_paise: int
    discretionary_capacity_paise: int | None
    total_custom_repayment_paise: int
    balances: list[BalanceChange]
    before_utilization: UtilizationView
    after_utilization: UtilizationView
    monthly_interest_reduction_paise: int | None
    missing_apr_keys: list[str]
    limitations: list[str]


class InvalidRepayment(ValueError):
    def __init__(self, message, account_key=None):
        super().__init__(message)
        self.account_key = account_key


def simulate(snapshot: SnapshotRead, request: UtilizationRequest, rules: Rules) -> UtilizationSimulation:
    accounts = {a.account_key: a for a in snapshot.accounts}
    if request.horizon_days is not None:
        rules = replace(rules, due_days=request.horizon_days)
    payment = payments(snapshot, rules).metrics
    required = {k: obligation_lower_bound(row) for k, row in payment["accounts"].items()}
    reserve = sum(required.values())
    budget = snapshot.monthly_repayment_budget_paise if request.budget_paise is None else request.budget_paise
    capacity = None if budget is None else max(0, budget - reserve)
    inconsistent = any(required[k] > a.outstanding_balance_paise for k, a in accounts.items())
    if inconsistent:
        capacity = 0
    total = sum(request.repayments_paise.values())
    for key, amount in request.repayments_paise.items():
        a = accounts.get(key)
        if a is None or a.account_type not in REVOLVING_TYPES or a.account_status != "open":
            raise InvalidRepayment("Select an open revolving account from this snapshot", key)
        if amount > max(0, a.outstanding_balance_paise - required[key]):
            raise InvalidRepayment("Extra repayment exceeds the balance available after contractual payments", key)
    if total and inconsistent:
        raise InvalidRepayment("Confirm reported obligations that exceed an account balance before extra repayment")

    if capacity is not None and total > capacity:
        raise InvalidRepayment("Extra repayments exceed the budget remaining after known obligations")

    balances, updated, missing = [], [], []
    exposure = Fraction()
    covered = 0
    for key, account in sorted(accounts.items()):
        amount = request.repayments_paise.get(key, 0)
        after = account.outstanding_balance_paise - amount
        change = monthly_interest(amount, account.annual_interest_rate_pct)
        if change is not None:
            exposure += change
            covered += 1
        else:
            missing.append(key)
        balances.append(BalanceChange(account_key=key, before_balance_paise=account.outstanding_balance_paise,
            repayment_paise=amount, after_balance_paise=after,
            monthly_interest_reduction_paise=round(change) if change is not None else None))
        updated.append(account.model_copy(update={"outstanding_balance_paise": after}))
    return UtilizationSimulation(profile_id=snapshot.profile_id, snapshot_id=snapshot.id, source=snapshot.source,
        observation_date=snapshot.observation_date, budget_paise=budget, known_contractual_reserve_paise=reserve,
        discretionary_capacity_paise=capacity, total_custom_repayment_paise=total, balances=balances,
        before_utilization=ratios(snapshot, rules), after_utilization=ratios(snapshot.model_copy(update={"accounts": updated}), rules),
        monthly_interest_reduction_paise=round(exposure) if covered else None, missing_apr_keys=missing,
        limitations=["Only submitted extra payments change the hypothetical balances. Contractual amounts are reserved separately.",
                     "Known obligations assume overlap within each account. Confirm actual billed amounts.",
                     "Percentages cover reported limits. Exposure changes cover known APRs divided by 12, assuming immediate principal "
                     "reduction and no new spending, fees or interest. Actual charges depend on billing and timing.",
                     *payment["issues"]])
