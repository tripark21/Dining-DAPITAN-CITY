import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { env } from '../config/env';

let poolInstance: Pool | null = null;

export function getPool(): Pool {
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: env.databaseUrl,
      max: env.dbPoolMax,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: env.dbSsl ? { rejectUnauthorized: false } : undefined,
      options: '-c search_path=dapitan_dine,public',
    });

    poolInstance.on('error', (err) => {
      console.error('[PostgreSQL Pool Error]', err);
    });
  }
  return poolInstance;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, params);
}

/**
 * Executes a callback inside an explicit PostgreSQL transaction with:
 * - SET LOCAL search_path TO dapitan_dine, public
 * - SELECT set_config('app.user_id', $1, true) when userId is provided
 *
 * Guarantees every audit trigger, status-history trigger, and fn_current_user_id()
 * receives the exact authenticated user UUID safely under connection pooling.
 */
export async function withTransaction<T>(
  userId: string | null | undefined,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL search_path TO dapitan_dine, public');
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
