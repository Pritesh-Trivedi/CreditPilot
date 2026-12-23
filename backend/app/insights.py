from datetime import datetime, timezone

from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.exceptions import RequestValidationError
from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert

from .api import Database
from .engines.contracts import Action, ActionPlan, Analysis, ProgressUpdate
from .engines.credit_health import Rules, analyze
from .engines.planning_contracts import CompareRequest, Comparison, Roadmap, StrategyName
from .engines.repayment_optimizer import compare
from .engines.roadmap import roadmap
from .engines.utilization_simulator import InvalidRepayment, UtilizationRequest, UtilizationSimulation, simulate
from .engines.recommendations import recommend
from .models import ActionProgress, CreditSnapshot
from .schemas import ErrorResponse, Result, SnapshotRead
from .services import MissingResource, get_profile, read_snapshots

router = APIRouter(prefix="/api/v1/profiles/{profile_id}", tags=["Insights"],
                   responses={404: {"model": ErrorResponse}, 422: {"model": ErrorResponse}})


def observation(session, profile_id, snapshot_id):
    if snapshot_id is None:
        return read_snapshots(session, profile_id, latest_only=True)
    get_profile(session, profile_id)
    row = session.scalar(select(CreditSnapshot).where(CreditSnapshot.id == snapshot_id,
                                                      CreditSnapshot.profile_id == profile_id))
    if row is None:
        raise MissingResource("Snapshot not found for profile")
    return row


def analyze_row(row):
    return analyze(SnapshotRead.model_validate(row), Rules(**row.analysis_context.thresholds))


def plan_for(row):
    return recommend(analyze_row(row), row.analysis_context.financial_goal, row.monthly_repayment_budget_paise)


def apply_progress(action, record):
    if record:
        action.status = record.status
        action.completed_at = record.completed_at.replace(tzinfo=timezone.utc) if record.completed_at else None
    return action


@router.get("/analysis", response_model=Result[Analysis])
def analysis(profile_id: int, session: Database, snapshot_id: int | None = None):
    row = observation(session, profile_id, snapshot_id)
    return {"data": analyze_row(row)}


@router.get("/actions", response_model=Result[ActionPlan])
def actions(profile_id: int, session: Database, snapshot_id: int | None = None):
    plan = plan_for(observation(session, profile_id, snapshot_id))
    return {"data": with_progress(session, plan)}


def with_progress(session, plan):
    keys = [a.action_key for a in plan.actions]
    query = select(ActionProgress).where(ActionProgress.profile_id == plan.profile_id, ActionProgress.action_key.in_(keys))
    records = {r.action_key: r for r in session.scalars(query)}
    for action in plan.actions:
        apply_progress(action, records.get(action.action_key))
    return plan


@router.post("/repayment-plans/compare", response_model=Result[Comparison])
def repayment_comparison(profile_id: int, payload: CompareRequest, session: Database, snapshot_id: int | None = None):
    row = observation(session, profile_id, snapshot_id)
    budget = row.monthly_repayment_budget_paise if payload.budget_paise is None else payload.budget_paise
    if budget is None:
        raise RequestValidationError([{"loc": ["body", "budget_paise"], "msg": "Supply a budget for this snapshot"}])
    return {"data": compare(SnapshotRead.model_validate(row), budget, payload.horizon_days,
                            Rules(**row.analysis_context.thresholds))}


@router.get("/roadmap", response_model=Result[Roadmap])
def improvement_roadmap(profile_id: int, session: Database, snapshot_id: int | None = None,
                        budget_paise: Annotated[int | None, Query(ge=0, le=2**63-1)] = None,
                        strategy: StrategyName | None = None):
    row = observation(session, profile_id, snapshot_id)
    analysis = analyze_row(row)
    budget = row.monthly_repayment_budget_paise if budget_paise is None else budget_paise
    plan = recommend(analysis, row.analysis_context.financial_goal, budget)
    scenario = None
    if strategy is not None:
        if budget is None:
            raise RequestValidationError([{"loc": ["query", "budget_paise"], "msg": "Supply a budget to compare a strategy"}])
        rules = Rules(**row.analysis_context.thresholds)
        comparison = compare(SnapshotRead.model_validate(row), budget, min(rules.due_days, 365), rules)
        scenario = next(option for option in comparison.strategies if option.strategy == strategy)
    return {"data": roadmap(analysis, with_progress(session, plan), scenario)}


@router.post("/simulations/utilization", response_model=Result[UtilizationSimulation])
def utilization_simulation(profile_id: int, payload: UtilizationRequest, session: Database,
                           snapshot_id: int | None = None):
    row = observation(session, profile_id, snapshot_id)
    try:
        result = simulate(SnapshotRead.model_validate(row), payload, Rules(**row.analysis_context.thresholds))
    except InvalidRepayment as exc:
        location = ["body", "repayments_paise"]
        if exc.account_key is not None:
            location.append(exc.account_key)
        raise RequestValidationError([{"loc": location, "msg": str(exc)}]) from exc
    return {"data": result}


@router.patch("/actions/{action_key}", response_model=Result[Action])
def update_action(profile_id: int, action_key: str, payload: ProgressUpdate, session: Database,
                  snapshot_id: int | None = None):
    with session.begin():
        plan = plan_for(observation(session, profile_id, snapshot_id))
        action = next((a for a in plan.actions if a.action_key == action_key), None)
        if action is None:
            raise MissingResource("Action not found for snapshot")
        completed = datetime.utcnow() if payload.status == "user_completed" else None
        write = insert(ActionProgress).values(profile_id=profile_id, action_key=action_key,
                                              status=payload.status, completed_at=completed)
        session.execute(write.on_conflict_do_update(index_elements=["profile_id", "action_key"],
                        set_={"status": payload.status, "completed_at": completed},
                        where=ActionProgress.status != payload.status))
        record = session.scalar(select(ActionProgress).where(ActionProgress.profile_id == profile_id,
                                                             ActionProgress.action_key == action_key))
        apply_progress(action, record)
    return {"data": action}
