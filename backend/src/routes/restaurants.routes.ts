import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import {
  authenticate,
  findActiveRestaurantMembership,
  optionalAuth,
  requireRestaurantMember,
  requireRole,
} from '../middleware/auth.middleware';
import { uploadDocument, uploadImage } from '../middleware/upload.middleware';
import { hashPassword } from '../services/auth.service';
import {
  deletePrivateFileQuietly,
  resolvePrivateFilePath,
  savePrivateFile,
} from '../services/storage.service';
import { RestaurantMemberRole } from '../types/domain';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { paginationSchema, parseBody, parseQuery, parseUuidParam } from '../utils/validation';

const router = Router();

const listPublicRestaurantsQuery = paginationSchema.extend({
  q: z.string().trim().max(120).optional(),
  barangay: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
});

const createRestaurantSchema = z.object({
  restaurant_name: z.string().trim().min(2).max(180),
  description: z.string().trim().max(2000).optional().nullable(),
  contact_number: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().max(255).optional().nullable(),
  address_line: z.string().trim().min(3).max(500),
  barangay: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().min(1).max(120).default('Dapitan City'),
  province: z.string().trim().min(1).max(120).default('Zamboanga del Norte'),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
});

const updateRestaurantSchema = createRestaurantSchema.partial();

const imageUploadBodySchema = z.object({
  image_type: z.enum(['COVER', 'GALLERY']).default('GALLERY'),
  caption: z.string().trim().max(255).optional().nullable(),
  display_order: z.coerce.number().int().min(0).default(0),
});

const businessDocBodySchema = z.object({
  document_type: z.string().trim().min(2).max(120),
});

const operatingHourItemSchema = z
  .object({
    day_of_week: z.number().int().min(0).max(6),
    opens_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'opens_at must be HH:MM or HH:MM:SS'),
    closes_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'closes_at must be HH:MM or HH:MM:SS'),
    is_closed: z.boolean().default(false),
  })
  .refine((item) => item.is_closed || item.opens_at !== item.closes_at, {
    message: 'opens_at and closes_at must differ unless is_closed is true.',
  });

const replaceOperatingHoursSchema = z.object({
  hours: z.array(operatingHourItemSchema).max(28),
});

const createClosureSchema = z
  .object({
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    reason: z.string().trim().max(500).optional().nullable(),
  })
  .refine((data) => new Date(data.ends_at).getTime() > new Date(data.starts_at).getTime(), {
    message: 'ends_at must be later than starts_at.',
  });

const addStaffSchema = z
  .object({
    member_role: z.enum(['RESTAURANT_MANAGER', 'RESTAURANT_STAFF']),
    user_id: z.string().uuid().optional(),
    email: z.string().trim().email().max(255).optional().nullable(),
    mobile_number: z.string().trim().min(7).max(30).optional().nullable(),
    password: z.string().min(8).max(128).optional(),
    first_name: z.string().trim().min(1).max(100).optional(),
    last_name: z.string().trim().min(1).max(100).optional(),
  })
  .refine(
    (data) =>
      Boolean(data.user_id) ||
      Boolean((data.email || data.mobile_number) && data.password && data.first_name && data.last_name),
    {
      message:
        'Either provide an existing user_id, or provide (email or mobile_number), password, first_name, and last_name to create a staff account.',
    }
  );

const updateStaffSchema = z.object({
  is_active: z.boolean().optional(),
  member_role: z.enum(['RESTAURANT_MANAGER', 'RESTAURANT_STAFF']).optional(),
});

