import { PoolClient } from 'pg';
import { query, withTransaction } from '../db/pool';
import { VerificationStatus } from '../types/domain';
import { ListVerificationsQuery } from '../validators/admin.validator';
import { NotificationModel } from './notification.model';

export interface IdentityDocumentRecord {
  identity_document_id: string;
  customer_id?: string;
  document_type: string;
  original_filename: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  uploaded_at: string;
  is_current: boolean;
}

export const VerificationModel = {
  async findLatestStatus(customerId: string): Promise<VerificationStatus | null> {
    const res = await query<{ status: VerificationStatus }>(
      `SELECT status
       FROM verification_records
       WHERE customer_id = $1
       ORDER BY created_at DESC, verification_record_id DESC
       LIMIT 1`,
      [customerId]
    );
    return res.rows[0]?.status ?? null;
  },

  async createDocumentAndPendingRecord(
    customerId: string,
    input: {
      documentType: string;
      documentNumberHash: string | null;
      storageKey: string;
      originalFilename: string;
      mimeType: string;
      fileSizeBytes: number;
    }
  ) {
    return withTransaction(customerId, async (client) => {
      await client.query(
        `UPDATE identity_documents SET is_current = false WHERE customer_id = $1 AND is_current = true`,
        [customerId]
      );

      const docRes = await client.query<IdentityDocumentRecord>(
        `INSERT INTO identity_documents
           (customer_id, document_type, document_number_hash, storage_key, original_filename, mime_type, file_size_bytes, is_current)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)
         RETURNING identity_document_id, customer_id, document_type, original_filename, mime_type, file_size_bytes, uploaded_at, is_current`,
        [
          customerId,
          input.documentType,
          input.documentNumberHash,
          input.storageKey,
          input.originalFilename,
          input.mimeType,
          input.fileSizeBytes,
        ]
      );

      const doc = docRes.rows[0];

      const verRes = await client.query(
        `INSERT INTO verification_records (customer_id, identity_document_id, status)
         VALUES ($1, $2, 'PENDING')
         RETURNING verification_record_id, customer_id, identity_document_id, status, review_remarks, reviewed_at, created_at`,
        [customerId, doc.identity_document_id]
      );

      const userRes = await client.query<{ first_name: string; last_name: string }>(
        `SELECT first_name, last_name FROM users WHERE user_id = $1`,
        [customerId]
      );
      const customerName = userRes.rows[0]
        ? `${userRes.rows[0].first_name} ${userRes.rows[0].last_name}`.trim()
        : 'A customer';

      await NotificationModel.notifySystemAdmins(client, {
        title: `New Customer Verification: ${customerName}`,
        message: `${customerName} submitted a ${input.documentType.replace(/_/g, ' ')} document for identity verification review.`,
        notificationType: 'VERIFICATION_SUBMITTED',
        relatedEntityType: 'verification_records',
        relatedEntityId: verRes.rows[0].verification_record_id,
      });

      return {
        identityDocument: doc,
        verificationRecord: verRes.rows[0],
      };
    });
  },

  async findCustomerHistory(customerId: string) {
    const [docsRes, verRes] = await Promise.all([
      query<IdentityDocumentRecord>(
        `SELECT identity_document_id, document_type, original_filename, mime_type,
                file_size_bytes, uploaded_at, is_current
         FROM identity_documents
         WHERE customer_id = $1
         ORDER BY uploaded_at DESC`,
        [customerId]
      ),
      query(
        `SELECT verification_record_id, identity_document_id, status, review_remarks, reviewed_at, created_at
         FROM verification_records
         WHERE customer_id = $1
         ORDER BY created_at DESC, verification_record_id DESC`,
        [customerId]
      ),
    ]);

    return {
      documents: docsRes.rows,
      verifications: verRes.rows,
    };
  },

  async findDocumentFileById(documentId: string) {
    const docRes = await query<{
      identity_document_id: string;
      customer_id: string;
      storage_key: string;
      original_filename: string | null;
      mime_type: string | null;
    }>(
      `SELECT identity_document_id, customer_id, storage_key, original_filename, mime_type
       FROM identity_documents
       WHERE identity_document_id = $1`,
      [documentId]
    );
    return docRes.rows[0] ?? null;
  },

  async listForAdmin(q: ListVerificationsQuery) {
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (q.status) {
      params.push(q.status);
      conditions.push(`vr.status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (q.page - 1) * q.limit;

    const [countRes, listRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM verification_records vr ${whereClause}`,
        params
      ),
      query<{ identity_document_id: string | null } & Record<string, unknown>>(
        `SELECT vr.verification_record_id, vr.customer_id, vr.identity_document_id, vr.status,
                vr.reviewed_by, vr.review_remarks, vr.reviewed_at, vr.created_at,
                u.first_name, u.last_name, u.email, u.mobile_number,
                id.document_type, id.original_filename, id.mime_type, id.uploaded_at
         FROM verification_records vr
         JOIN users u ON u.user_id = vr.customer_id
         LEFT JOIN identity_documents id ON id.identity_document_id = vr.identity_document_id
         ${whereClause}
         ORDER BY vr.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, q.limit, offset]
      ),
    ]);

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async reviewPending(
    client: PoolClient,
    recordId: string,
    adminId: string,
    status: Exclude<VerificationStatus, 'PENDING'>,
    remarks: string | null
  ) {
    const updRes = await client.query(
      `UPDATE verification_records
       SET status = $1::verification_status,
           reviewed_by = $2,
           review_remarks = $3,
           reviewed_at = now()
       WHERE verification_record_id = $4 AND status = 'PENDING'
       RETURNING *`,
      [status, adminId, remarks, recordId]
    );
    return updRes.rows[0] ?? null;
  },
};
