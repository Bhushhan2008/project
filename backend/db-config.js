const mysql = require('mysql2/promise');

function parseBoolean(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'required'].includes(normalized)) return true;
  if (['false', '0', 'no', 'disabled'].includes(normalized)) return false;
  return undefined;
}

function buildSslConfig(env, urlParams) {
  const explicitSsl = parseBoolean(env.DB_SSL);
  const urlSsl = parseBoolean(urlParams?.get('ssl') || urlParams?.get('ssl-mode'));
  const enabled = explicitSsl !== undefined ? explicitSsl : Boolean(urlSsl);
  if (!enabled) return undefined;

  const ssl = {
    rejectUnauthorized: parseBoolean(env.DB_SSL_REJECT_UNAUTHORIZED) !== false
  };
  if (env.DB_SSL_CA) ssl.ca = env.DB_SSL_CA;
  return ssl;
}

/**
 * Resolves MySQL connection options from either DATABASE_URL / MYSQL_URL
 * (e.g. Railway MYSQL_PUBLIC_URL) or discrete DB_* / MYSQL* environment variables.
 */
function resolveDbConfig(env = process.env) {
  const connectionUrl = String(env.DATABASE_URL || env.MYSQL_URL || '').trim();
  if (connectionUrl) {
    let parsed;
    try {
      parsed = new URL(connectionUrl);
    } catch {
      throw new Error('DATABASE_URL / MYSQL_URL is not a valid MySQL connection URL.');
    }
    if (!['mysql:', 'mysql2:'].includes(parsed.protocol)) {
      throw new Error('DATABASE_URL / MYSQL_URL must use the mysql:// protocol.');
    }
    const host = parsed.hostname;
    const port = Number(parsed.port || 3306);
    const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    const user = decodeURIComponent(parsed.username || '');
    const password = decodeURIComponent(parsed.password || '');

    if (!host || !database || !user || !password) {
      throw new Error('DATABASE_URL / MYSQL_URL must include host, user, password, and database name.');
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('DB_PORT must be a valid TCP port.');
    }

    const ssl = buildSslConfig(env, parsed.searchParams);
    return {
      host,
      port,
      database,
      user,
      password,
      ...(ssl ? { ssl } : {})
    };
  }

  const resolved = {
    DB_HOST: env.DB_HOST || env.MYSQLHOST || '',
    DB_PORT: env.DB_PORT || env.MYSQLPORT || '',
    DB_NAME: env.DB_NAME || env.MYSQLDATABASE || '',
    DB_USER: env.DB_USER || env.MYSQLUSER || '',
    DB_PASSWORD: env.DB_PASSWORD || env.MYSQLPASSWORD || ''
  };

  const missing = Object.entries(resolved)
    .filter(([, value]) => !String(value).trim())
    .map(([key]) => key);
  if (missing.length) {
    throw new Error(`Missing required MySQL environment variables: ${missing.join(', ')} (or set DATABASE_URL).`);
  }

  const port = Number(resolved.DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be a valid TCP port.');
  }

  const ssl = buildSslConfig(env);
  return {
    host: String(resolved.DB_HOST).trim(),
    port,
    database: String(resolved.DB_NAME).trim(),
    user: String(resolved.DB_USER).trim(),
    password: String(resolved.DB_PASSWORD),
    ...(ssl ? { ssl } : {})
  };
}

/**
 * Creates a mysql2 promise pool with keep-alive settings suited for cloud deployments.
 */
function createDbPool(env = process.env, overrides = {}) {
  const config = resolveDbConfig(env);
  return mysql.createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    ...overrides
  });
}

module.exports = { resolveDbConfig, createDbPool };
