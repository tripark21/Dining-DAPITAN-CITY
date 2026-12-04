import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { authenticate } from '../middleware/auth.middleware';
import {
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '../services/auth.service';
import { AccountRole } from '../types/domain';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { parseBody } from '../utils/validation';

const router = Router();

const registerSchema = z
  .object({
    role: z.enum(['CUSTOMER', 'RESTAURANT_OWNER']).default('CUSTOMER'),
    email: z.string().trim().email().max(255).optional().nullable(),
    mobile_number: z.string().trim().min(7).max(30).optional().nullable(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    first_name: z.string().trim().min(1).max(100),
    last_name: z.string().trim().min(1).max(100),
    birth_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'birth_date must be YYYY-MM-DD')
      .optional()
      .nullable(),
    address_line: z.string().trim().max(500).optional().nullable(),
    barangay: z.string().trim().max(120).optional().nullable(),
    city: z.string().trim().max(120).optional().nullable(),
    province: z.string().trim().max(120).optional().nullable(),
  })
  .refine((data) => Boolean(data.email || data.mobile_number), {
    message: 'Either email or mobile_number is required.',
    path: ['email'],
  });

const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    email: z.string().trim().email().optional(),
    mobile_number: z.string().trim().min(1).optional(),
    password: z.string().min(1),
  })
  .refine((data) => Boolean(data.identifier || data.email || data.mobile_number), {
    message: 'Provide identifier, email, or mobile_number.',
    path: ['identifier'],
  });

const refreshSchema = z.object({
  refresh_token: z.string().min(1),
});

const updateMeSchema = z.object({
  email: z.string().trim().email().max(255).optional().nullable(),
  mobile_number: z.string().trim().min(7).max(30).optional().nullable(),
  first_name: z.string().trim().min(1).max(100).optional(),
  last_name: z.string().trim().min(1).max(100).optional(),
  birth_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'birth_date must be YYYY-MM-DD')
    .optional()
    .nullable(),
  address_line: z.string().trim().max(500).optional().nullable(),
  barangay: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  province: z.string().trim().max(120).optional().nullable(),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8).max(128),
});

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const body = parseBody(registerSchema, req.body);
    const passwordHash = await hashPassword(body.password);

    const created = await withTransaction(null, async (client) => {
      const userRes = await client.query<{
        user_id: string;
        role: AccountRole;
        email: string | null;
        mobile_number: string | null;
        first_name: string;
        last_name: string;
        is_active: boolean;
        created_at: string;
      }>(
        `INSERT INTO users (role, email, mobile_number, password_hash, first_name, last_name)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING user_id, role, email, mobile_number, first_name, last_name, is_active, created_at`,
        [
          body.role,
          body.email ? body.email.toLowerCase() : null,
          body.mobile_number ?? null,
          passwordHash,
          body.first_name,
          body.last_name,
        ]
      );
      const user = userRes.rows[0];

      if (body.role === 'CUSTOMER') {
        await client.query(
          `INSERT INTO customer_profiles (customer_id, birth_date, address_line, barangay, city, province)
           VALUES ($1, $2, $3, $4, COALESCE($5, 'Dapitan City'), COALESCE($6, 'Zamboanga del Norte'))`,
          [
            user.user_id,
            body.birth_date ?? null,
            body.address_line ?? null,
            body.barangay ?? null,
            body.city ?? null,
            body.province ?? null,
          ]
        );
      }

      return user;
    });

    const accessToken = signAccessToken(created.user_id, created.role);
    const refreshToken = signRefreshToken(created.user_id, created.role);

    res.status(201).json({
      user: created,
      access_token: accessToken,
      refresh_token: refreshToken,
    });
  })
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = parseBody(loginSchema, req.body);
    const lookup = (body.identifier ?? body.email ?? body.mobile_number ?? '').trim();

    const userRes = await query<{
      user_id: string;
      role: AccountRole;
      email: string | null;
      mobile_number: string | null;
      password_hash: string;
      first_name: string;
      last_name: string;
      is_active: boolean;
    }>(
      `SELECT user_id, role, email, mobile_number, password_hash, first_name, last_name, is_active
       FROM users
       WHERE deleted_at IS NULL
         AND (lower(email) = lower($1) OR mobile_number = $1)
       LIMIT 1`,
      [lookup]
    );

    const user = userRes.rows[0];
    if (!user) {
      throw new AppError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
    }
    if (!user.is_active) {
      throw new AppError(403, 'Account is deactivated. Contact support.', 'ACCOUNT_INACTIVE');
    }

    const valid = await verifyPassword(body.password, user.password_hash);
    if (!valid) {
      throw new AppError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
    }

    await withTransaction(user.user_id, async (client) => {
      await client.query(
        `UPDATE users SET last_login_at = now(), updated_at = now() WHERE user_id = $1`,
        [user.user_id]
      );
    });

    const accessToken = signAccessToken(user.user_id, user.role);
    const refreshToken = signRefreshToken(user.user_id, user.role);

    res.json({
      user: {
        user_id: user.user_id,
        role: user.role,
        email: user.email,
        mobile_number: user.mobile_number,
        first_name: user.first_name,
        last_name: user.last_name,
        is_active: user.is_active,
      },
      access_token: accessToken,
      refresh_token: refreshToken,
    });
  })
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const body = parseBody(refreshSchema, req.body);
    const payload = verifyRefreshToken(body.refresh_token);

    const userRes = await query<{ user_id: string; role: AccountRole }>(
      `SELECT user_id, role FROM users
       WHERE user_id = $1 AND is_active = true AND deleted_at IS NULL`,
      [payload.sub]
    );

    const user = userRes.rows[0];
    if (!user) {
      throw new AppError(401, 'User account is inactive or no longer exists.', 'UNAUTHORIZED');
    }

    const accessToken = signAccessToken(user.user_id, user.role);
    const refreshToken = signRefreshToken(user.user_id, user.role);

    res.json({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;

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

    res.json({
      user: userRes.rows[0],
      customer_profile: profileRes.rows[0] ?? null,
      latest_verification: verificationRes.rows[0] ?? null,
      restaurant_memberships: membershipsRes.rows,
    });
  })
);