async function assertCanViewRestaurant(
  restaurantId: string,
  user?: Express.Request['user']
): Promise<{ restaurant_id: string; status: string }> {
  const restRes = await query<{ restaurant_id: string; status: string }>(
    `SELECT restaurant_id, status FROM restaurants WHERE restaurant_id = $1 AND deleted_at IS NULL`,
    [restaurantId]
  );
  const rest = restRes.rows[0];
  if (!rest) {
    throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
  }
  if (rest.status === 'APPROVED') {
    return rest;
  }
  if (!user) {
    throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
  }
  if (user.role === 'SYSTEM_ADMIN') {
    return rest;
  }
  const membership = await findActiveRestaurantMembership(restaurantId, user.userId);
  if (!membership) {
    throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
  }
  return rest;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = parseQuery(listPublicRestaurantsQuery, req.query);
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (q.q) {
      params.push(`%${q.q}%`);
      conditions.push(`(v.restaurant_name ILIKE $${params.length} OR v.description ILIKE $${params.length})`);
    }
    if (q.barangay) {
      params.push(q.barangay);
      conditions.push(`lower(v.barangay) = lower($${params.length})`);
    }
    if (q.city) {
      params.push(q.city);
      conditions.push(`lower(v.city) = lower($${params.length})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (q.page - 1) * q.limit;

    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_public_restaurants v ${whereClause}`,
      params
    );

    const dataParams = [...params, q.limit, offset];
    const listRes = await query(
      `SELECT v.*,
              (SELECT ri.restaurant_image_id
               FROM restaurant_images ri
               WHERE ri.restaurant_id = v.restaurant_id AND ri.is_active = true AND ri.image_type = 'COVER'
               ORDER BY ri.display_order ASC, ri.created_at DESC
               LIMIT 1) AS cover_image_id
       FROM vw_public_restaurants v
       ${whereClause}
       ORDER BY v.average_rating DESC, v.restaurant_name ASC
       LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
      dataParams
    );

    res.json({
      restaurants: listRes.rows.map((row) => ({
        ...row,
        average_rating: Number(row.average_rating),
        review_count: Number(row.review_count),
        cover_image_url: row.cover_image_id
          ? `/api/v1/restaurants/${row.restaurant_id}/images/${row.cover_image_id}/file`
          : null,
      })),
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

router.get(
  '/mine',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT r.*, rm.membership_id, rm.member_role
       FROM restaurants r
       JOIN restaurant_memberships rm ON rm.restaurant_id = r.restaurant_id
       WHERE rm.user_id = $1 AND rm.is_active = true AND r.deleted_at IS NULL
       ORDER BY r.created_at DESC`,
      [req.user!.userId]
    );
    res.json({ restaurants: result.rows });
  })
);

router.post(
  '/',
  authenticate,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(async (req, res) => {
    const body = parseBody(createRestaurantSchema, req.body);
    const ownerId = req.user!.userId;

    const created = await withTransaction(ownerId, async (client) => {
      const restRes = await client.query(
        `INSERT INTO restaurants
           (owner_user_id, restaurant_name, description, contact_number, email,
            address_line, barangay, city, province, latitude, longitude, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING')
         RETURNING *`,
        [
          ownerId,
          body.restaurant_name,
          body.description ?? null,
          body.contact_number ?? null,
          body.email ?? null,
          body.address_line,
          body.barangay ?? null,
          body.city,
          body.province,
          body.latitude ?? null,
          body.longitude ?? null,
        ]
      );
      const restaurant = restRes.rows[0];

      await client.query(
        `INSERT INTO restaurant_memberships (restaurant_id, user_id, member_role, is_active, invited_by)
         VALUES ($1, $2, 'RESTAURANT_OWNER', true, $2)`,
        [restaurant.restaurant_id, ownerId]
      );

      return restaurant;
    });

    res.status(201).json({ restaurant: created });
  })
);

