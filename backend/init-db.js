require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createDbPool } = require('./db-config');

const DEFAULT_SCHEMA_PATH = path.join(__dirname, '..', 'database', 'schema.sql');
const REQUIRED_TABLES = ['departments', 'roles', 'users', 'admins', 'students', 'faculty', 'subjects', 'classes', 'attendance'];

function splitSqlStatements(sql) {
  return String(sql)
    .split(/;\s*(?:\r?\n|$)/)
    .map(statement => statement.trim())
    .filter(Boolean);
}

/**
 * Initializes an empty MySQL database with database/schema.sql.
 * Safe to re-run: skips initialization if all core tables already exist.
 */
async function initDb(pool, schemaSql = fs.readFileSync(DEFAULT_SCHEMA_PATH, 'utf8')) {
  const [tableRows] = await pool.query('SHOW TABLES');
  const existingTables = tableRows.map(row => Object.values(row)[0]).filter(Boolean);

  if (existingTables.length > 0) {
    const missing = REQUIRED_TABLES.filter(table => !existingTables.includes(table));
    if (missing.length) {
      throw new Error(`Database already has tables but is missing: ${missing.join(', ')}. Apply database/migrations/000_seed_departments.sql through 004_role_based_accounts.sql.`);
    }
    return { initialized: false, tables: existingTables };
  }

  const statements = splitSqlStatements(schemaSql);
  for (const statement of statements) {
    await pool.query(statement);
  }
  return { initialized: true, statementsExecuted: statements.length };
}

async function main() {
  const pool = createDbPool(process.env, { connectionLimit: 2 });
  try {
    const outcome = await initDb(pool);
    if (outcome.initialized) {
      console.log(`Database schema initialized (${outcome.statementsExecuted} statements executed).`);
    } else {
      console.log('Database schema is already initialized; skipping.');
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('Database initialization failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { initDb, splitSqlStatements };
