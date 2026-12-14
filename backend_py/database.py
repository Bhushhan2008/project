import json
import os
import sqlite3
from datetime import date
from pathlib import Path
import bcrypt

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = ROOT_DIR / "database" / "campus_attendance.db"

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'faculty', 'student')),
  role_id INTEGER NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  avatar_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  title TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE,
  student_id TEXT NOT NULL UNIQUE,
  enrollment_no TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  mobile TEXT DEFAULT '',
  gender TEXT DEFAULT 'Not specified',
  date_of_birth TEXT,
  department_id INTEGER NOT NULL,
  semester INTEGER NOT NULL,
  division TEXT NOT NULL,
  profile_photo TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Graduated')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (department_id) REFERENCES departments(id)
);

CREATE TABLE IF NOT EXISTS faculty (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE,
  employee_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  mobile TEXT DEFAULT '',
  department_id INTEGER NOT NULL,
  subject TEXT DEFAULT 'Unassigned',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (department_id) REFERENCES departments(id)
);

CREATE TABLE IF NOT EXISTS subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  department_id INTEGER NOT NULL,
  semester INTEGER NOT NULL,
  credits INTEGER DEFAULT 3,
  faculty_name TEXT DEFAULT 'Unassigned',
  status TEXT DEFAULT 'Active',
  FOREIGN KEY (department_id) REFERENCES departments(id)
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  semester INTEGER NOT NULL,
  division TEXT NOT NULL,
  department_id INTEGER NOT NULL,
  subject_name TEXT NOT NULL,
  faculty_name TEXT DEFAULT 'Unassigned',
  FOREIGN KEY (department_id) REFERENCES departments(id),
  UNIQUE (name, semester, division, department_id, subject_name)
);

CREATE TABLE IF NOT EXISTS face_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL UNIQUE,
  descriptor_json TEXT NOT NULL,
  sample_count INTEGER DEFAULT 1,
  registered_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  subject_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  faculty_name TEXT DEFAULT 'Unassigned',
  attendance_date TEXT NOT NULL,
  attendance_time TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Present', 'Absent')),
  attendance_method TEXT NOT NULL CHECK (attendance_method IN ('Face Recognition', 'Manual')),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  UNIQUE (student_id, subject_name, class_name, attendance_date)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT DEFAULT 'info',
  time_label TEXT DEFAULT 'Just now',
  is_read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
