const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const express = require('express');
const bcrypt = require('bcryptjs');
const { mysqlApi, statsFor, validDate } = require('./mysql-api');

function createServer(pool, role = 'admin') {
  const app = express();
  app.use(express.json());
  const auth = (req, res, next) => {
    if (!req.headers.authorization) return res.status(401).json({ error: 'Authentication required.' });
    req.user = { id: 8, role };
    next();
  };
  const roles = (...allowed) => (req, res, next) => allowed.includes(req.user.role)
    ? next()
    : res.status(403).json({ error: 'You are not authorized for this action.' });
  app.use('/api', mysqlApi({ pool, auth, roles, attendanceThreshold: 75 }));
  return http.createServer(app);
}

async function withServer(pool, run, role) {
  const server = createServer(pool, role);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

function fakePool(handler) {
  const calls = [];
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values });
      return handler(sql, values);
    }
  };
}

test('validDate accepts real calendar dates only', () => {
  assert.equal(validDate('2026-02-28'), true);
  assert.equal(validDate('2026-02-29'), false);
  assert.equal(validDate('2026/02/28'), false);
});

test('statsFor counts attendance and handles empty data', () => {
  assert.deepEqual(statsFor([{ status: 'Present' }, { status: 'Absent' }, { status: 'Present' }]), {
    present: 2, absent: 1, totalClasses: 3, percentage: 67
  });
  assert.deepEqual(statsFor([]), { present: 0, absent: 0, totalClasses: 0, percentage: 0 });
});

test('GET students returns MySQL rows and requires authentication', async () => {
  const pool = fakePool(async sql => {
    assert.match(sql, /FROM students s JOIN departments d/);
    assert.match(sql, /face_data/);
    return [[{ id: 3, full_name: 'Student Example', face_registered: 0 }]];
  });
  await withServer(pool, async base => {
    const denied = await fetch(`${base}/api/students`);
    assert.equal(denied.status, 401);
    const response = await fetch(`${base}/api/students`, { headers: { authorization: 'Bearer test' } });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data[0].full_name, 'Student Example');
    assert.equal(body.data[0].face_registered, false);
    assert.equal(pool.calls.length, 1);
  });
});

test('student attendance is scoped to the logged-in student profile', async () => {
  const pool = fakePool(async (sql, values) => {
    if (sql.includes('SELECT id FROM students WHERE user_id')) return [[{ id: 4 }]];
    assert.match(sql, /s\.user_id=\?/);
    assert.deepEqual(values, [8]);
    return [[{ id: 12, student_id: 4, student: 'Private Student', date: '2026-10-29', time: '09:00', status: 'Present', method: 'Manual', subject: 'Math', class_name: 'A' }]];
  });
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/attendance`, { headers: { authorization: 'Bearer test' } });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.data[0], {
      id: 12, date: '2026-10-29', time: '09:00', status: 'Present', method: 'Manual', subject: 'Math', class_name: 'A'
    });
  }, 'student');
});

test('student account creation stores only a password hash and never returns the password', async () => {
  let insertedPasswordHash;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, values) {
      if (sql.includes('SELECT id FROM roles')) return [[{ id: 3 }]];
      if (sql.includes('SELECT id FROM departments')) return [[{ id: 2 }]];
      if (sql.includes('INSERT INTO users')) {
        insertedPasswordHash = values[2];
        return [{ insertId: 25 }];
      }
      if (sql.includes('INSERT INTO students')) return [{ insertId: 14 }];
      throw new Error(`Unexpected SQL in transaction: ${sql}`);
    }
  };
  const pool = { async getConnection() { return connection; } };
  const temporaryPassword = 'temporary-password-set-by-admin';
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/students`, {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Student Example',
        email: 'student@example.test',
        department: 'Computer Science',
        password: temporaryPassword
      })
    });
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.data.id, 14);
    assert.equal(JSON.stringify(body).includes(temporaryPassword), false);
  });
  assert.notEqual(insertedPasswordHash, temporaryPassword);
  assert.equal(await bcrypt.compare(temporaryPassword, insertedPasswordHash), true);
});

test('admin can create an account with generated college email and one-time bcrypt password', async () => {
  let insertedHash;
  const connection = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async query(sql, values) {
      if (sql.includes('SELECT id FROM roles')) return [[{ id: 1 }]];
      if (sql.includes('SELECT id FROM users WHERE email')) return [[]];
      if (sql.includes('INSERT INTO users')) { insertedHash = values[2]; return [{ insertId: 31 }]; }
      if (sql.includes('INSERT INTO admins')) return [{ insertId: 9 }];
      throw new Error(`Unexpected SQL in transaction: ${sql}`);
    }
  };
  const pool = { async getConnection() { return connection; } };
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/users`, {
      method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Jordan Lee', role: 'admin' })
    });
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.match(body.data.email, /^jordan\.lee@college$/);
    assert.match(body.data.temporary_password, /^[A-Za-z0-9_-]+@[0-9]{4}$/);
    assert.equal(body.data.must_change_password, true);
    assert.equal('password_hash' in body.data, false);
    assert.equal(await bcrypt.compare(body.data.temporary_password, insertedHash), true);
  });
});

test('only admins may create accounts', async () => {
  const pool = fakePool(async () => { throw new Error('Forbidden account writes must not query MySQL.'); });
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/users`, {
      method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Example User', role: 'student', department: 'Computer Science' })
    });
    assert.equal(response.status, 403);
    assert.equal(pool.calls.length, 0);
  }, 'faculty');
});

