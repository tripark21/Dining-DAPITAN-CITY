import { PoolClient } from 'pg';
import { query, withTransaction } from '../db/pool';
import { CreateAddressInput, UpdateAddressInput } from '../validators/deliveryAddress.validator';

export const DeliveryAddressModel = {
  async listByCustomerId(customerId: string) {
    const result = await query(
      `SELECT * FROM delivery_addresses
       WHERE customer_id = $1
       ORDER BY created_at DESC`,
      [customerId]
    );
    return result.rows;
  },

  async findById(addressId: string) {
    const result = await query(
      `SELECT * FROM delivery_addresses WHERE delivery_address_id = $1`,
      [addressId]
    );
    return result.rows[0] ?? null;
  },

  async findCityProvinceByCustomer(
    client: PoolClient,
    addressId: string,
    customerId: string
  ): Promise<{ city: string; province: string } | null> {
    const res = await client.query<{ city: string; province: string }>(
      `SELECT city, province FROM delivery_addresses
       WHERE delivery_address_id = $1 AND customer_id = $2`,
      [addressId, customerId]
    );
    return res.rows[0] ?? null;
  },

  async create(customerId: string, input: CreateAddressInput) {
    return withTransaction(customerId, async (client) => {
      const insert = await client.query(
        `INSERT INTO delivery_addresses
           (customer_id, recipient_name, recipient_mobile, address_line, barangay, city, province, landmark, delivery_instructions)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          customerId,
          input.recipient_name,
          input.recipient_mobile,
          input.address_line,
          input.barangay ?? null,
          input.city,
          input.province,
          input.landmark ?? null,
          input.delivery_instructions ?? null,
        ]
      );
      return insert.rows[0];
    });
  },

  async update(customerId: string, addressId: string, input: UpdateAddressInput) {
    return withTransaction(customerId, async (client) => {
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
          input.recipient_name ?? null,
          input.recipient_mobile ?? null,
          input.address_line ?? null,
          input.barangay ?? null,
          input.city ?? null,
          input.province ?? null,
          input.landmark ?? null,
          input.delivery_instructions ?? null,
          addressId,
          customerId,
        ]
      );
      return result.rows[0] ?? null;
    });
  },

  async findByIdAndCustomerForUpdate(client: PoolClient, addressId: string, customerId: string) {
    const res = await client.query<{
      delivery_address_id: string;
      city: string;
      province: string;
    }>(
      `SELECT delivery_address_id, city, province
       FROM delivery_addresses
       WHERE delivery_address_id = $1 AND customer_id = $2
       FOR UPDATE`,
      [addressId, customerId]
    );
    return res.rows[0] ?? null;
  },

  async isReferencedByActiveOrders(client: PoolClient, addressId: string): Promise<boolean> {
    const inUse = await client.query(
      `SELECT 1 FROM orders
       WHERE delivery_address_id = $1
         AND status IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
       LIMIT 1`,
      [addressId]
    );
    return Boolean(inUse.rowCount && inUse.rowCount > 0);
  },

  async updateInTransaction(
    client: PoolClient,
    customerId: string,
    addressId: string,
    input: UpdateAddressInput
  ) {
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
        input.recipient_name ?? null,
        input.recipient_mobile ?? null,
        input.address_line ?? null,
        input.barangay ?? null,
        input.city ?? null,
        input.province ?? null,
        input.landmark ?? null,
        input.delivery_instructions ?? null,
        addressId,
        customerId,
      ]
    );
    return result.rows[0] ?? null;
  },

  async isReferencedByOrders(client: PoolClient, addressId: string): Promise<boolean> {
    const inUse = await client.query(
      `SELECT 1 FROM orders WHERE delivery_address_id = $1 LIMIT 1`,
      [addressId]
    );
    return Boolean(inUse.rowCount && inUse.rowCount > 0);
  },

  async deleteByIdAndCustomer(
    client: PoolClient,
    addressId: string,
    customerId: string
  ): Promise<boolean> {
    const del = await client.query(
      `DELETE FROM delivery_addresses WHERE delivery_address_id = $1 AND customer_id = $2`,
      [addressId, customerId]
    );
    return (del.rowCount ?? 0) > 0;
  },
};
