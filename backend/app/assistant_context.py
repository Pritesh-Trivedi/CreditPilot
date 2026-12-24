from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from .assistant_contracts import AssistantRequest, EvidenceItem
from .engines.contracts import ActionPlan, Analysis
from .engines.credit_health import Rules, analyze
from .engines.loan_savings import LoanComparison, compare_loans
from .engines.planning_contracts import Comparison, Roadmap
from .engines.recommendations import recommend
from .engines.repayment_optimizer import compare
from .engines.roadmap import roadmap
from .engines.utilization_simulator import InvalidRepayment, UtilizationRequest, UtilizationSimulation, simulate
from .insights import with_progress
from .models import CreditSnapshot, Profile
from .schemas import SnapshotRead
from .services import MissingResource, get_profile


def format_inr_paise(paise: int | None) -> str:
    if paise is None:
        return "Not set"
    sign = "-" if paise < 0 else ""
    abs_paise = abs(paise)
    rupees, rem = divmod(abs_paise, 100)
    s = str(rupees)
    if len(s) > 3:
        last3 = s[-3:]
        rest = s[:-3]
        groups = []
        while len(rest) > 2:
            groups.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.append(rest)
        s = ",".join(reversed(groups)) + "," + last3
    if rem:
        return f"{sign}₹{s}.{rem:02d}"
    return f"{sign}₹{s}"


def format_percent(value: float | None) -> str:
    return "Unavailable" if value is None else f"{value}%"


@dataclass
class BuiltAssistantContext:
    profile: Profile
    snapshot: SnapshotRead | None
    analysis: Analysis | None
    action_plan: ActionPlan | None
    comparison: Comparison | None
    roadmap_data: Roadmap | None
    custom_simulation: UtilizationSimulation | None
    custom_simulation_error: str | None
    loan_comparison: LoanComparison | None
    evidence_catalog: dict[str, EvidenceItem]
    anonymized_payload: dict


def _resolve_snapshot(session: Session, profile_id: int, snapshot_id: int | None) -> CreditSnapshot | None:
    if snapshot_id is not None:
        row = session.scalar(
            select(CreditSnapshot).where(
                CreditSnapshot.id == snapshot_id,
                CreditSnapshot.profile_id == profile_id,
            )
        )
        if row is None:
            raise MissingResource("Snapshot not found for profile")
        return row
    return session.scalar(
        select(CreditSnapshot)
        .where(CreditSnapshot.profile_id == profile_id)
        .order_by(CreditSnapshot.observation_date.desc(), CreditSnapshot.id.desc())
    )


