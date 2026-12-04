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
import { parseBody, parseQuery, parseUuidParam } from '../utils/validation';

const router = Router({ mergeParams: true });

const listTablesQuery = z.object({
  starts_at: z.string().datetime({ offset: true }).optional(),
  ends_at: z.string().datetime({ offset: true }).optional(),
  guest_count: z.coerce.number().int().positive().optional(),
  include_inactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

const createTableSchema = z.object({
  table_code: z.string().trim().min(1).max(50),
  description: z.string().trim().max(500).optional().nullable(),
  capacity: z.number().int().positive(),
  table_type: z.string().trim().max(80).optional().nullable(),
});

const updateTableSchema = createTableSchema.partial().extend({
  is_active: z.boolean().optional(),
});

const uploadTableImageSchema = z.object({
  caption: z.string().trim().max(255).optional().nullable(),
  display_order: z.coerce.number().int().min(0).default(0),
});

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
    const q = parseQuery(listTablesQuery, req.query);
    const { isMemberOrAdmin } = await assertRestaurantReadable(restaurantId, req.user);

    if ((q.starts_at && !q.ends_at) || (!q.starts_at && q.ends_at)) {
      throw new AppError(400, 'Provide both starts_at and ends_at to check table availability.');
    }

    const showInactive = Boolean(q.include_inactive && isMemberOrAdmin);
    const params: unknown[] = [restaurantId];
    const conditions: string[] = ['rt.restaurant_id = $1'];

    if (!showInactive) {
      conditions.push('rt.is_active = true');
    }
    if (q.guest_count) {
      params.push(q.guest_count);
      conditions.push(`rt.capacity >= $${params.length}`);
    }

    let availabilitySelect = 'NULL::boolean AS is_available';
    let closureBlocked = false;

    if (q.starts_at && q.ends_at) {
      if (new Date(q.ends_at).getTime() <= new Date(q.starts_at).getTime()) {
        throw new AppError(400, 'ends_at must be later than starts_at.');
      }

      const closureRes = await query(
        `SELECT 1 FROM restaurant_closures
         WHERE restaurant_id = $1
           AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
         LIMIT 1`,
        [restaurantId, q.starts_at, q.ends_at]
      );
      closureBlocked = Boolean(closureRes.rowCount && closureRes.rowCount > 0);

      params.push(q.starts_at, q.ends_at);
      const startIdx = params.length - 1;
      const endIdx = params.length;
      availabilitySelect = closureBlocked
        ? 'false AS is_available'
        : `fn_table_is_available(rt.table_id, $${startIdx}::timestamptz, $${endIdx}::timestamptz, NULL) AS is_available`;
    }

    const tablesRes = await query(
      `SELECT rt.table_id, rt.restaurant_id, rt.table_code, rt.description, rt.capacity,
              rt.table_type, rt.is_active, rt.created_at, rt.updated_at,
              ${availabilitySelect}
       FROM restaurant_tables rt
       WHERE ${conditions.join(' AND ')}
       ORDER BY rt.capacity ASC, rt.table_code ASC`,
      params
    );

    const tableIds = tablesRes.rows.map((t) => t.table_id);
    const imagesByTable = new Map<string, Array<Record<string, unknown>>>();

    if (tableIds.length > 0) {
      const imgRes = await query(
        `SELECT table_image_id, table_id, caption, display_order, created_at
         FROM table_images
         WHERE table_id = ANY($1::uuid[])
         ORDER BY display_order ASC, created_at ASC`,
        [tableIds]
      );
      for (const img of imgRes.rows) {
        const list = imagesByTable.get(img.table_id) ?? [];
        list.push({
          ...img,
          url: `/api/v1/restaurants/${restaurantId}/tables/${img.table_id}/images/${img.table_image_id}/file`,
        });
        imagesByTable.set(img.table_id, list);
      }
    }

    res.json({
      closure_blocked: closureBlocked,
      tables: tablesRes.rows.map((t) => ({
        ...t,
        images: imagesByTable.get(t.table_id) ?? [],
      })),
    });
  })
);

