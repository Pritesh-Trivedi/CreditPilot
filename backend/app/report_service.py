import io
from datetime import date
from pathlib import Path
from typing import Literal

from reportlab.graphics.charts.barcharts import HorizontalBarChart
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    HRFlowable,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from .assistant_context import format_inr_paise
from .engines.credit_health import Rules, analyze
from .engines.planning_contracts import Comparison, Strategy, StrategyName
from .engines.recommendations import recommend
from .engines.repayment_optimizer import compare
from .engines.roadmap import roadmap
from .models import ActionProgress, CreditSnapshot
from .schemas import SnapshotRead
from .services import MissingResource, get_profile

PINE = colors.HexColor("#123D32")
LEAF = colors.HexColor("#C9EBA3")
LEAF_SOFT = colors.HexColor("#EFF8E5")
CANVAS = colors.HexColor("#F7F8F4")
INK = colors.HexColor("#17221E")
INK_MUTED = colors.HexColor("#52605B")
BORDER = colors.HexColor("#D6DBD0")
WARNING = colors.HexColor("#B86D29")
WARNING_SOFT = colors.HexColor("#FDF5EC")
CRITICAL = colors.HexColor("#B84242")
CRITICAL_SOFT = colors.HexColor("#FDF1F1")

_FONT_REGULAR = "Helvetica"
_FONT_BOLD = "Helvetica-Bold"
_SUPPORTS_RUPEE_GLYPH = False


def _register_unicode_fonts() -> None:
    global _FONT_REGULAR, _FONT_BOLD, _SUPPORTS_RUPEE_GLYPH
    bundled_dir = Path(__file__).with_name("fonts")
    candidates = [
        (
            "DejaVuSans",
            "DejaVuSans-Bold",
            bundled_dir / "DejaVuSans.ttf",
            bundled_dir / "DejaVuSans-Bold.ttf",
        ),
        (
            "SegoeUI",
            "SegoeUI-Bold",
            Path("C:/Windows/Fonts/segoeui.ttf"),
            Path("C:/Windows/Fonts/segoeuib.ttf"),
        ),
    ]
    for reg_name, bold_name, reg_path, bold_path in candidates:
        if reg_path.exists() and bold_path.exists():
            try:
                if reg_name not in pdfmetrics.getRegisteredFontNames():
                    pdfmetrics.registerFont(TTFont(reg_name, str(reg_path)))
                if bold_name not in pdfmetrics.getRegisteredFontNames():
                    pdfmetrics.registerFont(TTFont(bold_name, str(bold_path)))
                _FONT_REGULAR = reg_name
                _FONT_BOLD = bold_name
                _SUPPORTS_RUPEE_GLYPH = True
                return
            except Exception:
                continue


_register_unicode_fonts()


def _money(paise: int | None) -> str:
    formatted = format_inr_paise(paise)
    if _SUPPORTS_RUPEE_GLYPH:
        return formatted
    return formatted.replace("₹", "INR ")


def _human(text: str) -> str:
    return text.replace("_", " ").strip().title()


def _urgency_label(priority: int) -> str:
    if priority <= 2:
        return "Urgent"
    if priority <= 5:
        return "Important"
    return "Ongoing"


def _resolve_snapshot(session: Session, profile_id: int, snapshot_id: int | None) -> CreditSnapshot:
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
    row = session.scalar(
        select(CreditSnapshot)
        .where(CreditSnapshot.profile_id == profile_id)
        .order_by(CreditSnapshot.observation_date.desc(), CreditSnapshot.id.desc())
    )
    if row is None:
        raise MissingResource("No recorded credit observation found for profile")
    return row


