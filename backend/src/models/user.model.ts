import { PoolClient } from 'pg';
import { query, withTransaction } from '../db/pool';
import { AccountRole, AuthenticatedUser, RestaurantMemberRole } from '../types/domain';
import { ListUsersQuery } from '../validators/admin.validator';

export interface LoginUserRow {
  user_id: string;
  role: AccountRole;
  email: string | null;
  mobile_number: string | null;
  password_hash: string;
  first_name: string;
  last_name: string;
  is_active: boolean;
  token_version?: number;
}

export interface CreatedUserRow {
  user_id: string;
  role: AccountRole;
  email: string | null;
  mobile_number: string | null;
  first_name: string;
  last_name: string;
  is_active: boolean;
  token_version?: number;
  created_at: string;
}

export const UserModel = {
  async findActiveAuthUser(userId: string): Promise<AuthenticatedUser | null> {
    const result = await query<{
      user_id: string;
      role: AccountRole;
      email: string | null;
      mobile_number: string | null;
      first_name: string;
      last_name: string;
      token_version: number;
    }>(
      `SELECT user_id, role, email, mobile_number, first_name, last_name, token_version
       FROM users
       WHERE user_id = $1 AND is_active = true AND deleted_at IS NULL`,
      [userId]
    );

    const row = result.rows[0];
    if (!row) return null;

    return {
      userId: row.user_id,
      role: row.role,
      email: row.email,
      mobileNumber: row.mobile_number,
      firstName: row.first_name,
      lastName: row.last_name,
      tokenVersion: row.token_version ?? 1,
    };
  },

  async findActiveRoleById(
    userId: string
  ): Promise<{ user_id: string; role: AccountRole; token_version?: number } | null> {
    const res = await query<{ user_id: string; role: AccountRole; token_version: number }>(
      `SELECT user_id, role, token_version FROM users
       WHERE user_id = $1 AND is_active = true AND deleted_at IS NULL`,
      [userId]
    );
    return res.rows[0] ?? null;
  },

  async findByLoginIdentifier(lookup: string): Promise<LoginUserRow | null> {
    const res = await query<LoginUserRow>(
      `SELECT user_id, role, email, mobile_number, password_hash, first_name, last_name, is_active, token_version
       FROM users
       WHERE deleted_at IS NULL
         AND (lower(email) = lower($1) OR mobile_number = $1)
       LIMIT 1`,
      [lookup]
    );
    return res.rows[0] ?? null;
  },

  async createUser(
    client: PoolClient,
    input: {
      role: AccountRole;
      email: string | null;
      mobile_number: string | null;
      password_hash: string;
      first_name: string;
      last_name: string;
    }
  ): Promise<CreatedUserRow> {
    const userRes = await client.query<CreatedUserRow>(
      `INSERT INTO users (role, email, mobile_number, password_hash, first_name, last_name)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING user_id, role, email, mobile_number, first_name, last_name, is_active, token_version, created_at`,
      [
        input.role,
        input.email,
        input.mobile_number,
        input.password_hash,
        input.first_name,
        input.last_name,
      ]
    );
    return userRes.rows[0];
  },

  async createCustomerProfile(
    client: PoolClient,
    customerId: string,
    input: {
      birth_date?: string | null;
      address_line?: string | null;
      barangay?: string | null;
      city?: string | null;
      province?: string | null;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO customer_profiles (customer_id, birth_date, address_line, barangay, city, province)
       VALUES ($1, $2, $3, $4, COALESCE($5, 'Dapitan City'), COALESCE($6, 'Zamboanga del Norte'))`,
      [
        customerId,
        input.birth_date ?? null,
        input.address_line ?? null,
        input.barangay ?? null,
        input.city ?? null,
        input.province ?? null,
      ]
    );
  },

  async touchLastLogin(userId: string): Promise<void> {
    await withTransaction(userId, async (client) => {
      await client.query(
        `UPDATE users SET last_login_at = now(), updated_at = now() WHERE user_id = $1`,
        [userId]
      );
    });
  },

  async findProfileDetails(userId: string) {
    const [userRes, profileRes, verificationRes, membershipsRes] = await Promise.all([
      query(
        `SELECT user_id, role, email, mobile_number, first_name, last_name, is_active,
                email_verified_at, mobile_verified_at, last_login_at, created_at, updated_at
         FROM users WHERE user_id = $1`,
        [userId]
      ),
      query(
        `SELECT birth_date, address_line, barangay, city, province, created_at, updated_at
         FROM customer_profiles WHERE customer_id = $1`,
        [userId]
      ),
      query(
        `SELECT verification_record_id, identity_document_id, status, review_remarks, reviewed_at, created_at
         FROM verification_records
         WHERE customer_id = $1
         ORDER BY created_at DESC, verification_record_id DESC
         LIMIT 1`,
        [userId]
      ),
      query(
        `SELECT rm.membership_id, rm.restaurant_id, r.restaurant_name, r.status AS restaurant_status,
                rm.member_role, rm.is_active, rm.created_at
         FROM restaurant_memberships rm
         JOIN restaurants r ON r.restaurant_id = rm.restaurant_id
         WHERE rm.user_id = $1 AND r.deleted_at IS NULL
         ORDER BY rm.created_at DESC`,
        [userId]
      ),
    ]);

    return {
      user: userRes.rows[0],
      customerProfile: profileRes.rows[0] ?? null,
      latestVerification: verificationRes.rows[0] ?? null,
      restaurantMemberships: membershipsRes.rows,
    };
  },

  async findForUpdate(client: PoolClient, userId: string) {
    const res = await client.query<{
      email: string | null;
      mobile_number: string | null;
      first_name: string;
      last_name: string;
      role: AccountRole;
    }>(
      `SELECT email, mobile_number, first_name, last_name, role FROM users WHERE user_id = $1 FOR UPDATE`,
      [userId]
    );
    return res.rows[0] ?? null;
  },

  async updateContactAndName(
    client: PoolClient,
    userId: string,
    input: {
      email: string | null;
      mobile_number: string | null;
      first_name: string | null;
      last_name: string | null;
    }
  ) {
    const res = await client.query(
      `UPDATE users
       SET email = $1,
           mobile_number = $2,
           first_name = COALESCE($3, first_name),
           last_name = COALESCE($4, last_name),
           updated_at = now()
       WHERE user_id = $5
       RETURNING user_id, role, email, mobile_number, first_name, last_name, is_active, updated_at`,
      [input.email, input.mobile_number, input.first_name, input.last_name, userId]
    );
    return res.rows[0];
  },

  async upsertCustomerProfile(
    client: PoolClient,
    userId: string,
    input: {
      birth_date: string | null;
      address_line: string | null;
      barangay: string | null;
      city: string | null;
      province: string | null;
    }
  ) {
    const profRes = await client.query(
      `INSERT INTO customer_profiles (customer_id, birth_date, address_line, barangay, city, province)
       VALUES ($1, $2, $3, $4, COALESCE($5, 'Dapitan City'), COALESCE($6, 'Zamboanga del Norte'))
       ON CONFLICT (customer_id) DO UPDATE SET
         birth_date = COALESCE($2, customer_profiles.birth_date),
         address_line = COALESCE($3, customer_profiles.address_line),
         barangay = COALESCE($4, customer_profiles.barangay),
         city = COALESCE($5, customer_profiles.city),
         province = COALESCE($6, customer_profiles.province),
         updated_at = now()
       RETURNING birth_date, address_line, barangay, city, province, updated_at`,
      [
        userId,
        input.birth_date,
        input.address_line,
        input.barangay,
        input.city,
        input.province,
      ]
    );
    return profRes.rows[0];
  },

  async findPasswordHash(userId: string): Promise<string | null> {
    const res = await query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE user_id = $1`,
      [userId]
    );
    return res.rows[0]?.password_hash ?? null;
  },

  async updatePasswordHash(userId: string, newHash: string): Promise<number> {
    return withTransaction(userId, async (client) => {
      const res = await client.query<{ token_version: number }>(
        `UPDATE users
         SET password_hash = $1,
             token_version = token_version + 1,
             updated_at = now()
         WHERE user_id = $2
         RETURNING token_version`,
        [newHash, userId]
      );
      return res.rows[0]?.token_version ?? 1;
    });
  },

  async incrementTokenVersion(userId: string): Promise<number> {
    return withTransaction(userId, async (client) => {
      const res = await client.query<{ token_version: number }>(
        `UPDATE users
         SET token_version = token_version + 1,
             updated_at = now()
         WHERE user_id = $1
         RETURNING token_version`,
        [userId]
      );
      return res.rows[0]?.token_version ?? 1;
    });
  },

  async findActiveByIdForStaff(client: PoolClient, userId: string) {
    const res = await client.query<{
      user_id: string;
      role: string;
      is_active: boolean;
    }>(`SELECT user_id, role, is_active FROM users WHERE user_id = $1 AND deleted_at IS NULL`, [
      userId,
    ]);
    return res.rows[0] ?? null;
  },

  async updateRole(
    client: PoolClient,
    userId: string,
    role: RestaurantMemberRole
  ): Promise<void> {
    await client.query(`UPDATE users SET role = $1, updated_at = now() WHERE user_id = $2`, [
      role,
      userId,
    ]);
  },

  async listForAdmin(q: ListUsersQuery) {
    const params: unknown[] = [];
    const conditions: string[] = ['deleted_at IS NULL'];

    if (q.role) {
      params.push(q.role);
      conditions.push(`role = $${params.length}`);
    }
    if (q.is_active !== undefined) {
      params.push(q.is_active);
      conditions.push(`is_active = $${params.length}`);
    }
    if (q.q) {
      params.push(`%${q.q}%`);
      conditions.push(
        `(first_name ILIKE $${params.length} OR last_name ILIKE $${params.length} OR email ILIKE $${params.length} OR mobile_number ILIKE $${params.length})`
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const offset = (q.page - 1) * q.limit;

    const [countRes, listRes] = await Promise.all([
      query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM users ${whereClause}`, params),
      query(
        `SELECT user_id, role, email, mobile_number, first_name, last_name, is_active,
                last_login_at, created_at, updated_at
         FROM users
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, q.limit, offset]
      ),
    ]);

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async updateActiveStatus(adminId: string, targetUserId: string, isActive: boolean) {
    return withTransaction(adminId, async (client) => {
      const targetRes = await client.query<{ role: AccountRole; is_active: boolean }>(
        `SELECT role, is_active FROM users WHERE user_id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [targetUserId]
      );
      const target = targetRes.rows[0];
      if (!target) return null;

      if (!isActive && target.role === 'SYSTEM_ADMIN' && target.is_active) {
        const adminsRes = await client.query<{ user_id: string }>(
          `SELECT user_id FROM users
           WHERE role = 'SYSTEM_ADMIN' AND is_active = true AND deleted_at IS NULL
           FOR UPDATE`
        );
        if (adminsRes.rows.length <= 1) {
          throw new Error('LAST_ACTIVE_ADMIN');
        }
      }

      const result = await client.query(
        `UPDATE users
         SET is_active = $1,
             token_version = CASE WHEN $1 = false THEN token_version + 1 ELSE token_version END,
             updated_at = now()
         WHERE user_id = $2 AND deleted_at IS NULL
         RETURNING user_id, role, email, mobile_number, first_name, last_name, is_active, updated_at`,
        [isActive, targetUserId]
      );
      return result.rows[0] ?? null;
    });
  },
};
