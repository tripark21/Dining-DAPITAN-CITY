import { Request, Response } from 'express';
import { withTransaction } from '../db/pool';
import { DeliveryAddressModel } from '../models/deliveryAddress.model';
import { AppError } from '../utils/errors';
import { parseBody, parseUuidParam } from '../utils/validation';
import { createAddressSchema, updateAddressSchema } from '../validators/deliveryAddress.validator';
import {
  formatDeliveryAddress,
  formatDeliveryAddressList,
} from '../views/deliveryAddress.view';

export const DeliveryAddressController = {
  async list(req: Request, res: Response): Promise<void> {
    const rows = await DeliveryAddressModel.listByCustomerId(req.user!.userId);
    res.json(formatDeliveryAddressList(rows));
  },

  async create(req: Request, res: Response): Promise<void> {
    const body = parseBody(createAddressSchema, req.body);
    const created = await DeliveryAddressModel.create(req.user!.userId, body);
    res.status(201).json(formatDeliveryAddress(created));
  },

  async update(req: Request, res: Response): Promise<void> {
    const addressId = parseUuidParam(req.params.addressId, 'addressId');
    const body = parseBody(updateAddressSchema, req.body);

    const updated = await DeliveryAddressModel.update(req.user!.userId, addressId, body);
    if (!updated) {
      throw new AppError(404, 'Delivery address not found.', 'NOT_FOUND');
    }

    res.json(formatDeliveryAddress(updated));
  },

  async remove(req: Request, res: Response): Promise<void> {
    const addressId = parseUuidParam(req.params.addressId, 'addressId');
    const customerId = req.user!.userId;

    await withTransaction(customerId, async (client) => {
      const inUse = await DeliveryAddressModel.isReferencedByOrders(client, addressId);
      if (inUse) {
        throw new AppError(
          409,
          'This delivery address is referenced by an existing order and cannot be deleted.',
          'ADDRESS_IN_USE'
        );
      }

      const deleted = await DeliveryAddressModel.deleteByIdAndCustomer(
        client,
        addressId,
        customerId
      );
      if (!deleted) {
        throw new AppError(404, 'Delivery address not found.', 'NOT_FOUND');
      }
    });

    res.status(204).send();
  },
};
