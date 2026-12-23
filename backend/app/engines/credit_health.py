"""Deterministic application rules, evaluated at the observation date."""
from dataclasses import asdict, dataclass

from ..schemas import REVOLVING_TYPES, SnapshotRead
from .contracts import Analysis, Factor


@dataclass(frozen=True)
class Rules:
    healthy_pct: int = 30
    moderate_pct: int = 50
    high_pct: int = 75
    due_days: int = 30
    frequent_enquiries: int = 3
    thin_months: int = 12

    def __post_init__(self):
        if not 0 < self.healthy_pct < self.moderate_pct < self.high_pct < 100:
            raise ValueError("Utilization thresholds must ascend between zero and 100")
        if min(self.due_days, self.frequent_enquiries, self.thin_months) < 1:
            raise ValueError("Observation thresholds must be positive")


DEFAULT_RULES = Rules()


def factor(key, status, metrics, explanation, accounts, completeness):
    return Factor(factor_id=key, status=status, metrics=metrics, explanation=explanation,
                  affected_account_keys=sorted(set(accounts)), data_completeness=completeness)


def band(balance, limit, rules):
    for threshold, name in [(rules.healthy_pct, "healthy"), (rules.moderate_pct, "moderate"),
                            (rules.high_pct, "high"), (100, "very_high")]:
        if balance * 100 <= threshold * limit:
            return name
    return "over_limit"