test('admin password reset returns a new temporary password and stores only a hash', async () => {
  let storedHash;
  const pool = fakePool(async (sql, values) => {
    assert.match(sql, /UPDATE users SET password_hash=\?,must_change_password=TRUE WHERE id=\?/);
    storedHash = values[0];
    return [{ affectedRows: 1 }];
  });
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/users/12/reset-password`, {
      method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' }, body: '{}'
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.must_change_password, true);
    assert.equal(await bcrypt.compare(body.data.temporary_password, storedHash), true);
    assert.equal(JSON.stringify(body).includes(storedHash), false);
  });
});

test('user listing never returns password hashes or temporary passwords', async () => {
  const pool = fakePool(async sql => {
    assert.match(sql, /must_change_password/);
    assert.doesNotMatch(sql, /password_hash/);
    return [[{ id: 8, name: 'Admin Example', email: 'admin@college', role: 'admin', is_active: 1, must_change_password: 0 }]];
  });
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/users`, { headers: { authorization: 'Bearer test' } });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data[0].email, 'admin@college');
    assert.equal('password_hash' in body.data[0], false);
    assert.equal('temporary_password' in body.data[0], false);
  });
});

test('password change verifies the current password and stores a bcrypt hash', async () => {
  const existingHash = await bcrypt.hash('temporary-password', 10);
  let updatedHash;
  const pool = fakePool(async (sql, values) => {
    if (sql.includes('SELECT password_hash')) return [[{ password_hash: existingHash }]];
    if (sql.includes('UPDATE users SET password_hash')) { updatedHash = values[0]; return [{ affectedRows: 1 }]; }
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/auth/change-password`, {
      method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({ current_password: 'temporary-password', new_password: 'a-new-secret-123' })
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.must_change_password, false);
    assert.notEqual(updatedHash, 'a-new-secret-123');
    assert.equal(await bcrypt.compare('a-new-secret-123', updatedHash), true);
  });
});

test('legacy profile provisioning creates a single linked login and is idempotent', async () => {
  let linked = false;
  let savedHash;
  const connection = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async query(sql, values) {
      if (sql.includes('SELECT id FROM roles')) return [[{ id: 3 }]];
      if (sql.includes('FROM students WHERE user_id IS NULL')) return linked ? [[]] : [[{ id: 44, full_name: 'Legacy Student', mobile: '', gender: 'Not specified', semester: 5, division: 'A' }]];
      if (sql.includes('FROM faculty f LEFT JOIN users')) return [[]];
      if (sql.includes('SELECT id FROM users WHERE email')) return [[]];
      if (sql.includes('INSERT INTO users')) { savedHash = values[2]; return [{ insertId: 88 }]; }
      if (sql.includes('UPDATE students SET user_id')) { linked = true; return [{ affectedRows: 1 }]; }
      throw new Error(`Unexpected SQL in provisioning transaction: ${sql}`);
    }
  };
  const pool = { async getConnection() { return connection; } };
  await withServer(pool, async base => {
    const first = await fetch(`${base}/api/users/provision-existing`, {
      method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' }, body: '{}'
    });
    const firstBody = await first.json();
    assert.equal(first.status, 200);
    assert.equal(firstBody.data.created, 1);
    assert.match(firstBody.data.accounts[0].email, /@college$/);
    assert.equal(await bcrypt.compare(firstBody.data.accounts[0].temporary_password, savedHash), true);
    const second = await fetch(`${base}/api/users/provision-existing`, {
      method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal((await second.json()).data.created, 0);
  });
});

test('bulk attendance writes through a transaction and returns database rows', async () => {
  const statements = [];
  const connection = {
    async beginTransaction() { statements.push('BEGIN'); },
    async commit() { statements.push('COMMIT'); },
    async rollback() { statements.push('ROLLBACK'); },
    release() {},
    async query(sql, values) {
      statements.push(sql);
      if (sql.includes('FROM classes c')) return [[{ class_id: 2, subject_id: 5, faculty_id: 1 }]];
      if (sql.includes('FROM students WHERE')) return [[{ id: Number(values[0]) }]];
      if (sql.includes('INSERT INTO attendance')) return [{ affectedRows: 1 }];
      throw new Error(`Unexpected SQL in transaction: ${sql}`);
    }
  };
  const pool = {
    async getConnection() { return connection; },
    async query(sql, values) {
      statements.push(sql);
      assert.match(sql, /FROM attendance a/);
      return [[{ id: 44, student: 'Student Example', status: 'Present' }]];
    }
  };
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/attendance/bulk`, {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'Math', class_name: 'CSE 1A', records: [{ student_id: 9, status: 'Present' }] })
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.saved, 1);
    assert.equal(body.data.records[0].id, 44);
  });
  assert.equal(statements[0], 'BEGIN');
  assert.ok(statements.includes('COMMIT'));
  assert.ok(!statements.includes('ROLLBACK'));
});

test('duplicate database constraints return a conflict response', async () => {
  const pool = fakePool(async () => {
    const error = new Error('duplicate key');
    error.code = 'ER_DUP_ENTRY';
    throw error;
  });
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/subjects`, {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'CS1', name: 'Math', department: 'Computer Science', semester: 1 })
    });
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /unique value/);
  });
});

test('face recognition refuses to claim a match when no recognition integration exists', async () => {
  const pool = fakePool(async () => { throw new Error('The database should not be queried.'); });
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/face/recognize`, {
      method: 'POST', headers: { authorization: 'Bearer test', 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(response.status, 501);
    assert.match((await response.json()).error, /not implemented/);
  });
});

test('face registration refuses plaintext descriptors until secure capture is available', async () => {
  const pool = fakePool(async () => { throw new Error('Biometric data must not be stored by this route yet.'); });
  await withServer(pool, async base => {
    const response = await fetch(`${base}/api/face/register`, {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({ student_id: 3, descriptor: [0.1, 0.2] })
    });
    assert.equal(response.status, 501);
    assert.match((await response.json()).error, /secure descriptor capture and encryption/);
  });
});
