require('dotenv').config();
const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const helmet = require('helmet');
const fs = require('fs');
const { createDbPool, resolveDbConfig } = require('./db-config');
const { initDb } = require('./init-db');
const { mysqlApi } = require('./mysql-api');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;
const demo = process.env.DEMO_MODE !== 'false';
const JWT_SECRET = process.env.JWT_SECRET || (demo ? require('crypto').randomBytes(32).toString('hex') : '');
if (!JWT_SECRET) throw new Error('JWT_SECRET must be configured when DEMO_MODE=false.');
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '24h';
const threshold = Number(process.env.ATTENDANCE_THRESHOLD || 75);
if (!demo) resolveDbConfig(process.env);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

const today = new Date().toISOString().slice(0, 10);
const demoDbFile = path.join(__dirname, 'data.json');
const memory = {
  users: [
    { id: 1, name: 'Pavan Sir', email: 'admin@campus.local', password: process.env.DEMO_ADMIN_PASSWORD || '', role: 'admin' },
    { id: 2, name: 'Dr. Maya Shah', email: 'faculty@campus.local', password: process.env.DEMO_FACULTY_PASSWORD || '', role: 'faculty' },
    { id: 3, name: 'Riya Kapoor', email: 'student@campus.local', password: process.env.DEMO_STUDENT_PASSWORD || '', role: 'student' }
  ],
  departments: [{ id: 1, name: 'Computer Science', code: 'CSE' }, { id: 2, name: 'Information Technology', code: 'IT' }],
  faculty: [{ id: 1, faculty_id: 'FAC-001', name: 'Amisha Patel', email: 'amisha@gpvalsad.edu.in', mobile: '+91 98765 43001', department: 'Computer Science', subject: 'Database Systems', status: 'Active' }, { id: 2, faculty_id: 'FAC-002', name: 'Trushar Vasava', email: 'trushar@gpvalsad.edu.in', mobile: '+91 98765 43002', department: 'Information Technology', subject: 'Web Engineering', status: 'Active' }, { id: 3, faculty_id: 'FAC-003', name: 'Bhumi Patel', email: 'bhumi@gpvalsad.edu.in', mobile: '+91 98765 43003', department: 'Computer Science', subject: 'Computer Networks', status: 'Active' }, { id: 4, faculty_id: 'FAC-004', name: 'Vidhi Patel', email: 'vidhi@gpvalsad.edu.in', mobile: '+91 98765 43004', department: 'Information Technology', subject: 'Web Engineering', status: 'Active' }],
  subjects: [{ id: 1, code: 'CS301', name: 'Database Systems', department: 'Computer Science', semester: 5, credits: 4 }, { id: 2, code: 'CS305', name: 'Web Engineering', department: 'Computer Science', semester: 5, credits: 3 }, { id: 3, code: 'CS307', name: 'Computer Networks', department: 'Computer Science', semester: 5, credits: 3 }],
  classes: [{ id: 1, name: 'CSE 5A', semester: 5, division: 'A', department: 'Computer Science', subject: 'Database Systems', faculty: 'Dr. Maya Shah' }, { id: 2, name: 'CSE 5A', semester: 5, division: 'A', department: 'Computer Science', subject: 'Web Engineering', faculty: 'Dr. Maya Shah' }],
  students: [
    { id: 1, user_id: 3, student_id: 'STU-2024-001', enrollment_no: 'ENR/CSE/24001', full_name: 'Riya Kapoor', email: 'student@campus.local', mobile: '+91 98765 43210', gender: 'Female', department: 'Computer Science', semester: 5, division: 'A', status: 'Active', face_registered: true },
    { id: 2, student_id: 'STU-2024-002', enrollment_no: 'ENR/CSE/24002', full_name: 'Kabir Malhotra', email: 'kabir@campus.local', mobile: '+91 98765 43211', gender: 'Male', department: 'Computer Science', semester: 5, division: 'A', status: 'Active', face_registered: false },
    { id: 3, student_id: 'STU-2024-003', enrollment_no: 'ENR/CSE/24003', full_name: 'Anaya Iyer', email: 'anaya@campus.local', mobile: '+91 98765 43212', gender: 'Female', department: 'Computer Science', semester: 5, division: 'A', status: 'Active', face_registered: true },
    { id: 4, student_id: 'STU-2024-004', enrollment_no: 'ENR/IT/24004', full_name: 'Vihaan Rao', email: 'vihaan@campus.local', mobile: '+91 98765 43213', gender: 'Male', department: 'Information Technology', semester: 5, division: 'B', status: 'Active', face_registered: false },
    { id: 5, student_id: 'STU-2024-005', enrollment_no: 'ENR/CSE/24005', full_name: 'Sara Fernandes', email: 'sara@campus.local', mobile: '+91 98765 43214', gender: 'Female', department: 'Computer Science', semester: 5, division: 'A', status: 'Active', face_registered: true }
  ],
  attendance: [
    { id: 1, student_id: 1, student: 'Riya Kapoor', subject: 'Database Systems', class_name: 'CSE 5A', date: today, time: '09:12', status: 'Present', method: 'Face Recognition' },
    { id: 2, student_id: 2, student: 'Kabir Malhotra', subject: 'Database Systems', class_name: 'CSE 5A', date: today, time: '09:14', status: 'Present', method: 'Manual' },
    { id: 3, student_id: 3, student: 'Anaya Iyer', subject: 'Database Systems', class_name: 'CSE 5A', date: today, time: '09:16', status: 'Absent', method: 'Manual' },
    { id: 4, student_id: 5, student: 'Sara Fernandes', subject: 'Database Systems', class_name: 'CSE 5A', date: today, time: '09:18', status: 'Present', method: 'Face Recognition' },
    { id: 5, student_id: 1, student: 'Riya Kapoor', subject: 'Web Engineering', class_name: 'CSE 5A', date: today, time: '11:02', status: 'Present', method: 'Manual' },
    { id: 6, student_id: 2, student: 'Kabir Malhotra', subject: 'Web Engineering', class_name: 'CSE 5A', date: today, time: '11:04', status: 'Absent', method: 'Manual' }
  ],
  nextId: 20,
  nextFacultyId: 3,
  nextSubjectId: 4
};
let pool;
if (!demo) pool = createDbPool(process.env);
if (demo && fs.existsSync(demoDbFile)) Object.assign(memory, JSON.parse(fs.readFileSync(demoDbFile, 'utf8')));
if (demo) {
  for (const [index, key] of ['DEMO_ADMIN_PASSWORD', 'DEMO_FACULTY_PASSWORD', 'DEMO_STUDENT_PASSWORD'].entries()) {
    if (process.env[key] && memory.users[index]) memory.users[index].password = process.env[key];
  }
}
function persist() { if (demo) fs.writeFileSync(demoDbFile, JSON.stringify(memory, null, 2)); }
if (demo && !fs.existsSync(demoDbFile)) persist();
memory.admins ||= [];
async function prepareDemoUsers() {
  let changed = false;
  for (const [index, user] of memory.users.entries()) {
    user.is_active ??= true;
    user.must_change_password ??= false;
    if (!user.password_hash) {
      const password = user.password || process.env[['DEMO_ADMIN_PASSWORD', 'DEMO_FACULTY_PASSWORD', 'DEMO_STUDENT_PASSWORD'][index]];
      if (!password) throw new Error(`Set a password for the demo ${user.role} account before startup.`);
      user.password_hash = await bcrypt.hash(password, 12);
      delete user.password;
      changed = true;
    }
    if (user.role === 'admin' && !memory.admins.some(admin => Number(admin.user_id) === Number(user.id))) {
      memory.admins.push({ id: memory.admins.length + 1, user_id: user.id, title: 'Administrator' });
      changed = true;
    }
  }
  for (const student of memory.students) {
    const user = memory.users.find(item => item.role === 'student' && item.email.toLowerCase() === String(student.email).toLowerCase());
    if (user && !student.user_id) { student.user_id = user.id; changed = true; }
  }
  if (changed) persist();
}
function attendanceRows() { return memory.attendance.map(row => { const student = memory.students.find(item => item.id === row.student_id); const subject = memory.subjects.find(item => item.name === row.subject || item.id === row.subject_id); const faculty = memory.faculty.find(item => item.name === row.faculty || item.id === row.faculty_id); return { ...row, student_name: student?.full_name || row.student, student_id_code: student?.student_id || row.student_id_code || '', course: subject?.name || row.subject, course_code: subject?.code || '', faculty: faculty?.name || row.faculty || 'Unassigned' }; }); }
function statsFor(rows) { const present = rows.filter(row => row.status === 'Present').length; const absent = rows.filter(row => row.status === 'Absent').length; const total = present + absent; return { present, absent, totalClasses: total, percentage: total ? Math.round(present / total * 100) : 0 }; }

