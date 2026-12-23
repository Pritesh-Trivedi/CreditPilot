from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response

from .api import Database
from .config import Settings
from .engines.planning_contracts import StrategyName
from .report_service import build_credit_report_pdf
from .schemas import ErrorResponse

router = APIRouter(
    prefix="/api/v1/profiles/{profile_id}",
    tags=["Reports"],
    responses={404: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)


@router.get(
    "/report",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}, "description": "Personalized Credit Improvement Report PDF"}},
)
def download_credit_report(
    profile_id: int,
    session: Database,
    request: Request,
    snapshot_id: int | None = None,
    strategy: StrategyName = "utilization_optimizer",
    budget_paise: Annotated[int | None, Query(ge=0, le=2**63 - 1)] = None,
    horizon_days: Annotated[int, Query(ge=1, le=365)] = 30,
):
    settings = getattr(request.app.state, "settings", Settings.from_env())
    pdf_bytes, filename = build_credit_report_pdf(
        session=session,
        profile_id=profile_id,
        default_rules=settings.rules,
        snapshot_id=snapshot_id,
        strategy=strategy,
        budget_paise=budget_paise,
        horizon_days=horizon_days,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )
