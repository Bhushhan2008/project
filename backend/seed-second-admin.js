require('dotenv').config();
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const pavanAccount = { name: 'Pavan Mali', email: 'pavan.mali@college' };
const bhushanAccount = { name: 'Bhushan Chaudhari', email: 'bhushan.chaudhari@college' };

async function seedSecondAdmin(pool, { pavanPassword, bhushanPassword }) {
  if (!pavanPassword || !bhushanPassword) throw new Error('Both existing and new admin passwords must be supplied privately.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [users] = await connection.query(`SELECT id,name,email,password_hash,role,is_active,must_change_password
      FROM users WHERE email IN (?,?) FOR UPDATE`, [pavanAccount.email, bhushanAccount.email]);
    const pavan = users.find(user => user.email.toLowerCase() === pavanAccount.email);
    const bhushan = users.find(user => user.email.toLowerCase() === bhushanAccount.email);

    if (!pavan || pavan.name !== pavanAccount.name || pavan.role !== 'admin' || !pavan.is_active) {
      throw new Error('The existing active Pavan Mali admin account was not found exactly as specified. No accounts were changed.');
    }
    if (!(await bcrypt.compare(pavanPassword, pavan.password_hash))) {
      throw new Error('The supplied verification password does not match Pavan Mali. No accounts were changed.');
    }
    if (bhushan && (bhushan.name !== bhushanAccount.name || bhushan.role !== 'admin' || !bhushan.is_active)) {
      throw new Error('The Bhushan email already belongs to a different or inactive account. No accounts were changed.');
    }
    if (bhushan && bhushan.must_change_password && !(await bcrypt.compare(bhushanPassword, bhushan.password_hash))) {
      throw new Error('Bhushan already has a pending temporary password different from the configured one. No accounts were changed.');
    }

    const [admins] = await connection.query(`SELECT id,name,email FROM users WHERE role='admin' FOR UPDATE`);
    const unexpectedAdmins = admins.filter(user => ![pavanAccount.email, bhushanAccount.email].includes(user.email.toLowerCase()));
    if (unexpectedAdmins.length || admins.length > 2) throw new Error('Unexpected admin accounts exist. Review them manually; no accounts were changed.');

    const [roleRows] = await connection.query('SELECT id FROM roles WHERE code=?', ['admin']);
    if (!roleRows.length) throw new Error('Admin role definitions are missing. Apply migration 004 before running this seeder.');
    await connection.query('INSERT IGNORE INTO admins (user_id,title) VALUES (?,?)', [pavan.id, 'Administrator']);

    let created = false;
    let bhushanId = bhushan?.id;
    if (!bhushan) {
      const passwordHash = await bcrypt.hash(bhushanPassword, 12);
      const [insert] = await connection.query(`INSERT INTO users
        (name,email,password_hash,role,role_id,must_change_password,is_active) VALUES (?,?,?,?,?,TRUE,TRUE)`,
      [bhushanAccount.name, bhushanAccount.email, passwordHash, 'admin', roleRows[0].id]);
      bhushanId = insert.insertId;
      await connection.query('INSERT INTO admins (user_id,title) VALUES (?,?)', [bhushanId, 'Administrator']);
      created = true;
    } else {
      await connection.query('INSERT IGNORE INTO admins (user_id,title) VALUES (?,?)', [bhushanId, 'Administrator']);
    }

    const [finalAdmins] = await connection.query(`SELECT name,email,role FROM users WHERE role='admin' ORDER BY email`);
    const matchesExpected = finalAdmins.length === 2 &&
      finalAdmins.some(user => user.name === pavanAccount.name && user.email.toLowerCase() === pavanAccount.email) &&
      finalAdmins.some(user => user.name === bhushanAccount.name && user.email.toLowerCase() === bhushanAccount.email);
    if (!matchesExpected) throw new Error('Admin account verification failed. Transaction rolled back.');

    await connection.commit();
    return { created, admins: finalAdmins.map(({ name, email, role }) => ({ name, email, role })) };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function main() {
  const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'PAVAN_ADMIN_PASSWORD', 'BHUSHAN_ADMIN_PASSWORD'];
  const missing = required.filter(key => !process.env[key]);
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}.`);
  const port = Number(process.env.DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('DB_PORT must be a valid TCP port.');
  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    waitForConnections: true,
    connectionLimit: 2,
    queueLimit: 0
  });
  try {
    const outcome = await seedSecondAdmin(pool, {
      pavanPassword: process.env.PAVAN_ADMIN_PASSWORD,
      bhushanPassword: process.env.BHUSHAN_ADMIN_PASSWORD
    });
    console.log(outcome.created ? 'Bhushan Chaudhari admin account created.' : 'Bhushan Chaudhari admin account already exists; no account was duplicated.');
    console.log('Verified admin accounts:', outcome.admins.map(user => `${user.name} <${user.email}>`).join(', '));
    console.log('Credentials were not printed.');
  } finally {
    await pool.end();
  }
}

if (require.main === module) main().catch(error => {
  console.error('Failed to seed second admin:', error.message);
  process.exitCode = 1;
});

module.exports = { seedSecondAdmin };