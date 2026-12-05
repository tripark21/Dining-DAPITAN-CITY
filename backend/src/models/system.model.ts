import { query } from '../db/pool';

export const SystemModel = {
  async isSchemaReady(): Promise<boolean> {
    const dbRes = await query<{ schema_exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM information_schema.schemata WHERE schema_name = 'dapitan_dine'
       ) AS schema_exists`
    );
    return Boolean(dbRes.rows[0]?.schema_exists);
  },
};
