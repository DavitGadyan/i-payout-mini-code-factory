from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_create_and_get_payout():
    res = client.post(
        "/payouts",
        json={"payee_id": "p-1", "amount": "100.00", "currency": "usd", "method": "card"},
    )
    assert res.status_code == 201
    body = res.json()
    assert body["currency"] == "USD"
    assert body["fee"] == "2.00"
    assert body["net_amount"] == "98.00"
    assert client.get(f"/payouts/{body['id']}").json()["id"] == body["id"]


def test_unsupported_currency_is_422():
    res = client.post("/payouts", json={"payee_id": "p-1", "amount": "10", "currency": "JPY"})
    assert res.status_code == 422


def test_amount_must_cover_fee():
    res = client.post(
        "/payouts", json={"payee_id": "p-1", "amount": "10", "currency": "USD", "method": "wire"}
    )
    assert res.status_code == 422
