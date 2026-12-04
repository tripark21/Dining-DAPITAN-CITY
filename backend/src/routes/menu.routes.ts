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

const createCategorySchema = z.object({
  category_name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  display_order: z.number().int().min(0).default(0),
});

const updateCategorySchema = createCategorySchema.partial().extend({
  is_active: z.boolean().optional(),
});

const listItemsQuery = z.object({
  category_id: z.string().uuid().optional(),
  available_only: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  include_inactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  q: z.string().trim().max(120).optional(),
});

const createItemSchema = z.object({
  category_id: z.string().uuid().optional().nullable(),
  item_name: z.string().trim().min(1).max(180),
  description: z.string().trim().max(2000).optional().nullable(),
  ingredients: z.string().trim().max(2000).optional().nullable(),
  price: z.number().min(0).multipleOf(0.01),
  is_available: z.boolean().default(true),
});

const updateItemSchema = createItemSchema.partial().extend({
  is_active: z.boolean().optional(),
});

const uploadItemImageSchema = z.object({
  caption: z.string().trim().max(255).optional().nullable(),
  display_order: z.coerce.number().int().min(0).default(0),
});

async function assertRestaurantReadable(
  restaurantId: string,
  user?: Express.Request['user']
): Promise<{ isMemberOrAdmin: boolean; isApproved: boolean }> {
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

  return { isMemberOrAdmin, isApproved: rest.status === 'APPROVED' };
}

// Categories
router.get(
  '/categories',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const { isMemberOrAdmin } = await assertRestaurantReadable(restaurantId, req.user);
    const includeInactive = req.query.include_inactive === 'true' && isMemberOrAdmin;

    const result = await query(
      `SELECT category_id, restaurant_id, category_name, description, display_order, is_active, created_at
       FROM menu_categories
       WHERE restaurant_id = $1 ${includeInactive ? '' : 'AND is_active = true'}
       ORDER BY display_order ASC, category_name ASC`,
      [restaurantId]
    );

    res.json({ categories: result.rows });
  })
);

router.post(
  '/categories',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createCategorySchema, req.body);

    const category = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `INSERT INTO menu_categories (restaurant_id, category_name, description, display_order)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [restaurantId, body.category_name, body.description ?? null, body.display_order]
      );
      return result.rows[0];
    });

    res.status(201).json({ category });
  })
);

router.patch(
  '/categories/:categoryId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const categoryId = parseUuidParam(req.params.categoryId, 'categoryId');
    const body = parseBody(updateCategorySchema, req.body);

    const category = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE menu_categories
         SET category_name = COALESCE($1, category_name),
             description = COALESCE($2, description),
             display_order = COALESCE($3, display_order),
             is_active = COALESCE($4, is_active)
         WHERE category_id = $5 AND restaurant_id = $6
         RETURNING *`,
        [
          body.category_name ?? null,
          body.description ?? null,
          body.display_order ?? null,
          body.is_active ?? null,
          categoryId,
          restaurantId,
        ]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'Menu category not found.', 'NOT_FOUND');
      }
      return result.rows[0];
    });

    res.json({ category });
  })
);

