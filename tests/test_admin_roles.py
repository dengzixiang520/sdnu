"""Role-based access tests covering Student, Counselor, and Administrator boundaries."""

from fastapi.testclient import TestClient

from zhihui_qilu.api.app import create_app
from zhihui_qilu.config import Settings


def _login_headers(client: TestClient, account: str, role: str) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/login",
        json={"account": account, "password": "sdnu2026", "role": role, "remember": False},
    )
    assert resp.status_code == 200
    token = resp.json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_role_boundaries_for_counselor_and_admin_endpoints() -> None:
    app = create_app(Settings(memory_backend="memory"))
    client = TestClient(app)

    student_hdr = _login_headers(client, "202411900103", "student")
    counselor_hdr = _login_headers(client, "T2024001", "counselor")
    admin_hdr = _login_headers(client, "ADMIN001", "administrator")

    # Student cannot access counselor summary or admin overview
    assert client.get("/api/v1/admin/counselor-summary", headers=student_hdr).status_code == 403
    assert client.get("/api/v1/admin/overview", headers=student_hdr).status_code == 403

    # Counselor can access counselor summary, but NOT admin overview
    c_res = client.get("/api/v1/admin/counselor-summary", headers=counselor_hdr)
    assert c_res.status_code == 200
    assert c_res.json()["success"] is True
    assert "alerts" in c_res.json()["data"]
    assert client.get("/api/v1/admin/overview", headers=counselor_hdr).status_code == 403

    # Administrator can access both overview and counselor summary
    a_res = client.get("/api/v1/admin/overview", headers=admin_hdr)
    assert a_res.status_code == 200
    data = a_res.json()["data"]
    assert len(data["accounts"]) >= 3
    assert len(data["role_matrix"]) == 3
    assert all("password_hash" not in acc for acc in data["accounts"])

    # Student submits a UGC competition, Administrator sees and approves it
    sub_res = client.post(
        "/api/v1/commands",
        headers=student_hdr,
        json={
            "capability": "innovation",
            "action": "submit_competition",
            "payload": {
                "submission": {
                    "competition_name": "第十六届全国大学生服务外包创新创业大赛",
                    "edition": "2026 届",
                    "organizer": "教育部高等学校计算机类专业教指委",
                    "description": "面向高校校园信息化与人工智能应用的企业命题竞赛",
                    "official_url": "https://www.fwwb.org.cn",
                },
            },
        },
    )
    assert sub_res.status_code == 200
    sub_id = sub_res.json()["data"]["submission_id"]

    a_res2 = client.get("/api/v1/admin/overview", headers=admin_hdr)
    assert any(item["submission_id"] == sub_id for item in a_res2.json()["data"]["pending_competitions"])

    rev_res = client.post(
        "/api/v1/commands",
        headers=admin_hdr,
        json={
            "capability": "innovation",
            "action": "review_competition",
            "payload": {
                "submission_id": sub_id,
                "decision": {"approved": True, "note": "赛事来源核验通过"},
            },
        },
    )
    assert rev_res.status_code == 200
    assert rev_res.json()["success"] is True
