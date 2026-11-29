import { readFile } from 'node:fs/promises';
import { checkServerIdentity } from 'node:tls';
import pg from 'pg';

export const schemaVersion = 3;

export class DatabaseConfigError extends Error {}

export function getBookId(env) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(env.BOOK_ID ?? '')) {
    throw new DatabaseConfigError('BOOK_ID must be a UUID.');
  }
  return env.BOOK_ID;
}

export async function createPool(env, urlKey = 'DATABASE_URL') {
  let host, user, password, database, port;
  try {
    const url = new URL(env[urlKey]);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
        !url.username || !url.password || url.pathname.length < 2 || url.search || url.hash) {
      throw new Error();
    }
    host = url.hostname.replace(/^\[|\]$/g, '');
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.slice(1));
    port = Number(url.port || 5432);
    if (!port || database.includes('/')) throw new Error();
  } catch {
    throw new DatabaseConfigError(`${urlKey} must be a PostgreSQL URL without query parameters or a fragment.`);
  }

  const tlsMode = env.PG_TLS ?? 'verify-full';
  let ssl;
  if (tlsMode === 'disable' && ['127.0.0.1', '::1'].includes(host) && !env.PG_CA_FILE) {
    ssl = false;
  } else if (tlsMode === 'verify-full') {
    let ca;
    if (env.PG_CA_FILE) {
      try {
        ca = await readFile(env.PG_CA_FILE, 'utf8');
      } catch {
        throw new DatabaseConfigError('PG_CA_FILE could not be read.');
      }
    }
    ssl = { ca, rejectUnauthorized: true, checkServerIdentity: (_, cert) => checkServerIdentity(host, cert) };
  } else {
    throw new DatabaseConfigError('PG_TLS must be verify-full, or disable for numeric loopback without PG_CA_FILE.');
  }

  const pool = new pg.Pool({
    host, port, user, password, database, ssl, max: 4,
    connectionTimeoutMillis: 2000, idleTimeoutMillis: 10000,
    query_timeout: 7000,
    onConnect: client => client.query(`
      SET statement_timeout = '5s';
      SET lock_timeout = '4s';
      SET idle_in_transaction_session_timeout = '6s';
    `)
  });
  pool.on('error', () => console.error('PostgreSQL connection dropped while idle.'));
  return pool;
}

export function isConnectionFailure(error) {
  return /^(08|57P0[123])/.test(error.code ?? '') ||
    ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN'].includes(error.code) ||
    /timeout|connection terminated|server does not support ssl/i.test(error.message);
}

export async function inTransaction(pool, begin, operation) {
  const client = await pool.connect();
  let destroy = false;
  try {
    await client.query(begin);
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    destroy = isConnectionFailure(error);
    if (!destroy) {
      try { await client.query('ROLLBACK'); }
      catch { destroy = true; }
    }
    throw error;
  } finally {
    client.release(destroy);
  }
}

export async function assertSchema(client) {
  const { rows } = await client.query('SELECT version FROM kroshka.schema_migrations ORDER BY version');
  if (rows.length !== schemaVersion || rows.some((row, index) => row.version !== index + 1)) {
    throw new DatabaseConfigError('PostgreSQL schema version is incompatible. Run the matching migrations.');
  }
}
