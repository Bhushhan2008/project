import os
import sys
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_file = tmp_path / "test_attendance.db"
    monkeypatch.setenv("SQLITE_DB_PATH", str(db_file))
    monkeypatch.setenv("DEMO_ADMIN_PASSWORD", "AdminTest@123456")
    monkeypatch.setenv("DEMO_FACULTY_PASSWORD", "FacultyTest@123456")
    monkeypatch.setenv("DEMO_STUDENT_PASSWORD", "StudentTest@123456")

    from main import app
    from database import init_and_seed_db

    init_and_seed_db(db_file)
    with TestClient(app) as test_client:
        yield test_client


def login_as(client: TestClient, email: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["data"]["token"]


def test_health_and_spa_serving(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"ok": True, "mode": "sqlite", "database": "connected"}

    spa = client.get("/")
    assert spa.status_code == 200
    assert "GP Valsad" in spa.text


def test_auth_and_student_scoping(client: TestClient):
    assert client.get("/api/students").status_code == 401

    bad = client.post("/api/auth/login", json={"email": "admin@campus.local", "password": "wrong"})
    assert bad.status_code == 401

    student_token = login_as(client, "student@campus.local", "StudentTest@123456")
    headers = {"Authorization": f"Bearer {student_token}"}

    me = client.get("/api/student/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["data"]["student_id"] == "STU-2024-001"

    att = client.get("/api/attendance", headers=headers)
    assert att.status_code == 200
    assert len(att.json()["data"]) >= 1

    forbidden = client.get("/api/users", headers=headers)
    assert forbidden.status_code == 403


def test_dashboard_students_faculty_courses_classes(client: TestClient):
    token = login_as(client, "admin@campus.local", "AdminTest@123456")
    headers = {"Authorization": f"Bearer {token}"}

    dash = client.get("/api/dashboard", headers=headers)
    assert dash.status_code == 200
    d = dash.json()["data"]
    assert d["totalStudents"] == 5
    assert d["threshold"] == 75

    # Create, update, delete student
    s_res = client.post(
        "/api/students",
        headers=headers,
        json={
            "full_name": "Test Student",
            "email": "test.student@campus.local",
            "department": "Computer Science",
            "semester": 5,
            "division": "A",
        },
    )
    assert s_res.status_code == 201
    sid = s_res.json()["data"]["id"]

    u_res = client.put(f"/api/students/{sid}", headers=headers, json={"full_name": "Updated Student"})
    assert u_res.status_code == 200
    assert u_res.json()["data"]["full_name"] == "Updated Student"

    d_res = client.delete(f"/api/students/{sid}", headers=headers)
    assert d_res.status_code == 200

    # Create & delete course + class
    c_res = client.post(
        "/api/subjects",
        headers=headers,
        json={"name": "Operating Systems", "code": "CS401", "department": "Computer Science", "semester": 5},
    )
    assert c_res.status_code == 201
    sub_id = c_res.json()["data"]["id"]

    cls_res = client.post(
        "/api/classes",
        headers=headers,
        json={
            "name": "CSE 5B",
            "department": "Computer Science",
            "semester": 5,
            "division": "B",
            "subject": "Operating Systems",
        },
    )
    assert cls_res.status_code == 201
    cls_id = cls_res.json()["data"]["id"]

    assert client.delete(f"/api/classes/{cls_id}", headers=headers).status_code == 200
    assert client.delete(f"/api/subjects/{sub_id}", headers=headers).status_code == 200


def test_user_lifecycle_and_password_change(client: TestClient):
    admin_token = login_as(client, "admin@campus.local", "AdminTest@123456")
    headers = {"Authorization": f"Bearer {admin_token}"}

    created = client.post(
        "/api/users",
        headers=headers,
        json={"name": "New Faculty", "role": "faculty", "department": "Information Technology"},
    )
    assert created.status_code == 201
    acc = created.json()["data"]
    temp_pw = acc["temporary_password"]

    # Login with temporary password -> must change password
    new_token = login_as(client, acc["email"], temp_pw)
    new_headers = {"Authorization": f"Bearer {new_token}"}
    blocked = client.get("/api/dashboard", headers=new_headers)
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "PASSWORD_CHANGE_REQUIRED"

    changed = client.post(
        "/api/auth/change-password",
        headers=new_headers,
        json={"current_password": temp_pw, "new_password": "BrandNewSecurePassword!99"},
    )
    assert changed.status_code == 200

    allowed = client.get("/api/dashboard", headers=new_headers)
    assert allowed.status_code == 200


def test_attendance_bulk_face_and_analytics(client: TestClient):
    token = login_as(client, "admin@campus.local", "AdminTest@123456")
    headers = {"Authorization": f"Bearer {token}"}

    bulk = client.post(
        "/api/attendance/bulk",
        headers=headers,
        json={
            "subject": "Computer Networks",
            "class_name": "CSE 5A",
            "records": [
                {"student_id": 1, "status": "Present"},
                {"student_id": 2, "status": "Absent"},
            ],
        },
    )
    assert bulk.status_code == 200
    assert bulk.json()["data"]["saved"] == 2

    rec = client.post(
        "/api/attendance",
        headers=headers,
        json={"student_id": 1, "subject": "Computer Networks", "class_name": "CSE 5A", "status": "Present"},
    )
    assert rec.status_code == 409

    reg = client.post("/api/face/register", headers=headers, json={"student_id": 2, "sample_count": 4})
    assert reg.status_code == 200

    recog = client.post("/api/face/recognize", headers=headers, json={})
    assert recog.status_code == 200
    assert recog.json()["data"]["student"]["face_registered"] is True

    assert client.get("/api/search?q=Riya", headers=headers).status_code == 200
    assert client.get("/api/reports?period=weekly", headers=headers).status_code == 200
    assert client.get("/api/analysis", headers=headers).status_code == 200
    assert client.get("/api/notifications", headers=headers).status_code == 200