def _build_strategy_chart(comparison: Comparison) -> Drawing:
    drawing = Drawing(175 * mm, 48 * mm)
    chart = HorizontalBarChart()
    chart.x = 46 * mm
    chart.y = 6 * mm
    chart.width = 118 * mm
    chart.height = 36 * mm

    labels = [_human(s.strategy) for s in comparison.strategies]
    max_utils = [float(s.after_utilization.maximum_percent or 0.0) for s in comparison.strategies]
    agg_utils = [float(s.after_utilization.aggregate_percent or 0.0) for s in comparison.strategies]

    chart.data = [max_utils, agg_utils]
    chart.categoryAxis.categoryNames = labels
    chart.categoryAxis.labels.fontName = _FONT_REGULAR
    chart.categoryAxis.labels.fontSize = 7.5
    chart.categoryAxis.labels.fillColor = INK
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueMax = max(100, int(max(max_utils + [100]) + 10))
    chart.valueAxis.labels.fontName = _FONT_REGULAR
    chart.valueAxis.labels.fontSize = 7
    chart.valueAxis.labels.fillColor = INK_MUTED
    chart.bars[0].fillColor = PINE
    chart.bars[1].fillColor = colors.HexColor("#7BAE58")
    chart.barSpacing = 1.5
    chart.groupSpacing = 6

    drawing.add(
        String(
            0,
            44 * mm,
            "Post-Payment Utilization by Strategy (%): Dark = Max Card, Light = Aggregate",
            fontName=_FONT_BOLD,
            fontSize=8,
            fillColor=INK,
        )
    )
    drawing.add(chart)
    return drawing