function tokenFor(user) { return jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role, must_change_password: Boolean(user.must_change_password) }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN }); }
function temporaryPassword() { return `${require('crypto').randomBytes(9).toString('base64url')}@${require('crypto').randomInt(1000, 10000)}`; }
function emailLocalPart(name) { return String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'user'; }
function newDemoEmail(name) { const base = emailLocalPart(name); let email = `${base}@college`; let suffix = 2; while (memory.users.some(user => user.email.toLowerCase() === email.toLowerCase())) email = `${base}${suffix++}@college`; return email; }
function publicDemoUser(user) { return { id: user.id, profile_id: user.profile_id || null, name: user.name, email: user.email, role: user.role, is_active: user.is_active !== false, must_change_password: Boolean(user.must_change_password) }; }
function auth(req, res, next) { const header = req.headers.authorization || ''; const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''; if (!token) return res.status(401).json({ error: 'Authentication required. Please sign in.' }); let claims; try { claims = jwt.verify(token, JWT_SECRET); } catch (error) { const message = error.name === 'TokenExpiredError' ? 'Your session has expired. Please sign in again.' : 'Your session is invalid. Please sign in again.'; return res.status(401).json({ error: message, code: error.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID' }); } const finish = user => { if (!user) return res.status(401).json({ error: 'This account is unavailable. Please sign in again.' }); req.user = user; const allowedPasswordSetupRoute = req.path.endsWith('/auth/change-password') || req.path.endsWith('/api/auth/me'); if (user.must_change_password && !allowedPasswordSetupRoute) return res.status(403).json({ error: 'Change your temporary password to continue.', code: 'PASSWORD_CHANGE_REQUIRED' }); next(); }; if (demo) { const user = memory.users.find(item => Number(item.id) === Number(claims.id) && item.is_active !== false); return finish(user && { ...claims, role: user.role, name: user.name, email: user.email, must_change_password: Boolean(user.must_change_password) }); } pool.query('SELECT id,name,email,role,must_change_password FROM users WHERE id=? AND is_active=TRUE', [claims.id]).then(([rows]) => finish(rows[0] && { id: rows[0].id, name: rows[0].name, email: rows[0].email, role: rows[0].role, must_change_password: Boolean(rows[0].must_change_password) })).catch(error => { console.error('Authentication lookup failed:', error.message); res.status(500).json({ error: 'Authentication is temporarily unavailable.' }); }); }
function roles(...allowed) { return (req, res, next) => allowed.includes(req.user.role) ? next() : res.status(403).json({ error: 'You are not authorized for this action.' }); }
function studentForUser(user) { return memory.students.find(student => Number(student.user_id) === Number(user.id)); }
function response(res, data, status = 200) { res.status(status).json({ success: true, data }); }

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
    let user;
    if (demo) user = memory.users.find(item => item.email.toLowerCase() === String(email).trim().toLowerCase() && item.is_active !== false);
    else { const [rows] = await pool.query('SELECT id,name,email,password_hash,role,must_change_password FROM users WHERE email = ? AND is_active = 1', [String(email).trim().toLowerCase()]); user = rows[0]; }
    const valid = user && await bcrypt.compare(password, demo ? user.password_hash : user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid email or password.' });
    response(res, { token: tokenFor(user), user: { id: user.id, name: user.name, email: user.email, role: user.role, must_change_password: Boolean(user.must_change_password) } });
  } catch (error) {
    console.error('Login request failed:', error.message);
    res.status(500).json({ error: 'Sign-in is temporarily unavailable.' });
  }
});
app.get('/api/health', async (_req, res) => {
  if (demo) return res.json({ ok: true, mode: 'demo' });
  try {
    await pool.query('SELECT 1');
    return res.json({ ok: true, mode: 'mysql', database: 'connected' });
  } catch (error) {
    console.error('Health check failed:', error.message);
    return res.status(503).json({ ok: false, mode: 'mysql', error: 'Database unavailable' });
  }
});
if (!demo) app.use('/api', mysqlApi({ pool, auth, roles, attendanceThreshold: threshold }));
app.get('/api/auth/me', auth, (req, res) => response(res, req.user));
app.get('/api/student/me', auth, roles('student'), (req, res) => { const student = studentForUser(req.user); if (!student) return res.status(403).json({ error: 'No student profile is linked to this account.' }); response(res, { id: student.id, name: student.full_name, student_id: student.student_id, email: student.email, department: student.department, semester: student.semester, division: student.division }); });
if (demo) app.post('/api/auth/change-password', auth, async (req, res) => { const current = typeof req.body?.current_password === 'string' ? req.body.current_password : ''; const next = typeof req.body?.new_password === 'string' ? req.body.new_password : ''; if (next.length < 12 || next.length > 200) return res.status(400).json({ error: 'New password must be between 12 and 200 characters.' }); const user = memory.users.find(item => Number(item.id) === Number(req.user.id)); if (!user || !(await bcrypt.compare(current, user.password_hash))) return res.status(401).json({ error: 'Current password is incorrect.' }); user.password_hash = await bcrypt.hash(next, 12); user.must_change_password = false; persist(); response(res, { must_change_password: false }); });

if (demo) {
  app.get('/api/users', auth, roles('admin'), (req, res) => { const term = String(req.query.q || '').trim().toLowerCase(); const users = memory.users.filter(user => !term || `${user.name} ${user.email} ${user.role}`.toLowerCase().includes(term)).map(publicDemoUser); response(res, users); });
  app.post('/api/users', auth, roles('admin'), async (req, res) => { const body = req.body || {}; const name = typeof body.name === 'string' ? body.name.trim() : ''; const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : ''; const department = typeof body.department === 'string' ? body.department.trim() : ''; const semester = Number(body.semester || 1); if (!name || name.length > 140 || !['admin', 'faculty', 'student'].includes(role)) return res.status(400).json({ error: 'Provide a valid name and role.' }); if ((role === 'faculty' || role === 'student') && !memory.departments.some(item => item.name === department)) return res.status(400).json({ error: 'Select a valid department.' }); if (role === 'student' && (!Number.isInteger(semester) || semester < 1 || semester > 8)) return res.status(400).json({ error: 'Semester must be between 1 and 8.' }); const id = Math.max(0, ...memory.users.map(item => Number(item.id) || 0)) + 1; const email = newDemoEmail(name); const password = temporaryPassword(); const user = { id, name, email, role, password_hash: await bcrypt.hash(password, 12), is_active: true, must_change_password: true }; if (role === 'admin') { user.profile_id = (memory.admins.at(-1)?.id || 0) + 1; memory.admins.push({ id: user.profile_id, user_id: id, title: body.title || 'Administrator' }); } if (role === 'faculty') { const facultyId = Math.max(0, ...memory.faculty.map(item => Number(item.id) || 0)) + 1; user.profile_id = facultyId; memory.faculty.push({ id: facultyId, user_id: id, faculty_id: `FAC-${require('crypto').randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`, name, email, mobile: body.mobile || '', department, subject: 'Unassigned', status: 'Active' }); } if (role === 'student') { const studentId = Math.max(0, ...memory.students.map(item => Number(item.id) || 0)) + 1; user.profile_id = studentId; const code = require('crypto').randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase(); memory.students.push({ id: studentId, user_id: id, student_id: `STU-${new Date().getFullYear()}-${code}`, enrollment_no: `ENR-${code}`, full_name: name, email, mobile: body.mobile || '', gender: body.gender || 'Not specified', department, semester, division: String(body.division || 'A'), status: 'Active', face_registered: false }); } memory.users.push(user); memory.nextId = Math.max(memory.nextId || 1, id + 1); persist(); response(res, { ...publicDemoUser(user), temporary_password: password }, 201); });
  app.get('/api/users/provisioning-status', auth, roles('admin'), (_req, res) => { const needsUser = (role, profile) => !memory.users.some(user => user.role === role && (Number(user.id) === Number(profile.user_id) || user.email.toLowerCase() === String(profile.email || '').toLowerCase())); const students = memory.students.filter(student => needsUser('student', student)).length; const faculty = memory.faculty.filter(member => needsUser('faculty', member)).length; response(res, { students, faculty, total: students + faculty }); });
  app.post('/api/users/provision-existing', auth, roles('admin'), async (_req, res) => { const accounts = []; const addAccount = async (role, name, profile) => { const matched = memory.users.find(user => user.role === role && (Number(user.id) === Number(profile.user_id) || user.email.toLowerCase() === String(profile.email || '').toLowerCase())); if (matched) { profile.user_id = matched.id; profile.email = matched.email; return; } const id = Math.max(0, ...memory.users.map(user => Number(user.id) || 0)) + 1; const email = newDemoEmail(name); const password = temporaryPassword(); const user = { id, name, email, role, password_hash: await bcrypt.hash(password, 12), is_active: profile.status !== 'Inactive', must_change_password: true }; memory.users.push(user); profile.user_id = id; profile.email = email; accounts.push({ name, email, role, temporary_password: password }); }; for (const student of memory.students) await addAccount('student', student.full_name, student); for (const member of memory.faculty) await addAccount('faculty', member.name, member); if (accounts.length) persist(); response(res, { created: accounts.length, accounts }); });
  app.put('/api/users/:id', auth, roles('admin'), (req, res) => { const user = memory.users.find(item => item.id === Number(req.params.id)); if (!user) return res.status(404).json({ error: 'User account not found.' }); const name = req.body?.name === undefined ? user.name : String(req.body.name).trim(); const email = req.body?.email === undefined ? user.email : String(req.body.email).trim().toLowerCase(); const isActive = req.body?.is_active === undefined ? user.is_active !== false : req.body.is_active; if (!name || name.length > 140 || !/^[^\s@]+@[^\s@]+$/.test(email) || typeof isActive !== 'boolean') return res.status(400).json({ error: 'Provide a valid name, email and active status.' }); if (memory.users.some(item => item.id !== user.id && item.email.toLowerCase() === email)) return res.status(409).json({ error: 'Email is already assigned to another account.' }); const oldEmail = user.email; user.name = name; user.email = email; user.is_active = isActive; for (const student of memory.students) if (Number(student.user_id) === Number(user.id) || student.email.toLowerCase() === oldEmail.toLowerCase()) { student.full_name = name; student.email = email; student.status = isActive ? 'Active' : 'Inactive'; } for (const faculty of memory.faculty) if (Number(faculty.user_id) === Number(user.id) || faculty.email.toLowerCase() === oldEmail.toLowerCase()) { faculty.name = name; faculty.email = email; faculty.status = isActive ? 'Active' : 'Inactive'; } persist(); response(res, publicDemoUser(user)); });
  app.post('/api/users/:id/reset-password', auth, roles('admin'), async (req, res) => { const user = memory.users.find(item => item.id === Number(req.params.id)); if (!user) return res.status(404).json({ error: 'User account not found.' }); const password = temporaryPassword(); user.password_hash = await bcrypt.hash(password, 12); user.must_change_password = true; persist(); response(res, { temporary_password: password, must_change_password: true }); });
  app.delete('/api/users/:id', auth, roles('admin'), (req, res) => { const id = Number(req.params.id); const user = memory.users.find(item => item.id === id); if (!user) return res.status(404).json({ error: 'User account not found.' }); if (id === Number(req.user.id)) return res.status(409).json({ error: 'You cannot delete your own account.' }); if (user.role === 'admin' && memory.users.filter(item => item.role === 'admin' && item.is_active !== false).length <= 1) return res.status(409).json({ error: 'The last active admin account cannot be deleted.' }); if (user.role === 'student') { const student = memory.students.find(item => Number(item.user_id) === id || item.email.toLowerCase() === user.email.toLowerCase()); if (student && memory.attendance.some(item => Number(item.student_id) === Number(student.id))) return res.status(409).json({ error: 'This student has attendance history. Deactivate the account to preserve its records.' }); if (student) memory.students = memory.students.filter(item => item.id !== student.id); } if (user.role === 'faculty') memory.faculty = memory.faculty.filter(item => Number(item.user_id) !== id && item.email.toLowerCase() !== user.email.toLowerCase()); if (user.role === 'admin') memory.admins = memory.admins.filter(item => Number(item.user_id) !== id); memory.users = memory.users.filter(item => item.id !== id); persist(); response(res, { deleted: true }); });
}

app.get('/api/dashboard', auth, roles('admin', 'faculty'), (req, res) => {
  const rows = attendanceRows(); const current = rows.filter(row => row.date === today); const overall = statsFor(rows);
  const students = memory.students.map(student => { const summary = statsFor(rows.filter(row => row.student_id === student.id)); return { ...student, ...summary }; });
  response(res, { totalStudents: memory.students.length, presentToday: current.filter(row => row.status === 'Present').length, absentToday: current.filter(row => row.status === 'Absent').length, attendancePercentage: overall.percentage, totalFaculty: memory.faculty.length, totalClasses: memory.classes.length, activeSessions: current.length ? 1 : 0, daily: [...new Set(rows.map(row => row.date))].slice(-7).map(date => ({ date, ...statsFor(rows.filter(row => row.date === date)) })), subjects: memory.subjects.map(subject => ({ ...subject, ...statsFor(rows.filter(row => row.course === subject.name)) })), students, lowAttendance: students.filter(student => student.percentage < threshold), topAttendance: students.filter(student => student.totalClasses).sort((a, b) => b.percentage - a.percentage).slice(0, 5) });
});
app.get('/api/students', auth, roles('admin', 'faculty'), (req, res) => response(res, memory.students));
app.get('/api/faculty', auth, roles('admin'), (req, res) => response(res, memory.faculty));
app.post('/api/faculty', auth, roles('admin'), (req, res) => { const body = req.body || {}; if (!body.name || !body.email || !body.department) return res.status(400).json({ error: 'Name, email and department are required.' }); const faculty = { id: memory.nextFacultyId++, faculty_id: body.faculty_id || `FAC-2026-${String(memory.nextFacultyId).padStart(3, '0')}`, name: body.name, email: body.email, mobile: body.mobile || '', department: body.department, subject: body.subject || 'Unassigned', status: body.status || 'Active' }; memory.faculty.push(faculty); response(res.status(201), faculty); });
app.put('/api/faculty/:id', auth, roles('admin'), (req, res) => { const faculty = memory.faculty.find(item => item.id === Number(req.params.id)); if (!faculty) return res.status(404).json({ error: 'Faculty member not found.' }); Object.assign(faculty, req.body); response(res, faculty); });
app.delete('/api/faculty/:id', auth, roles('admin'), (req, res) => { const index = memory.faculty.findIndex(item => item.id === Number(req.params.id)); if (index < 0) return res.status(404).json({ error: 'Faculty member not found.' }); memory.faculty.splice(index, 1); response(res, { deleted: true }); });
app.post('/api/students', auth, roles('admin'), (req, res) => { const body = req.body || {}; if (!body.full_name || !body.email || !body.department) return res.status(400).json({ error: 'Name, email and department are required.' }); const student = { id: memory.nextId++, student_id: body.student_id || `STU-2026-${String(memory.nextId).padStart(3, '0')}`, enrollment_no: body.enrollment_no || `ENR/CSE/26${memory.nextId}`, full_name: body.full_name, email: body.email, mobile: body.mobile || '', gender: body.gender || 'Not specified', department: body.department, semester: Number(body.semester || 1), division: body.division || 'A', status: 'Active', face_registered: false }; memory.students.push(student); response(res.status(201), student); });
app.put('/api/students/:id', auth, roles('admin'), (req, res) => { const student = memory.students.find(s => s.id === Number(req.params.id)); if (!student) return res.status(404).json({ error: 'Student not found.' }); Object.assign(student, req.body); response(res, student); });
app.delete('/api/students/:id', auth, roles('admin'), (req, res) => { const index = memory.students.findIndex(s => s.id === Number(req.params.id)); if (index < 0) return res.status(404).json({ error: 'Student not found.' }); memory.students.splice(index, 1); response(res, { deleted: true }); });
app.get('/api/subjects', auth, roles('admin', 'faculty'), (req, res) => response(res, memory.subjects));
app.post('/api/subjects', auth, roles('admin', 'faculty'), (req, res) => { const body = req.body || {}; if (!body.name || !body.code || !body.department) return res.status(400).json({ error: 'Course name, code and department are required.' }); const semester = Number(body.semester || 1); if (!Number.isInteger(semester) || semester < 1 || semester > 8) return res.status(400).json({ error: 'Semester must be between 1 and 8.' }); if (memory.subjects.some(item => item.code.toLowerCase() === String(body.code).trim().toLowerCase())) return res.status(409).json({ error: 'A course with this code already exists.' }); const subject = { id: memory.nextSubjectId++, code: String(body.code).trim(), name: String(body.name).trim(), department: String(body.department).trim(), semester, credits: Number(body.credits || 3), faculty: String(body.faculty || 'Unassigned').trim(), status: 'Active' }; memory.subjects.push(subject); persist(); response(res.status(201), subject); });
app.put('/api/subjects/:id', auth, roles('admin'), (req, res) => { const subject = memory.subjects.find(item => item.id === Number(req.params.id)); if (!subject) return res.status(404).json({ error: 'Course not found.' }); Object.assign(subject, req.body); persist(); response(res, subject); });
app.delete('/api/subjects/:id', auth, roles('admin', 'faculty'), (req, res) => { const index = memory.subjects.findIndex(item => item.id === Number(req.params.id)); if (index < 0) return res.status(404).json({ error: 'Course not found.' }); memory.subjects.splice(index, 1); persist(); response(res, { deleted: true }); });
app.get('/api/classes', auth, roles('admin', 'faculty'), (req, res) => response(res, memory.classes));
app.post('/api/classes', auth, roles('admin', 'faculty'), (req, res) => { const body = req.body || {}; const name = typeof body.name === 'string' ? body.name.trim() : ''; const department = typeof body.department === 'string' ? body.department.trim() : ''; const division = typeof body.division === 'string' ? body.division.trim() : ''; const semester = Number(body.semester); const subject = typeof body.subject === 'string' ? body.subject.trim() : ''; const faculty = typeof body.faculty === 'string' && body.faculty.trim() ? body.faculty.trim() : 'Unassigned'; if (!name || name.length > 80 || !department || department.length > 120 || !division || division.length > 10 || !Number.isInteger(semester) || semester < 1 || semester > 8 || !subject) return res.status(400).json({ error: 'Class name, department, semester, division and course are required.' }); if (!memory.subjects.some(item => item.name === subject)) return res.status(400).json({ error: 'Select an existing course.' }); if (memory.classes.some(item => item.name.toLowerCase() === name.toLowerCase() && item.semester === semester && item.division.toLowerCase() === division.toLowerCase() && item.subject === subject)) return res.status(409).json({ error: 'This class and course assignment already exists.' }); const id = Math.max(0, ...memory.classes.map(item => Number(item.id) || 0)) + 1; const classRecord = { id, name, department, semester, division, subject, faculty }; memory.classes.push(classRecord); persist(); response(res.status(201), classRecord); });
app.delete('/api/classes/:id', auth, roles('admin', 'faculty'), (req, res) => { const index = memory.classes.findIndex(item => item.id === Number(req.params.id)); if (index < 0) return res.status(404).json({ error: 'Class assignment not found.' }); memory.classes.splice(index, 1); persist(); response(res, { deleted: true }); });
app.get('/api/attendance', auth, (req, res) => { let rows = attendanceRows(); if (req.user.role === 'student') { const student = studentForUser(req.user); if (!student) return res.status(403).json({ error: 'No student profile is linked to this account.' }); rows = rows.filter(row => Number(row.student_id) === Number(student.id)).map(row => ({ id: row.id, date: row.date, time: row.time, status: row.status, method: row.method, subject: row.course, class_name: row.class_name })); } else if (!['admin', 'faculty'].includes(req.user.role)) return res.status(403).json({ error: 'You are not authorized for this action.' }); if (req.query.search) { const query = String(req.query.search).trim().toLowerCase(); rows = rows.filter(row => Object.values(row).join(' ').toLowerCase().includes(query)); } if (req.query.date) rows = rows.filter(row => row.date === req.query.date); if (req.query.month && /^\d{4}-\d{2}$/.test(String(req.query.month))) rows = rows.filter(row => String(row.date).startsWith(req.query.month)); if (req.query.subject) rows = rows.filter(row => (row.course || row.subject) === req.query.subject); if (req.query.faculty) rows = rows.filter(row => row.faculty === req.query.faculty); if (req.query.status) rows = rows.filter(row => row.status === req.query.status); response(res, rows); });
app.get('/api/search', auth, roles('admin', 'faculty'), (req, res) => { const query = String(req.query.q || '').trim().toLowerCase(); if (!query) return response(res, []); const matches = []; memory.students.filter(item => `${item.full_name} ${item.student_id} ${item.department}`.toLowerCase().includes(query)).forEach(item => matches.push({ type: 'Student', label: item.full_name, detail: item.student_id })); memory.faculty.filter(item => `${item.name} ${item.faculty_id} ${item.department} ${item.subject}`.toLowerCase().includes(query)).forEach(item => matches.push({ type: 'Faculty', label: item.name, detail: item.faculty_id })); memory.subjects.filter(item => `${item.name} ${item.code} ${item.department} ${item.faculty || ''}`.toLowerCase().includes(query)).forEach(item => matches.push({ type: 'Course', label: item.name, detail: item.code })); attendanceRows().filter(item => Object.values(item).join(' ').toLowerCase().includes(query)).forEach(item => matches.push({ type: 'Attendance', label: `${item.student_name} · ${item.course}`, detail: `${item.date} · ${item.status}` })); response(res, matches.slice(0, 25)); });
app.post('/api/attendance', auth, roles('admin', 'faculty'), (req, res) => { const { student_id, subject, class_name, faculty, status = 'Present', method = 'Manual', date = today } = req.body || {}; const student = memory.students.find(s => s.id === Number(student_id)); if (!student) return res.status(404).json({ error: 'Student not found.' }); if (!subject || !class_name || !['Present', 'Absent'].includes(status)) return res.status(400).json({ error: 'Course, class and valid status are required.' }); const duplicate = memory.attendance.some(a => a.student_id === student.id && a.subject === subject && a.class_name === class_name && a.date === date); if (duplicate) return res.status(409).json({ error: `${student.full_name} already has attendance for this class session.` }); const item = { id: memory.nextId++, student_id: student.id, student: student.full_name, subject, class_name, faculty: faculty || memory.faculty[0]?.name || 'Unassigned', date, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }), status, method }; memory.attendance.unshift(item); persist(); response(res.status(201), attendanceRows().find(row => row.id === item.id)); });
app.post('/api/attendance/bulk', auth, roles('admin', 'faculty'), (req, res) => { const { records, subject, class_name, faculty, date = today } = req.body || {}; if (!Array.isArray(records) || !records.length || !subject || !class_name) return res.status(400).json({ error: 'A roster, course and class are required.' }); const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); let saved = 0; for (const record of records) { const student = memory.students.find(item => item.id === Number(record.student_id)); if (!student || !['Present', 'Absent'].includes(record.status)) continue; const existing = memory.attendance.find(item => item.student_id === student.id && item.subject === subject && item.class_name === class_name && item.date === date); if (existing) { existing.status = record.status; existing.method = 'Manual'; existing.faculty = faculty || existing.faculty || memory.faculty[0]?.name || 'Unassigned'; existing.time = now; } else { memory.attendance.unshift({ id: memory.nextId++, student_id: student.id, student: student.full_name, subject, class_name, faculty: faculty || memory.faculty[0]?.name || 'Unassigned', date, time: now, status: record.status, method: 'Manual' }); } saved += 1; } persist(); response(res, { saved, records: attendanceRows().filter(item => item.subject === subject && item.class_name === class_name && item.date === date) }); });
app.post('/api/face/register', auth, roles('admin', 'faculty'), (req, res) => { const student = memory.students.find(s => s.id === Number(req.body.student_id)); if (!student) return res.status(404).json({ error: 'Student not found.' }); student.face_registered = true; student.face_samples = Number(req.body.sample_count || 3); persist(); response(res, { student_id: student.id, sample_count: student.face_samples, message: 'Face registered successfully.' }); });
app.post('/api/face/recognize', auth, roles('admin', 'faculty'), (req, res) => { const student = memory.students.find(s => s.face_registered); if (!student) return res.status(404).json({ error: 'Face not recognized. Use manual attendance.' }); response(res, { student, confidence: 0.94 }); });
app.get('/api/reports', auth, roles('admin', 'faculty'), (req, res) => { let rows = attendanceRows(); if (req.query.period) { const now = new Date(); const start = new Date(now); start.setDate(now.getDate() - (req.query.period === 'weekly' ? 7 : req.query.period === 'monthly' ? 30 : 0)); rows = rows.filter(row => new Date(row.date) >= start); } if (req.query.search) rows = rows.filter(row => Object.values(row).join(' ').toLowerCase().includes(String(req.query.search).toLowerCase())); response(res, { rows, summary: statsFor(rows), students: new Set(rows.map(row => row.student_id)).size }); });
app.get('/api/analysis', auth, roles('admin', 'faculty'), (req, res) => { const rows = attendanceRows(); const overall = statsFor(rows); response(res, { overall, presentVsAbsent: { present: overall.present, absent: overall.absent }, daily: [...new Set(rows.map(row => row.date))].map(date => ({ date, ...statsFor(rows.filter(row => row.date === date)) })), courses: memory.subjects.map(subject => ({ name: subject.name, ...statsFor(rows.filter(row => row.course === subject.name)) })), faculty: memory.faculty.map(member => ({ name: member.name, ...statsFor(rows.filter(row => row.faculty === member.name)) })), belowThreshold: memory.students.map(student => ({ ...student, ...statsFor(rows.filter(row => row.student_id === student.id)) })).filter(student => student.totalClasses && student.percentage < threshold), highest: memory.students.map(student => ({ ...student, ...statsFor(rows.filter(row => row.student_id === student.id)) })).filter(student => student.totalClasses).sort((a, b) => b.percentage - a.percentage).slice(0, 5) }); });
app.get('/api/notifications', auth, roles('admin', 'faculty'), (req, res) => response(res, [{ id: 1, title: 'Low attendance warning', message: '2 students are below the 75% attendance threshold.', type: 'warning', time: 'Today, 08:30' }, { id: 2, title: 'Face registration complete', message: '3 student profiles have registered face data.', type: 'success', time: 'Yesterday' }]));
app.put('/api/attendance/:id', auth, roles('admin', 'faculty'), (req, res) => {
  const id = Number(req.params.id);
  const record = memory.attendance.find(item => item.id === id);
  if (!Number.isInteger(id) || !record) return res.status(404).json({ error: 'Attendance record not found.' });
  const updates = {};
  for (const field of ['subject', 'class_name', 'method']) {
    if (req.body?.[field] !== undefined) {
      if (typeof req.body[field] !== 'string' || !req.body[field].trim() || req.body[field].length > 120) return res.status(400).json({ error: `A valid ${field.replace('_', ' ')} is required.` });
      updates[field] = req.body[field].trim();
    }
  }
  if (req.body?.status !== undefined) {
    if (!['Present', 'Absent'].includes(req.body.status)) return res.status(400).json({ error: 'Status must be Present or Absent.' });
    updates.status = req.body.status;
  }
  if (req.body?.date !== undefined) {
    const date = String(req.body.date);
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) return res.status(400).json({ error: 'A valid attendance date is required.' });
    updates.date = date;
  }
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Provide at least one attendance field to update.' });
  const next = { ...record, ...updates };
  const duplicate = memory.attendance.some(item => item.id !== id && item.student_id === record.student_id && item.subject === next.subject && item.class_name === next.class_name && item.date === next.date);
  if (duplicate) return res.status(409).json({ error: 'This student already has an attendance record for that class and date.' });
  Object.assign(record, updates);
  persist();
  response(res, attendanceRows().find(item => item.id === id));
});
app.delete('/api/attendance/:id', auth, roles('admin', 'faculty'), (req, res) => {
  const id = Number(req.params.id);
  const index = memory.attendance.findIndex(item => item.id === id);
  if (!Number.isInteger(id) || index < 0) return res.status(404).json({ error: 'Attendance record not found.' });
  memory.attendance.splice(index, 1);
  persist();
  response(res, { deleted: true });
});
app.all('/api/attendance/:id', auth, (req, res) => req.user.role === 'student' ? res.status(403).json({ error: 'Students have read-only attendance access.' }) : res.status(404).json({ error: 'Attendance record not found.' }));
app.all('/api/*', auth, roles('admin', 'faculty'), (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
async function startServer() {
  if (demo) await prepareDemoUsers();
  if (!demo) {
    await pool.query('SELECT 1');
    if (process.env.AUTO_INIT_DB === 'true') await initDb(pool);
  }
  app.listen(PORT, () => console.log(`GP Valsad running at http://localhost:${PORT} (${demo ? 'demo mode' : 'MySQL mode'})`));
}
startServer().catch(error => {
  console.error('Server startup failed:', error.message);
  process.exitCode = 1;
});
