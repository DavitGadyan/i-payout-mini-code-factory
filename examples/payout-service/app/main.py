"""Demo payout service used as the pilot target for Ticket-to-PR."""
from decimal import Decimal
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from app.currency import validate_currency
from app.fees import calculate_fee

app = FastAPI(title="payout-service")

_PAYOUTS: dict[str, dict] = {}


class PayoutRequest(BaseModel):
    payee_id: str = Field(min_length=1)
    amount: Decimal = Field(gt=0)
    currency: str
    method: str = "ach"


class Payout(BaseModel):
    id: str
    payee_id: str
    amount: Decimal
    currency: str
    method: str
    fee: Decimal
    net_amount: Decimal
    status: str


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/payouts", response_model=Payout, status_code=201)
def create_payout(req: PayoutRequest) -> Payout:
    try:
        currency = validate_currency(req.currency)
        fee = calculate_fee(req.amount, req.method)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if fee >= req.amount:
        raise HTTPException(status_code=422, detail="amount does not cover fee")
    payout = Payout(
        id=str(uuid4()),
        payee_id=req.payee_id,
        amount=req.amount,
        currency=currency,
        method=req.method,
        fee=fee,
        net_amount=req.amount - fee,
        status="pending",
    )
    _PAYOUTS[payout.id] = payout.model_dump()
    return payout


@app.get("/payouts/{payout_id}", response_model=Payout)
def get_payout(payout_id: str) -> Payout:
    if payout_id not in _PAYOUTS:
        raise HTTPException(status_code=404, detail="payout not found")
    return Payout(**_PAYOUTS[payout_id])
