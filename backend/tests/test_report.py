from unittest.mock import patch

from fastapi.testclient import TestClient
from reportlab.platypus import Paragraph, SimpleDocTemplate, Table

from backend.app.config import Settings
from backend.app.main import create_app


def _collect_story_text(story) -> str:
    parts: list[str] = []
    for item in story:
        if isinstance(item, Paragraph):
            parts.append(item.text)
        elif isinstance(item, Table):
            for row in item._cellvalues:
                for cell in row:
                    if isinstance(cell, Paragraph):
                        parts.append(cell.text)
                    elif isinstance(cell, str):
                        parts.append(cell)
    return "\n".join(parts)


def _client(tmp_path):
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'report_test.db'}",
        cors_origins=("http://localhost:5173",),
    )
    return TestClient(create_app(settings))


def test_generate_pdf_for_all_demo_personas(tmp_path):
    captured: list[str] = []
    orig_build = SimpleDocTemplate.build

    def spy_build(self, flowables, **kwargs):
        captured.append(_collect_story_text(flowables))
        return orig_build(self, flowables, **kwargs)

    with _client(tmp_path) as client, patch.object(SimpleDocTemplate, "build", spy_build):
        for tpl_id in ("three-cards", "overdue", "thin-file", "home-buyer"):
            profile = client.post(f"/api/v1/profiles/from-demo/{tpl_id}").json()["data"]
            res = client.get(f"/api/v1/profiles/{profile['id']}/report")
            assert res.status_code == 200
            assert res.headers["content-type"] == "application/pdf"
            assert res.content.startswith(b"%PDF-1.")
            assert 'attachment; filename="creditpilot-improvement-report-' in res.headers["content-disposition"]
            assert profile["display_name"] not in res.headers["content-disposition"]

            text = captured[-1]
            assert profile["display_name"] not in text
            assert "Credit Improvement Report" in text

            if tpl_id == "overdue":
                assert "Contractual Shortfall Alert" in text
            if tpl_id == "thin-file":
                assert "Unreported / Unknown" in text


def test_report_params_historical_snapshot_isolation_and_read_only(tmp_path):
    captured: list[str] = []
    orig_build = SimpleDocTemplate.build

    def spy_build(self, flowables, **kwargs):
        captured.append(_collect_story_text(flowables))
        return orig_build(self, flowables, **kwargs)

    with _client(tmp_path) as client, patch.object(SimpleDocTemplate, "build", spy_build):
        mira = client.post("/api/v1/profiles/from-demo/three-cards").json()["data"]
        arun = client.post("/api/v1/profiles/from-demo/overdue").json()["data"]
        arun_snap = client.get(f"/api/v1/profiles/{arun['id']}/snapshots/latest").json()["data"]

        # Cross-profile snapshot returns 404
        r_404 = client.get(f"/api/v1/profiles/{mira['id']}/report?snapshot_id={arun_snap['id']}")
        assert r_404.status_code == 404

        # Append a newer snapshot to Mira and verify historical snapshot selection
        mira_old = client.get(f"/api/v1/profiles/{mira['id']}/snapshots/latest").json()["data"]
        new_snap_payload = {
            "observation_date": "2026-10-15",
            "bureau_name": "CIBIL",
            "bureau_score": 715,
            "score_observation_date": "2026-10-15",
            "monthly_repayment_budget_paise": 2000000,
            "enquiries_last_6_months": 2,
            "payment_history": {"payments_due": 36, "payments_on_time": 36},
            "accounts": [
                {
                    "account_key": a["account_key"],
                    "lender_alias": a["lender_alias"],
                    "account_type": a["account_type"],
                    "account_status": a["account_status"],
                    "opening_date": a["opening_date"],
                    "outstanding_balance_paise": a["outstanding_balance_paise"],
                    "credit_limit_paise": a["credit_limit_paise"],
                    "annual_interest_rate_pct": a["annual_interest_rate_pct"],
                    "overdue_amount_paise": a["overdue_amount_paise"],
                    "minimum_payment_paise": a["minimum_payment_paise"],
                    "emi_paise": a["emi_paise"],
                    "next_payment_due_date": "2026-11-10",
                    "days_past_due": a["days_past_due"],
                }
                for a in mira_old["accounts"]
            ],
        }
        r_append = client.post(f"/api/v1/profiles/{mira['id']}/snapshots", json=new_snap_payload)
        assert r_append.status_code == 201

        r_hist = client.get(
            f"/api/v1/profiles/{mira['id']}/report?snapshot_id={mira_old['id']}&strategy=debt_avalanche&budget_paise=2500000"
        )
        assert r_hist.status_code == 200
        assert str(mira_old["observation_date"]) in r_hist.headers["content-disposition"]
        hist_text = captured[-1]
        assert "Debt Avalanche" in hist_text

        # Confirm report generation did not mutate snapshots or actions
        snaps_after = client.get(f"/api/v1/profiles/{mira['id']}/snapshots").json()["data"]
        assert len(snaps_after) == 2
        assert snaps_after[0]["monthly_repayment_budget_paise"] == 2000000


def test_report_matches_selected_window_and_missing_limits(tmp_path):
    captured = []
    original = SimpleDocTemplate.build

    def capture(doc, story, *args, **kwargs):
        captured.append(_collect_story_text(story))
        return original(doc, story, *args, **kwargs)

    with _client(tmp_path) as client, patch.object(SimpleDocTemplate, "build", capture):
        profile = client.post("/api/v1/profiles/from-demo/three-cards").json()["data"]
        base = f"/api/v1/profiles/{profile['id']}"
        res = client.get(base + "/report?horizon_days=1&budget_paise=100000")
        assert res.status_code == 200
        assert "Contractual Shortfall Alert" not in captured[-1]
        assert "1-day budget" in captured[-1]
        profile = client.post("/api/v1/profiles", json={
            "display_name": "Tester", "financial_goal": "Save <more> & borrow less",
            "initial_snapshot": {"observation_date": "2025-01-01", "accounts": [],
                                 "monthly_repayment_budget_paise": 0},
        }).json()["data"]
        res = client.get(f"/api/v1/profiles/{profile['id']}/report")
        assert res.status_code == 200
        assert "Unavailable" in captured[-1]
        assert "None%" not in captured[-1]
