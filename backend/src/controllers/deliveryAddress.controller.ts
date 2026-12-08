import { Request, Response } from 'express';
import { validateDeliveryCoverage } from '../config/policies';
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
    validateDeliveryCoverage(body.city, body.province);
    const created = await DeliveryAddressModel.create(req.user!.userId, body);
    res.status(201).json(formatDeliveryAddress(created));
  },

  async update(req: Request, res: Response): Promise<void> {
    const addressId = parseUuidParam(req.params.addressId, 'addressId');
    const body = parseBody(updateAddressSchema, req.body);
    const customerId = req.user!.userId;

    const updated = await withTransaction(customerId, async (client) => {
      const existing = await DeliveryAddressModel.findByIdAndCustomerForUpdate(
        client,
        addressId,
        customerId
      );
      if (!existing) {
        throw new AppError(404, 'Delivery address not found.', 'NOT_FOUND');
      }

      const activeInUse = await DeliveryAddressModel.isReferencedByActiveOrders(client, addressId);
      if (activeInUse) {
        throw new AppError(
          409,
          'This delivery address is attached to an active in-progress order and cannot be modified until that order finishes.',
          'ADDRESS_LOCKED_BY_ACTIVE_ORDER'
        );
      }

      const nextCity = body.city ?? existing.city;
      const nextProvince = body.province ?? existing.province;
      validateDeliveryCoverage(nextCity, nextProvince);

      return DeliveryAddressModel.updateInTransaction(client, customerId, addressId, body);
    });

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
