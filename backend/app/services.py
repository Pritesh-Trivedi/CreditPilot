from dataclasses import asdict

from sqlalchemy import JSON, literal, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from .engines.credit_health import DEFAULT_RULES
from .models import AccountSnapshot, AnalysisContext, CreditSnapshot, Profile
from .schemas import ProfileCreate, ProfilePatch, SnapshotInput, Source


class MissingResource(Exception):
    pass


class DuplicateObservation(Exception):
    pass


class PublicDemoRestricted(Exception):
    pass


class DemoLimitExceeded(Exception):
    pass


def get_profile(session: Session, profile_id: int):
    profile = session.get(Profile, profile_id)
    if profile is None:
        raise MissingResource("Profile not found")
    if session.info.get("public_demo_mode"):
        sid = session.info.get("demo_session_id")
        if not sid or profile.session_id != sid:
            raise MissingResource("Profile not found")
    return profile


def backfill_analysis_context(engine, rules):
    # Earlier releases recorded neither the goal nor rule settings on observations.
    missing = (select(CreditSnapshot.id, Profile.financial_goal, literal(asdict(rules), type_=JSON))
               .join(Profile, Profile.id == CreditSnapshot.profile_id)
               .where(~CreditSnapshot.analysis_context.has()))
    with engine.begin() as connection:
        connection.execute(insert(AnalysisContext).from_select(
            ["snapshot_id", "financial_goal", "thresholds"], missing).on_conflict_do_nothing())


def build_snapshot(profile: Profile, payload: SnapshotInput, rules=DEFAULT_RULES):
    return CreditSnapshot(profile=profile, **payload.model_dump(exclude={"accounts"}),
                          analysis_context=AnalysisContext(financial_goal=profile.financial_goal,
                                                           thresholds=asdict(rules)),
                          accounts=[AccountSnapshot(**a.model_dump()) for a in payload.accounts])


def create_profile(session: Session, payload: ProfileCreate, source: Source):
    with session.begin():
        sid = session.info.get("demo_session_id") if session.info.get("public_demo_mode") else None
        profile = Profile(
            display_name=payload.display_name,
            financial_goal=payload.financial_goal,
            source=source,
            session_id=sid,
        )
        session.add(profile)
        if payload.initial_snapshot is not None:
            session.add(build_snapshot(profile, payload.initial_snapshot, session.info.get("rules", DEFAULT_RULES)))
    return profile


def update_profile(session: Session, profile_id: int, payload: ProfilePatch):
    with session.begin():
        profile = get_profile(session, profile_id)
        for field, value in payload.model_dump(exclude_unset=True).items():
            setattr(profile, field, value)
    return profile


def append_snapshot(session: Session, profile_id: int, payload: SnapshotInput):
    try:
        with session.begin():
            snapshot = build_snapshot(get_profile(session, profile_id), payload, session.info.get("rules", DEFAULT_RULES))
            session.add(snapshot)
    except IntegrityError as exc:
        if "credit_snapshots.profile_id, credit_snapshots.observation_date" in str(exc.orig):
            raise DuplicateObservation("A snapshot already exists for that date") from exc
        raise
    return snapshot


def read_snapshots(session: Session, profile_id: int, latest_only: bool = False):
    get_profile(session, profile_id)
    query = (select(CreditSnapshot).where(CreditSnapshot.profile_id == profile_id)
             .options(selectinload(CreditSnapshot.accounts), selectinload(CreditSnapshot.profile))
             .order_by(CreditSnapshot.observation_date.desc()))
    if latest_only:
        snapshot = session.scalar(query.limit(1))
        if snapshot is None:
            raise MissingResource("No snapshots for this profile")
        return snapshot
    return session.scalars(query).all()