router.patch(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const body = parseBody(updateMeSchema, req.body);

    const updated = await withTransaction(userId, async (client) => {
      const currentRes = await client.query<{
        email: string | null;
        mobile_number: string | null;
        first_name: string;
        last_name: string;
        role: AccountRole;
      }>(
        `SELECT email, mobile_number, first_name, last_name, role FROM users WHERE user_id = $1 FOR UPDATE`,
        [userId]
      );
      const current = currentRes.rows[0];
      if (!current) {
        throw new AppError(404, 'User not found.', 'NOT_FOUND');
      }

      const nextEmail =
        body.email !== undefined ? (body.email ? body.email.toLowerCase() : null) : current.email;
      const nextMobile =
        body.mobile_number !== undefined ? body.mobile_number : current.mobile_number;

      if (!nextEmail && !nextMobile) {
        throw new AppError(400, 'At least one of email or mobile_number must remain set.');
      }

      const userUpdate = await client.query(
        `UPDATE users
         SET email = $1,
             mobile_number = $2,
             first_name = COALESCE($3, first_name),
             last_name = COALESCE($4, last_name),
             updated_at = now()
         WHERE user_id = $5
         RETURNING user_id, role, email, mobile_number, first_name, last_name, is_active, updated_at`,
        [nextEmail, nextMobile, body.first_name ?? null, body.last_name ?? null, userId]
      );

      let profile = null;
      if (current.role === 'CUSTOMER') {
        const hasProfileFields =
          body.birth_date !== undefined ||
          body.address_line !== undefined ||
          body.barangay !== undefined ||
          body.city !== undefined ||
          body.province !== undefined;

        if (hasProfileFields) {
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
              body.birth_date ?? null,
              body.address_line ?? null,
              body.barangay ?? null,
              body.city ?? null,
              body.province ?? null,
            ]
          );
          profile = profRes.rows[0];
        }
      }

      return { user: userUpdate.rows[0], customer_profile: profile };
    });

    res.json(updated);
  })
);

router.post(
  '/change-password',
  authenticate,
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const body = parseBody(changePasswordSchema, req.body);

    const userRes = await query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE user_id = $1`,
      [userId]
    );
    const currentHash = userRes.rows[0]?.password_hash;
    if (!currentHash) {
      throw new AppError(404, 'User not found.', 'NOT_FOUND');
    }

    const valid = await verifyPassword(body.current_password, currentHash);
    if (!valid) {
      throw new AppError(400, 'Current password is incorrect.', 'INVALID_PASSWORD');
    }

    const newHash = await hashPassword(body.new_password);
    await withTransaction(userId, async (client) => {
      await client.query(
        `UPDATE users SET password_hash = $1, updated_at = now() WHERE user_id = $2`,
        [newHash, userId]
      );
    });

    res.json({ message: 'Password updated successfully.' });
  })
);

export default router;