router.get(
  '/:restaurantId',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    await assertCanViewRestaurant(restaurantId, req.user);

    const [restRes, imagesRes, hoursRes, closuresRes, paymentMethodsRes, ratingRes] =
      await Promise.all([
        query(
          `SELECT restaurant_id, owner_user_id, restaurant_name, description, contact_number, email,
                  address_line, barangay, city, province, latitude, longitude, status,
                  approved_at, rejection_reason, created_at, updated_at
           FROM restaurants
           WHERE restaurant_id = $1 AND deleted_at IS NULL`,
          [restaurantId]
        ),
        query(
          `SELECT restaurant_image_id, image_type, caption, display_order, created_at
           FROM restaurant_images
           WHERE restaurant_id = $1 AND is_active = true
           ORDER BY image_type ASC, display_order ASC, created_at ASC`,
          [restaurantId]
        ),
        query(
          `SELECT operating_hour_id, day_of_week, opens_at, closes_at, is_closed
           FROM restaurant_operating_hours
           WHERE restaurant_id = $1
           ORDER BY day_of_week ASC, opens_at ASC`,
          [restaurantId]
        ),
        query(
          `SELECT closure_id, starts_at, ends_at, reason
           FROM restaurant_closures
           WHERE restaurant_id = $1 AND ends_at >= now()
           ORDER BY starts_at ASC`,
          [restaurantId]
        ),
        query(
          `SELECT restaurant_payment_method_id, provider_name, account_name, account_number_masked,
                  payment_instructions, (qr_storage_key IS NOT NULL) AS has_qr, is_active
           FROM restaurant_payment_methods
           WHERE restaurant_id = $1 AND is_active = true
           ORDER BY created_at ASC`,
          [restaurantId]
        ),
        query<{ average_rating: string; review_count: string }>(
          `SELECT fn_restaurant_average_rating($1)::text AS average_rating,
                  (SELECT COUNT(*)::text FROM restaurant_reviews WHERE restaurant_id = $1 AND status = 'VISIBLE') AS review_count`,
          [restaurantId]
        ),
      ]);

    res.json({
      restaurant: {
        ...restRes.rows[0],
        average_rating: Number(ratingRes.rows[0]?.average_rating ?? 0),
        review_count: Number(ratingRes.rows[0]?.review_count ?? 0),
      },
      images: imagesRes.rows.map((img) => ({
        ...img,
        url: `/api/v1/restaurants/${restaurantId}/images/${img.restaurant_image_id}/file`,
      })),
      operating_hours: hoursRes.rows,
      upcoming_closures: closuresRes.rows,
      payment_methods: paymentMethodsRes.rows.map((pm) => ({
        ...pm,
        qr_url: pm.has_qr
          ? `/api/v1/restaurants/${restaurantId}/payment-methods/${pm.restaurant_payment_method_id}/qr`
          : null,
      })),
    });
  })
);

router.patch(
  '/:restaurantId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(updateRestaurantSchema, req.body);

    const updated = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE restaurants
         SET restaurant_name = COALESCE($1, restaurant_name),
             description = COALESCE($2, description),
             contact_number = COALESCE($3, contact_number),
             email = COALESCE($4, email),
             address_line = COALESCE($5, address_line),
             barangay = COALESCE($6, barangay),
             city = COALESCE($7, city),
             province = COALESCE($8, province),
             latitude = COALESCE($9, latitude),
             longitude = COALESCE($10, longitude),
             updated_at = now()
         WHERE restaurant_id = $11 AND deleted_at IS NULL
         RETURNING *`,
        [
          body.restaurant_name ?? null,
          body.description ?? null,
          body.contact_number ?? null,
          body.email ?? null,
          body.address_line ?? null,
          body.barangay ?? null,
          body.city ?? null,
          body.province ?? null,
          body.latitude ?? null,
          body.longitude ?? null,
          restaurantId,
        ]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
      }
      return result.rows[0];
    });

    res.json({ restaurant: updated });
  })
);

router.post(
  '/:restaurantId/images',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('image'),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    if (!req.file) {
      throw new AppError(400, 'Image file (field "image") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(imageUploadBodySchema, req.body);
    const stored = await savePrivateFile('restaurant-images', req.file);

    try {
      const image = await withTransaction(req.user!.userId, async (client) => {
        const result = await client.query(
          `INSERT INTO restaurant_images (restaurant_id, storage_key, image_type, caption, display_order)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING restaurant_image_id, restaurant_id, image_type, caption, display_order, is_active, created_at`,
          [restaurantId, stored.storageKey, body.image_type, body.caption ?? null, body.display_order]
        );
        return result.rows[0];
      });

      res.status(201).json({
        image: {
          ...image,
          url: `/api/v1/restaurants/${restaurantId}/images/${image.restaurant_image_id}/file`,
        },
      });
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  })
);

router.delete(
  '/:restaurantId/images/:imageId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE restaurant_images SET is_active = false
         WHERE restaurant_image_id = $1 AND restaurant_id = $2`,
        [imageId, restaurantId]
      );
      if (result.rowCount === 0) {
        throw new AppError(404, 'Restaurant image not found.', 'NOT_FOUND');
      }
    });

    res.status(204).send();
  })
);

