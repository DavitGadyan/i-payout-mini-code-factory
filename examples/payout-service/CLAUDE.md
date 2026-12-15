# payout-service — rules for Claude

Demo payout API (FastAPI). Pilot target for the Ticket-to-PR workflow.

## Commands
- Install: `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`
- Test: `.venv/bin/python -m pytest -q` (run from `examples/payout-service/`)
- Run: `uvicorn app.main:app --reload`

## Rules
- Money is `Decimal`, never `float`. Round with `ROUND_HALF_UP` to cents (`app/fees.py`).
- Currency codes go through `validate_currency` (`app/currency.py`).
- Every behaviour change needs a test in `tests/`.
- Do not log payee data or amounts with payee ids together.
- Keep endpoints in `app/main.py`; business rules in their own module.