def build_assistant_context(
    session: Session,
    profile_id: int,
    req: AssistantRequest,
    default_rules: Rules,
) -> BuiltAssistantContext:
    profile = get_profile(session, profile_id)
    row = _resolve_snapshot(session, profile_id, req.snapshot_id)

    evidence: dict[str, EvidenceItem] = {}
    analysis: Analysis | None = None
    action_plan: ActionPlan | None = None
    comparison: Comparison | None = None
    roadmap_data: Roadmap | None = None
    custom_sim: UtilizationSimulation | None = None
    custom_sim_error: str | None = None
    loan_comp: LoanComparison | None = None
    snapshot_read: SnapshotRead | None = None

    if row is not None:
        snapshot_read = SnapshotRead.model_validate(row)
        rules = Rules(**row.analysis_context.thresholds) if row.analysis_context else default_rules
        goal = row.analysis_context.financial_goal if row.analysis_context else profile.financial_goal

        analysis = analyze(snapshot_read, rules)
        action_plan = with_progress(session, recommend(analysis, goal, row.monthly_repayment_budget_paise))

        # Bureau score evidence (explicitly preserve null/unknown)
        if snapshot_read.bureau_score is not None:
            evidence["bureau_score"] = EvidenceItem(
                id="bureau_score",
                label=f"Reported {snapshot_read.bureau_name or 'Bureau'} score",
                value=f"{snapshot_read.bureau_score} (as of {snapshot_read.score_observation_date})",
                route="/overview",
            )
        else:
            evidence["bureau_score"] = EvidenceItem(
                id="bureau_score",
                label="Reported bureau score",
                value="Unreported / Unknown",
                route="/overview",
            )

        util_metrics = analysis.factors["credit_utilization"].metrics
        cov_pct = util_metrics.get("covered_percent")
        util_status_label = analysis.factors["credit_utilization"].status.replace("_", " ")
        evidence["revolving_utilization"] = EvidenceItem(
            id="revolving_utilization",
            label="Revolving utilization",
            value=f"{cov_pct}% ({util_status_label})"
            if cov_pct is not None
            else "Unknown (missing limits)",
            route="/health",
        )

        pay_metrics = analysis.factors["payment_history"].metrics
        overdue_keys = pay_metrics.get("overdue_keys", [])
        upcoming_keys = pay_metrics.get("upcoming_keys", [])
        evidence["payment_history"] = EvidenceItem(
            id="payment_history",
            label="Payment history",
            value=f"{len(overdue_keys)} overdue · {len(upcoming_keys)} due in {pay_metrics.get('window_days', 30)}d",
            route="/health",
        )

        budget_paise = (
            req.scenario_budget_paise
            if req.scenario_budget_paise is not None
            else row.monthly_repayment_budget_paise
        )
        obligations_paise = action_plan.capacity.get("contractual_lower_bound_paise", 0)
        if budget_paise is not None:
            comparison = compare(snapshot_read, budget_paise, req.scenario_horizon_days, rules)
            obligations_paise = comparison.known_contractual_obligations_paise

        evidence["contractual_obligations"] = EvidenceItem(
            id="contractual_obligations",
            label="Known contractual obligations",
            value=format_inr_paise(int(obligations_paise)),
            route="/repayment-lab",
        )
        evidence["monthly_budget"] = EvidenceItem(
            id="monthly_budget",
            label=f"Budget for {req.scenario_horizon_days} days",
            value=format_inr_paise(budget_paise),
            route="/repayment-lab",
        )
        if comparison is not None:
            evidence["discretionary_capacity"] = EvidenceItem(
                id="discretionary_capacity",
                label="Discretionary capacity",
                value=format_inr_paise(comparison.discretionary_capacity_paise),
                route="/repayment-lab",
            )
            if comparison.budget_shortfall_paise > 0:
                evidence["funding_gap"] = EvidenceItem(
                    id="funding_gap",
                    label="Contractual funding gap",
                    value=format_inr_paise(comparison.budget_shortfall_paise),
                    route="/repayment-lab",
                )
            for strat in comparison.strategies:
                after_max = strat.after_utilization.maximum_percent
                after_agg = strat.after_utilization.aggregate_percent
                int_red = strat.estimated_monthly_interest_reduction_paise
                evidence[f"strategy_{strat.strategy}"] = EvidenceItem(
                    id=f"strategy_{strat.strategy}",
                    label=strat.strategy.replace("_", " ").title(),
                    value=(
                        f"Extra {format_inr_paise(strat.discretionary_payment_paise)} · "
                        f"Highest {format_percent(after_max)} · Overall {format_percent(after_agg)} · "
                        f"Est. interest saved/mo {format_inr_paise(int_red)}"
                    ),
                    route="/repayment-lab",
                )

            selected_strat = None
            if req.selected_strategy is not None:
                selected_strat = next(
                    (s for s in comparison.strategies if s.strategy == req.selected_strategy), None
                )
            roadmap_data = roadmap(analysis, action_plan, selected_strat)
        else:
            roadmap_data = roadmap(analysis, action_plan, None)

        top = next((a for a in action_plan.actions if a.status == "pending"), None)
        if top:
            evidence["top_action"] = EvidenceItem(
                id="top_action",
                label="Top priority action",
                value=f"{top.title} ({format_inr_paise(top.target_amount_paise)})"
                if top.target_amount_paise is not None
                else top.title,
                route="/improve",
            )

        if req.custom_repayments_paise is not None:
            try:
                custom_sim = simulate(
                    snapshot_read,
                    UtilizationRequest(
                        repayments_paise=req.custom_repayments_paise,
                        horizon_days=req.scenario_horizon_days,
                        budget_paise=req.scenario_budget_paise,
                    ),
                    rules,
                )
                evidence["custom_sim_utilization"] = EvidenceItem(
                    id="custom_sim_utilization",
                    label="Custom simulation utilization",
                    value=(
                        f"{format_percent(custom_sim.before_utilization.aggregate_percent)} → "
                        f"{format_percent(custom_sim.after_utilization.aggregate_percent)} "
                        f"(Extra {format_inr_paise(custom_sim.total_custom_repayment_paise)})"
                    ),
                    route="/repayment-lab",
                )
            except InvalidRepayment as exc:
                custom_sim_error = str(exc)

    if req.loan_scenario is not None:
        loan_comp = compare_loans(req.loan_scenario)
        evidence["loan_net_savings"] = EvidenceItem(
            id="loan_net_savings",
            label="Loan comparison net savings",
            value=(
                f"{format_inr_paise(loan_comp.net_savings_paise)} · "
                f"EMI diff {format_inr_paise(loan_comp.monthly_emi_difference_paise)}/mo · "
                f"Break-even: {loan_comp.break_even_month if loan_comp.break_even_month is not None else 'None'}"
            ),
            route="/loans",
        )

    # Anonymized payload for external LLM (never include display_name or lender_alias)
    anonymized_accounts = []
    if snapshot_read is not None:
        for idx, acc in enumerate(snapshot_read.accounts, start=1):
            anonymized_accounts.append(
                {
                    "account_ref": f"acct_{idx}",
                    "account_type": acc.account_type,
                    "account_status": acc.account_status,
                    "balance_inr": format_inr_paise(acc.outstanding_balance_paise),
                    "limit_inr": format_inr_paise(acc.credit_limit_paise),
                    "apr_pct": acc.annual_interest_rate_pct,
                    "overdue_inr": format_inr_paise(acc.overdue_amount_paise),
                    "days_past_due": acc.days_past_due,
                }
            )

    anonymized_payload = {
        "source": profile.source,
        "current_page": req.current_page,
        "financial_goal": goal if row is not None else profile.financial_goal,
        "observation_date": str(snapshot_read.observation_date) if snapshot_read else None,
        "bureau_score": snapshot_read.bureau_score if snapshot_read else None,
        "bureau_name": snapshot_read.bureau_name if snapshot_read else None,
        "accounts": anonymized_accounts,
        "factors": {
            k: {
                "status": f.status,
                "completeness": f.data_completeness,
                "explanation": f.explanation,
            }
            for k, f in (analysis.factors.items() if analysis else [])
        },
        "actions": [
            {
                "title": a.title,
                "timeframe": a.timeframe,
                "status": a.status,
                "target_inr": format_inr_paise(a.target_amount_paise),
                "suggested_action": a.suggested_action,
            }
            for a in (action_plan.actions if action_plan else [])
        ],
        "repayment_comparison": (
            {
                "assessment": comparison.assessment,
                "budget_inr": format_inr_paise(comparison.budget_paise),
                "obligations_inr": format_inr_paise(comparison.known_contractual_obligations_paise),
                "discretionary_inr": format_inr_paise(comparison.discretionary_capacity_paise),
                "shortfall_inr": format_inr_paise(comparison.budget_shortfall_paise),
                "strategies": [
                    {
                        "name": s.strategy,
                        "conditional": s.conditional,
                        "discretionary_inr": format_inr_paise(s.discretionary_payment_paise),
                        "after_max_util_pct": s.after_utilization.maximum_percent,
                        "after_agg_util_pct": s.after_utilization.aggregate_percent,
                        "interest_saved_mo_inr": format_inr_paise(
                            s.estimated_monthly_interest_reduction_paise
                        ),
                    }
                    for s in comparison.strategies
                ],
            }
            if comparison
            else None
        ),
        "roadmap_milestones": [
            {"day": m.day, "review_date": str(m.review_date), "target": m.target}
            for m in (roadmap_data.milestones if roadmap_data else [])
        ],
        "loan_comparison": (
            {
                "principal_inr": format_inr_paise(loan_comp.principal_paise),
                "tenure_months": loan_comp.tenure_months,
                "net_savings_inr": format_inr_paise(loan_comp.net_savings_paise),
                "emi_diff_inr": format_inr_paise(loan_comp.monthly_emi_difference_paise),
                "break_even_month": loan_comp.break_even_month,
            }
            if loan_comp
            else None
        ),
        "selected_strategy": req.selected_strategy,
        "custom_simulation": (
            {
                "extra_total_inr": format_inr_paise(custom_sim.total_custom_repayment_paise),
                "before_agg_util_pct": custom_sim.before_utilization.aggregate_percent,
                "after_agg_util_pct": custom_sim.after_utilization.aggregate_percent,
                "interest_saved_mo_inr": format_inr_paise(
                    custom_sim.monthly_interest_reduction_paise
                ),
            }
            if custom_sim
            else None
        ),
        "custom_simulation_error": custom_sim_error,
        "available_evidence_ids": list(evidence.keys()),
    }

    return BuiltAssistantContext(
        profile=profile,
        snapshot=snapshot_read,
        analysis=analysis,
        action_plan=action_plan,
        comparison=comparison,
        roadmap_data=roadmap_data,
        custom_simulation=custom_sim,
        custom_simulation_error=custom_sim_error,
        loan_comparison=loan_comp,
        evidence_catalog=evidence,
        anonymized_payload=anonymized_payload,
    )