def utilization(snapshot, rules):
    rows, missing = {}, []
    balance = limit = 0
    for a in snapshot.accounts:
        if a.account_type not in REVOLVING_TYPES or a.account_status != "open":
            continue
        b, cap = a.outstanding_balance_paise, a.credit_limit_paise
        row = {"balance_paise": b, "limit_paise": cap, "percent": None, "status": "unknown",
               "hypothetical_target_paise": None}
        if cap is None:
            missing.append(a.account_key)
        else:
            balance += b
            limit += cap
            row.update(percent=round(100 * b / cap, 2), status=band(b, cap, rules),
                       hypothetical_target_paise=max(0, b - cap * rules.healthy_pct // 100))
        rows[a.account_key] = row
    coverage = "complete" if limit else "not_applicable"
    if missing or not snapshot.accounts:
        coverage = "partial" if limit else "missing"
    known_band = band(balance, limit, rules) if limit else None
    status = known_band if coverage == "complete" else coverage
    return factor("credit_utilization", status, {
        "accounts": rows, "eligible_count": len(rows), "covered_count": len(rows) - len(missing),
        "missing_limit_keys": sorted(missing), "covered_balance_paise": balance if limit else None,
        "covered_limit_paise": limit or None, "covered_percent": round(100 * balance / limit, 2) if limit else None,
        "covered_band": known_band, "target_percent": rules.healthy_pct,
    }, f"Known limits cover {len(rows)-len(missing)} of {len(rows)} open revolving accounts. "
       "The percentage uses only those accounts.", rows, coverage)


def payments(snapshot, rules):
    rows, issues, overdue, upcoming = {}, [], [], []
    for a in snapshot.accounts:
        key = a.account_key
        amount = a.minimum_payment_paise if a.account_type in REVOLVING_TYPES else a.emi_paise
        age = (a.next_payment_due_date - snapshot.observation_date).days if a.next_payment_due_date else None
        due_soon = age is not None and 0 <= age <= rules.due_days and amount != 0
        owing = bool(a.overdue_amount_paise or a.days_past_due)
        if owing:
            overdue.append(key)
        if due_soon:
            upcoming.append(key)
        if a.days_past_due is None or a.overdue_amount_paise is None:
            issues.append(f"{key}: missing arrears details")
        if (a.outstanding_balance_paise or amount or due_soon) and (age is None or amount is None or age < 0):
            issues.append(f"{key}: confirm payment schedule")
        if (a.days_past_due == 0 and a.overdue_amount_paise) or (a.days_past_due and a.overdue_amount_paise == 0):
            issues.append(f"{key}: check overdue amount against DPD")
        if a.account_status == "closed" and a.outstanding_balance_paise:
            issues.append(f"{key}: confirm balance on closed account")
        rows[key] = {"overdue_amount_paise": a.overdue_amount_paise, "days_past_due": a.days_past_due,
                     "next_payment_due_date": a.next_payment_due_date.isoformat() if a.next_payment_due_date else None,
                     "scheduled_amount_paise": amount, "due_in_window": due_soon}
    history = snapshot.payment_history
    if history is None:
        issues.append("Missing 12-month payment summary")
    if not rows:
        issues.append("No account observations")
    coverage = "partial" if issues else "complete"
    if not history and not rows:
        coverage = "missing"
    if overdue:
        status = "overdue"
    elif history and history.payments_on_time < history.payments_due:
        status = "missed_payments"
    elif coverage != "complete" or history is None or not history.payments_due:
        status = "insufficient_evidence"
    else:
        status = "on_time"
    metrics = {"accounts": rows, "summary": history.model_dump() if history else None, "issues": issues,
               "overdue_keys": sorted(overdue), "upcoming_keys": sorted(upcoming), "window_days": rules.due_days}
    return factor("payment_history", status, metrics,
                  f"{len(overdue)} accounts show arrears and {len(upcoming)} have a payment due "
                  f"within {rules.due_days} days of the observation.", rows, coverage)


def completed_months(opened, day):
    return (day.year - opened.year) * 12 + day.month - opened.month - int(day.day < opened.day)


def credit_age(snapshot, rules):
    ages = {}
    day = snapshot.observation_date
    for a in snapshot.accounts:
        opened = a.opening_date
        ages[a.account_key] = completed_months(opened, day)
    oldest = max(ages.values(), default=None)
    status = "unknown" if oldest is None else "short_history" if oldest < rules.thin_months else "established"
    return factor("credit_age", status, {"months_by_account": ages, "oldest_months": oldest,
                  "average_months": round(sum(ages.values()) / len(ages), 2) if ages else None},
                  "Age uses completed months from each opening date through the observation date.",
                  ages, "complete" if ages else "missing")


def enquiries(snapshot, rules):
    count = snapshot.enquiries_last_6_months
    status = "unknown" if count is None else "frequent" if count >= rules.frequent_enquiries else "observed"
    return factor("credit_enquiries", status, {"count": count, "window_months": 6},
                  "The six-month count covers lender enquiries reported in this observation.",
                  [], "missing" if count is None else "complete")


def credit_mix(snapshot):
    exposure = {key: 0 for key in ("revolving", "installment", "typically_secured",
                                   "typically_unsecured", "security_unknown")}
    keys = []
    for a in snapshot.accounts:
        if a.account_status == "closed" and not a.outstanding_balance_paise:
            continue
        keys.append(a.account_key)
        form = "revolving" if a.account_type in REVOLVING_TYPES else "installment"
        security = {"home_loan": "typically_secured", "auto_loan": "typically_secured",
                    "personal_loan": "typically_unsecured"}.get(a.account_type, "security_unknown")
        exposure[form] += a.outstanding_balance_paise
        exposure[security] += a.outstanding_balance_paise
    return factor("credit_mix", "descriptive" if keys else "no_exposure",
                  {"balance_paise_by_group": exposure if snapshot.accounts else None},
                  "Balances are grouped separately by structure and typical security. "
                  "Collateral is not recorded.", keys, "complete" if snapshot.accounts else "missing")


def completeness(snapshot, factors):
    issues = list(factors["payment_history"].metrics["issues"])
    missing_limits = factors["credit_utilization"].metrics["missing_limit_keys"]
    issues.extend(f"{key}: missing revolving limit" for key in missing_limits)
    if snapshot.enquiries_last_6_months is None:
        issues.append("Missing enquiry count")
    if snapshot.monthly_repayment_budget_paise is None:
        issues.append("Missing repayment budget")
    keys = [a.account_key for a in snapshot.accounts if any(i.startswith(a.account_key + ":") for i in issues)]
    status = "partial" if issues else "complete"
    if all(f.data_completeness == "missing" for f in factors.values()):
        status = "missing"
    return factor("data_completeness", status, {"issues": issues, "bureau_score_reported": snapshot.bureau_score is not None},
                  f"{len(issues)} items to check in the observations used by these rules.", keys, status)


def analyze(snapshot: SnapshotRead, rules: Rules = DEFAULT_RULES) -> Analysis:
    factors = {f.factor_id: f for f in (payments(snapshot, rules), utilization(snapshot, rules),
              credit_age(snapshot, rules), enquiries(snapshot, rules), credit_mix(snapshot))}
    factors["data_completeness"] = completeness(snapshot, factors)
    return Analysis(snapshot_id=snapshot.id, profile_id=snapshot.profile_id, source=snapshot.source,
                    observation_date=snapshot.observation_date, thresholds=asdict(rules), factors=factors)
