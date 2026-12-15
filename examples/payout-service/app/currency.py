"""Currency rules."""
SUPPORTED_CURRENCIES = {"USD", "EUR", "GBP"}


def validate_currency(code: str) -> str:
    """Return the upper-case ISO 4217 code or raise ValueError."""
    normalized = code.strip().upper()
    if normalized not in SUPPORTED_CURRENCIES:
        raise ValueError(f"unsupported currency: {code}")
    return normalized