"""


def get_db_path() -> Path:
    custom = os.getenv("SQLITE_DB_PATH")
    if custom:
        return Path(custom)
    return DEFAULT_DB_PATH


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    path = db_path or get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def init_and_seed_db(db_path: Path | None = None) -> None:
    conn = get_connection(db_path)
    try:
        conn.executescript(SCHEMA_SQL)

        conn.execute(
            "INSERT OR IGNORE INTO departments (id, name, code) VALUES (1, 'Computer Science', 'CSE')"
        )
        conn.execute(
            "INSERT OR IGNORE INTO departments (id, name, code) VALUES (2, 'Information Technology', 'IT')"
        )

        conn.execute("INSERT OR IGNORE INTO roles (id, code, name) VALUES (1, 'admin', 'Admin')")
        conn.execute("INSERT OR IGNORE INTO roles (id, code, name) VALUES (2, 'faculty', 'Faculty')")
        conn.execute("INSERT OR IGNORE INTO roles (id, code, name) VALUES (3, 'student', 'Student')")

        user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if user_count == 0:
            admin_pw = os.getenv("DEMO_ADMIN_PASSWORD") or "Admin@123456"
            faculty_pw = os.getenv("DEMO_FACULTY_PASSWORD") or "Faculty@123456"
            student_pw = os.getenv("DEMO_STUDENT_PASSWORD") or "Student@123456"

            conn.execute(
                """
                INSERT INTO users (id, name, email, password_hash, role, role_id, must_change_password, is_active)
                VALUES (1, 'Pavan Sir', 'admin@campus.local', ?, 'admin', 1, 0, 1)
                """,
                (hash_password(admin_pw),),
            )
            conn.execute("INSERT INTO admins (id, user_id, title) VALUES (1, 1, 'Administrator')")

            conn.execute(
                """
                INSERT INTO users (id, name, email, password_hash, role, role_id, must_change_password, is_active)
                VALUES (2, 'Dr. Maya Shah', 'faculty@campus.local', ?, 'faculty', 2, 0, 1)
                """,
                (hash_password(faculty_pw),),
            )

            conn.execute(
                """
                INSERT INTO users (id, name, email, password_hash, role, role_id, must_change_password, is_active)
                VALUES (3, 'Riya Kapoor', 'student@campus.local', ?, 'student', 3, 0, 1)
                """,
                (hash_password(student_pw),),
            )

            faculty_seed = [
                (1, None, "FAC-001", "Amisha Patel", "amisha@gpvalsad.edu.in", "+91 98765 43001", 1, "Database Systems", "Active"),
                (2, None, "FAC-002", "Trushar Vasava", "trushar@gpvalsad.edu.in", "+91 98765 43002", 2, "Web Engineering", "Active"),
                (3, None, "FAC-003", "Bhumi Patel", "bhumi@gpvalsad.edu.in", "+91 98765 43003", 1, "Computer Networks", "Active"),
                (4, None, "FAC-004", "Vidhi Patel", "vidhi@gpvalsad.edu.in", "+91 98765 43004", 2, "Web Engineering", "Active"),
            ]
            conn.executemany(
                """
                INSERT INTO faculty (id, user_id, employee_id, name, email, mobile, department_id, subject, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                faculty_seed,
            )

            subjects_seed = [
                (1, "CS301", "Database Systems", 1, 5, 4, "Amisha Patel", "Active"),
                (2, "CS305", "Web Engineering", 1, 5, 3, "Trushar Vasava", "Active"),
                (3, "CS307", "Computer Networks", 1, 5, 3, "Bhumi Patel", "Active"),
            ]
            conn.executemany(
                """
                INSERT INTO subjects (id, code, name, department_id, semester, credits, faculty_name, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                subjects_seed,
            )

            classes_seed = [
                (1, "CSE 5A", 5, "A", 1, "Database Systems", "Dr. Maya Shah"),
                (2, "CSE 5A", 5, "A", 1, "Web Engineering", "Dr. Maya Shah"),
            ]
            conn.executemany(
                """
                INSERT INTO classes (id, name, semester, division, department_id, subject_name, faculty_name)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                classes_seed,
            )

            students_seed = [
                (1, 3, "STU-2024-001", "ENR/CSE/24001", "Riya Kapoor", "student@campus.local", "+91 98765 43210", "Female", 1, 5, "A", "Active"),
                (2, None, "STU-2024-002", "ENR/CSE/24002", "Kabir Malhotra", "kabir@campus.local", "+91 98765 43211", "Male", 1, 5, "A", "Active"),
                (3, None, "STU-2024-003", "ENR/CSE/24003", "Anaya Iyer", "anaya@campus.local", "+91 98765 43212", "Female", 1, 5, "A", "Active"),
                (4, None, "STU-2024-004", "ENR/IT/24004", "Vihaan Rao", "vihaan@campus.local", "+91 98765 43213", "Male", 2, 5, "B", "Active"),
                (5, None, "STU-2024-005", "ENR/CSE/24005", "Sara Fernandes", "sara@campus.local", "+91 98765 43214", "Female", 1, 5, "A", "Active"),
            ]
            conn.executemany(
                """
                INSERT INTO students (id, user_id, student_id, enrollment_no, full_name, email, mobile, gender, department_id, semester, division, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                students_seed,
            )

            for sid in (1, 3, 5):
                conn.execute(
                    "INSERT INTO face_data (student_id, descriptor_json, sample_count) VALUES (?, ?, 3)",
                    (sid, json.dumps({"seeded": True})),
                )

            today_str = date.today().isoformat()
            attendance_seed = [
                (1, 1, "Database Systems", "CSE 5A", "Amisha Patel", today_str, "09:12", "Present", "Face Recognition"),
                (2, 2, "Database Systems", "CSE 5A", "Amisha Patel", today_str, "09:14", "Present", "Manual"),
                (3, 3, "Database Systems", "CSE 5A", "Amisha Patel", today_str, "09:16", "Absent", "Manual"),
                (4, 5, "Database Systems", "CSE 5A", "Amisha Patel", today_str, "09:18", "Present", "Face Recognition"),
                (5, 1, "Web Engineering", "CSE 5A", "Trushar Vasava", today_str, "11:02", "Present", "Manual"),
                (6, 2, "Web Engineering", "CSE 5A", "Trushar Vasava", today_str, "11:04", "Absent", "Manual"),
            ]
            conn.executemany(
                """
                INSERT INTO attendance (id, student_id, subject_name, class_name, faculty_name, attendance_date, attendance_time, status, attendance_method)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                attendance_seed,
            )

            conn.execute(
                """
                INSERT INTO notifications (id, title, message, type, time_label)
                VALUES (1, 'Low attendance warning', '2 students are below the 75% attendance threshold.', 'warning', 'Today, 08:30')
                """
            )
            conn.execute(
                """
                INSERT INTO notifications (id, title, message, type, time_label)
                VALUES (2, 'Face registration complete', '3 student profiles have registered face data.', 'success', 'Yesterday')
                """
            )

        conn.commit()
    finally:
        conn.close()
