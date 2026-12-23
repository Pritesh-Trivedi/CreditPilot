from datetime import date
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import services
from .db import get_session
from .engines.loan_savings import LoanComparison, LoanRequest, compare_loans
from .fresh_demo import fresh_template
from .models import Profile
from .schemas import (DemoTemplate, ErrorResponse, ProfileCreate, ProfilePatch, ProfileRead, Result,
                      SnapshotInput, SnapshotRead)

router = APIRouter(prefix="/api/v1", responses={422: {"model": ErrorResponse}})
Database = Annotated[Session, Depends(get_session)]
templates = TypeAdapter(list[DemoTemplate]).validate_json(
    Path(__file__).with_name("demo").joinpath("templates.json").read_bytes()
)


@router.get("/health", response_model=Result[dict[str, str]])
def health(session: Database):
    session.execute(select(1))
    return {"data": {"status": "ok"}}


@router.get("/demo-templates", response_model=Result[list[DemoTemplate]])
def demo_templates():
    return {"data": templates}


@router.post("/profiles/from-demo/{template_id}", status_code=201, response_model=Result[ProfileRead])
def from_demo(template_id: str, session: Database, fresh: bool = False):
    for template in templates:
        if template.template_id == template_id:
            if fresh:
                template = fresh_template(template, date.today())
            return {"data": services.create_profile(session, template, "synthetic")}
    raise services.MissingResource("Demo template not found")


@router.post("/calculators/loan-comparison", response_model=Result[LoanComparison])
def loan_comparison(payload: LoanRequest):
    return {"data": compare_loans(payload)}


@router.post("/profiles", status_code=201, response_model=Result[ProfileRead])
def create_profile(payload: ProfileCreate, session: Database):
    return {"data": services.create_profile(session, payload, "manual")}


@router.get("/profiles", response_model=Result[list[ProfileRead]])
def profiles(session: Database):
    return {"data": session.scalars(select(Profile).order_by(Profile.id)).all()}


@router.get("/profiles/{profile_id}", response_model=Result[ProfileRead])
def profile(profile_id: int, session: Database):
    return {"data": services.get_profile(session, profile_id)}


@router.patch("/profiles/{profile_id}", response_model=Result[ProfileRead])
def update_profile(profile_id: int, payload: ProfilePatch, session: Database):
    return {"data": services.update_profile(session, profile_id, payload)}


@router.get("/profiles/{profile_id}/snapshots", response_model=Result[list[SnapshotRead]])
def history(profile_id: int, session: Database):
    return {"data": services.read_snapshots(session, profile_id)}


@router.get("/profiles/{profile_id}/snapshots/latest", response_model=Result[SnapshotRead])
def latest(profile_id: int, session: Database):
    return {"data": services.read_snapshots(session, profile_id, latest_only=True)}


@router.post("/profiles/{profile_id}/snapshots", status_code=201, response_model=Result[SnapshotRead],
             responses={404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}})
def append_snapshot(profile_id: int, payload: SnapshotInput, session: Database):
    return {"data": services.append_snapshot(session, profile_id, payload)}