router.post(
  '/',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createTableSchema, req.body);

    const table = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `INSERT INTO restaurant_tables (restaurant_id, table_code, description, capacity, table_type)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [restaurantId, body.table_code, body.description ?? null, body.capacity, body.table_type ?? null]
      );
      return result.rows[0];
    });

    res.status(201).json({ table });
  })
);

router.patch(
  '/:tableId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');
    const body = parseBody(updateTableSchema, req.body);

    const table = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE restaurant_tables
         SET table_code = COALESCE($1, table_code),
             description = COALESCE($2, description),
             capacity = COALESCE($3, capacity),
             table_type = COALESCE($4, table_type),
             is_active = COALESCE($5, is_active),
             updated_at = now()
         WHERE table_id = $6 AND restaurant_id = $7
         RETURNING *`,
        [
          body.table_code ?? null,
          body.description ?? null,
          body.capacity ?? null,
          body.table_type ?? null,
          body.is_active ?? null,
          tableId,
          restaurantId,
        ]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'Table not found.', 'NOT_FOUND');
      }
      return result.rows[0];
    });

    res.json({ table });
  })
);

router.delete(
  '/:tableId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');

    await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE restaurant_tables SET is_active = false, updated_at = now()
         WHERE table_id = $1 AND restaurant_id = $2`,
        [tableId, restaurantId]
      );
      if (result.rowCount === 0) {
        throw new AppError(404, 'Table not found.', 'NOT_FOUND');
      }
    });

    res.status(204).send();
  })
);

router.post(
  '/:tableId/images',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('image'),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');

    if (!req.file) {
      throw new AppError(400, 'Image file (field "image") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(uploadTableImageSchema, req.body);

    const tableCheck = await query(
      `SELECT 1 FROM restaurant_tables WHERE table_id = $1 AND restaurant_id = $2`,
      [tableId, restaurantId]
    );
    if (!tableCheck.rowCount) {
      throw new AppError(404, 'Table not found.', 'NOT_FOUND');
    }

    const stored = await savePrivateFile('table-images', req.file);
    try {
      const image = await withTransaction(req.user!.userId, async (client) => {
        const result = await client.query(
          `INSERT INTO table_images (table_id, storage_key, caption, display_order)
           VALUES ($1, $2, $3, $4)
           RETURNING table_image_id, table_id, caption, display_order, created_at`,
          [tableId, stored.storageKey, body.caption ?? null, body.display_order]
        );
        return result.rows[0];
      });

      res.status(201).json({
        image: {
          ...image,
          url: `/api/v1/restaurants/${restaurantId}/tables/${tableId}/images/${image.table_image_id}/file`,
        },
      });
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  })
);

router.delete(
  '/:tableId/images/:imageId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    const storageKey = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query<{ storage_key: string }>(
        `DELETE FROM table_images ti
         USING restaurant_tables rt
         WHERE ti.table_id = rt.table_id
           AND ti.table_image_id = $1
           AND ti.table_id = $2
           AND rt.restaurant_id = $3
         RETURNING ti.storage_key`,
        [imageId, tableId, restaurantId]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'Table image not found.', 'NOT_FOUND');
      }
      return result.rows[0].storage_key;
    });

    await deletePrivateFileQuietly(storageKey);
    res.status(204).send();
  })
);

router.get(
  '/:tableId/images/:imageId/file',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    await assertRestaurantReadable(restaurantId, req.user);

    const result = await query<{ storage_key: string }>(
      `SELECT ti.storage_key
       FROM table_images ti
       JOIN restaurant_tables rt ON rt.table_id = ti.table_id
       WHERE ti.table_image_id = $1 AND ti.table_id = $2 AND rt.restaurant_id = $3`,
      [imageId, tableId, restaurantId]
    );
    const img = result.rows[0];
    if (!img) {
      throw new AppError(404, 'Table image not found.', 'NOT_FOUND');
    }

    const filePath = await resolvePrivateFilePath(img.storage_key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  })
);

export default router;
