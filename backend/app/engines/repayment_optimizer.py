"""One budget, one snapshot and four hypothetical repayment scenarios."""
from dataclasses import replace
from fractions import Fraction

from ..schemas import REVOLVING_TYPES, SnapshotRead
from .credit_health import DEFAULT_RULES, Rules, payments, utilization
from .planning_contracts import Allocation, Comparison, Strategy, UtilizationView
from .recommendations import obligation_lower_bound

TRADEOFFS = {
    "obligations_first": "Reserve cash after observed requirements. Remaining balances may continue accruing interest.",
    "debt_avalanche": "Prioritize higher known APRs to reduce illustrative interest exposure. Smaller accounts may stay open longer.",
    "debt_snowball": "Prioritize smaller remaining balances to clear them sooner. Higher-rate balances may remain.",
    "utilization_optimizer": "Lower the highest covered revolving utilization. Interest rates do not determine this order.",
}
ASSUMPTIONS = [
    "One budget for the entire window. Only the next recorded due date is available for each account.",
    "Same-account arrears may be included in the scheduled payment. Confirm the contractual lower bound with lenders.",
    "Hypothetical balances assume payments reduce principal immediately, with no new spending, interest or fees. "
    "Only open revolving accounts receive extra payments because installment prepayment terms are unavailable.",
    "Monthly interest exposure uses known annual percentage rates divided by 12. Actual lender charges depend on "
    "billing rules, fees, taxes and payment timing.",
]


