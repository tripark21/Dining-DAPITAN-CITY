import { Request, Response } from 'express';
import { env } from '../config/env';
import {
  validateDeliveryCoverage,
  validateOperatingHours,
  validateRestaurantOpenForOrder,
} from '../config/policies';
import { withTransaction } from '../db/pool';
import { DeliveryAddressModel } from '../models/deliveryAddress.model';
import { OrderModel } from '../models/order.model';
import { PaymentModel } from '../models/payment.model';
import { ReservationModel } from '../models/reservation.model';
import { RestaurantModel } from '../models/restaurant.model';
import { createNotification, notifyRestaurantMembers } from '../services/notification.service';
import { FulfillmentType, OrderStatus } from '../types/domain';
import { AppError } from '../utils/errors';
import { parseBody, parseQuery, parseUuidParam } from '../utils/validation';
import {
  cancelOrderSchema,
  createOrderSchema,
  listOrdersQuery,
  staffOrderStatusSchema,
  updateDeliverySchema,
} from '../validators/order.validator';
import {
  formatOrderCreation,
  formatOrderDetail,
  formatOrderList,
  formatOrderRecord,
} from '../views/order.view';

export function getAllowedNextOrderStatuses(
  current: OrderStatus,
  fulfillment: FulfillmentType
): OrderStatus[] {
  switch (current) {
    case 'PENDING':
      return ['CONFIRMED', 'REJECTED'];
    case 'CONFIRMED':
      return ['PREPARING'];
    case 'PREPARING':
      return ['READY'];
    case 'READY':
      return fulfillment === 'DELIVERY' ? ['OUT_FOR_DELIVERY'] : ['COMPLETED'];
    case 'OUT_FOR_DELIVERY':
      return ['COMPLETED'];
    default:
      return [];
  }
}

