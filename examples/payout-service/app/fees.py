"""Fee rules for payouts. All money is Decimal, never float."""
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")

# Flat fee + percentage per payout method.
FEE_RULES: dict[str, tuple[Decimal, Decimal]] = {
    "ach": (Decimal("0.25"), Decimal("0.000")),
    "wire": (Decimal("15.00"), Decimal("0.000")),
    "card": (Decimal("0.50"), Decimal("0.015")),
}


def calculate_fee(amount: Decimal, method: str) -> Decimal:
    """Return the fee for a payout, rounded half-up to cents."""
    if method not in FEE_RULES:
        raise ValueError(f"unsupported payout method: {method}")
    flat, pct = FEE_RULES[method]
    return (flat + amount * pct).quantize(CENT, rounding=ROUND_HALF_UP)