router.delete(
  '/categories/:categoryId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const categoryId = parseUuidParam(req.params.categoryId, 'categoryId');

    await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE menu_categories SET is_active = false
         WHERE category_id = $1 AND restaurant_id = $2`,
        [categoryId, restaurantId]
      );
      if (result.rowCount === 0) {
        throw new AppError(404, 'Menu category not found.', 'NOT_FOUND');
      }
    });

    res.status(204).send();
  })
);

// Menu Items
router.get(
  '/items',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listItemsQuery, req.query);
    const { isMemberOrAdmin, isApproved } = await assertRestaurantReadable(restaurantId, req.user);

    const usePublicView = isApproved && !(q.include_inactive && isMemberOrAdmin);
    const params: unknown[] = [restaurantId];
    const conditions: string[] = ['restaurant_id = $1'];

    if (q.category_id) {
      params.push(q.category_id);
      conditions.push(`category_id = $${params.length}`);
    }
    if (q.available_only) {
      conditions.push('is_available = true');
    }
    if (q.q) {
      params.push(`%${q.q}%`);
      conditions.push(`(item_name ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }

    let itemsRes;
    if (usePublicView) {
      itemsRes = await query(
        `SELECT menu_item_id, restaurant_id, category_id, item_name, description, ingredients,
                price, is_available, average_rating, review_count
         FROM vw_public_menu_items
         WHERE ${conditions.join(' AND ')}
         ORDER BY item_name ASC`,
        params
      );
    } else {
      if (!q.include_inactive) {
        conditions.push('is_active = true');
      }
      conditions.push('deleted_at IS NULL');
      itemsRes = await query(
        `SELECT mi.menu_item_id, mi.restaurant_id, mi.category_id, mi.item_name, mi.description,
                mi.ingredients, mi.price, mi.is_available, mi.is_active,
                fn_food_average_rating(mi.menu_item_id) AS average_rating,
                (SELECT COUNT(*) FROM food_reviews fr WHERE fr.menu_item_id = mi.menu_item_id AND fr.status = 'VISIBLE') AS review_count
         FROM menu_items mi
         WHERE ${conditions.join(' AND ')}
         ORDER BY mi.item_name ASC`,
        params
      );
    }

    const itemIds = itemsRes.rows.map((i) => i.menu_item_id);
    const imagesByItem = new Map<string, Array<Record<string, unknown>>>();

    if (itemIds.length > 0) {
      const imgRes = await query(
        `SELECT menu_item_image_id, menu_item_id, caption, display_order, created_at
         FROM menu_item_images
         WHERE menu_item_id = ANY($1::uuid[])
         ORDER BY display_order ASC, created_at ASC`,
        [itemIds]
      );
      for (const img of imgRes.rows) {
        const list = imagesByItem.get(img.menu_item_id) ?? [];
        list.push({
          ...img,
          url: `/api/v1/restaurants/${restaurantId}/menu/items/${img.menu_item_id}/images/${img.menu_item_image_id}/file`,
        });
        imagesByItem.set(img.menu_item_id, list);
      }
    }

    res.json({
      items: itemsRes.rows.map((item) => ({
        ...item,
        price: Number(item.price),
        average_rating: Number(item.average_rating),
        review_count: Number(item.review_count),
        images: imagesByItem.get(item.menu_item_id) ?? [],
      })),
    });
  })
);

router.get(
  '/items/:menuItemId',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const { isMemberOrAdmin } = await assertRestaurantReadable(restaurantId, req.user);

    const itemRes = await query(
      `SELECT mi.menu_item_id, mi.restaurant_id, mi.category_id, mi.item_name, mi.description,
              mi.ingredients, mi.price, mi.is_available, mi.is_active, mi.created_at, mi.updated_at,
              fn_food_average_rating(mi.menu_item_id) AS average_rating,
              (SELECT COUNT(*) FROM food_reviews fr WHERE fr.menu_item_id = mi.menu_item_id AND fr.status = 'VISIBLE') AS review_count
       FROM menu_items mi
       WHERE mi.menu_item_id = $1 AND mi.restaurant_id = $2 AND mi.deleted_at IS NULL
         ${isMemberOrAdmin ? '' : 'AND mi.is_active = true'}`,
      [menuItemId, restaurantId]
    );

    const item = itemRes.rows[0];
    if (!item) {
      throw new AppError(404, 'Menu item not found.', 'NOT_FOUND');
    }

    const imgRes = await query(
      `SELECT menu_item_image_id, caption, display_order, created_at
       FROM menu_item_images
       WHERE menu_item_id = $1
       ORDER BY display_order ASC, created_at ASC`,
      [menuItemId]
    );

    res.json({
      item: {
        ...item,
        price: Number(item.price),
        average_rating: Number(item.average_rating),
        review_count: Number(item.review_count),
        images: imgRes.rows.map((img) => ({
          ...img,
          url: `/api/v1/restaurants/${restaurantId}/menu/items/${menuItemId}/images/${img.menu_item_image_id}/file`,
        })),
      },
    });
  })
);

router.post(
  '/items',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createItemSchema, req.body);

    const item = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `INSERT INTO menu_items
           (restaurant_id, category_id, item_name, description, ingredients, price, is_available)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          restaurantId,
          body.category_id ?? null,
          body.item_name,
          body.description ?? null,
          body.ingredients ?? null,
          body.price,
          body.is_available,
        ]
      );
      return result.rows[0];
    });

    res.status(201).json({ item: { ...item, price: Number(item.price) } });
  })
);

router.patch(
  '/items/:menuItemId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const body = parseBody(updateItemSchema, req.body);

    if (req.restaurantMembership!.memberRole === 'RESTAURANT_STAFF') {
      const allowedKeys = Object.keys(body).every((k) => k === 'is_available');
      if (!allowedKeys || body.is_available === undefined) {
        throw new AppError(
          403,
          'Restaurant staff may only toggle menu item availability (is_available).',
          'FORBIDDEN'
        );
      }
    }

    const item = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE menu_items
         SET category_id = CASE WHEN $1::boolean THEN $2 ELSE category_id END,
             item_name = COALESCE($3, item_name),
             description = COALESCE($4, description),
             ingredients = COALESCE($5, ingredients),
             price = COALESCE($6, price),
             is_available = COALESCE($7, is_available),
             is_active = COALESCE($8, is_active),
             updated_at = now()
         WHERE menu_item_id = $9 AND restaurant_id = $10 AND deleted_at IS NULL
         RETURNING *`,
        [
          body.category_id !== undefined,
          body.category_id ?? null,
          body.item_name ?? null,
          body.description ?? null,
          body.ingredients ?? null,
          body.price ?? null,
          body.is_available ?? null,
          body.is_active ?? null,
          menuItemId,
          restaurantId,
        ]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'Menu item not found.', 'NOT_FOUND');
      }
      return result.rows[0];
    });

    res.json({ item: { ...item, price: Number(item.price) } });
  })
);

router.delete(
  '/items/:menuItemId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');

    await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE menu_items SET is_active = false, is_available = false, deleted_at = now(), updated_at = now()
         WHERE menu_item_id = $1 AND restaurant_id = $2 AND deleted_at IS NULL`,
        [menuItemId, restaurantId]
      );
      if (result.rowCount === 0) {
        throw new AppError(404, 'Menu item not found.', 'NOT_FOUND');
      }
    });

    res.status(204).send();
  })
);

router.post(
  '/items/:menuItemId/images',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('image'),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');

    if (!req.file) {
      throw new AppError(400, 'Image file (field "image") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(uploadItemImageSchema, req.body);

    const check = await query(
      `SELECT 1 FROM menu_items WHERE menu_item_id = $1 AND restaurant_id = $2 AND deleted_at IS NULL`,
      [menuItemId, restaurantId]
    );
    if (!check.rowCount) {
      throw new AppError(404, 'Menu item not found.', 'NOT_FOUND');
    }

    const stored = await savePrivateFile('menu-item-images', req.file);
    try {
      const image = await withTransaction(req.user!.userId, async (client) => {
        const result = await client.query(
          `INSERT INTO menu_item_images (menu_item_id, storage_key, caption, display_order)
           VALUES ($1, $2, $3, $4)
           RETURNING menu_item_image_id, menu_item_id, caption, display_order, created_at`,
          [menuItemId, stored.storageKey, body.caption ?? null, body.display_order]
        );
        return result.rows[0];
      });

      res.status(201).json({
        image: {
          ...image,
          url: `/api/v1/restaurants/${restaurantId}/menu/items/${menuItemId}/images/${image.menu_item_image_id}/file`,
        },
      });
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  })
);

router.delete(
  '/items/:menuItemId/images/:imageId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    const storageKey = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query<{ storage_key: string }>(
        `DELETE FROM menu_item_images mii
         USING menu_items mi
         WHERE mii.menu_item_id = mi.menu_item_id
           AND mii.menu_item_image_id = $1
           AND mii.menu_item_id = $2
           AND mi.restaurant_id = $3
         RETURNING mii.storage_key`,
        [imageId, menuItemId, restaurantId]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'Menu item image not found.', 'NOT_FOUND');
      }
      return result.rows[0].storage_key;
    });

    await deletePrivateFileQuietly(storageKey);
    res.status(204).send();
  })
);

router.get(
  '/items/:menuItemId/images/:imageId/file',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    await assertRestaurantReadable(restaurantId, req.user);

    const result = await query<{ storage_key: string }>(
      `SELECT mii.storage_key
       FROM menu_item_images mii
       JOIN menu_items mi ON mi.menu_item_id = mii.menu_item_id
       WHERE mii.menu_item_image_id = $1 AND mii.menu_item_id = $2 AND mi.restaurant_id = $3`,
      [imageId, menuItemId, restaurantId]
    );
    const img = result.rows[0];
    if (!img) {
      throw new AppError(404, 'Menu item image not found.', 'NOT_FOUND');
    }

    const filePath = await resolvePrivateFilePath(img.storage_key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  })
);

export default router;