router.get(
  '/:restaurantId/images/:imageId/file',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');
    await assertCanViewRestaurant(restaurantId, req.user);

    const result = await query<{ storage_key: string }>(
      `SELECT storage_key FROM restaurant_images
       WHERE restaurant_image_id = $1 AND restaurant_id = $2 AND is_active = true`,
      [imageId, restaurantId]
    );
    const img = result.rows[0];
    if (!img) {
      throw new AppError(404, 'Restaurant image not found.', 'NOT_FOUND');
    }

    const filePath = await resolvePrivateFilePath(img.storage_key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  })
);

router.post(
  '/:restaurantId/business-documents',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadDocument.single('document'),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    if (!req.file) {
      throw new AppError(400, 'Business document file (field "document") is required.', 'FILE_REQUIRED');
    }
    const body = parseBody(businessDocBodySchema, req.body);
    const stored = await savePrivateFile('business-documents', req.file);

    try {
      const doc = await withTransaction(req.user!.userId, async (client) => {
        await client.query(
          `UPDATE restaurant_business_documents
           SET is_current = false
           WHERE restaurant_id = $1 AND lower(document_type) = lower($2) AND is_current = true`,
          [restaurantId, body.document_type]
        );

        const inserted = await client.query(
          `INSERT INTO restaurant_business_documents
             (restaurant_id, document_type, storage_key, original_filename, mime_type, is_current)
           VALUES ($1, $2, $3, $4, $5, true)
           RETURNING business_document_id, restaurant_id, document_type, original_filename, mime_type, uploaded_at, is_current`,
          [restaurantId, body.document_type, stored.storageKey, stored.originalFilename, stored.mimeType]
        );
        return inserted.rows[0];
      });

      res.status(201).json({
        business_document: {
          ...doc,
          download_url: `/api/v1/restaurants/${restaurantId}/business-documents/${doc.business_document_id}/file`,
        },
      });
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  })
);

router.get(
  '/:restaurantId/business-documents',
  authenticate,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    if (req.user!.role !== 'SYSTEM_ADMIN') {
      const member = await findActiveRestaurantMembership(restaurantId, req.user!.userId);
      if (!member) {
        throw new AppError(403, 'Access denied to restaurant business documents.', 'FORBIDDEN');
      }
    }

    const result = await query(
      `SELECT business_document_id, restaurant_id, document_type, original_filename, mime_type, uploaded_at, is_current
       FROM restaurant_business_documents
       WHERE restaurant_id = $1
       ORDER BY uploaded_at DESC`,
      [restaurantId]
    );

    res.json({
      business_documents: result.rows.map((doc) => ({
        ...doc,
        download_url: `/api/v1/restaurants/${restaurantId}/business-documents/${doc.business_document_id}/file`,
      })),
    });
  })
);

router.get(
  '/:restaurantId/business-documents/:documentId/file',
  authenticate,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const documentId = parseUuidParam(req.params.documentId, 'documentId');

    if (req.user!.role !== 'SYSTEM_ADMIN') {
      const member = await findActiveRestaurantMembership(restaurantId, req.user!.userId);
      if (!member) {
        throw new AppError(403, 'Access denied to restaurant business documents.', 'FORBIDDEN');
      }
    }

    const result = await query<{ storage_key: string; mime_type: string | null }>(
      `SELECT storage_key, mime_type FROM restaurant_business_documents
       WHERE business_document_id = $1 AND restaurant_id = $2`,
      [documentId, restaurantId]
    );
    const doc = result.rows[0];
    if (!doc) {
      throw new AppError(404, 'Business document not found.', 'NOT_FOUND');
    }

    const filePath = await resolvePrivateFilePath(doc.storage_key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (doc.mime_type) {
      res.setHeader('Content-Type', doc.mime_type);
    }
    res.sendFile(filePath);
  })
);

