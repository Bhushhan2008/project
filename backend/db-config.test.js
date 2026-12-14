const assert = require('node:assert/strict');
const test = require('node:test');
const { resolveDbConfig } = require('./db-config');
const { initDb, splitSqlStatements } = require('./init-db');

test('resolveDbConfig parses DATABASE_URL and MYSQL_URL (Railway format)', () => {
  const config = resolveDbConfig({
    DATABASE_URL: 'mysql://root:s3cr%40t@junction.proxy.rlwy.net:41234/railway'
  });
  assert.deepEqual(config, {
    host: 'junction.proxy.rlwy.net',
    port: 41234,
    database: 'railway',
    user: 'root',
    password: 's3cr@t'
  });

  const mysqlUrlConfig = resolveDbConfig({
    MYSQL_URL: 'mysql://admin:pass123@db.internal:3306/attendance?ssl=true',
    DB_SSL_REJECT_UNAUTHORIZED: 'false'
  });
  assert.deepEqual(mysqlUrlConfig, {
    host: 'db.internal',
    port: 3306,
    database: 'attendance',
    user: 'admin',
    password: 'pass123',
    ssl: { rejectUnauthorized: false }
  });
});

test('resolveDbConfig reads discrete DB_* and MYSQL* fallback variables', () => {
  const fromDbVars = resolveDbConfig({
    DB_HOST: 'localhost',
    DB_PORT: '3306',
    DB_NAME: 'campus',
    DB_USER: 'appuser',
    DB_PASSWORD: 'secret',
    DB_SSL: 'true'
  });
  assert.deepEqual(fromDbVars, {
    host: 'localhost',
    port: 3306,
    database: 'campus',
    user: 'appuser',
    password: 'secret',
    ssl: { rejectUnauthorized: true }
  });

  const fromRailwayVars = resolveDbConfig({
    MYSQLHOST: 'mysql.railway.internal',
    MYSQLPORT: '3306',
    MYSQLDATABASE: 'railway',
    MYSQLUSER: 'root',
    MYSQLPASSWORD: 'pw'
  });
  assert.equal(fromRailwayVars.host, 'mysql.railway.internal');
  assert.equal(fromRailwayVars.database, 'railway');
});

test('resolveDbConfig rejects missing credentials, invalid URL, or invalid port', () => {
  assert.throws(() => resolveDbConfig({}), /Missing required MySQL environment variables/);
  assert.throws(() => resolveDbConfig({ DATABASE_URL: 'not-a-url' }), /not a valid MySQL connection URL/);
  assert.throws(() => resolveDbConfig({ DATABASE_URL: 'postgres://u:p@h:5432/db' }), /mysql:\/\/ protocol/);
  assert.throws(() => resolveDbConfig({
    DB_HOST: 'localhost',
    DB_PORT: '99999',
    DB_NAME: 'campus',
    DB_USER: 'root',
    DB_PASSWORD: 'pw'
  }), /DB_PORT must be a valid TCP port/);
});

test('initDb executes schema statements on an empty database and skips when already initialized', async () => {
  const executed = [];
  const emptyPool = {
    async query(sql) {
      if (sql === 'SHOW TABLES') return [[]];
      executed.push(sql);
      return [{}];
    }
  };
  const first = await initDb(emptyPool, 'CREATE TABLE departments (id INT);\nINSERT INTO departments VALUES (1);\n');
  assert.deepEqual(first, { initialized: true, statementsExecuted: 2 });
  assert.equal(executed.length, 2);

  const populatedPool = {
    async query(sql) {
      assert.equal(sql, 'SHOW TABLES');
      return [[
        { Tables_in_railway: 'departments' },
        { Tables_in_railway: 'roles' },
        { Tables_in_railway: 'users' },
        { Tables_in_railway: 'admins' },
        { Tables_in_railway: 'students' },
        { Tables_in_railway: 'faculty' },
        { Tables_in_railway: 'subjects' },
        { Tables_in_railway: 'classes' },
        { Tables_in_railway: 'attendance' }
      ]];
    }
  };
  const second = await initDb(populatedPool);
  assert.equal(second.initialized, false);
});

test('initDb splits the full repository schema.sql cleanly', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
  const statements = splitSqlStatements(schemaSql);
  assert.equal(statements.length, 13);
  assert.match(statements[0], /^CREATE TABLE departments/);
  assert.match(statements.at(-1), /^CREATE TABLE notifications/);
});
