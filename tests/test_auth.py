"""Tests for local campus account authentication and bearer token resolution."""

from fastapi.testclient import TestClient

from zhihui_qilu.api.app import create_app
from zhihui_qilu.config import Settings


def _make_client() -> TestClient:
    settings = Settings(environment="test", ai_provider="offline", memory_backend="memory")
    return TestClient(create_app(settings))


def test_login_me_and_logout_flow() -> None:
    client = _make_client()
    res = client.post(
        "/api/v1/auth/login",
        json={"account": "202411900103", "password": "sdnu2026", "role": "student", "remember": True},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["user_id"] == "202411900103"
    assert body["role"] == "student"
    token = body["token"]
    assert token

    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["display_name"] == "林清川"

    # Bearer token works on protected API endpoints too
    out = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert out.status_code == 200
    assert out.json()["revoked"] is True

    me_after = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_after.status_code == 401


def test_login_rejects_wrong_password_or_role() -> None:
    client = _make_client()
    wrong_pw = client.post(
        "/api/v1/auth/login",
        json={"account": "202411900103", "password": "wrong-password", "role": "student"},
    )
    assert wrong_pw.status_code == 401

    wrong_role = client.post(
        "/api/v1/auth/login",
        json={"account": "202411900103", "password": "sdnu2026", "role": "counselor"},
    )
    assert wrong_role.status_code == 401