def build_credit_report_pdf(
    session: Session,
    profile_id: int,
    default_rules: Rules,
    snapshot_id: int | None = None,
    strategy: StrategyName = "utilization_optimizer",
    budget_paise: int | None = None,
    horizon_days: int = 30,
) -> tuple[bytes, str]:
    profile = get_profile(session, profile_id)
    row = _resolve_snapshot(session, profile_id, snapshot_id)
    snapshot = SnapshotRead.model_validate(row)

    rules = Rules(**row.analysis_context.thresholds) if row.analysis_context else default_rules
    goal = row.analysis_context.financial_goal if row.analysis_context else profile.financial_goal
    effective_budget = snapshot.monthly_repayment_budget_paise if budget_paise is None else budget_paise

    analysis = analyze(snapshot, rules)
    action_plan = recommend(analysis, goal, effective_budget)

    # Apply persisted user-reported completion status
    keys = [a.action_key for a in action_plan.actions]
    if keys:
        records = {
            r.action_key: r
            for r in session.scalars(
                select(ActionProgress).where(
                    ActionProgress.profile_id == profile_id,
                    ActionProgress.action_key.in_(keys),
                )
            )
        }
        for action in action_plan.actions:
            rec = records.get(action.action_key)
            if rec:
                action.status = rec.status
                action.completed_at = rec.completed_at

    comparison: Comparison | None = None
    selected_strategy_obj: Strategy | None = None
    if effective_budget is not None:
        comparison = compare(snapshot, effective_budget, horizon_days, rules)
        selected_strategy_obj = next(
            (s for s in comparison.strategies if s.strategy == strategy),
            comparison.strategies[0],
        )

    roadmap_data = roadmap(analysis, action_plan, selected_strategy_obj)

    report_date = date.today().isoformat()
    filename = f"creditpilot-improvement-report-{snapshot.observation_date.isoformat()}.pdf"

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=17 * mm,
        bottomMargin=14 * mm,
        title="CreditPilot Credit Improvement Report",
        author="CreditPilot",
    )

    base = getSampleStyleSheet()
    s_title = ParagraphStyle(
        "CPTitle",
        parent=base["Normal"],
        fontName=_FONT_BOLD,
        fontSize=17,
        leading=20,
        textColor=PINE,
    )
    s_h2 = ParagraphStyle(
        "CPH2",
        parent=base["Normal"],
        fontName=_FONT_BOLD,
        fontSize=11,
        leading=14,
        textColor=PINE,
        spaceBefore=4,
        spaceAfter=3,
    )
    s_body = ParagraphStyle(
        "CPBody",
        parent=base["Normal"],
        fontName=_FONT_REGULAR,
        fontSize=8.2,
        leading=11,
        textColor=INK,
    )
    s_muted = ParagraphStyle(
        "CPMuted",
        parent=base["Normal"],
        fontName=_FONT_REGULAR,
        fontSize=7.5,
        leading=10,
        textColor=INK_MUTED,
    )
    s_tbl = ParagraphStyle(
        "CPTable",
        parent=base["Normal"],
        fontName=_FONT_REGULAR,
        fontSize=7.2,
        leading=9.5,
        textColor=INK,
    )
    s_tbl_bold = ParagraphStyle(
        "CPTableBold",
        parent=s_tbl,
        fontName=_FONT_BOLD,
    )

    def draw_chrome(canvas, doc_obj):
        canvas.saveState()
        w, h = A4
        # Top bar
        canvas.setFillColor(PINE)
        canvas.rect(0, h - 4 * mm, w, 4 * mm, fill=1, stroke=0)
        canvas.setFont(_FONT_BOLD, 8)
        canvas.setFillColor(PINE)
        canvas.drawString(16 * mm, h - 11 * mm, "CreditPilot  ·  Better credit starts with a plan.")
        canvas.setFont(_FONT_REGULAR, 7.5)
        canvas.setFillColor(INK_MUTED)
        canvas.drawRightString(
            w - 16 * mm,
            h - 11 * mm,
            f"Report date: {report_date}  |  Observed: {snapshot.observation_date.isoformat()}",
        )
        canvas.setStrokeColor(BORDER)
        canvas.setLineWidth(0.5)
        canvas.line(16 * mm, h - 13.5 * mm, w - 16 * mm, h - 13.5 * mm)

        # Footer
        canvas.line(16 * mm, 12 * mm, w - 16 * mm, 12 * mm)
        canvas.setFont(_FONT_REGULAR, 7)
        canvas.setFillColor(INK_MUTED)
        canvas.drawString(
            16 * mm,
            8 * mm,
            "Educational report · Observed data and hypothetical scenarios are kept separate · No score predictions",
        )
        canvas.drawRightString(w - 16 * mm, 8 * mm, f"Page {doc_obj.page}")
        canvas.restoreState()

    story = []
    provenance_label = (
        "Demo profile (synthetic data)" if profile.source == "synthetic" else "Personal credit record (manual)"
    )

    # 1 & 2. Header, Provenance, Goal & Bureau Score
    story.append(Paragraph("Credit Improvement Report", s_title))
    story.append(Spacer(1, 2 * mm))
    story.append(
        Paragraph(
            f"<b>Provenance:</b> {provenance_label} &nbsp;&nbsp;|&nbsp;&nbsp; <b>Goal:</b> {goal}",
            s_body,
        )
    )
    score_str = (
        f"{snapshot.bureau_score} ({snapshot.bureau_name or 'Bureau'}, observed {snapshot.score_observation_date})"
        if snapshot.bureau_score is not None
        else "Unreported / Unknown (no bureau score supplied)"
    )
    story.append(Paragraph(f"<b>Reported Bureau Score:</b> {score_str}", s_body))
    story.append(Spacer(1, 3 * mm))

    # 7. Repayment Capacity, Obligations & Shortfall Strip
    obligations_paise = int(action_plan.capacity.get("contractual_lower_bound_paise", 0))
    shortfall_paise = action_plan.capacity.get("contractual_shortfall_at_least_paise")
    discretionary_paise = (
        max(0, effective_budget - obligations_paise) if effective_budget is not None else None
    )
    util_pct = analysis.factors["credit_utilization"].metrics.get("covered_percent")

    kpi_data = [
        [
            Paragraph("<b>Revolving Utilization</b>", s_tbl),
            Paragraph("<b>Monthly Budget</b>", s_tbl),
            Paragraph("<b>Known Obligations</b>", s_tbl),
            Paragraph("<b>Discretionary Room</b>", s_tbl),
            Paragraph("<b>Funding Shortfall</b>", s_tbl),
        ],
        [
            Paragraph(f"{util_pct}%" if util_pct is not None else "Unknown", s_tbl_bold),
            Paragraph(_money(effective_budget), s_tbl_bold),
            Paragraph(_money(obligations_paise), s_tbl_bold),
            Paragraph(_money(discretionary_paise), s_tbl_bold),
            Paragraph(
                _money(int(shortfall_paise)) if shortfall_paise is not None else "N/A",
                ParagraphStyle(
                    "ShortfallVal",
                    parent=s_tbl_bold,
                    textColor=CRITICAL if (shortfall_paise or 0) > 0 else PINE,
                ),
            ),
        ],
    ]
    kpi_table = Table(kpi_data, colWidths=[35.6 * mm] * 5)
    kpi_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), CANVAS),
                ("BOX", (0, 0), (-1, -1), 0.6, BORDER),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(kpi_table)

    if shortfall_paise is not None and int(shortfall_paise) > 0:
        story.append(Spacer(1, 2.5 * mm))
        warn_tbl = Table(
            [
                [
                    Paragraph(
                        f"<b>Contractual Shortfall Alert:</b> Your budget is at least "
                        f"<b>{_money(int(shortfall_paise))}</b> below known contractual obligations. "
                        "Discretionary extra payments are blocked until obligations and overdue balances are addressed.",
                        ParagraphStyle("WarnTxt", parent=s_tbl, textColor=CRITICAL),
                    )
                ]
            ],
            colWidths=[178 * mm],
        )
        warn_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), CRITICAL_SOFT),
                    ("BOX", (0, 0), (-1, -1), 0.75, CRITICAL),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ("LEFTPADDING", (0, 0), (-1, -1), 7),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                ]
            )
        )
        story.append(warn_tbl)

    story.append(Spacer(1, 2.5 * mm))

    # 4. Credit Health Factor Summaries
    story.append(Paragraph("1. Observed Credit Health Factors", s_h2))
    factor_rows = [
        [
            Paragraph("<b>Factor</b>", s_tbl),
            Paragraph("<b>Status</b>", s_tbl),
            Paragraph("<b>Coverage</b>", s_tbl),
            Paragraph("<b>Observed Summary</b>", s_tbl),
        ]
    ]
    for fid, label in [
        ("payment_history", "Payment History"),
        ("credit_utilization", "Credit Utilization"),
        ("credit_age", "Credit Age"),
        ("credit_enquiries", "Credit Enquiries"),
        ("credit_mix", "Credit Mix"),
        ("data_completeness", "Data Completeness"),
    ]:
        f = analysis.factors[fid]
        factor_rows.append(
            [
                Paragraph(f"<b>{label}</b>", s_tbl),
                Paragraph(_human(f.status), s_tbl),
                Paragraph(_human(f.data_completeness), s_tbl),
                Paragraph(f.explanation, s_tbl),
            ]
        )
    f_table = Table(factor_rows, colWidths=[34 * mm, 24 * mm, 24 * mm, 96 * mm], repeatRows=1)
    f_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), PINE),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    # Set header text white explicitly for Paragraph
    for col in range(4):
        f_table._cellvalues[0][col] = Paragraph(
            f"<font color='white'><b>{['Factor', 'Status', 'Coverage', 'Observed Summary'][col]}</b></font>",
            s_tbl,
        )
    story.append(f_table)
    story.append(Spacer(1, 2.5 * mm))

    # 5. Account-Level Financial Overview
    story.append(Paragraph(f"2. Observed Account Overview ({len(snapshot.accounts)} accounts)", s_h2))
    acc_rows = [
        [
            Paragraph("<font color='white'><b>Account Key</b></font>", s_tbl),
            Paragraph("<font color='white'><b>Type</b></font>", s_tbl),
            Paragraph("<font color='white'><b>Balance</b></font>", s_tbl),
            Paragraph("<font color='white'><b>Limit / Util</b></font>", s_tbl),
            Paragraph("<font color='white'><b>APR</b></font>", s_tbl),
            Paragraph("<font color='white'><b>Overdue / DPD</b></font>", s_tbl),
            Paragraph("<font color='white'><b>Min / EMI</b></font>", s_tbl),
        ]
    ]
    for acc in snapshot.accounts:
        util_str = "N/A"
        if acc.credit_limit_paise:
            pct = (acc.outstanding_balance_paise / acc.credit_limit_paise) * 100
            util_str = f"{_money(acc.credit_limit_paise)} ({pct:.1f}%)"
        ov_str = (
            f"{_money(acc.overdue_amount_paise or 0)} ({acc.days_past_due or 0}d)"
            if (acc.overdue_amount_paise or 0) > 0 or (acc.days_past_due or 0) > 0
            else "None"
        )
        acc_rows.append(
            [
                Paragraph(f"<b>{acc.account_key}</b> ({acc.account_status})", s_tbl),
                Paragraph(_human(acc.account_type), s_tbl),
                Paragraph(_money(acc.outstanding_balance_paise), s_tbl),
                Paragraph(util_str, s_tbl),
                Paragraph(f"{acc.annual_interest_rate_pct}%" if acc.annual_interest_rate_pct is not None else "Unknown", s_tbl),
                Paragraph(ov_str, s_tbl),
                Paragraph(_money(acc.minimum_payment_paise or acc.emi_paise), s_tbl),
            ]
        )
    acc_table = Table(
        acc_rows,
        colWidths=[28 * mm, 24 * mm, 24 * mm, 33 * mm, 16 * mm, 27 * mm, 26 * mm],
        repeatRows=1,
    )
    acc_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), PINE),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    story.append(acc_table)
    story.append(Spacer(1, 2.5 * mm))

    # 6. Prioritized Improvement Actions
    story.append(Paragraph("3. Prioritized Improvement Actions", s_h2))
    if action_plan.actions:
        act_rows = [
            [
                Paragraph("<font color='white'><b>Urgency</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Action &amp; Guidance</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Target</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Status</b></font>", s_tbl),
            ]
        ]
        for act in action_plan.actions:
            status_lbl = "Self-reported complete" if act.status == "user_completed" else "Pending"
            act_rows.append(
                [
                    Paragraph(f"<b>{_urgency_label(act.priority)}</b><br/>{act.timeframe}", s_tbl),
                    Paragraph(f"<b>{act.title}</b><br/>{act.suggested_action}", s_tbl),
                    Paragraph(_money(act.target_amount_paise) if act.target_amount_paise is not None else "—", s_tbl),
                    Paragraph(f"{status_lbl}<br/><font color='#52605B'>Not financially verified</font>", s_tbl),
                ]
            )
        act_table = Table(act_rows, colWidths=[28 * mm, 96 * mm, 24 * mm, 30 * mm], repeatRows=1)
        act_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), PINE),
                    ("LINEBELOW", (0, 0), (-1, -1), 0.4, BORDER),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(act_table)
    else:
        story.append(Paragraph("No pending actions generated for this observation.", s_body))
    story.append(Spacer(1, 2.5 * mm))

    # 8 & 9. Hypothetical Four-Strategy Comparison & Selected Allocation
    story.append(
        KeepTogether(
            [
                Paragraph("4. Hypothetical Repayment Comparison (Non-Binding Scenario)", s_h2),
                Paragraph(
                    "Hypothetical simulations illustrate how one budget could be allocated across accounts. They do not alter saved observations.",
                    s_muted,
                ),
                Spacer(1, 2 * mm),
            ]
        )
    )
    if comparison is not None and selected_strategy_obj is not None:
        story.append(_build_strategy_chart(comparison))
        story.append(Spacer(1, 2 * mm))

        strat_rows = [
            [
                Paragraph("<font color='white'><b>Strategy</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Extra Paid</b></font>", s_tbl),
                Paragraph("<font color='white'><b>After Agg Util</b></font>", s_tbl),
                Paragraph("<font color='white'><b>After Max Util</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Est. Interest Saved/mo</b></font>", s_tbl),
            ]
        ]
        for s in comparison.strategies:
            marker = " (Selected)" if s.strategy == selected_strategy_obj.strategy else ""
            strat_rows.append(
                [
                    Paragraph(f"<b>{_human(s.strategy)}</b>{marker}", s_tbl),
                    Paragraph(_money(s.discretionary_payment_paise), s_tbl),
                    Paragraph(f"{s.after_utilization.aggregate_percent}%", s_tbl),
                    Paragraph(f"{s.after_utilization.maximum_percent}%", s_tbl),
                    Paragraph(_money(s.estimated_monthly_interest_reduction_paise), s_tbl),
                ]
            )
        st_table = Table(strat_rows, colWidths=[54 * mm, 30 * mm, 30 * mm, 30 * mm, 34 * mm], repeatRows=1)
        st_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), PINE),
                    ("LINEBELOW", (0, 0), (-1, -1), 0.4, BORDER),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(st_table)
        story.append(Spacer(1, 3 * mm))

        story.append(
            Paragraph(
                f"<b>Selected Strategy Allocation ({_human(selected_strategy_obj.strategy)}, {horizon_days}-day window):</b>",
                s_body,
            )
        )
        story.append(Spacer(1, 1.5 * mm))
        al_rows = [
            [
                Paragraph("<font color='white'><b>Account</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Before</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Contractual</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Extra Paid</b></font>", s_tbl),
                Paragraph("<font color='white'><b>After Balance</b></font>", s_tbl),
                Paragraph("<font color='white'><b>Interest Saved/mo</b></font>", s_tbl),
            ]
        ]
        for al in selected_strategy_obj.allocations:
            al_rows.append(
                [
                    Paragraph(f"<b>{al.account_key}</b>", s_tbl),
                    Paragraph(_money(al.before_balance_paise), s_tbl),
                    Paragraph(_money(al.contractual_payment_paise), s_tbl),
                    Paragraph(_money(al.discretionary_payment_paise), s_tbl),
                    Paragraph(_money(al.after_balance_paise), s_tbl),
                    Paragraph(_money(al.monthly_interest_reduction_paise), s_tbl),
                ]
            )
        al_table = Table(al_rows, colWidths=[30 * mm, 30 * mm, 28 * mm, 28 * mm, 32 * mm, 30 * mm], repeatRows=1)
        al_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), PINE),
                    ("LINEBELOW", (0, 0), (-1, -1), 0.4, BORDER),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(al_table)
    else:
        story.append(
            Paragraph(
                "No monthly repayment budget was supplied for this observation, so strategy allocations could not be simulated.",
                s_body,
            )
        )
    story.append(Spacer(1, 2.5 * mm))

    # 10. Personalized 30 / 60 / 90-Day Roadmap
    story.append(Paragraph("5. Personalized 30 / 60 / 90-Day Roadmap", s_h2))
    rm_rows = [
        [
            Paragraph("<font color='white'><b>Milestone</b></font>", s_tbl),
            Paragraph("<font color='white'><b>Target &amp; Suggested Steps</b></font>", s_tbl),
            Paragraph("<font color='white'><b>Review Checkpoint</b></font>", s_tbl),
        ]
    ]
    for m in roadmap_data.milestones:
        steps_html = "<br/>".join(f"• {s}" for s in m.suggested_actions)
        rm_rows.append(
            [
                Paragraph(f"<b>Day {m.day}</b><br/>{m.review_date.isoformat()}", s_tbl),
                Paragraph(f"<b>{m.target}</b><br/>{steps_html}", s_tbl),
                Paragraph(m.review_checkpoint, s_tbl),
            ]
        )
    rm_table = Table(rm_rows, colWidths=[26 * mm, 102 * mm, 50 * mm], repeatRows=1)
    rm_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), PINE),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    story.append(rm_table)
    story.append(Spacer(1, 2.5 * mm))

    # 11. Assumptions, Data Coverage & Limitations
    story.append(HRFlowable(width="100%", thickness=0.6, color=BORDER))
    story.append(Spacer(1, 2 * mm))
    story.append(Paragraph("6. Financial Assumptions, Data Coverage & Limitations", s_h2))
    limitations = [
        "CreditPilot never predicts bureau score increases, loan approvals, or lender interest rates.",
        "Reported bureau scores reflect user-supplied or synthetic demo inputs and are independent of CreditPilot's six application-defined factors.",
        "Action completion statuses are self-reported and not financially verified against lender statements.",
    ]
    if comparison is not None:
        limitations.extend(comparison.assumptions)
    issues = analysis.factors["data_completeness"].metrics.get("issues", [])
    if issues:
        limitations.append("Data coverage items to verify: " + "; ".join(str(i) for i in issues))
    for lim in limitations:
        story.append(Paragraph(f"• {lim}", s_muted))

    doc.build(story, onFirstPage=draw_chrome, onLaterPages=draw_chrome)
    return buf.getvalue(), filename
