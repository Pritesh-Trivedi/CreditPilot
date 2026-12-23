import secrets
from datetime import date
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import TypeAdapter
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import services
from .config import Settings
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
def from_demo(template_id: str, session: Database, request: Request, response: Response, fresh: bool = False):
    settings = getattr(request.app.state, "settings", Settings.from_env())
    if settings.public_demo_mode:
        sid = session.info.get("demo_session_id")
        if not sid:
            sid = secrets.token_urlsafe(32)
            session.info["demo_session_id"] = sid
        existing_count = session.scalar(
            select(func.count(Profile.id)).where(Profile.session_id == sid)
        ) or 0
        if session.in_transaction():
            session.rollback()
        if existing_count >= settings.demo_max_profiles_per_session:
            raise services.DemoLimitExceeded(
                f"Public demo session limit reached ({settings.demo_max_profiles_per_session} profiles)."
            )
        response.set_cookie(
            key=settings.demo_session_cookie_name,
            value=sid,
            httponly=True,
            samesite="lax",
            secure=settings.cookie_secure,
            max_age=60 * 60 * 24 * 7,
        )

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
def create_profile(payload: ProfileCreate, session: Database, request: Request):
    settings = getattr(request.app.state, "settings", Settings.from_env())
    if settings.public_demo_mode:
        raise services.PublicDemoRestricted(
            "Manual personal profiles are disabled in public demo mode. Use one of the four demo personas."
        )
    return {"data": services.create_profile(session, payload, "manual")}


@router.get("/profiles", response_model=Result[list[ProfileRead]])
def profiles(session: Database, request: Request):
    settings = getattr(request.app.state, "settings", Settings.from_env())
    query = select(Profile).order_by(Profile.id)
    if settings.public_demo_mode:
        sid = session.info.get("demo_session_id")
        if not sid:
            return {"data": []}
        query = query.where(Profile.session_id == sid)
    return {"data": session.scalars(query).all()}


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
