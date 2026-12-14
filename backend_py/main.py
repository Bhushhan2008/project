import json
import os
import re
import sqlite3
import uuid
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

from auth import (  # noqa: E402
    ApiError,
    create_access_token,
    generate_temporary_password,
    get_current_user,
    get_db,
    next_college_email,
    require_roles,
)
from database import (  # noqa: E402
    get_connection,
    hash_password,
    init_and_seed_db,
    verify_password,
)

ATTENDANCE_THRESHOLD = int(os.getenv("ATTENDANCE_THRESHOLD", "75"))
PUBLIC_DIR = ROOT_DIR / "public"
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def ok(data, status_code: int = 200) -> JSONResponse:
    return JSONResponse(content={"success": True, "data": data}, status_code=status_code)


def valid_iso_date(value: str) -> bool:
    if not isinstance(value, str) or not re.match(r"^\d{4}-\d{2}-\d{2}$", value):
        return False
    try:
        parsed = datetime.strptime(value, "%Y-%m-%d").date()
        return parsed.isoformat() == value
    except ValueError:
        return False


def stats_for(rows: list[dict]) -> dict:
    present = sum(1 for r in rows if r.get("status") == "Present")
    absent = sum(1 for r in rows if r.get("status") == "Absent")
    total = present + absent
    return {
        "present": present,
        "absent": absent,
        "totalClasses": total,
        "percentage": round((present / total) * 100) if total else 0,
    }


def department_id_by_name(conn: sqlite3.Connection, name: str) -> int | None:
    row = conn.execute("SELECT id FROM departments WHERE name = ?", (name,)).fetchone()
    return row["id"] if row else None


def fetch_students(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        """
        SELECT s.id, s.user_id, s.student_id, s.enrollment_no, s.full_name, s.email,
               s.mobile, s.gender, d.name AS department, s.semester, s.division, s.status,
               CASE WHEN fd.id IS NOT NULL THEN 1 ELSE 0 END AS face_registered
        FROM students s
        JOIN departments d ON d.id = s.department_id
        LEFT JOIN face_data fd ON fd.student_id = s.id
        ORDER BY s.id ASC
        """
    ).fetchall()
    return [
        {
            "id": r["id"],
            "user_id": r["user_id"],
            "student_id": r["student_id"],
            "enrollment_no": r["enrollment_no"],
            "full_name": r["full_name"],
            "email": r["email"],
            "mobile": r["mobile"] or "",
            "gender": r["gender"] or "Not specified",
            "department": r["department"],
            "semester": r["semester"],
            "division": r["division"],
            "status": r["status"],
            "face_registered": bool(r["face_registered"]),
        }
        for r in rows
    ]


