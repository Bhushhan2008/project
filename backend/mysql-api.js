const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const attendanceSelect = `
  SELECT a.id, a.student_id, s.full_name AS student, s.student_id AS student_id_code,
         sub.name AS subject, sub.code AS course_code, c.name AS class_name,
         COALESCE(fu.name, 'Unassigned') AS faculty,
         DATE_FORMAT(a.attendance_date, '%Y-%m-%d') AS date,
         TIME_FORMAT(a.attendance_time, '%H:%i') AS time,
         a.status, a.attendance_method AS method
  FROM attendance a
  JOIN students s ON s.id = a.student_id
  JOIN subjects sub ON sub.id = a.subject_id
  JOIN classes c ON c.id = a.class_id
  LEFT JOIN faculty f ON f.id = a.faculty_id
  LEFT JOIN users fu ON fu.id = f.user_id`;

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function result(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function statsFor(rows) {
  const present = rows.filter(row => row.status === 'Present').length;
  const absent = rows.filter(row => row.status === 'Absent').length;
  const total = present + absent;
  return { present, absent, totalClasses: total, percentage: total ? Math.round((present / total) * 100) : 0 };
}

async function query(pool, sql, values = []) {
  const [rows] = await pool.query(sql, values);
  return rows;
}

async function transaction(pool, callback) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const value = await callback(connection);
    await connection.commit();
    return value;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

const accountRoles = new Set(['admin', 'faculty', 'student']);

function nameLocalPart(name) {
  return String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'user';
}

function temporaryPassword() {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const prefix = Array.from(crypto.randomBytes(12), byte => alphabet[byte % alphabet.length]).join('');
  return `${prefix}@${crypto.randomInt(1000, 10000)}`;
}

async function uniqueCollegeEmail(connection, name) {
  const localPart = nameLocalPart(name);
  let suffix = 1;
  while (true) {
    const email = `${localPart}${suffix === 1 ? '' : suffix}@college`;
    const [existing] = await connection.query('SELECT id FROM users WHERE email=?', [email]);
    if (!existing.length) return email;
    suffix += 1;
  }
}

function mysqlApi({ pool, auth, roles, attendanceThreshold = 75 }) {
  const router = express.Router();
  const api = (path, middleware, handler) => router.all(path, ...middleware, handler);

  api('/auth/change-password', [auth], route(async (req, res) => {
    const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
    const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
    if (newPassword.length < 12 || newPassword.length > 200) return res.status(400).json({ error: 'New password must be between 12 and 200 characters.' });
    const user = (await query(pool, 'SELECT password_hash FROM users WHERE id=? AND is_active=1', [req.user.id]))[0];
    if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) return res.status(401).json({ error: 'Current password is incorrect.' });
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await pool.query('UPDATE users SET password_hash=?,must_change_password=FALSE WHERE id=?', [passwordHash, req.user.id]);
    result(res, { must_change_password: false });
  }));

  api('/users', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method === 'GET') {
      const search = String(req.query.q || '').trim();
      const values = [];
      let where = '';
      if (search) {
        where = 'WHERE u.name LIKE ? OR u.email LIKE ? OR u.role LIKE ?';
        const pattern = `%${search}%`;
        values.push(pattern, pattern, pattern);
      }
      const users = await query(pool, `SELECT u.id,u.name,u.email,u.role,u.is_active,u.must_change_password,u.created_at,
        COALESCE(s.id,f.id,a.id) AS profile_id FROM users u
        LEFT JOIN students s ON s.user_id=u.id LEFT JOIN faculty f ON f.user_id=u.id LEFT JOIN admins a ON a.user_id=u.id
        ${where} ORDER BY u.name`, values);
      return result(res, users.map(user => ({ ...user, is_active: Boolean(user.is_active), must_change_password: Boolean(user.must_change_password) })));
    }
    if (req.method !== 'POST') return next();
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';
    const department = typeof body.department === 'string' ? body.department.trim() : '';
    const semester = Number(body.semester || 1);
    if (!name || name.length > 140 || !accountRoles.has(role)) return res.status(400).json({ error: 'Provide a valid name and role.' });
    if ((role === 'student' || role === 'faculty') && !department) return res.status(400).json({ error: 'Department is required for student and faculty accounts.' });
    if (role === 'student' && (!Number.isInteger(semester) || semester < 1 || semester > 8)) return res.status(400).json({ error: 'Semester must be between 1 and 8.' });

    const created = await transaction(pool, async connection => {
      const [roleRows] = await connection.query('SELECT id FROM roles WHERE code=?', [role]);
      if (!roleRows.length) {
        const error = new Error('Role definitions are missing. Apply database migration 004.');
        error.status = 500;
        throw error;
      }
      const email = await uniqueCollegeEmail(connection, name);
      const password = temporaryPassword();
      const passwordHash = await bcrypt.hash(password, 12);
      const [userInsert] = await connection.query(`INSERT INTO users (name,email,password_hash,role,role_id,must_change_password,is_active)
        VALUES (?,?,?,?,?,TRUE,TRUE)`, [name, email, passwordHash, role, roleRows[0].id]);
      let profileId = null;
      if (role === 'admin') {
        const [profile] = await connection.query('INSERT INTO admins (user_id,title) VALUES (?,?)', [userInsert.insertId, body.title || null]);
        profileId = profile.insertId;
      } else {
        const [departments] = await connection.query('SELECT id FROM departments WHERE name=?', [department]);
        if (!departments.length) {
          const error = new Error('Department not found. Configure it in MySQL first.');
          error.status = 400;
          throw error;
        }
        if (role === 'faculty') {
          const employeeId = `FAC-${crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
          const [profile] = await connection.query(`INSERT INTO faculty (user_id,employee_id,department_id,mobile,status)
            VALUES (?,?,?,?, 'Active')`, [userInsert.insertId, employeeId, departments[0].id, body.mobile || '']);
          profileId = profile.insertId;
        } else {
          const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
          const studentId = `STU-${new Date().getFullYear()}-${suffix}`;
          const enrollmentNo = `ENR-${suffix}`;
          const [profile] = await connection.query(`INSERT INTO students
            (user_id,student_id,enrollment_no,full_name,email,mobile,gender,department_id,semester,division,status)
            VALUES (?,?,?,?,?,?,?,?,?,?, 'Active')`, [userInsert.insertId, studentId, enrollmentNo, name, email, body.mobile || '', body.gender || 'Not specified', departments[0].id, semester, String(body.division || 'A').trim()]);
          profileId = profile.insertId;
        }
      }
      return { id: userInsert.insertId, profile_id: profileId, name, email, role, is_active: true, must_change_password: true, temporary_password: password };
    });
    return result(res, created, 201);
  }));

  api('/users/provisioning-status', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method !== 'GET') return next();
    const [students, faculty] = await Promise.all([
      query(pool, 'SELECT COUNT(*) AS total FROM students WHERE user_id IS NULL'),
      query(pool, 'SELECT COUNT(*) AS total FROM faculty f LEFT JOIN users u ON u.id=f.user_id WHERE u.id IS NULL')
    ]);
    const studentCount = Number(students[0].total);
    const facultyCount = Number(faculty[0].total);
    result(res, { students: studentCount, faculty: facultyCount, total: studentCount + facultyCount });
  }));

  api('/users/provision-existing', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method !== 'POST') return next();
    const accounts = await transaction(pool, async connection => {
      const [studentRole] = await connection.query('SELECT id FROM roles WHERE code=?', ['student']);
      const [facultyRole] = await connection.query('SELECT id FROM roles WHERE code=?', ['faculty']);
      if (!studentRole.length || !facultyRole.length) {
        const error = new Error('Role definitions are missing. Apply database migration 004.');
        error.status = 500;
        throw error;
      }
      const [students] = await connection.query(`SELECT id,full_name,email,mobile,gender,department_id,semester,division
        FROM students WHERE user_id IS NULL ORDER BY id FOR UPDATE`);
      const [faculties] = await connection.query(`SELECT f.id,f.employee_id,u.name,u.email,f.mobile,f.department_id
        FROM faculty f LEFT JOIN users u ON u.id=f.user_id WHERE u.id IS NULL ORDER BY f.id FOR UPDATE`);
      const created = [];
      for (const student of students) {
        const email = await uniqueCollegeEmail(connection, student.full_name);
        const password = temporaryPassword();
        const hash = await bcrypt.hash(password, 12);
        const [user] = await connection.query(`INSERT INTO users (name,email,password_hash,role,role_id,must_change_password,is_active)
          VALUES (?,?,?,'student',?,TRUE,TRUE)`, [student.full_name, email, hash, studentRole[0].id]);
        await connection.query('UPDATE students SET user_id=?,email=? WHERE id=? AND user_id IS NULL', [user.insertId, email, student.id]);
        created.push({ name: student.full_name, email, role: 'student', temporary_password: password });
      }
      for (const faculty of faculties) {
        const name = faculty.name || faculty.employee_id;
        const email = await uniqueCollegeEmail(connection, name);
        const password = temporaryPassword();
        const hash = await bcrypt.hash(password, 12);
        const [user] = await connection.query(`INSERT INTO users (name,email,password_hash,role,role_id,must_change_password,is_active)
          VALUES (?,?,?,'faculty',?,TRUE,TRUE)`, [name, email, hash, facultyRole[0].id]);
        await connection.query('UPDATE faculty SET user_id=? WHERE id=? AND user_id IS NULL', [user.insertId, faculty.id]);
        created.push({ name, email, role: 'faculty', temporary_password: password });
      }
      return created;
    });
    result(res, { created: accounts.length, accounts });
  }));

  api('/users/:id/reset-password', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method !== 'POST') return next();
    const password = temporaryPassword();
    const hash = await bcrypt.hash(password, 12);
    const [updated] = await pool.query('UPDATE users SET password_hash=?,must_change_password=TRUE WHERE id=?', [hash, req.params.id]);
    if (!updated.affectedRows) return res.status(404).json({ error: 'User account not found.' });
    return result(res, { temporary_password: password, must_change_password: true });
  }));

  api('/users/:id', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method === 'PUT') {
      const body = req.body || {};
      const user = (await query(pool, 'SELECT id,name,email,role,is_active FROM users WHERE id=?', [req.params.id]))[0];
      if (!user) return res.status(404).json({ error: 'User account not found.' });
      const name = body.name === undefined ? user.name : String(body.name).trim();
      const email = body.email === undefined ? user.email : String(body.email).trim().toLowerCase();
      const isActive = body.is_active === undefined ? Boolean(user.is_active) : body.is_active;
      if (!name || name.length > 140 || !/^[^\s@]+@[^\s@]+$/.test(email) || typeof isActive !== 'boolean') return res.status(400).json({ error: 'Provide a valid name, email and active status.' });
      await transaction(pool, async connection => {
        await connection.query('UPDATE users SET name=?,email=?,is_active=? WHERE id=?', [name, email, isActive, req.params.id]);
        await connection.query('UPDATE students SET full_name=?,email=?,status=? WHERE user_id=?', [name, email, isActive ? 'Active' : 'Inactive', req.params.id]);
        await connection.query('UPDATE faculty SET status=? WHERE user_id=?', [isActive ? 'Active' : 'Inactive', req.params.id]);
      });
      return result(res, { id: user.id, name, email, role: user.role, is_active: isActive });
    }
    if (req.method === 'DELETE') {
      if (Number(req.params.id) === Number(req.user.id)) return res.status(409).json({ error: 'You cannot delete your own account.' });
      const user = (await query(pool, 'SELECT id,role FROM users WHERE id=?', [req.params.id]))[0];
      if (!user) return res.status(404).json({ error: 'User account not found.' });
      if (user.role === 'admin') {
        const admins = await query(pool, `SELECT COUNT(*) AS total FROM users WHERE role='admin' AND is_active=TRUE`);
        if (Number(admins[0].total) <= 1) return res.status(409).json({ error: 'The last active admin account cannot be deleted.' });
      }
      if (user.role === 'student') {
        const attendance = await query(pool, 'SELECT COUNT(*) AS total FROM attendance a JOIN students s ON s.id=a.student_id WHERE s.user_id=?', [req.params.id]);
        if (Number(attendance[0].total)) return res.status(409).json({ error: 'This student has attendance history. Deactivate the account to preserve its records.' });
        await pool.query('DELETE FROM students WHERE user_id=?', [req.params.id]);
      }
      await pool.query('DELETE FROM users WHERE id=?', [req.params.id]);
      return result(res, { deleted: true });
    }
    return next();
  }));

  api('/student/me', [auth, roles('student')], route(async (req, res) => {
    const rows = await query(pool, `SELECT s.id, s.full_name AS name, s.student_id, s.email, d.name AS department, s.semester, s.division
      FROM students s JOIN departments d ON d.id = s.department_id WHERE s.user_id = ?`, [req.user.id]);
    if (!rows.length) return res.status(403).json({ error: 'No student profile is linked to this account.' });
    result(res, rows[0]);
  }));

  api('/dashboard', [auth, roles('admin', 'faculty')], route(async (_req, res) => {
    const [rows, studentRows, facultyRows, subjectRows, classRows] = await Promise.all([
      query(pool, attendanceSelect),
      query(pool, `SELECT s.*, d.name AS department, EXISTS(SELECT 1 FROM face_data fd WHERE fd.student_id=s.id) AS face_registered
        FROM students s JOIN departments d ON d.id=s.department_id`),
      query(pool, 'SELECT COUNT(*) AS total FROM faculty'),
      query(pool, 'SELECT id, code, name, (SELECT COUNT(*) FROM attendance a WHERE a.subject_id=subjects.id AND a.status=?) AS present, (SELECT COUNT(*) FROM attendance a WHERE a.subject_id=subjects.id AND a.status=?) AS absent FROM subjects', ['Present', 'Absent']),
      query(pool, 'SELECT COUNT(*) AS total FROM classes')
    ]);
    const currentDate = new Date().toISOString().slice(0, 10);
    const currentRows = rows.filter(row => row.date === currentDate);
    const overall = statsFor(rows);
    const students = studentRows.map(student => ({
      ...student,
      ...statsFor(rows.filter(row => Number(row.student_id) === Number(student.id)))
    }));
    const dailyDates = [...new Set(rows.map(row => row.date))].sort().slice(-7);
    const subjects = subjectRows.map(subject => {
      const summary = statsFor(rows.filter(row => row.subject === subject.name));
      return { ...subject, ...summary };
    });
    result(res, {
      totalStudents: studentRows.length,
      presentToday: currentRows.filter(row => row.status === 'Present').length,
      absentToday: currentRows.filter(row => row.status === 'Absent').length,
      attendancePercentage: overall.percentage,
      totalFaculty: facultyRows[0].total,
      totalClasses: classRows[0].total,
      activeSessions: currentRows.length ? 1 : 0,
      daily: dailyDates.map(date => ({ date, ...statsFor(rows.filter(row => row.date === date)) })),
      subjects,
      students,
      lowAttendance: students.filter(student => student.percentage < attendanceThreshold),
      topAttendance: students.filter(student => student.totalClasses).sort((a, b) => b.percentage - a.percentage).slice(0, 5)
    });
  }));

  api('/students', [auth, roles('admin', 'faculty')], route(async (_req, res, next) => {
    if (_req.method !== 'GET') return next();
    const rows = await query(pool, `SELECT s.id, s.user_id, s.student_id, s.enrollment_no, s.full_name, s.email,
      s.mobile, s.gender, d.name AS department, s.semester, s.division, s.status,
      EXISTS(SELECT 1 FROM face_data fd WHERE fd.student_id=s.id) AS face_registered
      FROM students s JOIN departments d ON d.id=s.department_id ORDER BY s.full_name`);
    result(res, rows.map(row => ({ ...row, face_registered: Boolean(row.face_registered) })));
  }));

  api('/students', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method !== 'POST') return next();
    const body = req.body || {};
    const name = typeof body.full_name === 'string' ? body.full_name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const department = typeof body.department === 'string' ? body.department.trim() : '';
    if (!name || name.length > 160 || !email || email.length > 160 || !department || typeof body.password !== 'string' || body.password.length < 12) {
      return res.status(400).json({ error: 'Name, email, department and a temporary password of at least 12 characters are required.' });
    }
    const semester = Number(body.semester || 1);
    if (!Number.isInteger(semester) || semester < 1 || semester > 8) return res.status(400).json({ error: 'Semester must be between 1 and 8.' });
    const generated = crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
    const student = await transaction(pool, async connection => {
      const [roleRows] = await connection.query('SELECT id FROM roles WHERE code=?', ['student']);
      if (!roleRows.length) { const error = new Error('Role definitions are missing. Apply database migration 004.'); error.status = 500; throw error; }
      const [departments] = await connection.query('SELECT id FROM departments WHERE name=?', [department]);
      if (!departments.length) {
        const error = new Error('Department not found. Configure the department in MySQL first.');
        error.status = 400;
        throw error;
      }
      const passwordHash = await bcrypt.hash(body.password, 12);
      const [userInsert] = await connection.query('INSERT INTO users (name,email,password_hash,role,role_id,must_change_password) VALUES (?,?,?,?,?,FALSE)', [name, email, passwordHash, 'student', roleRows[0].id]);
      const studentId = body.student_id || `STU-${new Date().getFullYear()}-${generated}`;
      const enrollmentNo = body.enrollment_no || `ENR-${generated}`;
      const [studentInsert] = await connection.query(`INSERT INTO students
        (user_id,student_id,enrollment_no,full_name,email,mobile,gender,department_id,semester,division,status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [userInsert.insertId, studentId, enrollmentNo, name, email, body.mobile || '', body.gender || 'Not specified', departments[0].id, semester, body.division || 'A', 'Active']);
      return { id: studentInsert.insertId, user_id: userInsert.insertId, student_id: studentId, enrollment_no: enrollmentNo, full_name: name, email, mobile: body.mobile || '', gender: body.gender || 'Not specified', department, semester, division: body.division || 'A', status: 'Active', face_registered: false };
    });
    result(res, student, 201);
  }));

  api('/students/:id', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method === 'PUT') {
      const body = req.body || {};
      const current = (await query(pool, `SELECT s.*, d.name AS department FROM students s JOIN departments d ON d.id=s.department_id WHERE s.id=?`, [req.params.id]))[0];
      if (!current) return res.status(404).json({ error: 'Student not found.' });
      const values = {
        full_name: body.full_name === undefined ? current.full_name : String(body.full_name).trim(),
        email: body.email === undefined ? current.email : String(body.email).trim().toLowerCase(),
        mobile: body.mobile === undefined ? current.mobile : body.mobile,
        department: body.department === undefined ? current.department : String(body.department).trim(),
        semester: body.semester === undefined ? current.semester : Number(body.semester),
        division: body.division === undefined ? current.division : body.division,
        status: body.status === undefined ? current.status : body.status
      };
      if (!values.full_name || !values.email || !Number.isInteger(values.semester) || values.semester < 1 || values.semester > 8 || !['Active', 'Inactive', 'Graduated'].includes(values.status)) {
        return res.status(400).json({ error: 'Provide valid student details and status.' });
      }
      const updated = await transaction(pool, async connection => {
        let departmentId = current.department_id;
        if (values.department !== current.department) {
          const [departments] = await connection.query('SELECT id FROM departments WHERE name=?', [values.department]);
          if (!departments.length) {
            const error = new Error('Department not found.');
            error.status = 400;
            throw error;
          }
          departmentId = departments[0].id;
        }
        await connection.query('UPDATE students SET full_name=?,email=?,mobile=?,department_id=?,semester=?,division=?,status=? WHERE id=?',
          [values.full_name, values.email, values.mobile, departmentId, values.semester, values.division, values.status, req.params.id]);
        await connection.query('UPDATE users SET name=?,email=?,is_active=? WHERE id=?',
          [values.full_name, values.email, values.status === 'Active', current.user_id]);
        return { ...current, ...values };
      });
      return result(res, updated);
    }
    if (req.method === 'DELETE') {
      const deleted = await transaction(pool, async connection => {
        const [students] = await connection.query('SELECT user_id FROM students WHERE id=?', [req.params.id]);
        if (!students.length) return false;
        await connection.query('DELETE FROM students WHERE id=?', [req.params.id]);
        if (students[0].user_id) await connection.query('DELETE FROM users WHERE id=?', [students[0].user_id]);
        return true;
      });
      if (!deleted) return res.status(404).json({ error: 'Student not found.' });
      return result(res, { deleted: true });
    }
    return next();
  }));

  api('/faculty', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method === 'GET') {
      const rows = await query(pool, `SELECT f.id, f.employee_id AS faculty_id, u.name, u.email, f.mobile,
        d.name AS department, f.status, COALESCE(
          GROUP_CONCAT(DISTINCT class_sub.name ORDER BY class_sub.name SEPARATOR ', '),
          GROUP_CONCAT(DISTINCT direct_sub.name ORDER BY direct_sub.name SEPARATOR ', '),
          'Unassigned') AS subject
        FROM faculty f JOIN users u ON u.id=f.user_id JOIN departments d ON d.id=f.department_id
        LEFT JOIN classes c ON c.faculty_id=f.id
        LEFT JOIN subjects class_sub ON class_sub.id=c.subject_id
        LEFT JOIN subjects direct_sub ON direct_sub.faculty_id=f.id
        GROUP BY f.id,f.employee_id,u.name,u.email,f.mobile,d.name,f.status ORDER BY u.name`);
      return result(res, rows);
    }
    if (req.method === 'POST') {
      const body = req.body || {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const department = typeof body.department === 'string' ? body.department.trim() : '';
      if (!name || name.length > 140 || !email || email.length > 160 || !department || typeof body.password !== 'string' || body.password.length < 12) {
        return res.status(400).json({ error: 'Name, email, department and a temporary password of at least 12 characters are required.' });
      }
      if (body.status !== undefined && !['Active', 'Inactive'].includes(body.status)) return res.status(400).json({ error: 'Faculty status must be Active or Inactive.' });
      const record = await transaction(pool, async connection => {
        const [roleRows] = await connection.query('SELECT id FROM roles WHERE code=?', ['faculty']);
        if (!roleRows.length) { const error = new Error('Role definitions are missing. Apply database migration 004.'); error.status = 500; throw error; }
        const [departments] = await connection.query('SELECT id FROM departments WHERE name=?', [department]);
        if (!departments.length) {
          const error = new Error('Department not found. Configure the department in MySQL first.');
          error.status = 400;
          throw error;
        }
        const passwordHash = await bcrypt.hash(body.password, 12);
        const status = body.status || 'Active';
        const [userInsert] = await connection.query('INSERT INTO users (name,email,password_hash,role,role_id,must_change_password,is_active) VALUES (?,?,?,?,?,FALSE,?)',
          [name, email, passwordHash, 'faculty', roleRows[0].id, status === 'Active']);
        const facultyId = body.faculty_id || `FAC-${crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
        const [facultyInsert] = await connection.query('INSERT INTO faculty (user_id,employee_id,department_id,mobile,status) VALUES (?,?,?,?,?)',
          [userInsert.insertId, facultyId, departments[0].id, body.mobile || '', status]);
        return { id: facultyInsert.insertId, faculty_id: facultyId, name, email, mobile: body.mobile || '', department, subject: 'Unassigned', status };
      });
      return result(res, record, 201);
    }
    return next();
  }));

  api('/faculty/:id', [auth, roles('admin')], route(async (req, res, next) => {
    if (req.method === 'PUT') {
      const body = req.body || {};
      const existing = (await query(pool, `SELECT f.id,f.user_id,f.mobile,f.status,d.name AS department,u.name,u.email
        FROM faculty f JOIN users u ON u.id=f.user_id JOIN departments d ON d.id=f.department_id WHERE f.id=?`, [req.params.id]))[0];
      if (!existing) return res.status(404).json({ error: 'Faculty member not found.' });
      const name = body.name === undefined ? existing.name : String(body.name).trim();
      const email = body.email === undefined ? existing.email : String(body.email).trim().toLowerCase();
      const department = body.department === undefined ? existing.department : String(body.department).trim();
      const mobile = body.mobile === undefined ? existing.mobile : body.mobile;
      const status = body.status === undefined ? existing.status : body.status;
      if (!name || !email || !['Active', 'Inactive'].includes(status)) return res.status(400).json({ error: 'Provide valid faculty details and status.' });
      await transaction(pool, async connection => {
        const [departments] = await connection.query('SELECT id FROM departments WHERE name=?', [department]);
        if (!departments.length) {
          const error = new Error('Department not found.');
          error.status = 400;
          throw error;
        }
        await connection.query('UPDATE users SET name=?,email=?,is_active=? WHERE id=?', [name, email, status === 'Active', existing.user_id]);
        await connection.query('UPDATE faculty SET department_id=?,mobile=?,status=? WHERE id=?', [departments[0].id, mobile, status, req.params.id]);
      });
      return result(res, { id: existing.id, name, email, department, mobile, status, subject: 'Unassigned' });
    }
    if (req.method === 'DELETE') {
      const [deletion] = await pool.query('DELETE FROM faculty WHERE id=?', [req.params.id]);
      if (!deletion.affectedRows) return res.status(404).json({ error: 'Faculty member not found.' });
      return result(res, { deleted: true });
    }
    return next();
  }));

  api('/subjects', [auth, roles('admin', 'faculty')], route(async (req, res, next) => {
    if (req.method === 'GET') {
      const rows = await query(pool, `SELECT sub.id,sub.code,sub.name,d.name AS department,sub.semester,sub.credits,
        COALESCE(GROUP_CONCAT(DISTINCT COALESCE(class_user.name,direct_user.name) ORDER BY COALESCE(class_user.name,direct_user.name) SEPARATOR ', '),'Unassigned') AS faculty,'Active' AS status
        FROM subjects sub JOIN departments d ON d.id=sub.department_id
        LEFT JOIN classes c ON c.subject_id=sub.id
        LEFT JOIN faculty class_faculty ON class_faculty.id=c.faculty_id
        LEFT JOIN users class_user ON class_user.id=class_faculty.user_id
        LEFT JOIN faculty direct_faculty ON direct_faculty.id=sub.faculty_id
        LEFT JOIN users direct_user ON direct_user.id=direct_faculty.user_id
        GROUP BY sub.id,sub.code,sub.name,d.name,sub.semester,sub.credits ORDER BY sub.name`);
      return result(res, rows);
    }
    if (req.method === 'POST') {
      if (req.user.role !== 'admin' && req.user.role !== 'faculty') return res.status(403).json({ error: 'You are not authorized for this action.' });
      const body = req.body || {};
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const department = typeof body.department === 'string' ? body.department.trim() : '';
      const semester = Number(body.semester || 1);
      const credits = Number(body.credits || 3);
      if (!code || !name || !department) return res.status(400).json({ error: 'Course name, code and department are required.' });
      if (!Number.isInteger(semester) || semester < 1 || semester > 8) return res.status(400).json({ error: 'Semester must be between 1 and 8.' });
      if (!Number.isInteger(credits) || credits < 1 || credits > 127) return res.status(400).json({ error: 'Credits must be between 1 and 127.' });
      const [departments] = await pool.query('SELECT id FROM departments WHERE name=?', [department]);
      if (!departments.length) return res.status(400).json({ error: 'Department not found.' });
      const facultyName = typeof body.faculty === 'string' ? body.faculty.trim() : '';
      const [faculty] = facultyName && facultyName !== 'Unassigned'
        ? await pool.query(`SELECT f.id FROM faculty f JOIN users u ON u.id=f.user_id WHERE u.name=? AND f.department_id=?`, [facultyName, departments[0].id])
        : [[]];
      if (facultyName && facultyName !== 'Unassigned' && !faculty.length) return res.status(400).json({ error: 'Select an existing faculty member.' });
      const [insert] = await pool.query('INSERT INTO subjects (code,name,department_id,semester,credits,faculty_id) VALUES (?,?,?,?,?,?)',
        [code, name, departments[0].id, semester, credits, faculty[0]?.id || null]);
      return result(res, { id: insert.insertId, code, name, department, semester, credits, faculty: facultyName || 'Unassigned', status: 'Active' }, 201);
    }
    return next();
  }));

  api('/subjects/:id', [auth, roles('admin', 'faculty')], route(async (req, res, next) => {
    if (req.method === 'PUT') {
      if (req.user.role !== 'admin') return res.status(403).json({ error: 'You are not authorized for this action.' });
      const current = (await query(pool, `SELECT sub.*,d.name AS department,COALESCE(u.name,'Unassigned') AS faculty
        FROM subjects sub JOIN departments d ON d.id=sub.department_id
        LEFT JOIN faculty f ON f.id=sub.faculty_id LEFT JOIN users u ON u.id=f.user_id WHERE sub.id=?`, [req.params.id]))[0];
      if (!current) return res.status(404).json({ error: 'Course not found.' });
      const body = req.body || {};
      const values = {
        code: body.code === undefined ? current.code : String(body.code).trim(),
        name: body.name === undefined ? current.name : String(body.name).trim(),
        department: body.department === undefined ? current.department : String(body.department).trim(),
        semester: body.semester === undefined ? current.semester : Number(body.semester),
        credits: body.credits === undefined ? current.credits : Number(body.credits),
        faculty: body.faculty === undefined ? current.faculty : String(body.faculty).trim()
      };
      if (!values.code || !values.name || !Number.isInteger(values.semester) || values.semester < 1 || values.semester > 8 ||
          !Number.isInteger(values.credits) || values.credits < 1 || values.credits > 127) {
        return res.status(400).json({ error: 'Provide valid course details.' });
      }
      const [departments] = await pool.query('SELECT id FROM departments WHERE name=?', [values.department]);
      if (!departments.length) return res.status(400).json({ error: 'Department not found.' });
      const [faculty] = values.faculty && values.faculty !== 'Unassigned'
        ? await pool.query(`SELECT f.id FROM faculty f JOIN users u ON u.id=f.user_id WHERE u.name=? AND f.department_id=?`, [values.faculty, departments[0].id])
        : [[]];
      if (values.faculty && values.faculty !== 'Unassigned' && !faculty.length) return res.status(400).json({ error: 'Select an existing faculty member.' });
      await pool.query('UPDATE subjects SET code=?,name=?,department_id=?,semester=?,credits=?,faculty_id=? WHERE id=?',
        [values.code, values.name, departments[0].id, values.semester, values.credits, faculty[0]?.id || null, req.params.id]);
      return result(res, { id: Number(req.params.id), ...values, status: 'Active' });
    }
    if (req.method === 'DELETE') {
      const [deletion] = await pool.query('DELETE FROM subjects WHERE id=?', [req.params.id]);
      if (!deletion.affectedRows) return res.status(404).json({ error: 'Course not found.' });
      return result(res, { deleted: true });
    }
    return next();
  }));

  api('/classes', [auth, roles('admin', 'faculty')], route(async (req, res, next) => {
    if (req.method === 'GET') {
      const rows = await query(pool, `SELECT c.id,c.name,c.semester,c.division,d.name AS department,sub.name AS subject,
        COALESCE(u.name,'Unassigned') AS faculty
        FROM classes c JOIN departments d ON d.id=c.department_id
        LEFT JOIN subjects sub ON sub.id=c.subject_id LEFT JOIN faculty f ON f.id=c.faculty_id LEFT JOIN users u ON u.id=f.user_id
        ORDER BY c.semester,c.name,c.division`);
      return result(res, rows);
    }
    if (req.method === 'POST') {
      const body = req.body || {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const department = typeof body.department === 'string' ? body.department.trim() : '';
      const division = typeof body.division === 'string' ? body.division.trim() : '';
      const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
      const facultyName = typeof body.faculty === 'string' ? body.faculty.trim() : '';
      const semester = Number(body.semester);
      if (!name || !department || !division || !subject || !Number.isInteger(semester) || semester < 1 || semester > 8) {
        return res.status(400).json({ error: 'Class name, department, semester, division and course are required.' });
      }
      const [departments] = await pool.query('SELECT id FROM departments WHERE name=?', [department]);
      if (!departments.length) return res.status(400).json({ error: 'Select an existing department and course.' });
      const [subjects] = await pool.query('SELECT id FROM subjects WHERE name=? AND department_id=? AND semester=?',
        [subject, departments[0].id, semester]);
      const [faculties] = facultyName && facultyName !== 'Unassigned'
        ? await pool.query(`SELECT f.id FROM faculty f JOIN users u ON u.id=f.user_id WHERE u.name=? AND f.department_id=?`, [facultyName, departments[0].id])
        : [[]];
      if (!subjects.length) return res.status(400).json({ error: 'Select an existing course for this department and semester.' });
      if (facultyName && facultyName !== 'Unassigned' && !faculties.length) return res.status(400).json({ error: 'Select an existing faculty member.' });
      const [insert] = await pool.query('INSERT INTO classes (name,semester,division,department_id,faculty_id,subject_id) VALUES (?,?,?,?,?,?)',
        [name, semester, division, departments[0].id, faculties[0]?.id || null, subjects[0].id]);
      return result(res, { id: insert.insertId, name, semester, division, department, subject, faculty: facultyName || 'Unassigned' }, 201);
    }
    return next();
  }));

  api('/classes/:id', [auth, roles('admin', 'faculty')], route(async (req, res, next) => {
    if (req.method !== 'DELETE') return next();
    const [deletion] = await pool.query('DELETE FROM classes WHERE id=?', [req.params.id]);
    if (!deletion.affectedRows) return res.status(404).json({ error: 'Class assignment not found.' });
    result(res, { deleted: true });
  }));

  api('/attendance', [auth], route(async (req, res, next) => {
    if (req.method !== 'GET') return next();
    if (!['admin', 'faculty', 'student'].includes(req.user.role)) return res.status(403).json({ error: 'You are not authorized for this action.' });
    if (req.user.role === 'student') {
      const profiles = await query(pool, 'SELECT id FROM students WHERE user_id=?', [req.user.id]);
      if (!profiles.length) return res.status(403).json({ error: 'No student profile is linked to this account.' });
    }
    const filters = [];
    const values = [];
    if (req.user.role === 'student') {
      filters.push('s.user_id=?');
      values.push(req.user.id);
    }
    if (req.query.date) {
      if (!validDate(String(req.query.date))) return res.status(400).json({ error: 'A valid attendance date is required.' });
      filters.push('a.attendance_date=?');
      values.push(req.query.date);
    }
    if (req.query.month && /^\d{4}-\d{2}$/.test(String(req.query.month))) {
      filters.push("DATE_FORMAT(a.attendance_date,'%Y-%m')=?");
      values.push(req.query.month);
    }
    for (const [key, column] of [['subject', 'sub.name'], ['faculty', 'fu.name'], ['status', 'a.status']]) {
      if (req.query[key]) {
        filters.push(`${column}=?`);
        values.push(req.query[key]);
      }
    }
    if (req.query.search) {
      const pattern = `%${String(req.query.search).trim()}%`;
      filters.push('(s.full_name LIKE ? OR s.student_id LIKE ? OR sub.name LIKE ? OR c.name LIKE ? OR fu.name LIKE ?)');
      values.push(pattern, pattern, pattern, pattern, pattern);
    }
    let rows = await query(pool, `${attendanceSelect}${filters.length ? ` WHERE ${filters.join(' AND ')}` : ''} ORDER BY a.attendance_date DESC,a.attendance_time DESC`, values);
    if (req.user.role === 'student') rows = rows.map(row => ({ id: row.id, date: row.date, time: row.time, status: row.status, method: row.method, subject: row.subject, class_name: row.class_name }));
    result(res, rows);
  }));

  api('/search', [auth, roles('admin', 'faculty')], route(async (req, res) => {
    const term = String(req.query.q || '').trim();
    if (!term) return result(res, []);
    const pattern = `%${term}%`;
    const [students, faculty, subjects, attendance] = await Promise.all([
      query(pool, `SELECT s.full_name AS label,s.student_id AS detail FROM students s WHERE s.full_name LIKE ? OR s.student_id LIKE ? OR s.email LIKE ? LIMIT 25`, [pattern, pattern, pattern]),
      query(pool, `SELECT u.name AS label,f.employee_id AS detail FROM faculty f JOIN users u ON u.id=f.user_id WHERE u.name LIKE ? OR f.employee_id LIKE ? OR u.email LIKE ? LIMIT 25`, [pattern, pattern, pattern]),
      query(pool, `SELECT name AS label,code AS detail FROM subjects WHERE name LIKE ? OR code LIKE ? LIMIT 25`, [pattern, pattern]),
      query(pool, `${attendanceSelect} WHERE s.full_name LIKE ? OR sub.name LIKE ? OR c.name LIKE ? LIMIT 25`, [pattern, pattern, pattern])
    ]);
    result(res, [
      ...students.map(row => ({ ...row, type: 'Student' })),
      ...faculty.map(row => ({ ...row, type: 'Faculty' })),
      ...subjects.map(row => ({ ...row, type: 'Course' })),
      ...attendance.map(row => ({ type: 'Attendance', label: `${row.student} · ${row.subject}`, detail: `${row.date} · ${row.status}` }))
    ].slice(0, 25));
  }));

  api('/attendance', [auth, roles('admin', 'faculty')], route(async (req, res, next) => {
    if (req.method !== 'POST') return next();
    const body = req.body || {};
    const studentId = Number(body.student_id);
    const classId = body.class_id === undefined ? null : Number(body.class_id);
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const className = typeof body.class_name === 'string' ? body.class_name.trim() : '';
    const date = body.date || new Date().toISOString().slice(0, 10);
    const status = body.status || 'Present';
    const method = body.method || 'Manual';
    if (!Number.isInteger(studentId) || !subject || !className || !['Present', 'Absent'].includes(status) || !['Manual', 'Face Recognition'].includes(method) || !validDate(date)) {
      return res.status(400).json({ error: 'Student, course, class, date, method and valid status are required.' });
    }
    if (method !== 'Manual') return res.status(501).json({ error: 'Face recognition attendance is unavailable until verified face matching is implemented.' });
    if (classId !== null && (!Number.isInteger(classId) || classId < 1)) return res.status(400).json({ error: 'Select a valid class assignment.' });
    const classFilter = classId === null ? 'c.name=?' : 'c.id=? AND c.name=?';
    const classValues = classId === null ? [className] : [classId, className];
    const [matches] = await pool.query(`SELECT c.id AS class_id,sub.id AS subject_id,c.faculty_id,s.full_name
      FROM classes c JOIN subjects sub ON sub.id=c.subject_id JOIN students s ON s.id=?
      WHERE ${classFilter} AND sub.name=? AND c.department_id=s.department_id AND c.semester=s.semester AND c.division=s.division`,
    [studentId, ...classValues, subject]);
    if (!matches.length) return res.status(400).json({ error: 'Select an existing student, class and course assignment.' });
    const [insert] = await pool.query(`INSERT INTO attendance (student_id,subject_id,faculty_id,class_id,attendance_date,attendance_time,status,attendance_method)
      VALUES (?,?,?,?,?,CURRENT_TIME,?,?)`, [studentId, matches[0].subject_id, matches[0].faculty_id, matches[0].class_id, date, status, method]);
    const rows = await query(pool, `${attendanceSelect} WHERE a.id=?`, [insert.insertId]);
    result(res, rows[0], 201);
  }));

  api('/attendance/bulk', [auth, roles('admin', 'faculty')], route(async (req, res) => {
    const { records, subject, class_name: className } = req.body || {};
    const classId = req.body?.class_id === undefined ? null : Number(req.body.class_id);
    const date = req.body?.date || new Date().toISOString().slice(0, 10);
    if (!Array.isArray(records) || !records.length || !subject || !className || !validDate(date)) {
      return res.status(400).json({ error: 'A roster, course, class and valid date are required.' });
    }
    if (classId !== null && (!Number.isInteger(classId) || classId < 1)) return res.status(400).json({ error: 'Select a valid class assignment.' });
    const updated = await transaction(pool, async connection => {
      const classFilter = classId === null ? 'c.name=?' : 'c.id=? AND c.name=?';
      const classValues = classId === null ? [className] : [classId, className];
      const [classes] = await connection.query(`SELECT c.id AS class_id,sub.id AS subject_id,c.faculty_id,c.department_id,c.semester,c.division FROM classes c
        JOIN subjects sub ON sub.id=c.subject_id WHERE ${classFilter} AND sub.name=?`, [...classValues, subject]);
      if (!classes.length) {
        const error = new Error('Select an existing class and course assignment.');
        error.status = 400;
        throw error;
      }
      let saved = 0;
      for (const record of records) {
        const studentId = Number(record.student_id);
        if (!Number.isInteger(studentId) || !['Present', 'Absent'].includes(record.status)) continue;
        const [student] = await connection.query(`SELECT id FROM students WHERE id=? AND department_id=? AND semester=? AND division=?`,
          [studentId, classes[0].department_id, classes[0].semester, classes[0].division]);
        if (!student.length) continue;
        await connection.query(`INSERT INTO attendance
          (student_id,subject_id,faculty_id,class_id,attendance_date,attendance_time,status,attendance_method)
          VALUES (?,?,?,?,?,CURRENT_TIME,?,'Manual')
          ON DUPLICATE KEY UPDATE faculty_id=VALUES(faculty_id),attendance_time=CURRENT_TIME,status=VALUES(status),attendance_method='Manual'`,
        [studentId, classes[0].subject_id, classes[0].faculty_id, classes[0].class_id, date, record.status]);
        saved += 1;
      }
      return saved;
    });
    const rows = await query(pool, `${attendanceSelect} WHERE sub.name=? AND c.name=? AND a.attendance_date=? ORDER BY s.full_name`, [subject, className, date]);
    result(res, { saved: updated, records: rows });
  }));

  api('/face/register', [auth, roles('admin', 'faculty')], route(async (req, res) => {
    res.status(501).json({ error: 'Face registration is unavailable. The application does not yet provide secure descriptor capture and encryption.' });
  }));

  api('/face/recognize', [auth, roles('admin', 'faculty')], route(async (_req, res) => {
    res.status(501).json({ error: 'Face recognition is not implemented. Use manual attendance until a verified matching service is configured.' });
  }));

  api('/reports', [auth, roles('admin', 'faculty')], route(async (req, res) => {
    let rows = await query(pool, attendanceSelect);
    if (req.query.period === 'weekly' || req.query.period === 'monthly') {
      const days = req.query.period === 'weekly' ? 7 : 30;
      const start = new Date();
      start.setUTCDate(start.getUTCDate() - days);
      const startDate = start.toISOString().slice(0, 10);
      rows = rows.filter(row => row.date >= startDate);
    }
    if (req.query.search) {
      const term = String(req.query.search).toLowerCase();
      rows = rows.filter(row => Object.values(row).some(value => String(value ?? '').toLowerCase().includes(term)));
    }
    result(res, { rows, summary: statsFor(rows), students: new Set(rows.map(row => row.student_id)).size });
  }));

  api('/analysis', [auth, roles('admin', 'faculty')], route(async (_req, res) => {
    const [rows, students, subjects, faculties] = await Promise.all([
      query(pool, attendanceSelect),
      query(pool, `SELECT s.id,s.student_id,s.full_name,s.email,d.name AS department,s.semester,s.division,s.status
        FROM students s JOIN departments d ON d.id=s.department_id`),
      query(pool, 'SELECT name FROM subjects ORDER BY name'),
      query(pool, `SELECT u.name FROM faculty f JOIN users u ON u.id=f.user_id ORDER BY u.name`)
    ]);
    const overall = statsFor(rows);
    const byStudent = students.map(student => ({ ...student, ...statsFor(rows.filter(row => Number(row.student_id) === Number(student.id))) }));
    const dates = [...new Set(rows.map(row => row.date))].sort();
    result(res, {
      overall,
      presentVsAbsent: { present: overall.present, absent: overall.absent },
      daily: dates.map(date => ({ date, ...statsFor(rows.filter(row => row.date === date)) })),
      courses: subjects.map(subject => ({ name: subject.name, ...statsFor(rows.filter(row => row.subject === subject.name)) })),
      faculty: faculties.map(member => ({ name: member.name, ...statsFor(rows.filter(row => row.faculty === member.name)) })),
      belowThreshold: byStudent.filter(student => student.totalClasses && student.percentage < attendanceThreshold),
      highest: byStudent.filter(student => student.totalClasses).sort((a, b) => b.percentage - a.percentage).slice(0, 5)
    });
  }));

  api('/notifications', [auth, roles('admin', 'faculty')], route(async (_req, res) => {
    const [rows] = await pool.query(`SELECT s.id,s.full_name,s.email,COUNT(a.id) AS total,
      SUM(a.status='Present') AS present FROM students s LEFT JOIN attendance a ON a.student_id=s.id
      GROUP BY s.id,s.full_name,s.email`);
    const lowAttendance = rows.filter(row => Number(row.total) > 0 && Math.round((Number(row.present) / Number(row.total)) * 100) < attendanceThreshold);
    const notifications = [];
    if (lowAttendance.length) notifications.push({
      id: 'low-attendance',
      title: 'Low attendance warning',
      message: `${lowAttendance.length} students are below the ${attendanceThreshold}% attendance threshold.`,
      type: 'warning',
      time: 'Current'
    });
    result(res, notifications);
  }));

  api('/attendance/:id', [auth, roles('admin', 'faculty')], route(async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).json({ error: 'Attendance record not found.' });
    if (req.method === 'DELETE') {
      const [deletion] = await pool.query('DELETE FROM attendance WHERE id=?', [id]);
      if (!deletion.affectedRows) return res.status(404).json({ error: 'Attendance record not found.' });
      return result(res, { deleted: true });
    }
    if (req.method !== 'PUT') return next();
    const current = (await query(pool, `${attendanceSelect} WHERE a.id=?`, [id]))[0];
    if (!current) return res.status(404).json({ error: 'Attendance record not found.' });
    const body = req.body || {};
    const status = body.status === undefined ? current.status : body.status;
    const method = body.method === undefined ? current.method : body.method;
    const date = body.date === undefined ? current.date : String(body.date);
    if (!['Present', 'Absent'].includes(status) || !['Manual', 'Face Recognition'].includes(method) || !validDate(date)) {
      return res.status(400).json({ error: 'Provide a valid status, attendance method and date.' });
    }
    if (method !== 'Manual') return res.status(501).json({ error: 'Face recognition attendance is unavailable until verified face matching is implemented.' });
    const subject = body.subject === undefined ? current.subject : String(body.subject).trim();
    const className = body.class_name === undefined ? current.class_name : String(body.class_name).trim();
    const [matches] = await pool.query(`SELECT c.id AS class_id,sub.id AS subject_id,c.faculty_id FROM classes c
      JOIN subjects sub ON sub.id=c.subject_id WHERE c.name=? AND sub.name=?`, [className, subject]);
    if (!matches.length) return res.status(400).json({ error: 'Select an existing class and course assignment.' });
    await pool.query(`UPDATE attendance SET subject_id=?,class_id=?,faculty_id=?,attendance_date=?,status=?,attendance_method=? WHERE id=?`,
      [matches[0].subject_id, matches[0].class_id, matches[0].faculty_id, date, status, method, id]);
    result(res, (await query(pool, `${attendanceSelect} WHERE a.id=?`, [id]))[0]);
  }));

  router.use((error, _req, res, _next) => {
    if (error.status) return res.status(error.status).json({ error: error.message });
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A record with the same unique value already exists.' });
    if (error.code === 'ER_ROW_IS_REFERENCED_2' || error.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(409).json({ error: 'This record is in use or references missing data.' });
    }
    console.error('MySQL API request failed:', error.message);
    res.status(500).json({ error: 'The database request could not be completed.' });
  });

  return router;
}

module.exports = { mysqlApi, statsFor, validDate };
