"""Build an ordered plan. All monetary comparisons use integer paise."""
from .contracts import Action, ActionPlan, Analysis

GUIDANCE = "https://www.cibil.com/blog/all-you-need-to-know-about-cibil-score"
REPORT = "https://www.cibil.com/blog/walk-through-reading-accounts-enquiries-sections-in-your-cibil-report"
DISPUTE = "https://www.cibil.com/faq/loan-rejections-disputes"
HISTORY = "https://www.cibil.com/blog/what-is-cibil-score"


def obligation_lower_bound(row):
    """The scheduled payment can already include arrears on this account."""
    return max(row["overdue_amount_paise"] or 0,
               (row["scheduled_amount_paise"] or 0) if row["due_in_window"] else 0)


def capacity(payment, revolving, budget):
    contractual = combined = 0
    for key, row in payment["accounts"].items():
        # The reported minimum may already include arrears. Compare lower bounds.
        obligation = obligation_lower_bound(row)
        contractual += obligation
        target = revolving.get(key, {}).get("hypothetical_target_paise")
        combined += max(obligation, target or 0)
    return {"monthly_budget_paise": budget, "contractual_lower_bound_paise": contractual,
            "payment_data_issues": payment["issues"],
            "with_targets_lower_bound_paise": combined,
            "contractual_shortfall_at_least_paise": None if budget is None else max(0, contractual - budget),
            "with_targets_shortfall_at_least_paise": None if budget is None else max(0, combined - budget),
            "basis": "Lower bounds assume overlapping payments on the same account. "
                     "Confirm billed amounts and essential expenses before deciding what is affordable."}


def amount_if_known(rows, keys, field):
    values = [rows[key][field] for key in keys]
    return None if None in values else sum(values)


def recommend(analysis: Analysis, goal: str, budget: int | None) -> ActionPlan:
    factors = analysis.factors
    payment = factors["payment_history"].metrics
    util = factors["credit_utilization"].metrics
    rows = payment["accounts"]
    limits = util["accounts"]
    shared = capacity(payment, limits, budget)
    actions = []

    def add(category, priority, title, reason, evidence, step, when, keys, reference, target=None):
        actions.append(Action(action_key=f"{analysis.snapshot_id}.{category}", category=category,
                              priority=priority, title=title, explanation=f"{reason} Your stated goal: {goal}",
                              evidence=evidence, suggested_action=step, target_amount_paise=target,
                              timeframe=when, affected_account_keys=sorted(keys), research_reference=reference))

    overdue = payment["overdue_keys"]
    if overdue:
        amount = amount_if_known(rows, overdue, "overdue_amount_paise")
        if any(rows[k]["days_past_due"] and not rows[k]["overdue_amount_paise"] for k in overdue):
            amount = None
        add("overdue", 1, "Confirm and address overdue payments",
            f"{len(overdue)} accounts show an overdue amount or positive days past due.",
            {k: rows[k] for k in overdue}, "Ask each lender for the current amount to bring the account "
            "up to date and discuss a manageable arrangement if needed.", "As soon as possible", overdue,
            GUIDANCE, amount)

    upcoming = payment["upcoming_keys"]
    if upcoming:
        step = "Check each statement and set a reminder for its due date."
        if shared["contractual_shortfall_at_least_paise"]:
            step += " Required payments exceed the stated budget. Contact lenders before the due dates."
        add("upcoming", 2, "Prepare for upcoming payments",
            f"{len(upcoming)} accounts have a payment due in the observation window.",
            {k: rows[k] for k in upcoming}, step, "Before each listed due date", upcoming, GUIDANCE,
            amount_if_known(rows, upcoming, "scheduled_amount_paise"))

    if factors["payment_history"].status == "missed_payments":
        add("payment_routine", 3, "Review earlier missed payments", "The 12-month summary includes late payments.",
            payment["summary"], "Check which due dates were missed and set a reminder for the next cycle.",
            "This billing cycle", [], GUIDANCE)

    high = {k: v for k, v in limits.items() if v["hypothetical_target_paise"]}
    if high:
        step = "Protect essential expenses and contractual payments first. Recheck balances before any extra repayment."
        if shared["with_targets_shortfall_at_least_paise"]:
            step += " The hypothetical targets exceed this month's capacity."
        add("utilization", 4, "Review revolving balances",
            f"{len(high)} accounts exceed the {util['target_percent']}% application target.",
            {"accounts": high, "target_percent": util["target_percent"], "hypothetical": True,
             "with_targets_shortfall_at_least_paise": shared["with_targets_shortfall_at_least_paise"]},
            step, "After confirming contractual obligations", high, GUIDANCE,
            sum(v["hypothetical_target_paise"] for v in high.values()))

    enquiries = factors["credit_enquiries"]
    if enquiries.status == "frequent":
        add("enquiries", 5, "Review recent credit applications",
            f"The observation lists {enquiries.metrics['count']} lender enquiries in six months.",
            enquiries.metrics, "Match enquiries to your applications and review your need before applying again.",
            "Before your next application", [], REPORT)

    age = factors["credit_age"]
    if age.status == "short_history":
        add("build_history", 6, "Build a payment record on existing accounts",
            f"The oldest observed account has {age.metrics['oldest_months']} completed months of history.",
            age.metrics, "Track bills on your existing accounts and pay by the due dates.",
            "Each billing cycle", age.affected_account_keys, HISTORY)

    quality = factors["data_completeness"]
    if quality.status != "complete":
        add("review_data", 7, "Check the incomplete or inconsistent records",
            quality.explanation, quality.metrics, "Compare the flagged fields with statements and your credit report. "
            "Ask the lender about discrepancies before submitting a correction.", "Before making a repayment decision",
            quality.affected_account_keys, DISPUTE)

    if factors["payment_history"].status == "on_time" and all(a.category == "upcoming" for a in actions):
        add("maintain", 8, "Maintain your payment routine", "Reported payments were on time during the summary window.",
            payment["summary"], "Keep payment reminders active and review your next statement.",
            "Next billing cycle", list(rows), GUIDANCE)
    return ActionPlan(snapshot_id=analysis.snapshot_id, profile_id=analysis.profile_id, source=analysis.source,
                      financial_goal=goal, capacity=shared, actions=sorted(actions, key=lambda a: (a.priority, a.action_key)))
