require('dotenv').config();
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

async function ensureAdmin() {
  const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'ADMIN_PASSWORD'];
  const missing = required.filter(key => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}.`);
  }

  const host = process.env.DB_HOST;
  const port = Number(process.env.DB_PORT);
  const database = process.env.DB_NAME;
  const user = process.env.DB_USER;
  const password = process.env.DB_PASSWORD;
  const configuredEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminName = process.env.ADMIN_NAME || 'Platform Administrator';

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be a valid TCP port.');
  }
  if (adminPassword.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters.');

  const pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  });

  try {
    const [adminRole] = await pool.query('SELECT id FROM roles WHERE code = ?', ['admin']);
    if (!adminRole.length) throw new Error('Role definitions are missing. Apply database migration 004 first.');
    let adminEmail = configuredEmail;
    if (!adminEmail) {
      const local = String(adminName).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'admin';
      let suffix = 1;
      do {
        adminEmail = `${local}${suffix === 1 ? '' : suffix}@college`;
        const [matches] = await pool.query('SELECT id FROM users WHERE email = ?', [adminEmail]);
        if (!matches.length) break;
        suffix += 1;
      } while (true);
    }
    const [rows] = await pool.query('SELECT role FROM users WHERE email = ?', [adminEmail]);
    if (rows.length && rows[0].role !== 'admin') {
      throw new Error('The configured admin email already belongs to a non-admin account.');
    }
    if (rows.length) {
      const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [adminEmail]);
      await pool.query('INSERT IGNORE INTO admins (user_id) VALUES (?)', [existing[0].id]);
      console.log('Admin account already exists for the configured email.');
      return;
    }

    const passwordHash = await bcrypt.hash(adminPassword, 10);
    const [insert] = await pool.query(
      'INSERT INTO users (name,email,password_hash,role,role_id,must_change_password,is_active) VALUES (?,?,?,?,?,FALSE,1)',
      [adminName, adminEmail, passwordHash, 'admin', adminRole[0].id]
    );
    await pool.query('INSERT INTO admins (user_id,title) VALUES (?,?)', [insert.insertId, 'Administrator']);

    console.log('Admin account created.');
  } finally {
    await pool.end();
  }
}

ensureAdmin().catch((error) => {
  console.error('Failed to seed admin user:', error.message);
  process.exit(1);
});
