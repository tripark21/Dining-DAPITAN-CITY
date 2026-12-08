import { PoolClient } from 'pg';
import { query } from '../db/pool';
import { ReservationStatus } from '../types/domain';
import { ListReservationsQuery } from '../validators/reservation.validator';

export const ReservationModel = {
  async callCreateReservation(
    client: PoolClient,
    input: {
      customerId: string;
      restaurantId: string;
      tableId: string;
      guestCount: number;
      startsAt: string;
      endsAt: string;
      customerNotes: string | null;
    }
  ): Promise<string | null> {
    const callRes = await client.query<{ p_reservation_id: string }>(
      `CALL dapitan_dine.sp_create_reservation($1::uuid, $2::uuid, $3::uuid, $4::int, $5::timestamptz, $6::timestamptz, $7::text, NULL)`,
      [
        input.customerId,
        input.restaurantId,
        input.tableId,
        input.guestCount,
        input.startsAt,
        input.endsAt,
        input.customerNotes,
      ]
    );
    return callRes.rows[0]?.p_reservation_id ?? null;
  },

  async findDetailViewById(reservationId: string, client?: PoolClient) {
    const runner = client ? client.query.bind(client) : query;
    const res = await runner(
      `SELECT r.*, v.restaurant_name, v.customer_name, v.table_code, v.capacity
       FROM reservations r
       JOIN vw_restaurant_reservations v ON v.reservation_id = r.reservation_id
       WHERE r.reservation_id = $1`,
      [reservationId]
    );
    return res.rows[0] ?? null;
  },

  async findById(client: PoolClient, reservationId: string) {
    const res = await client.query(`SELECT * FROM reservations WHERE reservation_id = $1`, [
      reservationId,
    ]);
    return res.rows[0] ?? null;
  },

  async listByCustomer(customerId: string, q: ListReservationsQuery) {
    const params: unknown[] = [customerId];
    const conditions: string[] = ['v.customer_id = $1'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`v.status = $${params.length}`);
    }

    const offset = (q.page - 1) * q.limit;
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_restaurant_reservations v WHERE ${conditions.join(' AND ')}`,
      params
    );

    const listRes = await query(
      `SELECT v.*, r.customer_notes, r.cancellation_reason, r.confirmed_at, r.completed_at
       FROM vw_restaurant_reservations v
       JOIN reservations r ON r.reservation_id = v.reservation_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.starts_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async listByRestaurant(restaurantId: string, q: ListReservationsQuery) {
    const params: unknown[] = [restaurantId];
    const conditions: string[] = ['v.restaurant_id = $1'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`v.status = $${params.length}`);
    }

    const offset = (q.page - 1) * q.limit;
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_restaurant_reservations v WHERE ${conditions.join(' AND ')}`,
      params
    );

    const listRes = await query(
      `SELECT v.*, r.customer_notes, r.cancellation_reason, r.confirmed_by, r.confirmed_at, r.completed_at
       FROM vw_restaurant_reservations v
       JOIN reservations r ON r.reservation_id = v.reservation_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.starts_at ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async findStatusHistory(reservationId: string) {
    const res = await query(
      `SELECT * FROM reservation_status_history
       WHERE reservation_id = $1
       ORDER BY changed_at ASC`,
      [reservationId]
    );
    return res.rows;
  },

  async findDineInOrders(reservationId: string) {
    const res = await query(
      `SELECT order_id, order_number, status, subtotal, total_amount, created_at
       FROM orders
       WHERE reservation_id = $1
       ORDER BY created_at DESC`,
      [reservationId]
    );
    return res.rows;
  },

  async callCustomerCancel(
    client: PoolClient,
    reservationId: string,
    customerId: string,
    reason: string
  ): Promise<void> {
    await client.query(
      `CALL dapitan_dine.sp_customer_cancel_reservation($1::uuid, $2::uuid, $3::text)`,
      [reservationId, customerId, reason]
    );
  },

  async findForUpdate(client: PoolClient, reservationId: string) {
    const res = await client.query<{
      reservation_id: string;
      restaurant_id: string;
      customer_id: string;
      status: ReservationStatus;
      starts_at: string;
      ends_at: string;
    }>(
      `SELECT reservation_id, restaurant_id, customer_id, status, starts_at, ends_at
       FROM reservations
       WHERE reservation_id = $1
       FOR UPDATE`,
      [reservationId]
    );
    return res.rows[0] ?? null;
  },

  async listUpcomingActiveForRestaurant(restaurantId: string) {
    const res = await query<{ reservation_id: string; starts_at: string; ends_at: string }>(
      `SELECT reservation_id, starts_at, ends_at
       FROM reservations
       WHERE restaurant_id = $1
         AND status IN ('PENDING', 'CONFIRMED')
         AND ends_at > now()`,
      [restaurantId]
    );
    return res.rows;
  },

  async countActiveOverlappingForRestaurant(
    restaurantId: string,
    startsAt: string,
    endsAt: string
  ): Promise<number> {
    const res = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM reservations
       WHERE restaurant_id = $1
         AND status IN ('PENDING', 'CONFIRMED')
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')`,
      [restaurantId, startsAt, endsAt]
    );
    return Number(res.rows[0]?.total ?? 0);
  },

  async countUpcomingActiveForTable(tableId: string): Promise<number> {
    const res = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM reservations
       WHERE table_id = $1
         AND status IN ('PENDING', 'CONFIRMED')
         AND ends_at > now()`,
      [tableId]
    );
    return Number(res.rows[0]?.total ?? 0);
  },

  async countUpcomingActiveForTableExceedingCapacity(
    tableId: string,
    maxCapacity: number
  ): Promise<number> {
    const res = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM reservations
       WHERE table_id = $1
         AND status IN ('PENDING', 'CONFIRMED')
         AND ends_at > now()
         AND guest_count > $2`,
      [tableId, maxCapacity]
    );
    return Number(res.rows[0]?.total ?? 0);
  },

  async updateStatus(
    client: PoolClient,
    input: {
      reservationId: string;
      status: 'CONFIRMED' | 'REJECTED' | 'COMPLETED' | 'NO_SHOW';
      staffUserId: string;
      reason: string | null;
    }
  ) {
    const updRes = await client.query(
      `UPDATE reservations
       SET status = $1::reservation_status,
           confirmed_by = CASE WHEN $1 = 'CONFIRMED' THEN $2::uuid ELSE confirmed_by END,
           confirmed_at = CASE WHEN $1 = 'CONFIRMED' THEN now() ELSE confirmed_at END,
           completed_at = CASE WHEN $1 = 'COMPLETED' THEN now() ELSE completed_at END,
           cancellation_reason = CASE WHEN $1 IN ('REJECTED', 'NO_SHOW') THEN COALESCE($3, cancellation_reason) ELSE cancellation_reason END,
           updated_at = now()
       WHERE reservation_id = $4
       RETURNING *`,
      [input.status, input.staffUserId, input.reason, input.reservationId]
    );
    return updRes.rows[0];
  },

  async expirePending(client: PoolClient, adminId: string, expiryMinutes: number) {
    const result = await client.query<{
      reservation_id: string;
      customer_id: string;
      restaurant_id: string;
    }>(
      `UPDATE reservations
       SET status = 'CANCELLED',
           cancelled_by = $1,
           cancelled_at = now(),
           cancellation_reason = 'Pending reservation expired past policy window',
           admin_intervened_by = $1,
           admin_intervened_at = now(),
           admin_intervention_reason = $2,
           updated_at = now()
       WHERE status = 'PENDING'
         AND (
           created_at < now() - ($3::int * interval '1 minute')
           OR starts_at <= now()
         )
       RETURNING reservation_id, customer_id, restaurant_id`,
      [
        adminId,
        `Expired unconfirmed pending reservation older than ${expiryMinutes} minutes or past start time per policy`,
        expiryMinutes,
      ]
    );
    return result.rows;
  },
};
