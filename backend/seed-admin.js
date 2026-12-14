require('dotenv').config();
const bcrypt = require('bcryptjs');
const { createDbPool } = require('./db-config');

async function ensureAdmin() {
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    throw new Error('Missing required environment variable: ADMIN_PASSWORD.');
  }

  const configuredEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminName = process.env.ADMIN_NAME || 'Platform Administrator';

  if (adminPassword.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters.');

  const pool = createDbPool(process.env);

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
