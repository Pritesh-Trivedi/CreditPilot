from datetime import date, timedelta

from .engines.credit_health import completed_months
from .schemas import DemoTemplate


def fresh_template(template: DemoTemplate, today: date) -> DemoTemplate:
    payload = template.model_dump()
    snapshot = payload["initial_snapshot"]
    original = snapshot["observation_date"]
    offset = today - original
    snapshot["observation_date"] = today
    if snapshot["score_observation_date"] is not None:
        snapshot["score_observation_date"] += offset
    for account in snapshot["accounts"]:
        opened = account["opening_date"]
        months = completed_months(opened, original)
        shifted = opened + offset
        # Different month lengths can put the shifted date on the other side of an anniversary.
        while completed_months(shifted, today) != months:
            shifted += timedelta(days=1 if completed_months(shifted, today) > months else -1)
        account["opening_date"] = shifted
        for field in ("date_reported", "next_payment_due_date"):
            if account[field] is not None:
                account[field] += offset
    return DemoTemplate.model_validate(payload)
