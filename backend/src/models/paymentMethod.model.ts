import { query, withTransaction } from '../db/pool';
import {
  CreatePaymentMethodInput,
  UpdatePaymentMethodInput,
} from '../validators/paymentMethod.validator';

export interface PaymentMethodRow {
  restaurant_payment_method_id: string;
  restaurant_id: string;
  provider_name: string;
  account_name: string | null;
  account_number_masked: string | null;
  payment_instructions: string | null;
  has_qr: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export const PaymentMethodModel = {
  async listByRestaurant(restaurantId: string, includeInactive: boolean) {
    const result = await query<PaymentMethodRow>(
      `SELECT restaurant_payment_method_id, restaurant_id, provider_name, account_name,
              account_number_masked, payment_instructions, (qr_storage_key IS NOT NULL) AS has_qr,
              is_active, created_at, updated_at
       FROM restaurant_payment_methods
       WHERE restaurant_id = $1 ${includeInactive ? '' : 'AND is_active = true'}
       ORDER BY created_at ASC`,
      [restaurantId]
    );
    return result.rows;
  },

  async create(
    actorId: string,
    restaurantId: string,
    input: CreatePaymentMethodInput,
    qrStorageKey: string | null
  ) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query<PaymentMethodRow>(
        `INSERT INTO restaurant_payment_methods
           (restaurant_id, provider_name, account_name, account_number_masked, qr_storage_key, payment_instructions, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING restaurant_payment_method_id, restaurant_id, provider_name, account_name,
                   account_number_masked, payment_instructions, (qr_storage_key IS NOT NULL) AS has_qr,
                   is_active, created_at, updated_at`,
        [
          restaurantId,
          input.provider_name,
          input.account_name ?? null,
          input.account_number_masked ?? null,
          qrStorageKey,
          input.payment_instructions ?? null,
          input.is_active,
        ]
      );
      return result.rows[0];
    });
  },

  async update(
    actorId: string,
    restaurantId: string,
    methodId: string,
    input: UpdatePaymentMethodInput,
    qrStorageKey: string | null
  ): Promise<{ method: PaymentMethodRow; previousQrStorageKey: string | null } | null> {
    return withTransaction(actorId, async (client) => {
      const existing = await client.query<{ qr_storage_key: string | null }>(
        `SELECT qr_storage_key FROM restaurant_payment_methods
         WHERE restaurant_payment_method_id = $1 AND restaurant_id = $2
         FOR UPDATE`,
        [methodId, restaurantId]
      );
      if (!existing.rows[0]) return null;
      const previousQrStorageKey = existing.rows[0].qr_storage_key;

      const result = await client.query<PaymentMethodRow>(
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
          input.provider_name ?? null,
          input.account_name ?? null,
          input.account_number_masked ?? null,
          qrStorageKey,
          input.payment_instructions ?? null,
          input.is_active ?? null,
          methodId,
          restaurantId,
        ]
      );
      if (!result.rows[0]) return null;
      return { method: result.rows[0], previousQrStorageKey };
    });
  },

  async findQrStorageKey(restaurantId: string, methodId: string): Promise<string | null> {
    const result = await query<{ qr_storage_key: string | null }>(
      `SELECT qr_storage_key FROM restaurant_payment_methods
       WHERE restaurant_payment_method_id = $1 AND restaurant_id = $2`,
      [methodId, restaurantId]
    );
    return result.rows[0]?.qr_storage_key ?? null;
  },
};
