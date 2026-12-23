from datetime import timedelta

from .contracts import ActionPlan, Analysis
from .planning_contracts import Milestone, Roadmap, Strategy


def rupees(paise):
    whole, fraction = divmod(paise, 100)
    return f"₹{whole:,}.{fraction:02d}"


def roadmap(analysis: Analysis, plan: ActionPlan, scenario: Strategy | None = None) -> Roadmap:
    """Schedule checks against future statements without forecasting their contents."""
    capacity = plan.capacity
    budget = capacity["monthly_budget_paise"]
    shortfall = capacity["contractual_shortfall_at_least_paise"]
    obligations = capacity["contractual_lower_bound_paise"]
    util = analysis.factors["credit_utilization"].metrics
    categories = {a.category for a in plan.actions}
    early = {"overdue", "upcoming", "payment_routine", "review_data"}
    first = [a for a in plan.actions if a.category in early]
    second = [a for a in plan.actions if a.category not in early]

    def steps(actions):
        return [("Verify the reported completion against a statement: " + a.title)
                if a.status == "user_completed" else a.suggested_action for a in actions]

    immediate = steps(first)
    if shortfall:
        immediate.insert(0, f"Discuss the funding gap of at least {rupees(shortfall)} with the affected lenders.")
    elif budget is None:
        immediate.insert(0, "Record an affordable repayment budget before comparing payment scenarios.")
    else:
        immediate.append(f"Compare at least {rupees(obligations)} due with your {rupees(budget)} budget.")
    follow_up = steps(second)
    if "utilization" in categories:
        follow_up.insert(0, f"Compare the next statement with the covered utilization baseline of {util['covered_percent']}%.")
    if shortfall:
        follow_up.insert(0, "Recheck lender arrangements and the remaining shortfall before any extra repayment.")
    if scenario is not None:
        follow_up.append(f"Compare actual receipts with the selected {scenario.strategy.replace('_', ' ')} "
                         f"scenario: {rupees(scenario.contractual_payment_paise)} for obligations and "
                         f"{rupees(scenario.discretionary_payment_paise)} in additional payments. "
                         "This comparison uses the original budget once.")
    if not follow_up:
        follow_up.append("Reconcile the next available statement with the payment record.")

    if "enquiries" in categories:
        final_check = "Reconcile each listed lender enquiry with an application and record unresolved entries."
    elif "build_history" in categories:
        final_check = "Count recorded due dates and on-time payments since the baseline using available statements."
    elif "utilization" in categories:
        final_check = "Compare each covered card's updated balance and limit with its original statement."
    else:
        final_check = "Compare the current contractual commitments and affordable budget with your baseline."

    def milestone(day, target, actions, dependencies, checkpoint, linked):
        return Milestone(day=day, review_date=analysis.observation_date + timedelta(days=day), target=target,
                         suggested_actions=actions, depends_on=dependencies, review_checkpoint=checkpoint,
                         linked_action_keys=[a.action_key for a in linked])

    final_actions = [final_check, "Record a new dated snapshot when updated observations are available."]
    if "overdue" in categories:
        final_actions.insert(0, "Verify each original overdue amount and days past due against lender records.")

    milestones = [
        milestone(30, "Reconcile every reported payment due within the window with its lender statement.",
                  immediate, ["Baseline snapshot and current lender statements"],
                  "Check receipts, due dates and lender responses. Address due dates before the review date.", first),
        milestone(60, "Reconcile one new statement cycle and record the status of each follow-up action.",
                  follow_up, ["Day 30 payment reconciliation", "Updated balances, limits and budget"],
                  "Record observed results and rerun the comparison with currently available funds.", second),
        milestone(90, f"Document progress toward your stated goal — {plan.financial_goal}",
                  final_actions,
                  ["Day 60 review", "Fresh account evidence"],
                  "Compare the two observations and carry unresolved actions into the next review.", plan.actions),
    ]
    return Roadmap(profile_id=analysis.profile_id, snapshot_id=analysis.snapshot_id, source=analysis.source,
                   observation_date=analysis.observation_date, financial_goal=plan.financial_goal, budget_paise=budget,
                   contractual_lower_bound_paise=obligations, shortfall_at_least_paise=shortfall,
                   recommendations=plan.actions, selected_strategy=scenario.strategy if scenario else None,
                   milestones=milestones)
