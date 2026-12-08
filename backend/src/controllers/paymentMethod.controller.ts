import { Request, Response } from 'express';
import { PaymentMethodModel } from '../models/paymentMethod.model';
import { RestaurantModel } from '../models/restaurant.model';
import {
  deletePrivateFileQuietly,
  savePrivateFile,
  sendPrivateFile,
} from '../services/storage.service';
import { AppError } from '../utils/errors';
import { parseBody, parseUuidParam } from '../utils/validation';
import {
  createPaymentMethodSchema,
  updatePaymentMethodSchema,
} from '../validators/paymentMethod.validator';
import { formatPaymentMethod, formatPaymentMethodList } from '../views/paymentMethod.view';

export const PaymentMethodController = {
  async list(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const { isMemberOrAdmin } = await RestaurantModel.assertReadable(restaurantId, req.user);
    const includeInactive = req.query.include_inactive === 'true' && isMemberOrAdmin;

    const rows = await PaymentMethodModel.listByRestaurant(restaurantId, includeInactive);
    res.json(formatPaymentMethodList(restaurantId, rows));
  },

  async create(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createPaymentMethodSchema, req.body);

    const stored = req.file ? await savePrivateFile('payment-qr', req.file) : null;

    try {
      const method = await PaymentMethodModel.create(
        req.user!.userId,
        restaurantId,
        body,
        stored?.storageKey ?? null
      );

      res.status(201).json({
        payment_method: formatPaymentMethod(restaurantId, method),
      });
    } catch (err) {
      if (stored) {
        await deletePrivateFileQuietly(stored.storageKey);
      }
      throw err;
    }
  },

  async update(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const methodId = parseUuidParam(req.params.methodId, 'methodId');
    const body = parseBody(updatePaymentMethodSchema, req.body);

    const stored = req.file ? await savePrivateFile('payment-qr', req.file) : null;

    try {
      const result = await PaymentMethodModel.update(
        req.user!.userId,
        restaurantId,
        methodId,
        body,
        stored?.storageKey ?? null
      );

      if (!result) {
        if (stored) {
          await deletePrivateFileQuietly(stored.storageKey);
        }
        throw new AppError(404, 'Payment method not found.', 'NOT_FOUND');
      }

      if (stored && result.previousQrStorageKey && result.previousQrStorageKey !== stored.storageKey) {
        await deletePrivateFileQuietly(result.previousQrStorageKey);
      }

      res.json({
        payment_method: formatPaymentMethod(restaurantId, result.method),
      });
    } catch (err) {
      if (stored) {
        await deletePrivateFileQuietly(stored.storageKey);
      }
      throw err;
    }
  },

  async downloadQr(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const methodId = parseUuidParam(req.params.methodId, 'methodId');
    await RestaurantModel.assertReadable(restaurantId, req.user);

    const key = await PaymentMethodModel.findQrStorageKey(restaurantId, methodId);
    if (!key) {
      throw new AppError(404, 'Payment QR image not found.', 'NOT_FOUND');
    }

    await sendPrivateFile(res, key);
  },
};