export const OrderController = {
  async create(req: Request, res: Response): Promise<void> {
    const body = parseBody(createOrderSchema, req.body);
    const customerId = req.user!.userId;

    if (body.payment_method_type === 'ONLINE' && !body.restaurant_payment_method_id) {
      throw new AppError(
        400,
        'restaurant_payment_method_id is required when payment_method_type is ONLINE.'
      );
    }
    if (body.payment_method_type === 'CASH' && body.restaurant_payment_method_id) {
      throw new AppError(400, 'restaurant_payment_method_id must be omitted for CASH payments.');
    }

    const created = await withTransaction(customerId, async (client) => {
      const hours = await RestaurantModel.listOperatingHoursForValidation(
        client,
        body.restaurant_id
      );

      if (body.order_type === 'TAKEOUT') {
        const now = new Date();
        validateRestaurantOpenForOrder(now, hours);

        const closure = await RestaurantModel.findOverlappingClosure(
          body.restaurant_id,
          now.toISOString(),
          new Date(now.getTime() + 60000).toISOString(),
          client
        );
        if (closure) {
          throw new AppError(
            400,
            `Restaurant is currently closed${closure.reason ? `: ${closure.reason}` : '.'}`,
            'RESTAURANT_CLOSED'
          );
        }
      } else if (body.order_type === 'DINE_IN' && body.reservation_id) {
        const reservation = await ReservationModel.findById(client, body.reservation_id);
        if (reservation && reservation.starts_at && reservation.ends_at) {
          const resStart = new Date(String(reservation.starts_at));
          const resEnd = new Date(String(reservation.ends_at));
          validateOperatingHours(resStart, resEnd, hours);

          const closure = await RestaurantModel.findOverlappingClosure(
            body.restaurant_id,
            resStart.toISOString(),
            resEnd.toISOString(),
            client
          );
          if (closure) {
            throw new AppError(
              400,
              `Restaurant is closed during the linked reservation time${closure.reason ? `: ${closure.reason}` : '.'}`,
              'RESTAURANT_CLOSED'
            );
          }
        }
      }

      let deliveryFee = 0;

      if (body.fulfillment === 'DELIVERY') {
        if (!body.delivery_address_id) {
          throw new AppError(400, 'delivery_address_id is required for DELIVERY orders.');
        }
        const addr = await DeliveryAddressModel.findCityProvinceByCustomer(
          client,
          body.delivery_address_id,
          customerId
        );
        if (!addr) {
          throw new AppError(400, 'Delivery address not found or does not belong to this customer.');
        }
        validateDeliveryCoverage(addr.city, addr.province);
        deliveryFee = env.policies.defaultDeliveryFee;
      }

      const orderId = await OrderModel.callCreateOrder(client, {
        customerId,
        restaurantId: body.restaurant_id,
        orderType: body.order_type,
        fulfillment: body.fulfillment,
        reservationId: body.reservation_id ?? null,
        deliveryAddressId: body.delivery_address_id ?? null,
        deliveryFee,
        customerNotes: body.customer_notes ?? null,
      });

      if (!orderId) {
        throw new AppError(500, 'Failed to create order.', 'INTERNAL_ERROR');
      }

      const insertedItems = [];
      for (const item of body.items) {
        const inserted = await OrderModel.insertOrderItem(client, {
          orderId,
          menuItemId: item.menu_item_id,
          quantity: item.quantity,
          specialInstructions: item.special_instructions ?? null,
        });
        insertedItems.push(inserted);
      }

      const order = await OrderModel.findById(client, orderId);
      if (!order) {
        throw new AppError(500, 'Failed to load created order.', 'INTERNAL_ERROR');
      }

      let deliveryRecord: Record<string, unknown> | null = null;
      if (body.fulfillment === 'DELIVERY') {
        deliveryRecord = await OrderModel.insertDeliveryRecord(
          client,
          orderId,
          body.restaurant_id
        );
      }

      let payment = null;
      if (body.payment_method_type) {
        payment = await PaymentModel.insertPayment(client, {
          orderId,
          restaurantId: body.restaurant_id,
          restaurantPaymentMethodId:
            body.payment_method_type === 'ONLINE'
              ? (body.restaurant_payment_method_id ?? null)
              : null,
          methodType: body.payment_method_type,
          amountExpected: order.total_amount,
        });
      }

      await notifyRestaurantMembers(client, body.restaurant_id, {
        title: `New ${body.order_type} Order #${order.order_number}`,
        message: `${req.user!.firstName} ${req.user!.lastName} placed order #${order.order_number} (${body.fulfillment}) totaling PHP ${order.total_amount}.`,
        notificationType: 'ORDER_CREATED',
        relatedEntityType: 'ORDER',
        relatedEntityId: orderId,
      });

      return {
        order,
        items: insertedItems,
        deliveryRecord,
        payment,
      };
    });

    res.status(201).json(formatOrderCreation(created));
  },

  async listMine(req: Request, res: Response): Promise<void> {
    const q = parseQuery(listOrdersQuery, req.query);
    const { rows, total } = await OrderModel.listByCustomer(req.user!.userId, q);
    res.json(formatOrderList(rows, q.page, q.limit, total));
  },

  async listByRestaurant(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listOrdersQuery, req.query);
    const { rows, total } = await OrderModel.listByRestaurant(restaurantId, q);
    res.json(formatOrderList(rows, q.page, q.limit, total));
  },

  async getById(req: Request, res: Response): Promise<void> {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const order = await OrderModel.findDetailViewById(orderId);
    if (!order) {
      throw new AppError(404, 'Order not found.', 'NOT_FOUND');
    }

    const isCustomer = order.customer_id === req.user!.userId;
    const isAdmin = req.user!.role === 'SYSTEM_ADMIN';
    const isMember =
      !isCustomer && !isAdmin
        ? Boolean(await RestaurantModel.findActiveMembership(order.restaurant_id, req.user!.userId))
        : false;

    if (!isCustomer && !isAdmin && !isMember) {
      throw new AppError(403, 'Access denied to this order.', 'FORBIDDEN');
    }

    const [items, statusHistory, deliveryRecord, fallbackAddress, payments] = await Promise.all([
      OrderModel.findOrderItems(orderId),
      OrderModel.findStatusHistory(orderId),
      OrderModel.findDeliveryRecord(orderId),
      !order.delivery_address_snapshot && order.delivery_address_id
        ? DeliveryAddressModel.findById(order.delivery_address_id)
        : Promise.resolve(null),
      PaymentModel.findByOrderId(orderId),
    ]);

    const deliveryAddress = order.delivery_address_snapshot ?? fallbackAddress;

    res.json(
      formatOrderDetail({
        order,
        items,
        statusHistory,
        deliveryRecord,
        deliveryAddress,
        payments,
      })
    );
  },

  async cancelByCustomer(req: Request, res: Response): Promise<void> {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const body = parseBody(cancelOrderSchema, req.body);
    const customerId = req.user!.userId;

    const updated = await withTransaction(customerId, async (client) => {
      await OrderModel.callCustomerCancel(client, orderId, customerId, body.reason);
      const order = await OrderModel.findById(client, orderId);
      if (!order) {
        throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      }

      await notifyRestaurantMembers(client, String(order.restaurant_id), {
        title: `Order #${order.order_number} Cancelled by Customer`,
        message: `Customer cancelled pending order #${order.order_number} (${body.reason}).`,
        notificationType: 'ORDER_CANCELLED',
        relatedEntityType: 'ORDER',
        relatedEntityId: orderId,
      });

      return order;
    });

    res.json({ order: formatOrderRecord(updated) });
  },

  async updateStatusByStaff(req: Request, res: Response): Promise<void> {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const body = parseBody(staffOrderStatusSchema, req.body);
    const staffUserId = req.user!.userId;

    if (body.status === 'REJECTED' && (!body.reason || body.reason.trim().length < 5)) {
      throw new AppError(
        400,
        'A meaningful reason (>=5 characters) is required when rejecting an order.'
      );
    }

    const updated = await withTransaction(staffUserId, async (client) => {
      const current = await OrderModel.findForUpdate(client, orderId);
      if (!current) {
        throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      }

      const member = await RestaurantModel.findActiveMembership(
        current.restaurant_id,
        staffUserId
      );
      if (!member) {
        throw new AppError(403, 'Active membership for this restaurant is required.', 'FORBIDDEN');
      }
      if (member.restaurantStatus === 'SUSPENDED' || member.restaurantStatus === 'INACTIVE') {
        throw new AppError(
          403,
          `This restaurant is currently ${member.restaurantStatus}. Order updates are disabled.`,
          'RESTAURANT_SUSPENDED'
        );
      }

      const allowed = getAllowedNextOrderStatuses(current.status, current.fulfillment);
      if (!allowed.includes(body.status)) {
        throw new AppError(
          400,
          `Cannot transition ${current.fulfillment} order from ${current.status} to ${body.status}.`,
          'INVALID_STATUS_TRANSITION'
        );
      }

      // P0-06 Payment Gate: prevent cooking/completing unpaid online orders or completing unconfirmed cash orders
      const latestPayment = await PaymentModel.findLatestActiveForOrder(client, orderId);
      if (latestPayment) {
        if (
          latestPayment.method_type === 'ONLINE' &&
          ['PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED'].includes(body.status) &&
          latestPayment.status !== 'VERIFIED'
        ) {
          throw new AppError(
            400,
            `Online payment must be VERIFIED before moving this order to ${body.status} (current payment status: ${latestPayment.status}).`,
            'PAYMENT_NOT_VERIFIED'
          );
        }
        if (
          latestPayment.method_type === 'CASH' &&
          body.status === 'COMPLETED' &&
          latestPayment.status !== 'CASH_RECEIVED'
        ) {
          throw new AppError(
            400,
            'Cash payment receipt must be confirmed (CASH_RECEIVED) before marking this order COMPLETED.',
            'CASH_NOT_CONFIRMED'
          );
        }
      }

      // P1-09 Delivery Record Synchronization
      if (current.fulfillment === 'DELIVERY') {
        const deliveryRec = await OrderModel.findDeliveryRecordForUpdate(client, orderId);
        if (body.status === 'OUT_FOR_DELIVERY') {
          if (!deliveryRec || !deliveryRec.delivery_person_name?.trim()) {
            throw new AppError(
              400,
              'Assign a delivery rider (name) in Delivery Tracking before dispatching the order OUT_FOR_DELIVERY.',
              'RIDER_REQUIRED'
            );
          }
          if (deliveryRec.status === 'PENDING' || deliveryRec.status === 'ASSIGNED') {
            await OrderModel.updateDeliveryRecord(client, orderId, staffUserId, {
              status: 'PICKED_UP',
            });
          }
        } else if (body.status === 'COMPLETED') {
          if (deliveryRec && (deliveryRec.status === 'FAILED' || deliveryRec.status === 'PENDING')) {
            throw new AppError(
              400,
              `Cannot mark delivery order COMPLETED while delivery tracking status is ${deliveryRec.status}.`,
              'DELIVERY_NOT_COMPLETED'
            );
          }
          if (deliveryRec && deliveryRec.status !== 'DELIVERED') {
            await OrderModel.updateDeliveryRecord(client, orderId, staffUserId, {
              status: 'DELIVERED',
            });
          }
        }
      }

      const nextRow = await OrderModel.updateStatus(client, {
        orderId,
        status: body.status,
        staffUserId,
        reason: body.reason ?? null,
      });

      await createNotification(client, {
        userId: current.customer_id,
        title: `Order #${current.order_number} is now ${body.status}`,
        message:
          body.status === 'REJECTED' && body.reason
            ? `Your order #${current.order_number} was rejected: ${body.reason}`
            : `Your order #${current.order_number} status has been updated to ${body.status}.`,
        notificationType: `ORDER_${body.status}`,
        relatedEntityType: 'ORDER',
        relatedEntityId: orderId,
      });

      return nextRow;
    });

    res.json({ order: formatOrderRecord(updated) });
  },

  async updateDelivery(req: Request, res: Response): Promise<void> {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const body = parseBody(updateDeliverySchema, req.body);
    const staffUserId = req.user!.userId;

    const record = await withTransaction(staffUserId, async (client) => {
      const order = await OrderModel.findDeliveryOrderInfo(client, orderId);
      if (!order) {
        throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      }
      if (order.fulfillment !== 'DELIVERY') {
        throw new AppError(400, 'Delivery tracking applies only to DELIVERY orders.');
      }
      if (['CANCELLED', 'REJECTED', 'COMPLETED'].includes(order.status)) {
        throw new AppError(
          400,
          `Cannot update delivery tracking for a ${order.status} order.`,
          'INVALID_ORDER_STATUS'
        );
      }

      const member = await RestaurantModel.findActiveMembership(order.restaurant_id, staffUserId);
      if (!member) {
        throw new AppError(403, 'Active membership for this restaurant is required.', 'FORBIDDEN');
      }
      if (member.restaurantStatus === 'SUSPENDED' || member.restaurantStatus === 'INACTIVE') {
        throw new AppError(
          403,
          `This restaurant is currently ${member.restaurantStatus}. Delivery updates are disabled.`,
          'RESTAURANT_SUSPENDED'
        );
      }

      const updated = await OrderModel.updateDeliveryRecord(client, orderId, staffUserId, body);
      if (!updated) {
        throw new AppError(404, 'Delivery record not found.', 'NOT_FOUND');
      }

      // Sync DELIVERED -> COMPLETED when order is OUT_FOR_DELIVERY and payment is settled
      if (body.status === 'DELIVERED' && order.status === 'OUT_FOR_DELIVERY') {
        const latestPayment = await PaymentModel.findLatestActiveForOrder(client, orderId);
        const paymentSettled =
          !latestPayment ||
          latestPayment.status === 'VERIFIED' ||
          latestPayment.status === 'CASH_RECEIVED';
        if (paymentSettled) {
          await OrderModel.updateStatus(client, {
            orderId,
            status: 'COMPLETED',
            staffUserId,
            reason: null,
          });
        }
      }

      if (body.status) {
        await createNotification(client, {
          userId: order.customer_id,
          title: `Delivery Update for Order #${order.order_number}`,
          message: `Your delivery status is now ${body.status}.`,
          notificationType: `DELIVERY_${body.status}`,
          relatedEntityType: 'ORDER',
          relatedEntityId: orderId,
        });
      }

      return updated;
    });

    res.json({ delivery_record: record });
  },
};