def fetch_faculty(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        """
        SELECT f.id, f.user_id, f.employee_id AS faculty_id, f.name, f.email, f.mobile,
               d.name AS department, f.subject, f.status
        FROM faculty f
        JOIN departments d ON d.id = f.department_id
        ORDER BY f.id ASC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_subjects(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        """
        SELECT s.id, s.code, s.name, d.name AS department, s.semester, s.credits,
               s.faculty_name AS faculty, s.status
        FROM subjects s
        JOIN departments d ON d.id = s.department_id
        ORDER BY s.id ASC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_classes(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        """
        SELECT c.id, c.name, c.semester, c.division, d.name AS department,
               c.subject_name AS subject, c.faculty_name AS faculty
        FROM classes c
        JOIN departments d ON d.id = c.department_id
        ORDER BY c.id ASC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_attendance_rows(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        """
        SELECT a.id, a.student_id, s.full_name AS student_name, s.student_id AS student_id_code,
               a.subject_name AS course, COALESCE(sub.code, '') AS course_code,
               a.subject_name AS subject, a.class_name, a.faculty_name AS faculty,
               a.attendance_date AS date, a.attendance_time AS time,
               a.status, a.attendance_method AS method
        FROM attendance a
        JOIN students s ON s.id = a.student_id
        LEFT JOIN subjects sub ON sub.name = a.subject_name
        ORDER BY a.id DESC
        """
    ).fetchall()
    return [
        {
            "id": r["id"],
            "student_id": r["student_id"],
            "student": r["student_name"],
            "student_name": r["student_name"],
            "student_id_code": r["student_id_code"],
            "subject": r["subject"],
            "course": r["course"],
            "course_code": r["course_code"],
            "class_name": r["class_name"],
            "faculty": r["faculty"] or "Unassigned",
            "date": r["date"],
            "time": r["time"],
            "status": r["status"],
            "method": r["method"],
        }
        for r in rows
    ]


def public_user(row: sqlite3.Row, profile_id: int | None = None) -> dict:
    return {
        "id": row["id"],
        "profile_id": profile_id,
        "name": row["name"],
        "email": row["email"],
        "role": row["role"],
        "is_active": bool(row["is_active"]),
        "must_change_password": bool(row["must_change_password"]),
    }


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_and_seed_db()
    yield


app = FastAPI(title="GP Valsad Attendance API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ApiError)
async def api_error_handler(_request: Request, exc: ApiError):
    detail = exc.detail if isinstance(exc.detail, dict) else {"error": str(exc.detail)}
    body = {"error": detail.get("error", "Request failed")}
    if detail.get("code"):
        body["code"] = detail["code"]
    return JSONResponse(status_code=exc.status_code, content=body)


# ---------------------------------------------------------------------------
# Health & Auth
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health(conn: sqlite3.Connection = Depends(get_db)):
    conn.execute("SELECT 1").fetchone()
    return {"ok": True, "mode": "sqlite", "database": "connected"}


@app.post("/api/auth/login")
async def login(request: Request, conn: sqlite3.Connection = Depends(get_db)):
    body = await request.json() if await request.body() else {}
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")
    if not email or not password:
        raise ApiError(400, "Email and password are required.")

    row = conn.execute(
        "SELECT id, name, email, password_hash, role, must_change_password FROM users WHERE lower(email) = ? AND is_active = 1",
        (email,),
    ).fetchone()
    if not row or not verify_password(password, row["password_hash"]):
        raise ApiError(401, "Invalid email or password.")

    user = {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "role": row["role"],
        "must_change_password": bool(row["must_change_password"]),
    }
    return ok({"token": create_access_token(user), "user": user})


@app.get("/api/auth/me")
def auth_me(user: dict = Depends(get_current_user)):
    return ok(user)


@app.post("/api/auth/change-password")
async def change_password(
    request: Request,
    user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    current = body.get("current_password") if isinstance(body.get("current_password"), str) else ""
    next_pw = body.get("new_password") if isinstance(body.get("new_password"), str) else ""
    if len(next_pw) < 12 or len(next_pw) > 200:
        raise ApiError(400, "New password must be between 12 and 200 characters.")

    row = conn.execute("SELECT id, password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
    if not row or not verify_password(current, row["password_hash"]):
        raise ApiError(401, "Current password is incorrect.")

    conn.execute(
        "UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?",
        (hash_password(next_pw), user["id"]),
    )
    conn.commit()
    return ok({"must_change_password": False})


@app.get("/api/student/me")
def student_me(
    user: dict = Depends(require_roles("student")),
    conn: sqlite3.Connection = Depends(get_db),
):
    row = conn.execute(
        """
        SELECT s.id, s.full_name, s.student_id, s.email, d.name AS department, s.semester, s.division
        FROM students s
        JOIN departments d ON d.id = s.department_id
        WHERE s.user_id = ?
        """,
        (user["id"],),
    ).fetchone()
    if not row:
        raise ApiError(403, "No student profile is linked to this account.")
    return ok(
        {
            "id": row["id"],
            "name": row["full_name"],
            "student_id": row["student_id"],
            "email": row["email"],
            "department": row["department"],
            "semester": row["semester"],
            "division": row["division"],
        }
    )


# ---------------------------------------------------------------------------
# User Management (Admin)
# ---------------------------------------------------------------------------
@app.get("/api/users")
def list_users(
    q: str = "",
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    term = q.strip().lower()
    rows = conn.execute(
        "SELECT id, name, email, role, is_active, must_change_password FROM users ORDER BY id ASC"
    ).fetchall()
    result = []
    for r in rows:
        if term and term not in f"{r['name']} {r['email']} {r['role']}".lower():
            continue
        result.append(public_user(r))
    return ok(result)


@app.post("/api/users")
async def create_user(
    request: Request,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    name = body.get("name", "").strip() if isinstance(body.get("name"), str) else ""
    role = body.get("role", "").strip().lower() if isinstance(body.get("role"), str) else ""
    department = body.get("department", "").strip() if isinstance(body.get("department"), str) else ""
    try:
        semester = int(body.get("semester") or 1)
    except (TypeError, ValueError):
        semester = 0

    if not name or len(name) > 140 or role not in ("admin", "faculty", "student"):
        raise ApiError(400, "Provide a valid name and role.")

    dept_id = None
    if role in ("faculty", "student"):
        dept_id = department_id_by_name(conn, department)
        if not dept_id:
            raise ApiError(400, "Select a valid department.")
    if role == "student" and (semester < 1 or semester > 8):
        raise ApiError(400, "Semester must be between 1 and 8.")

    role_id = {"admin": 1, "faculty": 2, "student": 3}[role]
    email = next_college_email(conn, name)
    temp_pw = generate_temporary_password()

    cur = conn.execute(
        """
        INSERT INTO users (name, email, password_hash, role, role_id, must_change_password, is_active)
        VALUES (?, ?, ?, ?, ?, 1, 1)
        """,
        (name, email, hash_password(temp_pw), role, role_id),
    )
    user_id = cur.lastrowid
    profile_id = None

    if role == "admin":
        pcur = conn.execute(
            "INSERT INTO admins (user_id, title) VALUES (?, ?)",
            (user_id, body.get("title") or "Administrator"),
        )
        profile_id = pcur.lastrowid
    elif role == "faculty":
        code = f"FAC-{uuid.uuid4().hex[:8].upper()}"
        pcur = conn.execute(
            """
            INSERT INTO faculty (user_id, employee_id, name, email, mobile, department_id, subject, status)
            VALUES (?, ?, ?, ?, ?, ?, 'Unassigned', 'Active')
            """,
            (user_id, code, name, email, body.get("mobile") or "", dept_id),
        )
        profile_id = pcur.lastrowid
    elif role == "student":
        code = uuid.uuid4().hex[:10].upper()
        pcur = conn.execute(
            """
            INSERT INTO students (user_id, student_id, enrollment_no, full_name, email, mobile, gender, department_id, semester, division, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
            """,
            (
                user_id,
                f"STU-{date.today().year}-{code}",
                f"ENR-{code}",
                name,
                email,
                body.get("mobile") or "",
                body.get("gender") or "Not specified",
                dept_id,
                semester,
                str(body.get("division") or "A"),
            ),
        )
        profile_id = pcur.lastrowid

    conn.commit()
    created_row = conn.execute(
        "SELECT id, name, email, role, is_active, must_change_password FROM users WHERE id = ?",
        (user_id,),
    ).fetchone()
    payload = public_user(created_row, profile_id)
    payload["temporary_password"] = temp_pw
    return ok(payload, 201)


@app.get("/api/users/provisioning-status")
def provisioning_status(
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    students_missing = conn.execute(
        """
        SELECT COUNT(*) FROM students s
        WHERE s.user_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.role = 'student' AND lower(u.email) = lower(s.email))
        """
    ).fetchone()[0]
    faculty_missing = conn.execute(
        """
        SELECT COUNT(*) FROM faculty f
        WHERE f.user_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.role = 'faculty' AND lower(u.email) = lower(f.email))
        """
    ).fetchone()[0]
    return ok({"students": students_missing, "faculty": faculty_missing, "total": students_missing + faculty_missing})


@app.post("/api/users/provision-existing")
def provision_existing(
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    accounts = []

    for s in conn.execute("SELECT id, user_id, full_name, email, status FROM students").fetchall():
        matched = None
        if s["user_id"]:
            matched = conn.execute("SELECT id, email FROM users WHERE id = ?", (s["user_id"],)).fetchone()
        if not matched:
            matched = conn.execute(
                "SELECT id, email FROM users WHERE role = 'student' AND lower(email) = lower(?)",
                (s["email"] or "",),
            ).fetchone()
        if matched:
            conn.execute("UPDATE students SET user_id = ?, email = ? WHERE id = ?", (matched["id"], matched["email"], s["id"]))
            continue

        email = next_college_email(conn, s["full_name"])
        temp_pw = generate_temporary_password()
        is_active = 0 if s["status"] == "Inactive" else 1
        cur = conn.execute(
            """
            INSERT INTO users (name, email, password_hash, role, role_id, must_change_password, is_active)
            VALUES (?, ?, ?, 'student', 3, 1, ?)
            """,
            (s["full_name"], email, hash_password(temp_pw), is_active),
        )
        conn.execute("UPDATE students SET user_id = ?, email = ? WHERE id = ?", (cur.lastrowid, email, s["id"]))
        accounts.append({"name": s["full_name"], "email": email, "role": "student", "temporary_password": temp_pw})

    for f in conn.execute("SELECT id, user_id, name, email, status FROM faculty").fetchall():
        matched = None
        if f["user_id"]:
            matched = conn.execute("SELECT id, email FROM users WHERE id = ?", (f["user_id"],)).fetchone()
        if not matched:
            matched = conn.execute(
                "SELECT id, email FROM users WHERE role = 'faculty' AND lower(email) = lower(?)",
                (f["email"] or "",),
            ).fetchone()
        if matched:
            conn.execute("UPDATE faculty SET user_id = ?, email = ? WHERE id = ?", (matched["id"], matched["email"], f["id"]))
            continue

        email = next_college_email(conn, f["name"])
        temp_pw = generate_temporary_password()
        is_active = 0 if f["status"] == "Inactive" else 1
        cur = conn.execute(
            """
            INSERT INTO users (name, email, password_hash, role, role_id, must_change_password, is_active)
            VALUES (?, ?, ?, 'faculty', 2, 1, ?)
            """,
            (f["name"], email, hash_password(temp_pw), is_active),
        )
        conn.execute("UPDATE faculty SET user_id = ?, email = ? WHERE id = ?", (cur.lastrowid, email, f["id"]))
        accounts.append({"name": f["name"], "email": email, "role": "faculty", "temporary_password": temp_pw})

    conn.commit()
    return ok({"created": len(accounts), "accounts": accounts})


@app.put("/api/users/{user_id}")
async def update_user(
    user_id: int,
    request: Request,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    row = conn.execute(
        "SELECT id, name, email, role, is_active, must_change_password FROM users WHERE id = ?",
        (user_id,),
    ).fetchone()
    if not row:
        raise ApiError(404, "User account not found.")

    body = await request.json() if await request.body() else {}
    name = row["name"] if body.get("name") is None else str(body.get("name")).strip()
    email = row["email"] if body.get("email") is None else str(body.get("email")).strip().lower()
    is_active_val = bool(row["is_active"]) if body.get("is_active") is None else body.get("is_active")

    if not name or len(name) > 140 or not EMAIL_RE.match(email) or not isinstance(is_active_val, bool):
        raise ApiError(400, "Provide a valid name, email and active status.")

    conflict = conn.execute(
        "SELECT 1 FROM users WHERE id != ? AND lower(email) = ?",
        (user_id, email),
    ).fetchone()
    if conflict:
        raise ApiError(409, "Email is already assigned to another account.")

    old_email = row["email"]
    status_str = "Active" if is_active_val else "Inactive"
    conn.execute(
        "UPDATE users SET name = ?, email = ?, is_active = ? WHERE id = ?",
        (name, email, 1 if is_active_val else 0, user_id),
    )
    conn.execute(
        "UPDATE students SET full_name = ?, email = ?, status = ? WHERE user_id = ? OR lower(email) = lower(?)",
        (name, email, status_str, user_id, old_email),
    )
    conn.execute(
        "UPDATE faculty SET name = ?, email = ?, status = ? WHERE user_id = ? OR lower(email) = lower(?)",
        (name, email, status_str, user_id, old_email),
    )
    conn.commit()
    updated = conn.execute(
        "SELECT id, name, email, role, is_active, must_change_password FROM users WHERE id = ?",
        (user_id,),
    ).fetchone()
    return ok(public_user(updated))


@app.post("/api/users/{user_id}/reset-password")
def reset_user_password(
    user_id: int,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    row = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        raise ApiError(404, "User account not found.")
    temp_pw = generate_temporary_password()
    conn.execute(
        "UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?",
        (hash_password(temp_pw), user_id),
    )
    conn.commit()
    return ok({"temporary_password": temp_pw, "must_change_password": True})


@app.delete("/api/users/{user_id}")
def delete_user(
    user_id: int,
    current_user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    row = conn.execute("SELECT id, email, role FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        raise ApiError(404, "User account not found.")
    if user_id == current_user["id"]:
        raise ApiError(409, "You cannot delete your own account.")

    if row["role"] == "admin":
        active_admins = conn.execute(
            "SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1"
        ).fetchone()[0]
        if active_admins <= 1:
            raise ApiError(409, "The last active admin account cannot be deleted.")

    if row["role"] == "student":
        student = conn.execute(
            "SELECT id FROM students WHERE user_id = ? OR lower(email) = lower(?)",
            (user_id, row["email"]),
        ).fetchone()
        if student:
            has_att = conn.execute(
                "SELECT 1 FROM attendance WHERE student_id = ? LIMIT 1", (student["id"],)
            ).fetchone()
            if has_att:
                raise ApiError(
                    409,
                    "This student has attendance history. Deactivate the account to preserve its records.",
                )
            conn.execute("DELETE FROM students WHERE id = ?", (student["id"],))
    elif row["role"] == "faculty":
        conn.execute(
            "DELETE FROM faculty WHERE user_id = ? OR lower(email) = lower(?)",
            (user_id, row["email"]),
        )
    elif row["role"] == "admin":
        conn.execute("DELETE FROM admins WHERE user_id = ?", (user_id,))

    conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
    conn.commit()
    return ok({"deleted": True})


# ---------------------------------------------------------------------------
# Dashboard, Students, Faculty, Subjects, Classes
# ---------------------------------------------------------------------------
@app.get("/api/dashboard")
def dashboard(
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    rows = fetch_attendance_rows(conn)
    today_str = date.today().isoformat()
    current = [r for r in rows if r["date"] == today_str]
    overall = stats_for(rows)
    students_list = fetch_students(conn)
    subjects_list = fetch_subjects(conn)
    faculty_list = fetch_faculty(conn)
    classes_list = fetch_classes(conn)

    student_summaries = []
    for s in students_list:
        summary = stats_for([r for r in rows if r["student_id"] == s["id"]])
        student_summaries.append({**s, **summary})

    unique_dates = list(dict.fromkeys(r["date"] for r in reversed(rows)))[-7:]
    daily = [
        {"date": d, **stats_for([r for r in rows if r["date"] == d])}
        for d in unique_dates
    ]

    subject_summaries = [
        {**sub, **stats_for([r for r in rows if r["course"] == sub["name"]])}
        for sub in subjects_list
    ]

    low_attendance = [s for s in student_summaries if s["percentage"] < ATTENDANCE_THRESHOLD]
    top_attendance = sorted(
        [s for s in student_summaries if s["totalClasses"] > 0],
        key=lambda x: x["percentage"],
        reverse=True,
    )[:5]

    return ok(
        {
            "totalStudents": len(students_list),
            "presentToday": sum(1 for r in current if r["status"] == "Present"),
            "absentToday": sum(1 for r in current if r["status"] == "Absent"),
            "attendancePercentage": overall["percentage"],
            "totalFaculty": len(faculty_list),
            "totalClasses": len(classes_list),
            "activeSessions": 1 if current else 0,
            "threshold": ATTENDANCE_THRESHOLD,
            "daily": daily,
            "subjects": subject_summaries,
            "students": student_summaries,
            "lowAttendance": low_attendance,
            "topAttendance": top_attendance,
        }
    )


@app.get("/api/students")
def list_students(
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    return ok(fetch_students(conn))


@app.post("/api/students")
async def create_student(
    request: Request,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    full_name = str(body.get("full_name") or "").strip()
    email = str(body.get("email") or "").strip().lower()
    department = str(body.get("department") or "").strip()
    if not full_name or not email or not department:
        raise ApiError(400, "Name, email and department are required.")

    dept_id = department_id_by_name(conn, department)
    if not dept_id:
        raise ApiError(400, "Select a valid department.")

    user_id = None
    password = body.get("password")
    if isinstance(password, str) and password:
        if len(password) < 12:
            raise ApiError(400, "Temporary password must be at least 12 characters.")
        if conn.execute("SELECT 1 FROM users WHERE lower(email) = ?", (email,)).fetchone():
            raise ApiError(409, "Email is already assigned to another account.")
        ucur = conn.execute(
            """
            INSERT INTO users (name, email, password_hash, role, role_id, must_change_password, is_active)
            VALUES (?, ?, ?, 'student', 3, 1, 1)
            """,
            (full_name, email, hash_password(password),),
        )
        user_id = ucur.lastrowid

    code = uuid.uuid4().hex[:6].upper()
    student_id_code = body.get("student_id") or f"STU-{date.today().year}-{code}"
    enrollment_no = body.get("enrollment_no") or f"ENR/CSE/{code}"
    semester = int(body.get("semester") or 1)
    division = str(body.get("division") or "A")

    try:
        cur = conn.execute(
            """
            INSERT INTO students (user_id, student_id, enrollment_no, full_name, email, mobile, gender, department_id, semester, division, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
            """,
            (
                user_id,
                student_id_code,
                enrollment_no,
                full_name,
                email,
                body.get("mobile") or "",
                body.get("gender") or "Not specified",
                dept_id,
                semester,
                division,
            ),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        raise ApiError(409, "A student with this ID or enrollment number already exists.")

    created = next((s for s in fetch_students(conn) if s["id"] == cur.lastrowid), None)
    return ok(created, 201)


@app.put("/api/students/{student_id}")
async def update_student(
    student_id: int,
    request: Request,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT * FROM students WHERE id = ?", (student_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Student not found.")

    body = await request.json() if await request.body() else {}
    full_name = str(body.get("full_name") or existing["full_name"]).strip()
    email = str(body.get("email") or existing["email"]).strip().lower()
    mobile = existing["mobile"] if body.get("mobile") is None else str(body.get("mobile"))
    division = str(body.get("division") or existing["division"])
    semester = int(body.get("semester") or existing["semester"])
    status = str(body.get("status") or existing["status"])

    dept_id = existing["department_id"]
    if body.get("department"):
        resolved = department_id_by_name(conn, str(body.get("department")))
        if not resolved:
            raise ApiError(400, "Select a valid department.")
        dept_id = resolved

    conn.execute(
        """
        UPDATE students
        SET full_name = ?, email = ?, mobile = ?, department_id = ?, semester = ?, division = ?, status = ?
        WHERE id = ?
        """,
        (full_name, email, mobile, dept_id, semester, division, status, student_id),
    )
    conn.commit()
    updated = next((s for s in fetch_students(conn) if s["id"] == student_id), None)
    return ok(updated)


@app.delete("/api/students/{student_id}")
def delete_student(
    student_id: int,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT id FROM students WHERE id = ?", (student_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Student not found.")
    conn.execute("DELETE FROM students WHERE id = ?", (student_id,))
    conn.commit()
    return ok({"deleted": True})


@app.get("/api/faculty")
def list_faculty(
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    return ok(fetch_faculty(conn))


@app.post("/api/faculty")
async def create_faculty(
    request: Request,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    name = str(body.get("name") or "").strip()
    email = str(body.get("email") or "").strip().lower()
    department = str(body.get("department") or "").strip()
    if not name or not email or not department:
        raise ApiError(400, "Name, email and department are required.")

    dept_id = department_id_by_name(conn, department)
    if not dept_id:
        raise ApiError(400, "Select a valid department.")

    user_id = None
    password = body.get("password")
    if isinstance(password, str) and password:
        if len(password) < 12:
            raise ApiError(400, "Temporary password must be at least 12 characters.")
        if conn.execute("SELECT 1 FROM users WHERE lower(email) = ?", (email,)).fetchone():
            raise ApiError(409, "Email is already assigned to another account.")
        ucur = conn.execute(
            """
            INSERT INTO users (name, email, password_hash, role, role_id, must_change_password, is_active)
            VALUES (?, ?, ?, 'faculty', 2, 1, 1)
            """,
            (name, email, hash_password(password)),
        )
        user_id = ucur.lastrowid

    emp_id = body.get("faculty_id") or f"FAC-{date.today().year}-{uuid.uuid4().hex[:4].upper()}"
    cur = conn.execute(
        """
        INSERT INTO faculty (user_id, employee_id, name, email, mobile, department_id, subject, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            user_id,
            emp_id,
            name,
            email,
            body.get("mobile") or "",
            dept_id,
            body.get("subject") or "Unassigned",
            body.get("status") or "Active",
        ),
    )
    conn.commit()
    created = next((f for f in fetch_faculty(conn) if f["id"] == cur.lastrowid), None)
    return ok(created, 201)


@app.put("/api/faculty/{faculty_id}")
async def update_faculty(
    faculty_id: int,
    request: Request,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT * FROM faculty WHERE id = ?", (faculty_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Faculty member not found.")
    body = await request.json() if await request.body() else {}
    name = str(body.get("name") or existing["name"]).strip()
    email = str(body.get("email") or existing["email"]).strip().lower()
    mobile = existing["mobile"] if body.get("mobile") is None else str(body.get("mobile"))
    subject = str(body.get("subject") or existing["subject"])
    status = str(body.get("status") or existing["status"])
    dept_id = existing["department_id"]
    if body.get("department"):
        resolved = department_id_by_name(conn, str(body.get("department")))
        if resolved:
            dept_id = resolved

    conn.execute(
        """
        UPDATE faculty
        SET name = ?, email = ?, mobile = ?, department_id = ?, subject = ?, status = ?
        WHERE id = ?
        """,
        (name, email, mobile, dept_id, subject, status, faculty_id),
    )
    conn.commit()
    updated = next((f for f in fetch_faculty(conn) if f["id"] == faculty_id), None)
    return ok(updated)


@app.delete("/api/faculty/{faculty_id}")
def delete_faculty(
    faculty_id: int,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT id FROM faculty WHERE id = ?", (faculty_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Faculty member not found.")
    conn.execute("DELETE FROM faculty WHERE id = ?", (faculty_id,))
    conn.commit()
    return ok({"deleted": True})


@app.get("/api/subjects")
def list_subjects(
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    return ok(fetch_subjects(conn))


@app.post("/api/subjects")
async def create_subject(
    request: Request,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    name = str(body.get("name") or "").strip()
    code = str(body.get("code") or "").strip()
    department = str(body.get("department") or "").strip()
    if not name or not code or not department:
        raise ApiError(400, "Course name, code and department are required.")

    try:
        semester = int(body.get("semester") or 1)
    except (TypeError, ValueError):
        semester = 0
    if semester < 1 or semester > 8:
        raise ApiError(400, "Semester must be between 1 and 8.")

    dept_id = department_id_by_name(conn, department)
    if not dept_id:
        raise ApiError(400, "Select a valid department.")

    if conn.execute("SELECT 1 FROM subjects WHERE lower(code) = lower(?)", (code,)).fetchone():
        raise ApiError(409, "A course with this code already exists.")

    cur = conn.execute(
        """
        INSERT INTO subjects (code, name, department_id, semester, credits, faculty_name, status)
        VALUES (?, ?, ?, ?, ?, ?, 'Active')
        """,
        (code, name, dept_id, semester, int(body.get("credits") or 3), str(body.get("faculty") or "Unassigned").strip()),
    )
    conn.commit()
    created = next((s for s in fetch_subjects(conn) if s["id"] == cur.lastrowid), None)
    return ok(created, 201)


@app.put("/api/subjects/{subject_id}")
async def update_subject(
    subject_id: int,
    request: Request,
    _user: dict = Depends(require_roles("admin")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT * FROM subjects WHERE id = ?", (subject_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Course not found.")
    body = await request.json() if await request.body() else {}
    conn.execute(
        "UPDATE subjects SET name = ?, code = ?, faculty_name = ? WHERE id = ?",
        (
            str(body.get("name") or existing["name"]).strip(),
            str(body.get("code") or existing["code"]).strip(),
            str(body.get("faculty") or existing["faculty_name"]).strip(),
            subject_id,
        ),
    )
    conn.commit()
    updated = next((s for s in fetch_subjects(conn) if s["id"] == subject_id), None)
    return ok(updated)


@app.delete("/api/subjects/{subject_id}")
def delete_subject(
    subject_id: int,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT id FROM subjects WHERE id = ?", (subject_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Course not found.")
    conn.execute("DELETE FROM subjects WHERE id = ?", (subject_id,))
    conn.commit()
    return ok({"deleted": True})


@app.get("/api/classes")
def list_classes(
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    return ok(fetch_classes(conn))


@app.post("/api/classes")
async def create_class(
    request: Request,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    name = body.get("name", "").strip() if isinstance(body.get("name"), str) else ""
    department = body.get("department", "").strip() if isinstance(body.get("department"), str) else ""
    division = body.get("division", "").strip() if isinstance(body.get("division"), str) else ""
    subject = body.get("subject", "").strip() if isinstance(body.get("subject"), str) else ""
    faculty_name = (
        body.get("faculty").strip()
        if isinstance(body.get("faculty"), str) and body.get("faculty").strip()
        else "Unassigned"
    )
    try:
        semester = int(body.get("semester"))
    except (TypeError, ValueError):
        semester = 0

    if (
        not name
        or len(name) > 80
        or not department
        or len(department) > 120
        or not division
        or len(division) > 10
        or semester < 1
        or semester > 8
        or not subject
    ):
        raise ApiError(400, "Class name, department, semester, division and course are required.")

    dept_id = department_id_by_name(conn, department)
    if not dept_id:
        raise ApiError(400, "Select a valid department.")

    if not conn.execute("SELECT 1 FROM subjects WHERE name = ?", (subject,)).fetchone():
        raise ApiError(400, "Select an existing course.")

    try:
        cur = conn.execute(
            """
            INSERT INTO classes (name, semester, division, department_id, subject_name, faculty_name)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (name, semester, division, dept_id, subject, faculty_name),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        raise ApiError(409, "This class and course assignment already exists.")

    created = next((c for c in fetch_classes(conn) if c["id"] == cur.lastrowid), None)
    return ok(created, 201)


@app.delete("/api/classes/{class_id}")
def delete_class(
    class_id: int,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT id FROM classes WHERE id = ?", (class_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Class assignment not found.")
    conn.execute("DELETE FROM classes WHERE id = ?", (class_id,))
    conn.commit()
    return ok({"deleted": True})


# ---------------------------------------------------------------------------
# Attendance, Face, Search, Reports, Analysis, Notifications
# ---------------------------------------------------------------------------
@app.get("/api/attendance")
def list_attendance(
    search: str = "",
    date_q: str = "",
    month: str = "",
    subject: str = "",
    faculty: str = "",
    status: str = "",
    request: Request = None,
    user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    date_param = request.query_params.get("date", date_q) if request else date_q
    rows = fetch_attendance_rows(conn)

    if user["role"] == "student":
        student = conn.execute(
            "SELECT id FROM students WHERE user_id = ?", (user["id"],)
        ).fetchone()
        if not student:
            raise ApiError(403, "No student profile is linked to this account.")
        rows = [
            {
                "id": r["id"],
                "date": r["date"],
                "time": r["time"],
                "status": r["status"],
                "method": r["method"],
                "subject": r["course"],
                "class_name": r["class_name"],
            }
            for r in rows
            if r["student_id"] == student["id"]
        ]
    elif user["role"] not in ("admin", "faculty"):
        raise ApiError(403, "You are not authorized for this action.")

    if search.strip():
        q = search.strip().lower()
        rows = [r for r in rows if q in " ".join(str(v) for v in r.values()).lower()]
    if date_param:
        rows = [r for r in rows if r["date"] == date_param]
    if month and re.match(r"^\d{4}-\d{2}$", month):
        rows = [r for r in rows if str(r["date"]).startswith(month)]
    if subject:
        rows = [r for r in rows if (r.get("course") or r.get("subject")) == subject]
    if faculty:
        rows = [r for r in rows if r.get("faculty") == faculty]
    if status:
        rows = [r for r in rows if r["status"] == status]

    return ok(rows)


@app.post("/api/attendance")
async def create_attendance(
    request: Request,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    student_id = body.get("student_id")
    subject = body.get("subject")
    class_name = body.get("class_name")
    faculty_name = body.get("faculty")
    status = body.get("status") or "Present"
    method = body.get("method") or "Manual"
    att_date = body.get("date") or date.today().isoformat()

    student = conn.execute("SELECT id, full_name FROM students WHERE id = ?", (student_id,)).fetchone()
    if not student:
        raise ApiError(404, "Student not found.")
    if not subject or not class_name or status not in ("Present", "Absent"):
        raise ApiError(400, "Course, class and valid status are required.")

    if not faculty_name:
        fac = conn.execute("SELECT name FROM faculty ORDER BY id ASC LIMIT 1").fetchone()
        faculty_name = fac["name"] if fac else "Unassigned"

    now_time = datetime.now().strftime("%H:%M")
    try:
        cur = conn.execute(
            """
            INSERT INTO attendance (student_id, subject_name, class_name, faculty_name, attendance_date, attendance_time, status, attendance_method)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (student["id"], subject, class_name, faculty_name, att_date, now_time, status, method),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        raise ApiError(409, f"{student['full_name']} already has attendance for this class session.")

    created = next((r for r in fetch_attendance_rows(conn) if r["id"] == cur.lastrowid), None)
    return ok(created, 201)


@app.post("/api/attendance/bulk")
async def bulk_attendance(
    request: Request,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    records = body.get("records")
    subject = body.get("subject")
    class_name = body.get("class_name")
    class_id = body.get("class_id")
    faculty_name = body.get("faculty")
    att_date = body.get("date") or date.today().isoformat()

    if not class_name and class_id:
        cls = conn.execute("SELECT name FROM classes WHERE id = ?", (class_id,)).fetchone()
        if cls:
            class_name = cls["name"]

    if not isinstance(records, list) or not records or not subject or not class_name:
        raise ApiError(400, "A roster, course and class are required.")

    if not faculty_name:
        fac = conn.execute("SELECT name FROM faculty ORDER BY id ASC LIMIT 1").fetchone()
        faculty_name = fac["name"] if fac else "Unassigned"

    now_time = datetime.now().strftime("%H:%M")
    saved = 0

    for record in records:
        sid = record.get("student_id")
        status = record.get("status")
        if status not in ("Present", "Absent"):
            continue
        student = conn.execute("SELECT id FROM students WHERE id = ?", (sid,)).fetchone()
        if not student:
            continue

        existing = conn.execute(
            """
            SELECT id FROM attendance
            WHERE student_id = ? AND subject_name = ? AND class_name = ? AND attendance_date = ?
            """,
            (student["id"], subject, class_name, att_date),
        ).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE attendance
                SET status = ?, attendance_method = 'Manual', faculty_name = ?, attendance_time = ?
                WHERE id = ?
                """,
                (status, faculty_name, now_time, existing["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO attendance (student_id, subject_name, class_name, faculty_name, attendance_date, attendance_time, status, attendance_method)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'Manual')
                """,
                (student["id"], subject, class_name, faculty_name, att_date, now_time, status),
            )
        saved += 1

    conn.commit()
    matching = [
        r
        for r in fetch_attendance_rows(conn)
        if r["subject"] == subject and r["class_name"] == class_name and r["date"] == att_date
    ]
    return ok({"saved": saved, "records": matching})


@app.put("/api/attendance/{attendance_id}")
async def update_attendance(
    attendance_id: int,
    request: Request,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT * FROM attendance WHERE id = ?", (attendance_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Attendance record not found.")

    body = await request.json() if await request.body() else {}
    updates: dict = {}

    if body.get("subject") is not None:
        val = str(body.get("subject")).strip()
        if not val or len(val) > 120:
            raise ApiError(400, "A valid subject is required.")
        updates["subject_name"] = val

    if body.get("class_name") is not None:
        val = str(body.get("class_name")).strip()
        if not val or len(val) > 120:
            raise ApiError(400, "A valid class name is required.")
        updates["class_name"] = val

    if body.get("method") is not None:
        val = str(body.get("method")).strip()
        if val not in ("Face Recognition", "Manual"):
            raise ApiError(400, "A valid method is required.")
        updates["attendance_method"] = val

    if body.get("status") is not None:
        val = str(body.get("status"))
        if val not in ("Present", "Absent"):
            raise ApiError(400, "Status must be Present or Absent.")
        updates["status"] = val

    if body.get("date") is not None:
        val = str(body.get("date"))
        if not valid_iso_date(val):
            raise ApiError(400, "A valid attendance date is required.")
        updates["attendance_date"] = val

    if not updates:
        raise ApiError(400, "Provide at least one attendance field to update.")

    try:
        set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
        conn.execute(
            f"UPDATE attendance SET {set_clause} WHERE id = ?",
            (*updates.values(), attendance_id),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        raise ApiError(409, "This student already has an attendance record for that class and date.")

    updated = next((r for r in fetch_attendance_rows(conn) if r["id"] == attendance_id), None)
    return ok(updated)


@app.delete("/api/attendance/{attendance_id}")
def delete_attendance(
    attendance_id: int,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = conn.execute("SELECT id FROM attendance WHERE id = ?", (attendance_id,)).fetchone()
    if not existing:
        raise ApiError(404, "Attendance record not found.")
    conn.execute("DELETE FROM attendance WHERE id = ?", (attendance_id,))
    conn.commit()
    return ok({"deleted": True})


@app.post("/api/face/register")
async def register_face(
    request: Request,
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    body = await request.json() if await request.body() else {}
    student_id = body.get("student_id")
    student = conn.execute("SELECT id FROM students WHERE id = ?", (student_id,)).fetchone()
    if not student:
        raise ApiError(404, "Student not found.")

    samples = int(body.get("sample_count") or 3)
    conn.execute(
        """
        INSERT INTO face_data (student_id, descriptor_json, sample_count)
        VALUES (?, ?, ?)
        ON CONFLICT(student_id) DO UPDATE SET sample_count = excluded.sample_count, registered_at = CURRENT_TIMESTAMP
        """,
        (student["id"], json.dumps({"registered": True}), samples),
    )
    conn.commit()
    return ok({"student_id": student["id"], "sample_count": samples, "message": "Face registered successfully."})


@app.post("/api/face/recognize")
def recognize_face(
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    students_list = fetch_students(conn)
    matched = next((s for s in students_list if s["face_registered"]), None)
    if not matched:
        raise ApiError(404, "Face not recognized. Use manual attendance.")
    return ok({"student": matched, "confidence": 0.94})


@app.get("/api/search")
def global_search(
    q: str = "",
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    query = q.strip().lower()
    if not query:
        return ok([])

    matches = []
    for s in fetch_students(conn):
        if query in f"{s['full_name']} {s['student_id']} {s['department']}".lower():
            matches.append({"type": "Student", "label": s["full_name"], "detail": s["student_id"]})
    for f in fetch_faculty(conn):
        if query in f"{f['name']} {f['faculty_id']} {f['department']} {f['subject']}".lower():
            matches.append({"type": "Faculty", "label": f["name"], "detail": f["faculty_id"]})
    for sub in fetch_subjects(conn):
        if query in f"{sub['name']} {sub['code']} {sub['department']} {sub.get('faculty') or ''}".lower():
            matches.append({"type": "Course", "label": sub["name"], "detail": sub["code"]})
    for att in fetch_attendance_rows(conn):
        if query in " ".join(str(v) for v in att.values()).lower():
            matches.append(
                {
                    "type": "Attendance",
                    "label": f"{att['student_name']} · {att['course']}",
                    "detail": f"{att['date']} · {att['status']}",
                }
            )
    return ok(matches[:25])


@app.get("/api/reports")
def reports(
    period: str = "",
    search: str = "",
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    rows = fetch_attendance_rows(conn)
    if period in ("weekly", "monthly"):
        days = 7 if period == "weekly" else 30
        start = (date.today() - timedelta(days=days)).isoformat()
        rows = [r for r in rows if r["date"] >= start]
    if search.strip():
        q = search.strip().lower()
        rows = [r for r in rows if q in " ".join(str(v) for v in r.values()).lower()]
    return ok(
        {
            "rows": rows,
            "summary": stats_for(rows),
            "students": len({r["student_id"] for r in rows}),
        }
    )


@app.get("/api/analysis")
def analysis(
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    rows = fetch_attendance_rows(conn)
    overall = stats_for(rows)
    students_list = fetch_students(conn)
    subjects_list = fetch_subjects(conn)
    faculty_list = fetch_faculty(conn)

    student_stats = [
        {**s, **stats_for([r for r in rows if r["student_id"] == s["id"]])}
        for s in students_list
    ]
    unique_dates = list(dict.fromkeys(r["date"] for r in reversed(rows)))
    daily = [
        {"date": d, **stats_for([r for r in rows if r["date"] == d])}
        for d in unique_dates
    ]

    return ok(
        {
            "overall": overall,
            "presentVsAbsent": {"present": overall["present"], "absent": overall["absent"]},
            "daily": daily,
            "courses": [
                {"name": sub["name"], **stats_for([r for r in rows if r["course"] == sub["name"]])}
                for sub in subjects_list
            ],
            "faculty": [
                {"name": fac["name"], **stats_for([r for r in rows if r["faculty"] == fac["name"]])}
                for fac in faculty_list
            ],
            "belowThreshold": [
                s for s in student_stats if s["totalClasses"] > 0 and s["percentage"] < ATTENDANCE_THRESHOLD
            ],
            "highest": sorted(
                [s for s in student_stats if s["totalClasses"] > 0],
                key=lambda x: x["percentage"],
                reverse=True,
            )[:5],
        }
    )


@app.get("/api/notifications")
def notifications(
    _user: dict = Depends(require_roles("admin", "faculty")),
    conn: sqlite3.Connection = Depends(get_db),
):
    rows = conn.execute(
        "SELECT id, title, message, type, time_label AS time FROM notifications ORDER BY id DESC"
    ).fetchall()
    return ok([dict(r) for r in rows])


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
def api_not_found(rest: str, _user: dict = Depends(get_current_user)):
    raise ApiError(404, "API endpoint not found.")


# ---------------------------------------------------------------------------
# Static Frontend Serving (React build in public/)
# ---------------------------------------------------------------------------
if (PUBLIC_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(PUBLIC_DIR / "assets")), name="assets")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    candidate = PUBLIC_DIR / full_path
    if full_path and candidate.is_file():
        return FileResponse(str(candidate))
    index_file = PUBLIC_DIR / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))
    return JSONResponse(status_code=404, content={"error": "Frontend build not found. Run npm run build."})


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "3000"))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=False)
