import { query, withTransaction } from '../db/pool';
import {
  CreateCategoryInput,
  CreateItemInput,
  ListItemsQuery,
  UpdateCategoryInput,
  UpdateItemInput,
} from '../validators/menu.validator';

export const MenuModel = {
  async listCategories(restaurantId: string, includeInactive: boolean) {
    const result = await query(
      `SELECT category_id, restaurant_id, category_name, description, display_order, is_active, created_at
       FROM menu_categories
       WHERE restaurant_id = $1 ${includeInactive ? '' : 'AND is_active = true'}
       ORDER BY display_order ASC, category_name ASC`,
      [restaurantId]
    );
    return result.rows;
  },

  async createCategory(actorId: string, restaurantId: string, input: CreateCategoryInput) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query(
        `INSERT INTO menu_categories (restaurant_id, category_name, description, display_order)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [restaurantId, input.category_name, input.description ?? null, input.display_order]
      );
      return result.rows[0];
    });
  },

  async updateCategory(
    actorId: string,
    restaurantId: string,
    categoryId: string,
    input: UpdateCategoryInput
  ) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query(
        `UPDATE menu_categories
         SET category_name = COALESCE($1, category_name),
             description = COALESCE($2, description),
             display_order = COALESCE($3, display_order),
             is_active = COALESCE($4, is_active)
         WHERE category_id = $5 AND restaurant_id = $6
         RETURNING *`,
        [
          input.category_name ?? null,
          input.description ?? null,
          input.display_order ?? null,
          input.is_active ?? null,
          categoryId,
          restaurantId,
        ]
      );
      return result.rows[0] ?? null;
    });
  },

  async deactivateCategory(
    actorId: string,
    restaurantId: string,
    categoryId: string
  ): Promise<boolean> {
    return withTransaction(actorId, async (client) => {
      const result = await client.query(
        `UPDATE menu_categories SET is_active = false
         WHERE category_id = $1 AND restaurant_id = $2`,
        [categoryId, restaurantId]
      );
      return (result.rowCount ?? 0) > 0;
    });
  },

  async listItems(
    restaurantId: string,
    q: ListItemsQuery,
    options: { usePublicView: boolean }
  ) {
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
      conditions.push(
        `(item_name ILIKE $${params.length} OR description ILIKE $${params.length})`
      );
    }

    type MenuItemRow = {
      menu_item_id: string;
      price: string;
      average_rating: string;
      review_count: string;
    } & Record<string, unknown>;

    if (options.usePublicView) {
      const itemsRes = await query<MenuItemRow>(
        `SELECT menu_item_id, restaurant_id, category_id, item_name, description, ingredients,
                price, is_available, average_rating, review_count
         FROM vw_public_menu_items
         WHERE ${conditions.join(' AND ')}
         ORDER BY item_name ASC`,
        params
      );
      return itemsRes.rows;
    }

    if (!q.include_inactive) {
      conditions.push('is_active = true');
    }
    conditions.push('deleted_at IS NULL');
    const itemsRes = await query<MenuItemRow>(
      `SELECT mi.menu_item_id, mi.restaurant_id, mi.category_id, mi.item_name, mi.description,
              mi.ingredients, mi.price, mi.is_available, mi.is_active,
              fn_food_average_rating(mi.menu_item_id) AS average_rating,
              (SELECT COUNT(*) FROM food_reviews fr WHERE fr.menu_item_id = mi.menu_item_id AND fr.status = 'VISIBLE') AS review_count
       FROM menu_items mi
       WHERE ${conditions.join(' AND ')}
       ORDER BY mi.item_name ASC`,
      params
    );
    return itemsRes.rows;
  },

  async findImagesByItemIds(itemIds: string[]) {
    if (itemIds.length === 0) return [];
    const imgRes = await query<
      { menu_item_image_id: string; menu_item_id: string } & Record<string, unknown>
    >(
      `SELECT menu_item_image_id, menu_item_id, caption, display_order, created_at
       FROM menu_item_images
       WHERE menu_item_id = ANY($1::uuid[])
       ORDER BY display_order ASC, created_at ASC`,
      [itemIds]
    );
    return imgRes.rows;
  },

  async findItemById(restaurantId: string, menuItemId: string, includeInactive: boolean) {
    const itemRes = await query<
      {
        price: string;
        average_rating: string;
        review_count: string;
      } & Record<string, unknown>
    >(
      `SELECT mi.menu_item_id, mi.restaurant_id, mi.category_id, mi.item_name, mi.description,
              mi.ingredients, mi.price, mi.is_available, mi.is_active, mi.created_at, mi.updated_at,
              fn_food_average_rating(mi.menu_item_id) AS average_rating,
              (SELECT COUNT(*) FROM food_reviews fr WHERE fr.menu_item_id = mi.menu_item_id AND fr.status = 'VISIBLE') AS review_count
       FROM menu_items mi
       WHERE mi.menu_item_id = $1 AND mi.restaurant_id = $2 AND mi.deleted_at IS NULL
         ${includeInactive ? '' : 'AND mi.is_active = true'}`,
      [menuItemId, restaurantId]
    );
    return itemRes.rows[0] ?? null;
  },

  async findImagesByItemId(menuItemId: string) {
    const imgRes = await query<{ menu_item_image_id: string } & Record<string, unknown>>(
      `SELECT menu_item_image_id, caption, display_order, created_at
       FROM menu_item_images
       WHERE menu_item_id = $1
       ORDER BY display_order ASC, created_at ASC`,
      [menuItemId]
    );
    return imgRes.rows;
  },

  async createItem(actorId: string, restaurantId: string, input: CreateItemInput) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query<{ price: string } & Record<string, unknown>>(
        `INSERT INTO menu_items
           (restaurant_id, category_id, item_name, description, ingredients, price, is_available)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          restaurantId,
          input.category_id ?? null,
          input.item_name,
          input.description ?? null,
          input.ingredients ?? null,
          input.price,
          input.is_available,
        ]
      );
      return result.rows[0];
    });
  },

  async updateItem(
    actorId: string,
    restaurantId: string,
    menuItemId: string,
    input: UpdateItemInput
  ) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query<{ price: string } & Record<string, unknown>>(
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
          input.category_id !== undefined,
          input.category_id ?? null,
          input.item_name ?? null,
          input.description ?? null,
          input.ingredients ?? null,
          input.price ?? null,
          input.is_available ?? null,
          input.is_active ?? null,
          menuItemId,
          restaurantId,
        ]
      );
      return result.rows[0] ?? null;
    });
  },

  async softDeleteItem(
    actorId: string,
    restaurantId: string,
    menuItemId: string
  ): Promise<boolean> {
    return withTransaction(actorId, async (client) => {
      const result = await client.query(
        `UPDATE menu_items SET is_active = false, is_available = false, deleted_at = now(), updated_at = now()
         WHERE menu_item_id = $1 AND restaurant_id = $2 AND deleted_at IS NULL`,
        [menuItemId, restaurantId]
      );
      return (result.rowCount ?? 0) > 0;
    });
  },

  async itemExistsInRestaurant(menuItemId: string, restaurantId: string): Promise<boolean> {
    const check = await query(
      `SELECT 1 FROM menu_items WHERE menu_item_id = $1 AND restaurant_id = $2 AND deleted_at IS NULL`,
      [menuItemId, restaurantId]
    );
    return Boolean(check.rowCount && check.rowCount > 0);
  },

  async addItemImage(
    actorId: string,
    menuItemId: string,
    input: { storageKey: string; caption: string | null; displayOrder: number }
  ) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query<{ menu_item_image_id: string } & Record<string, unknown>>(
        `INSERT INTO menu_item_images (menu_item_id, storage_key, caption, display_order)
         VALUES ($1, $2, $3, $4)
         RETURNING menu_item_image_id, menu_item_id, caption, display_order, created_at`,
        [menuItemId, input.storageKey, input.caption, input.displayOrder]
      );
      return result.rows[0];
    });
  },

  async deleteItemImage(
    actorId: string,
    restaurantId: string,
    menuItemId: string,
    imageId: string
  ): Promise<string | null> {
    return withTransaction(actorId, async (client) => {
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
      return result.rows[0]?.storage_key ?? null;
    });
  },

  async findItemImageStorageKey(
    restaurantId: string,
    menuItemId: string,
    imageId: string
  ): Promise<string | null> {
    const result = await query<{ storage_key: string }>(
      `SELECT mii.storage_key
       FROM menu_item_images mii
       JOIN menu_items mi ON mi.menu_item_id = mii.menu_item_id
       WHERE mii.menu_item_image_id = $1 AND mii.menu_item_id = $2 AND mi.restaurant_id = $3`,
      [imageId, menuItemId, restaurantId]
    );
    return result.rows[0]?.storage_key ?? null;
  },
};