router.get(
  '/:restaurantId/operating-hours',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    await assertCanViewRestaurant(restaurantId, req.user);

    const result = await query(
      `SELECT operating_hour_id, day_of_week, opens_at, closes_at, is_closed
       FROM restaurant_operating_hours
       WHERE restaurant_id = $1
       ORDER BY day_of_week ASC, opens_at ASC`,
      [restaurantId]
    );
    res.json({ operating_hours: result.rows });
  })
);

router.put(
  '/:restaurantId/operating-hours',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(replaceOperatingHoursSchema, req.body);

    const updated = await withTransaction(req.user!.userId, async (client) => {
      await client.query(`DELETE FROM restaurant_operating_hours WHERE restaurant_id = $1`, [
        restaurantId,
      ]);

      const insertedRows = [];
      for (const item of body.hours) {
        const resRow = await client.query(
          `INSERT INTO restaurant_operating_hours (restaurant_id, day_of_week, opens_at, closes_at, is_closed)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING operating_hour_id, day_of_week, opens_at, closes_at, is_closed`,
          [restaurantId, item.day_of_week, item.opens_at, item.closes_at, item.is_closed]
        );
        insertedRows.push(resRow.rows[0]);
      }
      return insertedRows;
    });

    res.json({ operating_hours: updated });
  })
);

router.get(
  '/:restaurantId/closures',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    await assertCanViewRestaurant(restaurantId, req.user);

    const result = await query(
      `SELECT closure_id, restaurant_id, starts_at, ends_at, reason, created_at
       FROM restaurant_closures
       WHERE restaurant_id = $1
       ORDER BY starts_at DESC`,
      [restaurantId]
    );
    res.json({ closures: result.rows });
  })
);

router.post(
  '/:restaurantId/closures',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createClosureSchema, req.body);

    const closure = await withTransaction(req.user!.userId, async (client) => {
      const inserted = await client.query(
        `INSERT INTO restaurant_closures (restaurant_id, starts_at, ends_at, reason, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING closure_id, restaurant_id, starts_at, ends_at, reason, created_by, created_at`,
        [restaurantId, body.starts_at, body.ends_at, body.reason ?? null, req.user!.userId]
      );
      return inserted.rows[0];
    });

    res.status(201).json({ closure });
  })
);

router.delete(
  '/:restaurantId/closures/:closureId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const closureId = parseUuidParam(req.params.closureId, 'closureId');

    await withTransaction(req.user!.userId, async (client) => {
      const del = await client.query(
        `DELETE FROM restaurant_closures WHERE closure_id = $1 AND restaurant_id = $2`,
        [closureId, restaurantId]
      );
      if (del.rowCount === 0) {
        throw new AppError(404, 'Closure not found.', 'NOT_FOUND');
      }
    });

    res.status(204).send();
  })
);

router.get(
  '/:restaurantId/staff',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const result = await query(
      `SELECT rm.membership_id, rm.restaurant_id, rm.user_id, rm.member_role, rm.is_active, rm.created_at,
              u.email, u.mobile_number, u.first_name, u.last_name, u.role AS account_role, u.is_active AS user_is_active
       FROM restaurant_memberships rm
       JOIN users u ON u.user_id = rm.user_id
       WHERE rm.restaurant_id = $1 AND u.deleted_at IS NULL
       ORDER BY rm.created_at ASC`,
      [restaurantId]
    );
    res.json({ staff: result.rows });
  })
);

