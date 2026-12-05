import { PoolClient } from 'pg';
import { query } from '../db/pool';
import { AdminCancellationTarget } from '../types/domain';
import { ListAuditLogsQuery } from '../validators/admin.validator';

export const AuditLogModel = {
  async callAdminEmergencyCancel(
    client: PoolClient,
    target: AdminCancellationTarget,
    recordId: string,
    adminId: string,
    reason: string
  ): Promise<void> {
    await client.query(
      `CALL dapitan_dine.sp_admin_emergency_cancel(
         $1::dapitan_dine.admin_cancellation_target, $2::uuid, $3::uuid, $4::text
       )`,
      [target, recordId, adminId, reason]
    );
  },

  async list(q: ListAuditLogsQuery) {
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (q.table_name) {
      params.push(q.table_name);
      conditions.push(`table_name = $${params.length}`);
    }
    if (q.operation) {
      params.push(q.operation);
      conditions.push(`operation = $${params.length}`);
    }
    if (q.record_id) {
      params.push(q.record_id);
      conditions.push(`record_id = $${params.length}`);
    }
    if (q.changed_by) {
      params.push(q.changed_by);
      conditions.push(`changed_by = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (q.page - 1) * q.limit;

    const [countRes, listRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM audit_logs ${whereClause}`,
        params
      ),
      query<
        {
          old_data: Record<string, unknown> | null;
          new_data: Record<string, unknown> | null;
        } & Record<string, unknown>
      >(
        `SELECT * FROM audit_logs
         ${whereClause}
         ORDER BY changed_at DESC, audit_log_id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, q.limit, offset]
      ),
    ]);

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },
};
