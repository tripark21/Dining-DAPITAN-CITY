import { query, withTransaction } from '../db/pool';
import { CreateTableInput, UpdateTableInput } from '../validators/table.validator';

export const TableModel = {
  async listByRestaurant(
    restaurantId: string,
    options: {
      showInactive: boolean;
      guestCount?: number;
      startsAt?: string;
      endsAt?: string;
      closureBlocked: boolean;
    }
  ) {
    const params: unknown[] = [restaurantId];
    const conditions: string[] = ['rt.restaurant_id = $1'];

    if (!options.showInactive) {
      conditions.push('rt.is_active = true');
    }
    if (options.guestCount) {
      params.push(options.guestCount);
      conditions.push(`rt.capacity >= $${params.length}`);
    }

    let availabilitySelect = 'NULL::boolean AS is_available';
    if (options.startsAt && options.endsAt) {
      if (options.closureBlocked) {
        availabilitySelect = 'false AS is_available';
      } else {
        params.push(options.startsAt, options.endsAt);
        const startIdx = params.length - 1;
        const endIdx = params.length;
        availabilitySelect = `fn_table_is_available(rt.table_id, $${startIdx}::timestamptz, $${endIdx}::timestamptz, NULL) AS is_available`;
      }
    }

    const tablesRes = await query<{ table_id: string } & Record<string, unknown>>(
      `SELECT rt.table_id, rt.restaurant_id, rt.table_code, rt.description, rt.capacity,
              rt.table_type, rt.is_active, rt.created_at, rt.updated_at,
              ${availabilitySelect}
       FROM restaurant_tables rt
       WHERE ${conditions.join(' AND ')}
       ORDER BY rt.capacity ASC, rt.table_code ASC`,
      params
    );

    return tablesRes.rows;
  },

  async findImagesByTableIds(tableIds: string[]) {
    if (tableIds.length === 0) return [];
    const imgRes = await query<
      { table_image_id: string; table_id: string } & Record<string, unknown>
    >(
      `SELECT table_image_id, table_id, caption, display_order, created_at
       FROM table_images
       WHERE table_id = ANY($1::uuid[])
       ORDER BY display_order ASC, created_at ASC`,
      [tableIds]
    );
    return imgRes.rows;
  },

  async create(actorId: string, restaurantId: string, input: CreateTableInput) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query(
        `INSERT INTO restaurant_tables (restaurant_id, table_code, description, capacity, table_type)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          restaurantId,
          input.table_code,
          input.description ?? null,
          input.capacity,
          input.table_type ?? null,
        ]
      );
      return result.rows[0];
    });
  },

  async update(
    actorId: string,
    restaurantId: string,
    tableId: string,
    input: UpdateTableInput
  ) {
    return withTransaction(actorId, async (client) => {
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
          input.table_code ?? null,
          input.description ?? null,
          input.capacity ?? null,
          input.table_type ?? null,
          input.is_active ?? null,
          tableId,
          restaurantId,
        ]
      );
      return result.rows[0] ?? null;
    });
  },

  async deactivate(actorId: string, restaurantId: string, tableId: string): Promise<boolean> {
    return withTransaction(actorId, async (client) => {
      const result = await client.query(
        `UPDATE restaurant_tables SET is_active = false, updated_at = now()
         WHERE table_id = $1 AND restaurant_id = $2`,
        [tableId, restaurantId]
      );
      return (result.rowCount ?? 0) > 0;
    });
  },

  async existsInRestaurant(tableId: string, restaurantId: string): Promise<boolean> {
    const check = await query(
      `SELECT 1 FROM restaurant_tables WHERE table_id = $1 AND restaurant_id = $2`,
      [tableId, restaurantId]
    );
    return Boolean(check.rowCount && check.rowCount > 0);
  },

  async addImage(
    actorId: string,
    tableId: string,
    input: { storageKey: string; caption: string | null; displayOrder: number }
  ) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query<{ table_image_id: string } & Record<string, unknown>>(
        `INSERT INTO table_images (table_id, storage_key, caption, display_order)
         VALUES ($1, $2, $3, $4)
         RETURNING table_image_id, table_id, caption, display_order, created_at`,
        [tableId, input.storageKey, input.caption, input.displayOrder]
      );
      return result.rows[0];
    });
  },

  async deleteImage(
    actorId: string,
    restaurantId: string,
    tableId: string,
    imageId: string
  ): Promise<string | null> {
    return withTransaction(actorId, async (client) => {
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
      return result.rows[0]?.storage_key ?? null;
    });
  },

  async findImageStorageKey(
    restaurantId: string,
    tableId: string,
    imageId: string
  ): Promise<string | null> {
    const result = await query<{ storage_key: string }>(
      `SELECT ti.storage_key
       FROM table_images ti
       JOIN restaurant_tables rt ON rt.table_id = ti.table_id
       WHERE ti.table_image_id = $1 AND ti.table_id = $2 AND rt.restaurant_id = $3`,
      [imageId, tableId, restaurantId]
    );
    return result.rows[0]?.storage_key ?? null;
  },
};
