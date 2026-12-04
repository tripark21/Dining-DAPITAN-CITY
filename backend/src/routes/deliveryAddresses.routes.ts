import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { parseBody, parseUuidParam } from '../utils/validation';

const router = Router();

const createAddressSchema = z.object({
  recipient_name: z.string().trim().min(1).max(180),
  recipient_mobile: z.string().trim().min(7).max(30),
  address_line: z.string().trim().min(3).max(500),
  barangay: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().min(1).max(120).default('Dapitan City'),
  province: z.string().trim().min(1).max(120).default('Zamboanga del Norte'),
  landmark: z.string().trim().max(500).optional().nullable(),
  delivery_instructions: z.string().trim().max(500).optional().nullable(),
});

const updateAddressSchema = createAddressSchema.partial();

router.get(
  '/',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT * FROM delivery_addresses
       WHERE customer_id = $1
       ORDER BY created_at DESC`,
      [req.user!.userId]
    );
    res.json({ delivery_addresses: result.rows });
  })
);

router.post(
  '/',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const body = parseBody(createAddressSchema, req.body);
    const result = await withTransaction(req.user!.userId, async (client) => {
      const insert = await client.query(
        `INSERT INTO delivery_addresses
           (customer_id, recipient_name, recipient_mobile, address_line, barangay, city, province, landmark, delivery_instructions)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          req.user!.userId,
          body.recipient_name,
          body.recipient_mobile,
          body.address_line,
          body.barangay ?? null,
          body.city,
          body.province,
          body.landmark ?? null,
          body.delivery_instructions ?? null,
        ]
      );
      return insert.rows[0];
    });
    res.status(201).json({ delivery_address: result });
  })
);

router.patch(
  '/:addressId',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const addressId = parseUuidParam(req.params.addressId, 'addressId');
    const body = parseBody(updateAddressSchema, req.body);

    const updated = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE delivery_addresses
         SET recipient_name = COALESCE($1, recipient_name),
             recipient_mobile = COALESCE($2, recipient_mobile),
             address_line = COALESCE($3, address_line),
             barangay = COALESCE($4, barangay),
             city = COALESCE($5, city),
             province = COALESCE($6, province),
             landmark = COALESCE($7, landmark),
             delivery_instructions = COALESCE($8, delivery_instructions)
         WHERE delivery_address_id = $9 AND customer_id = $10
         RETURNING *`,
        [
          body.recipient_name ?? null,
          body.recipient_mobile ?? null,
          body.address_line ?? null,
          body.barangay ?? null,
          body.city ?? null,
          body.province ?? null,
          body.landmark ?? null,
          body.delivery_instructions ?? null,
          addressId,
          req.user!.userId,
        ]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'Delivery address not found.', 'NOT_FOUND');
      }
      return result.rows[0];
    });

    res.json({ delivery_address: updated });
  })
);

router.delete(
  '/:addressId',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const addressId = parseUuidParam(req.params.addressId, 'addressId');

    await withTransaction(req.user!.userId, async (client) => {
      const inUse = await client.query(
        `SELECT 1 FROM orders WHERE delivery_address_id = $1 LIMIT 1`,
        [addressId]
      );
      if (inUse.rowCount && inUse.rowCount > 0) {
        throw new AppError(
          409,
          'This delivery address is referenced by an existing order and cannot be deleted.',
          'ADDRESS_IN_USE'
        );
      }

      const del = await client.query(
        `DELETE FROM delivery_addresses WHERE delivery_address_id = $1 AND customer_id = $2`,
        [addressId, req.user!.userId]
      );
      if (del.rowCount === 0) {
        throw new AppError(404, 'Delivery address not found.', 'NOT_FOUND');
      }
    });

    res.status(204).send();
  })
);

export default router;
