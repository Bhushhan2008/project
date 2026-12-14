const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const test = require('node:test');
const { seedSecondAdmin } = require('./seed-second-admin');

function makePool(users) {
  const admins = [];
  let nextId = 20;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, values = []) {
      if (sql.includes('WHERE email IN')) return [users.filter(user => values.includes(user.email))];
      if (sql.includes("WHERE role='admin'")) return [users.filter(user => user.role === 'admin').map(({ id, name, email }) => ({ id, name, email }))];
      if (sql.includes('SELECT id FROM roles')) return [[{ id: 1 }]];
      if (sql.includes('INSERT INTO users')) {
        const [name, email, passwordHash, role, roleId] = values;
        const user = { id: nextId++, name, email, password_hash: passwordHash, role, role_id: roleId, is_active: 1, must_change_password: 1 };
        users.push(user);
        return [{ insertId: user.id }];
      }
      if (sql.includes('INSERT IGNORE INTO admins')) {
        if (!admins.some(admin => admin.user_id === values[0])) admins.push({ user_id: values[0] });
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO admins')) {
        admins.push({ user_id: values[0], title: values[1] });
        return [{ insertId: admins.length }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  };
  return { admins, async getConnection() { return connection; } };
}

test('second admin seeding preserves Pavan and is idempotent', async () => {
  const pavanHash = await bcrypt.hash('Pavan@123', 10);
  const pavan = { id: 7, name: 'Pavan Mali', email: 'pavan.mali@college', password_hash: pavanHash, role: 'admin', role_id: 1, is_active: 1, must_change_password: 0 };
  const originalPavan = { ...pavan };
  const users = [pavan];
  const pool = makePool(users);
  const credentials = { pavanPassword: 'Pavan@123', bhushanPassword: 'Bhushan@123' };

  const first = await seedSecondAdmin(pool, credentials);
  assert.equal(first.created, true);
  assert.deepEqual(users[0], originalPavan);
  assert.equal(users.length, 2);
  assert.equal(users[1].name, 'Bhushan Chaudhari');
  assert.equal(users[1].email, 'bhushan.chaudhari@college');
  assert.equal(users[1].role, 'admin');
  assert.equal(users[1].must_change_password, 1);
  assert.equal(await bcrypt.compare('Bhushan@123', users[1].password_hash), true);
  assert.equal(pool.admins.length, 2);

  const second = await seedSecondAdmin(pool, credentials);
  assert.equal(second.created, false);
  assert.equal(users.length, 2);
  assert.deepEqual(users[0], originalPavan);
});

test('seeder refuses to change accounts when Pavan credentials do not verify', async () => {
  const pavanHash = await bcrypt.hash('a-different-secret', 10);
  const pavan = { id: 7, name: 'Pavan Mali', email: 'pavan.mali@college', password_hash: pavanHash, role: 'admin', role_id: 1, is_active: 1 };
  const users = [pavan];
  await assert.rejects(seedSecondAdmin(makePool(users), { pavanPassword: 'wrong-password', bhushanPassword: 'Bhushan@123' }), /password does not match Pavan/);
  assert.equal(users.length, 1);
});