router.post(
  '/:restaurantId/staff',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(addStaffSchema, req.body);

    if (
      req.restaurantMembership!.memberRole === 'RESTAURANT_MANAGER' &&
      body.member_role !== 'RESTAURANT_STAFF'
    ) {
      throw new AppError(403, 'Only restaurant owners may add restaurant managers.', 'FORBIDDEN');
    }

    const created = await withTransaction(req.user!.userId, async (client) => {
      let targetUserId = body.user_id;

      if (targetUserId) {
        const userRes = await client.query<{
          user_id: string;
          role: string;
          is_active: boolean;
        }>(
          `SELECT user_id, role, is_active FROM users WHERE user_id = $1 AND deleted_at IS NULL`,
          [targetUserId]
        );
        const existingUser = userRes.rows[0];
        if (!existingUser || !existingUser.is_active) {
          throw new AppError(404, 'Target user account not found or inactive.', 'NOT_FOUND');
        }
        if (existingUser.role !== body.member_role) {
          throw new AppError(
            400,
            `Target user account role (${existingUser.role}) must match membership role (${body.member_role}).`,
            'ROLE_MISMATCH'
          );
        }
      } else {
        const passwordHash = await hashPassword(body.password!);
        const newUserRes = await client.query<{ user_id: string }>(
          `INSERT INTO users (role, email, mobile_number, password_hash, first_name, last_name)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING user_id`,
          [
            body.member_role,
            body.email ? body.email.toLowerCase() : null,
            body.mobile_number ?? null,
            passwordHash,
            body.first_name!,
            body.last_name!,
          ]
        );
        targetUserId = newUserRes.rows[0].user_id;
      }

      const memRes = await client.query(
        `INSERT INTO restaurant_memberships (restaurant_id, user_id, member_role, is_active, invited_by)
         VALUES ($1, $2, $3, true, $4)
         RETURNING membership_id, restaurant_id, user_id, member_role, is_active, created_at`,
        [restaurantId, targetUserId, body.member_role, req.user!.userId]
      );

      return memRes.rows[0];
    });

    res.status(201).json({ membership: created });
  })
);

router.patch(
  '/:restaurantId/staff/:membershipId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const membershipId = parseUuidParam(req.params.membershipId, 'membershipId');
    const body = parseBody(updateStaffSchema, req.body);

    const updated = await withTransaction(req.user!.userId, async (client) => {
      const currentRes = await client.query<{
        membership_id: string;
        user_id: string;
        member_role: RestaurantMemberRole;
        is_active: boolean;
      }>(
        `SELECT membership_id, user_id, member_role, is_active
         FROM restaurant_memberships
         WHERE membership_id = $1 AND restaurant_id = $2
         FOR UPDATE`,
        [membershipId, restaurantId]
      );
      const current = currentRes.rows[0];
      if (!current) {
        throw new AppError(404, 'Staff membership not found.', 'NOT_FOUND');
      }

      if (current.member_role === 'RESTAURANT_OWNER') {
        throw new AppError(403, 'Restaurant owner membership cannot be modified here.', 'FORBIDDEN');
      }

      if (
        req.restaurantMembership!.memberRole === 'RESTAURANT_MANAGER' &&
        (current.member_role !== 'RESTAURANT_STAFF' ||
          (body.member_role && body.member_role !== 'RESTAURANT_STAFF'))
      ) {
        throw new AppError(403, 'Managers may only manage RESTAURANT_STAFF accounts.', 'FORBIDDEN');
      }

      if (body.member_role && body.member_role !== current.member_role) {
        const otherMemberships = await client.query(
          `SELECT 1 FROM restaurant_memberships
           WHERE user_id = $1 AND membership_id <> $2 AND is_active = true AND member_role <> $3
           LIMIT 1`,
          [current.user_id, membershipId, body.member_role]
        );
        if (otherMemberships.rowCount && otherMemberships.rowCount > 0) {
          throw new AppError(
            409,
            'Cannot change member_role because user holds an active membership with a different role at another restaurant.',
            'ROLE_CONFLICT'
          );
        }

        await client.query(`UPDATE users SET role = $1, updated_at = now() WHERE user_id = $2`, [
          body.member_role,
          current.user_id,
        ]);
      }

      const updRes = await client.query(
        `UPDATE restaurant_memberships
         SET is_active = COALESCE($1, is_active),
             member_role = COALESCE($2, member_role)
         WHERE membership_id = $3
         RETURNING membership_id, restaurant_id, user_id, member_role, is_active, created_at`,
        [body.is_active ?? null, body.member_role ?? null, membershipId]
      );
      return updRes.rows[0];
    });

    res.json({ membership: updated });
  })
);

export default router;
