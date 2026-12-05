import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { env } from '../config/env';

const SEARCH_PATH_SQL = 'SET search_path TO dapitan_dine, public, extensions';
const LOCAL_SEARCH_PATH_SQL = 'SET LOCAL search_path TO dapitan_dine, public, extensions';

let poolInstance: Pool | null = null;
const initializedClients = new WeakSet<PoolClient>();

export function getPool(): Pool {
  if (!poolInstance) {
    const sslConfig = env.dbSsl
      ? env.dbCaCert
        ? { ca: env.dbCaCert, rejectUnauthorized: true }
        : { rejectUnauthorized: false }
      : undefined;

    // Do NOT pass startup `options: '-c search_path=...'` so connections work seamlessly
    // across Supabase Direct, Supavisor Session Pooler (:5432), Supavisor Transaction Pooler (:6543),
    // and local PostgreSQL.
    poolInstance = new Pool({
      connectionString: env.databaseUrl,
      max: env.dbPoolMax,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      keepAlive: true,
      ssl: sslConfig,
    });

    poolInstance.on('error', (err) => {
      console.error('[PostgreSQL Pool Error]', err);
    });
  }
  return poolInstance;
}

/**
 * Executes a parameterized query safely across Direct, Session Pooler, and
 * Supabase Transaction Pooler (:6543) modes while guaranteeing the `dapitan_dine`
 * search_path is always active.
 */
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const client = await getPool().connect();
  try {
    if (env.dbPoolMode === 'transaction') {
      await client.query('BEGIN');
      await client.query(LOCAL_SEARCH_PATH_SQL);
      const result = await client.query<T>(text, params);
      await client.query('COMMIT');
      return result;
    }

    if (!initializedClients.has(client)) {
      await client.query(SEARCH_PATH_SQL);
      initializedClients.add(client);
    }
    return await client.query<T>(text, params);
  } catch (err) {
    if (env.dbPoolMode === 'transaction') {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('[Query Rollback Error]', rollbackErr);
      }
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Executes a callback inside an explicit PostgreSQL transaction with:
 * - SET LOCAL search_path TO dapitan_dine, public, extensions
 * - SELECT set_config('app.user_id', $1, true) when userId is provided
 *
 * Guarantees every audit trigger, status-history trigger, stored procedure, and
 * fn_current_user_id() receives the exact authenticated user UUID safely under
 * both local pooling and Supabase Supavisor (Session & Transaction modes).
 */
export async function withTransaction<T>(
  userId: string | null | undefined,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(LOCAL_SEARCH_PATH_SQL);
    if (userId) {
      await client.query(`SELECT set_config('app.user_id', $1, true)`, [userId]);
    } else {
      await client.query(`SELECT set_config('app.user_id', '', true)`);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[Transaction Rollback Error]', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    const closing = poolInstance;
    poolInstance = null;
    await closing.end();
  }
}
