import { closePool, withTransaction } from '../db/pool';
import { hashPassword } from '../services/auth.service';

async function main() {
  const email = (process.env.ADMIN_EMAIL ?? 'admin@dapitandine.local').trim().toLowerCase();
  const mobile = process.env.ADMIN_MOBILE?.trim() || null;
  const password = process.env.ADMIN_PASSWORD ?? 'ChangeMeAdmin123!';
  const firstName = process.env.ADMIN_FIRST_NAME ?? 'System';
  const lastName = process.env.ADMIN_LAST_NAME ?? 'Administrator';

  const passwordHash = await hashPassword(password);

  try {
    const admin = await withTransaction(null, async (client) => {
      const existing = await client.query<{ user_id: string }>(
        `SELECT user_id FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL`,
        [email]
      );

      if (existing.rows[0]) {
        const updated = await client.query(
          `UPDATE users
           SET role = 'SYSTEM_ADMIN',
               mobile_number = COALESCE($1, mobile_number),
               password_hash = $2,
               first_name = $3,
               last_name = $4,
               is_active = true,
               updated_at = now()
           WHERE user_id = $5
           RETURNING user_id, role, email, mobile_number, first_name, last_name`,
          [mobile, passwordHash, firstName, lastName, existing.rows[0].user_id]
        );
        return { action: 'updated', user: updated.rows[0] };
      }

      const inserted = await client.query(
        `INSERT INTO users (role, email, mobile_number, password_hash, first_name, last_name, is_active)
         VALUES ('SYSTEM_ADMIN', $1, $2, $3, $4, $5, true)
         RETURNING user_id, role, email, mobile_number, first_name, last_name`,
        [email, mobile, passwordHash, firstName, lastName]
      );
      return { action: 'created', user: inserted.rows[0] };
    });

    console.log(`System administrator ${admin.action}:`, admin.user);
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  console.error('Admin seeding failed:', err);
  process.exit(1);
});
