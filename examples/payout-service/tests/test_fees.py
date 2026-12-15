from decimal import Decimal

import pytest

from app.fees import calculate_fee


def test_ach_flat_fee():
    assert calculate_fee(Decimal("100"), "ach") == Decimal("0.25")


def test_card_fee_rounds_half_up():
    # 0.50 + 33.33 * 0.015 = 0.99995 -> 1.00
    assert calculate_fee(Decimal("33.33"), "card") == Decimal("1.00")


def test_unknown_method_rejected():
    with pytest.raises(ValueError):
        calculate_fee(Decimal("10"), "crypto")
