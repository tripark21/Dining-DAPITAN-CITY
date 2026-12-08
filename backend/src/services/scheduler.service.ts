import { env } from '../config/env';
import { query, withTransaction } from '../db/pool';
import { OrderModel } from '../models/order.model';
import { ReservationModel } from '../models/reservation.model';
import { createNotification, notifyRestaurantMembers } from './notification.service';

const SWEEP_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const INITIAL_DELAY_MS = 30 * 1000; // 30 seconds after boot

let initialTimer: NodeJS.Timeout | null = null;
let intervalTimer: NodeJS.Timeout | null = null;
let isSweeping = false;

async function findSystemAdminActorId(): Promise<string | null> {
  const res = await query<{ user_id: string }>(
    `SELECT user_id
     FROM users
     WHERE role = 'SYSTEM_ADMIN' AND is_active = true AND deleted_at IS NULL
     ORDER BY created_at ASC
     LIMIT 1`
  );
  return res.rows[0]?.user_id ?? null;
}

export async function runPolicyExpirySweep(): Promise<{
  expiredReservations: number;
  expiredUnpaidOrders: number;
}> {
  if (isSweeping) {
    return { expiredReservations: 0, expiredUnpaidOrders: 0 };
  }
  isSweeping = true;

  try {
    const adminActorId = await findSystemAdminActorId();
    if (!adminActorId) {
      return { expiredReservations: 0, expiredUnpaidOrders: 0 };
    }

    const resExpiryMin = env.policies.pendingReservationExpiryMinutes;
    const orderExpiryMin = env.policies.unpaidOrderExpiryMinutes;

    const result = await withTransaction(adminActorId, async (client) => {
      const expiredReservations = await ReservationModel.expirePending(
        client,
        adminActorId,
        resExpiryMin
      );

      for (const row of expiredReservations) {
        await OrderModel.adminCancelActiveDineInByReservation(
          client,
          row.reservation_id,
          adminActorId,
          `Automated expiry: linked pending reservation expired after ${resExpiryMin} minutes`
        );

        await createNotification(client, {
          userId: row.customer_id,
          title: 'Pending Reservation Expired',
          message: `Your pending reservation automatically expired after ${resExpiryMin} minutes without confirmation.`,
          notificationType: 'RESERVATION_EXPIRED',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: row.reservation_id,
        });

        await notifyRestaurantMembers(client, row.restaurant_id, {
          title: 'Pending Reservation Auto-Expired',
          message: 'An unconfirmed pending reservation expired automatically and the table has been released.',
          notificationType: 'RESERVATION_EXPIRED',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: row.reservation_id,
        });
      }

      const expiredOrders = await OrderModel.expireUnpaidOnlineOrders(
        client,
        adminActorId,
        orderExpiryMin
      );

      for (const ord of expiredOrders) {
        await createNotification(client, {
          userId: ord.customer_id,
          title: `Unpaid Order #${ord.order_number} Expired`,
          message: `Order #${ord.order_number} was automatically cancelled because no online payment proof was uploaded within ${orderExpiryMin} minutes.`,
          notificationType: 'ORDER_EXPIRED',
          relatedEntityType: 'ORDER',
          relatedEntityId: ord.order_id,
        });

        await notifyRestaurantMembers(client, ord.restaurant_id, {
          title: `Unpaid Order #${ord.order_number} Auto-Expired`,
          message: `Order #${ord.order_number} was automatically cancelled after ${orderExpiryMin} minutes with no payment proof uploaded.`,
          notificationType: 'ORDER_EXPIRED',
          relatedEntityType: 'ORDER',
          relatedEntityId: ord.order_id,
        });
      }

      return {
        expiredReservations: expiredReservations.length,
        expiredUnpaidOrders: expiredOrders.length,
      };
    });

    if (result.expiredReservations > 0 || result.expiredUnpaidOrders > 0) {
      console.log(
        `[PolicyScheduler] Expired ${result.expiredReservations} reservation(s) and ${result.expiredUnpaidOrders} unpaid online order(s).`
      );
    }

    return result;
  } catch (err) {
    console.error('[PolicyScheduler] Expiry sweep failed:', err);
    return { expiredReservations: 0, expiredUnpaidOrders: 0 };
  } finally {
    isSweeping = false;
  }
}

export function startPolicyScheduler(): void {
  if (env.nodeEnv === 'test' || !env.policies.enableExpiryScheduler) {
    return;
  }
  stopPolicyScheduler();

  initialTimer = setTimeout(() => {
    void runPolicyExpirySweep();
  }, INITIAL_DELAY_MS);
  initialTimer.unref();

  intervalTimer = setInterval(() => {
    void runPolicyExpirySweep();
  }, SWEEP_INTERVAL_MS);
  intervalTimer.unref();
}

export function stopPolicyScheduler(): void {
  if (initialTimer) {
    clearTimeout(initialTimer);
    initialTimer = null;
  }
  if (intervalTimer) {
    clearInterval(intervalTimer);
    intervalTimer = null;
  }
}
