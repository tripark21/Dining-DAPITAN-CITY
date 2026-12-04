import fs from 'fs/promises';
import path from 'path';
import { closePool, getPool } from '../db/pool';

async function main() {
  const schemaPath = path.resolve(__dirname, '../../../DAPITAN_DINE_UPDATED_DATABASE_SCHEMA.sql');
  const sql = await fs.readFile(schemaPath, 'utf-8');

  const pool = getPool();
  const client = await pool.connect();
  try {
    console.log(`Executing schema script: ${schemaPath}`);
    await client.query(sql);

    const tablesRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM information_schema.tables
       WHERE table_schema = 'dapitan_dine' AND table_type = 'BASE TABLE'`
    );
    const routinesRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM information_schema.routines
       WHERE specific_schema = 'dapitan_dine'`
    );
    const viewsRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM information_schema.views
       WHERE table_schema = 'dapitan_dine'`
    );

    console.log(
      `Schema initialized successfully: ${tablesRes.rows[0].count} tables, ${viewsRes.rows[0].count} views, ${routinesRes.rows[0].count} routines.`
    );
  } finally {
    client.release();
    await closePool();
  }
}

main().catch((err) => {
  console.error('Database initialization failed:', err);
  process.exit(1);
});
