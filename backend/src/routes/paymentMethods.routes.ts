import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import {
  authenticate,
  findActiveRestaurantMembership,
  optionalAuth,
  requireRestaurantMember,
} from '../middleware/auth.middleware';
import { uploadImage } from '../middleware/upload.middleware';
import {
  deletePrivateFileQuietly,
  resolvePrivateFilePath,
  savePrivateFile,
} from '../services/storage.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { parseBody, parseUuidParam } from '../utils/validation';

const router = Router({ mergeParams: true });

const createPaymentMethodSchema = z.object({
  provider_name: z.string().trim().min(2).max(100),
  account_name: z.string().trim().max(180).optional().nullable(),
  account_number_masked: z.string().trim().max(80).optional().nullable(),
  payment_instructions: z.string().trim().max(1000).optional().nullable(),
  is_active: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(true),
});

const updatePaymentMethodSchema = createPaymentMethodSchema.partial();

async function assertRestaurantReadable(
  restaurantId: string,
  user?: Express.Request['user']
): Promise<{ isMemberOrAdmin: boolean }> {
  const restRes = await query<{ status: string }>(
    `SELECT status FROM restaurants WHERE restaurant_id = $1 AND deleted_at IS NULL`,
    [restaurantId]
  );
  const rest = restRes.rows[0];
  if (!rest) {
    throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
  }

  let isMemberOrAdmin = false;
  if (user) {
    if (user.role === 'SYSTEM_ADMIN') {
      isMemberOrAdmin = true;
    } else {
      const mem = await findActiveRestaurantMembership(restaurantId, user.userId);
      isMemberOrAdmin = Boolean(mem);
    }
  }

  if (rest.status !== 'APPROVED' && !isMemberOrAdmin) {
    throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
  }

  return { isMemberOrAdmin };
}

router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const { isMemberOrAdmin } = await assertRestaurantReadable(restaurantId, req.user);
    const includeInactive = req.query.include_inactive === 'true' && isMemberOrAdmin;

    const result = await query(
      `SELECT restaurant_payment_method_id, restaurant_id, provider_name, account_name,
              account_number_masked, payment_instructions, (qr_storage_key IS NOT NULL) AS has_qr,
              is_active, created_at, updated_at
       FROM restaurant_payment_methods
       WHERE restaurant_id = $1 ${includeInactive ? '' : 'AND is_active = true'}
       ORDER BY created_at ASC`,
      [restaurantId]
    );

    res.json({
      payment_methods: result.rows.map((pm) => ({
        ...pm,
        qr_url: pm.has_qr
          ? `/api/v1/restaurants/${restaurantId}/payment-methods/${pm.restaurant_payment_method_id}/qr`
          : null,
      })),
    });
  })
);

router.post(
  '/',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('qr_image'),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createPaymentMethodSchema, req.body);

    const stored = req.file ? await savePrivateFile('payment-qr', req.file) : null;

    try {
      const method = await withTransaction(req.user!.userId, async (client) => {
        const result = await client.query(
          `INSERT INTO restaurant_payment_methods
             (restaurant_id, provider_name, account_name, account_number_masked, qr_storage_key, payment_instructions, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING restaurant_payment_method_id, restaurant_id, provider_name, account_name,
                     account_number_masked, payment_instructions, (qr_storage_key IS NOT NULL) AS has_qr,
                     is_active, created_at, updated_at`,
          [
            restaurantId,
            body.provider_name,
            body.account_name ?? null,
            body.account_number_masked ?? null,
            stored?.storageKey ?? null,
            body.payment_instructions ?? null,
            body.is_active,
          ]
        );
        return result.rows[0];
      });

      res.status(201).json({
        payment_method: {
          ...method,
          qr_url: method.has_qr
            ? `/api/v1/restaurants/${restaurantId}/payment-methods/${method.restaurant_payment_method_id}/qr`
            : null,
        },
      });
    } catch (err) {
      if (stored) {
        await deletePrivateFileQuietly(stored.storageKey);
      }
      throw err;
    }
  })
);

router.patch(
  '/:methodId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('qr_image'),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const methodId = parseUuidParam(req.params.methodId, 'methodId');
    const body = parseBody(updatePaymentMethodSchema, req.body);

    const stored = req.file ? await savePrivateFile('payment-qr', req.file) : null;

    try {
      const method = await withTransaction(req.user!.userId, async (client) => {
        const result = await client.query(
          `UPDATE restaurant_payment_methods
           SET provider_name = COALESCE($1, provider_name),
               account_name = COALESCE($2, account_name),
               account_number_masked = COALESCE($3, account_number_masked),
               qr_storage_key = COALESCE($4, qr_storage_key),
               payment_instructions = COALESCE($5, payment_instructions),
               is_active = COALESCE($6, is_active),
               updated_at = now()
           WHERE restaurant_payment_method_id = $7 AND restaurant_id = $8
           RETURNING restaurant_payment_method_id, restaurant_id, provider_name, account_name,
                     account_number_masked, payment_instructions, (qr_storage_key IS NOT NULL) AS has_qr,
                     is_active, created_at, updated_at`,
          [
            body.provider_name ?? null,
            body.account_name ?? null,
            body.account_number_masked ?? null,
            stored?.storageKey ?? null,
            body.payment_instructions ?? null,
            body.is_active ?? null,
            methodId,
            restaurantId,
          ]
        );
        if (!result.rows[0]) {
          throw new AppError(404, 'Payment method not found.', 'NOT_FOUND');
        }
        return result.rows[0];
      });

      res.json({
        payment_method: {
          ...method,
          qr_url: method.has_qr
            ? `/api/v1/restaurants/${restaurantId}/payment-methods/${method.restaurant_payment_method_id}/qr`
            : null,
        },
      });
    } catch (err) {
      if (stored) {
        await deletePrivateFileQuietly(stored.storageKey);
      }
      throw err;
    }
  })
);

router.get(
  '/:methodId/qr',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const methodId = parseUuidParam(req.params.methodId, 'methodId');
    await assertRestaurantReadable(restaurantId, req.user);

    const result = await query<{ qr_storage_key: string | null }>(
      `SELECT qr_storage_key FROM restaurant_payment_methods
       WHERE restaurant_payment_method_id = $1 AND restaurant_id = $2`,
      [methodId, restaurantId]
    );
    const key = result.rows[0]?.qr_storage_key;
    if (!key) {
      throw new AppError(404, 'Payment QR image not found.', 'NOT_FOUND');
    }

    const filePath = await resolvePrivateFilePath(key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  })
);

export default router;