def minimax(balances, limits, budget):
    """Exact discrete minimax on accounts with a known limit."""
    if not balances or budget == 0:
        return {}
    if sum(balances.values()) <= budget:
        return balances.copy()
    # Distinct balance/limit ratios differ by at least 1 / max_limit**2.
    scale = max(limits.values()) ** 2 + 1
    low = -1
    high = max((b * scale + limits[k] - 1) // limits[k] for k, b in balances.items())
    while high - low > 1:
        middle = (low + high) // 2
        needed = sum(max(0, b - middle * limits[k] // scale) for k, b in balances.items())
        if needed <= budget:
            high = middle
        else:
            low = middle
    extra = {k: max(0, b - high * limits[k] // scale) for k, b in balances.items()}
    # A tie can leave spare paise. Further repayment preserves the optimal maximum.
    left = budget - sum(extra.values())
    for k in sorted(extra):
        more = min(left, balances[k] - extra[k])
        extra[k] += more
        left -= more
    return extra


def contractual_payments(accounts, rows, budget):
    required = {k: obligation_lower_bound(rows[k]) for k in accounts}
    paid = dict.fromkeys(accounts, 0)
    left = budget

    def cover(key, target):
        nonlocal left
        amount = min(target, accounts[key].outstanding_balance_paise) - paid[key]
        amount = min(left, max(0, amount))
        paid[key] += amount
        left -= amount

    for k in sorted(accounts, key=lambda k: (-(rows[k]["days_past_due"] or 0), k)):
        cover(k, rows[k]["overdue_amount_paise"] or 0)
    for k in sorted(accounts, key=lambda k: (rows[k]["next_payment_due_date"] or "9999-12-31", k)):
        cover(k, required[k])
    return required, paid


def extra_payments(name, eligible, accounts, capacity):
    if name == "obligations_first" or not capacity:
        return {}
    if name == "utilization_optimizer":
        limits = {k: accounts[k].credit_limit_paise for k in eligible if accounts[k].credit_limit_paise is not None}
        return minimax({k: eligible[k] for k in limits}, limits, capacity)
    if name == "debt_avalanche":
        order = sorted((k for k in eligible if accounts[k].annual_interest_rate_pct is not None),
                       key=lambda k: (-accounts[k].annual_interest_rate_pct, k))
    else:
        order = sorted(eligible, key=lambda k: (eligible[k], k))
    extra = {}
    for k in order:
        extra[k] = min(eligible[k], capacity)
        capacity -= extra[k]
    return extra


def ratios(snapshot, rules):
    metrics = utilization(snapshot, rules).metrics
    individual = {k: row["percent"] for k, row in metrics["accounts"].items()}
    return UtilizationView(individual_percent=individual, aggregate_percent=metrics["covered_percent"],
                           maximum_percent=max((v for v in individual.values() if v is not None), default=None),
                           covered_count=metrics["covered_count"], eligible_count=metrics["eligible_count"])


def monthly_interest(amount_paise, annual_rate_pct):
    if annual_rate_pct is None:
        return None
    return amount_paise * Fraction(str(annual_rate_pct)) / 1200


def strategy_result(name, snapshot, rules, budget, rows, required, paid, extra, issues, before):
    allocations, updated, cleared, missing_apr = [], [], [], []
    known_interest = Fraction()
    known_rates = 0
    for a in sorted(snapshot.accounts, key=lambda a: a.account_key):
        k = a.account_key
        additional = extra.get(k, 0)
        total = paid[k] + additional
        balance = a.outstanding_balance_paise - total
        updated.append(a.model_copy(update={"outstanding_balance_paise": balance}))
        if total and not balance:
            cleared.append(k)
        interest = monthly_interest(total, a.annual_interest_rate_pct)
        if interest is None:
            missing_apr.append(k)
        else:
            known_interest += interest
            known_rates += 1
        row = rows[k]
        scheduled = row["scheduled_amount_paise"] if row["due_in_window"] else None
        allocations.append(Allocation(account_key=k, before_balance_paise=a.outstanding_balance_paise,
            after_balance_paise=balance, reported_overdue_paise=row["overdue_amount_paise"],
            days_past_due=a.days_past_due, next_payment_due_date=a.next_payment_due_date,
            due_in_window=row["due_in_window"],
            upcoming_payment_paise=scheduled, known_obligation_paise=required[k], contractual_payment_paise=paid[k],
            discretionary_payment_paise=additional, remaining_known_obligation_paise=required[k]-paid[k],
            monthly_interest_reduction_paise=round(interest) if interest is not None else None))
    after = ratios(snapshot.model_copy(update={"accounts": updated}), rules)
    limitations = list(issues)
    if missing_apr:
        limitations.append("Interest exposure covers known APRs only. Avalanche skips unknown rates.")
    if after.covered_count < after.eligible_count:
        limitations.append("Utilization and its optimizer cover only open revolving accounts with known limits.")
    contracted, discretionary = sum(paid.values()), sum(extra.values())
    allocated = contracted + discretionary
    return Strategy(strategy=name, explanation=TRADEOFFS[name], conditional=bool(limitations),
        limitations=limitations, allocations=allocations, contractual_payment_paise=contracted,
        discretionary_payment_paise=discretionary, allocated_paise=allocated, unallocated_paise=budget-allocated,
        remaining_known_obligations_paise=sum(required.values())-contracted,
        budget_shortfall_paise=max(0, sum(required.values())-budget), before_utilization=before,
        after_utilization=after, estimated_monthly_interest_reduction_paise=round(known_interest) if known_rates else None,
        missing_apr_keys=missing_apr, hypothetically_cleared_keys=cleared)


def compare(snapshot: SnapshotRead, budget_paise: int, horizon_days: int = 30, rules: Rules = DEFAULT_RULES) -> Comparison:
    if type(budget_paise) is not int or budget_paise < 0:
        raise ValueError("Supply a nonnegative integer budget in paise")
    if type(horizon_days) is not int or not 1 <= horizon_days <= 365:
        raise ValueError("Choose a horizon from 1 to 365 days")
    payment = payments(snapshot, replace(rules, due_days=horizon_days)).metrics
    rows = payment["accounts"]
    accounts = {a.account_key: a for a in snapshot.accounts}
    required, paid = contractual_payments(accounts, rows, budget_paise)
    known = sum(required.values())
    remaining = known - sum(paid.values())
    capacity = 0 if remaining else budget_paise - known
    shortfall = max(0, known - budget_paise)
    issues = list(payment["issues"])
    overlap = sorted(k for k, r in rows.items() if r["overdue_amount_paise"] and r["due_in_window"])
    if overlap:
        issues.append("Confirm how much of each scheduled payment includes reported arrears.")
    if any(required[k] > a.outstanding_balance_paise for k, a in accounts.items()):
        issues.append("A reported obligation exceeds its balance. Verify the payable amount before allocating extra.")
    if horizon_days > 30:
        issues.append("Later billing cycles may introduce additional obligations beyond the next reported due date.")
    eligible = {k: a.outstanding_balance_paise-paid[k] for k, a in accounts.items()
                if a.account_status == "open" and a.account_type in REVOLVING_TYPES and a.outstanding_balance_paise > paid[k]}
    before = ratios(snapshot, rules)
    strategies = [strategy_result(name, snapshot, rules, budget_paise, rows, required, paid,
                  extra_payments(name, eligible, accounts, capacity), issues, before) for name in TRADEOFFS]
    guidance = "Confirm billed amounts and reserve living expenses before using any discretionary capacity."
    if remaining:
        guidance = "Contact the affected lenders before payment deadlines to confirm amounts and discuss manageable terms."
    assessment = "shortfall" if shortfall else "conditional" if issues else "known_obligations_covered"
    return Comparison(profile_id=snapshot.profile_id, snapshot_id=snapshot.id, source=snapshot.source,
        assessment=assessment,
        observation_date=snapshot.observation_date, budget_paise=budget_paise, horizon_days=horizon_days,
        known_contractual_obligations_paise=known, budget_shortfall_paise=shortfall,
        discretionary_capacity_paise=capacity, potentially_overlapping_keys=overlap, obligation_data_issues=issues,
        guidance=guidance, assumptions=ASSUMPTIONS, strategies=strategies)
