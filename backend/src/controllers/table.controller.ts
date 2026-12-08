import { Request, Response } from 'express';
import { validateOperatingHours, validateReservationWindow } from '../config/policies';
import { ReservationModel } from '../models/reservation.model';
import { RestaurantModel } from '../models/restaurant.model';
import { TableModel } from '../models/table.model';
import {
  deletePrivateFileQuietly,
  savePrivateFile,
  sendPrivateFile,
} from '../services/storage.service';
import { AppError } from '../utils/errors';
import { parseBody, parseQuery, parseUuidParam } from '../utils/validation';
import {
  createTableSchema,
  listTablesQuery,
  updateTableSchema,
  uploadTableImageSchema,
} from '../validators/table.validator';
import { formatTable, formatTableImage, formatTableList } from '../views/table.view';

export const TableController = {
  async list(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listTablesQuery, req.query);
    const { isMemberOrAdmin } = await RestaurantModel.assertReadable(restaurantId, req.user);

    if ((q.starts_at && !q.ends_at) || (!q.starts_at && q.ends_at)) {
      throw new AppError(400, 'Provide both starts_at and ends_at to check table availability.');
    }

    let closureBlocked = false;
    let blockedReason: string | null = null;
    if (q.starts_at && q.ends_at) {
      const startsAt = new Date(q.starts_at);
      const endsAt = new Date(q.ends_at);
      if (endsAt.getTime() <= startsAt.getTime()) {
        throw new AppError(400, 'ends_at must be later than starts_at.');
      }

      try {
        validateReservationWindow(startsAt, endsAt);
      } catch (err) {
        closureBlocked = true;
        blockedReason = err instanceof Error ? err.message : 'Invalid reservation time window.';
      }

      if (!closureBlocked) {
        const hours = await RestaurantModel.listOperatingHours(restaurantId);
        try {
          validateOperatingHours(startsAt, endsAt, hours);
        } catch (err) {
          closureBlocked = true;
          blockedReason =
            err instanceof Error
              ? err.message
              : 'Selected reservation time falls outside restaurant operating hours.';
        }
      }

      if (!closureBlocked) {
        const overlap = await RestaurantModel.findOverlappingClosure(
          restaurantId,
          q.starts_at,
          q.ends_at
        );
        if (overlap) {
          closureBlocked = true;
          blockedReason = `Restaurant is temporarily closed${overlap.reason ? `: ${overlap.reason}` : '.'}`;
        }
      }
    }

    const tables = await TableModel.listByRestaurant(restaurantId, {
      showInactive: Boolean(q.include_inactive && isMemberOrAdmin),
      guestCount: q.guest_count,
      startsAt: q.starts_at,
      endsAt: q.ends_at,
      closureBlocked,
    });

    const tableIds = tables.map((t) => t.table_id);
    const images = await TableModel.findImagesByTableIds(tableIds);

    res.json(formatTableList(restaurantId, closureBlocked, tables, images, blockedReason));
  },

  async create(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createTableSchema, req.body);

    const table = await TableModel.create(req.user!.userId, restaurantId, body);
    res.status(201).json(formatTable(table));
  },

  async update(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');
    const body = parseBody(updateTableSchema, req.body);

    if (body.is_active === false) {
      const activeBookings = await ReservationModel.countUpcomingActiveForTable(tableId);
      if (activeBookings > 0) {
        throw new AppError(
          409,
          `Cannot deactivate this table because ${activeBookings} upcoming active reservation(s) are assigned to it.`,
          'TABLE_HAS_ACTIVE_RESERVATIONS'
        );
      }
    } else if (body.capacity !== undefined) {
      const exceeding = await ReservationModel.countUpcomingActiveForTableExceedingCapacity(
        tableId,
        body.capacity
      );
      if (exceeding > 0) {
        throw new AppError(
          409,
          `Cannot reduce table capacity to ${body.capacity} because ${exceeding} upcoming active reservation(s) exceed that guest count.`,
          'TABLE_HAS_ACTIVE_RESERVATIONS'
        );
      }
    }

    const table = await TableModel.update(req.user!.userId, restaurantId, tableId, body);
    if (!table) {
      throw new AppError(404, 'Table not found.', 'NOT_FOUND');
    }

    res.json(formatTable(table));
  },

  async remove(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');

    const activeBookings = await ReservationModel.countUpcomingActiveForTable(tableId);
    if (activeBookings > 0) {
      throw new AppError(
        409,
        `Cannot deactivate this table because ${activeBookings} upcoming active reservation(s) are assigned to it.`,
        'TABLE_HAS_ACTIVE_RESERVATIONS'
      );
    }

    const deactivated = await TableModel.deactivate(req.user!.userId, restaurantId, tableId);
    if (!deactivated) {
      throw new AppError(404, 'Table not found.', 'NOT_FOUND');
    }

    res.status(204).send();
  },

  async uploadImage(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');

    if (!req.file) {
      throw new AppError(400, 'Image file (field "image") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(uploadTableImageSchema, req.body);

    const exists = await TableModel.existsInRestaurant(tableId, restaurantId);
    if (!exists) {
      throw new AppError(404, 'Table not found.', 'NOT_FOUND');
    }

    const stored = await savePrivateFile('table-images', req.file);
    try {
      const image = await TableModel.addImage(req.user!.userId, tableId, {
        storageKey: stored.storageKey,
        caption: body.caption ?? null,
        displayOrder: body.display_order,
      });

      res.status(201).json({
        image: formatTableImage(restaurantId, tableId, image),
      });
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  },

  async deleteImage(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    const storageKey = await TableModel.deleteImage(
      req.user!.userId,
      restaurantId,
      tableId,
      imageId
    );
    if (!storageKey) {
      throw new AppError(404, 'Table image not found.', 'NOT_FOUND');
    }

    await deletePrivateFileQuietly(storageKey);
    res.status(204).send();
  },

  async downloadImageFile(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const tableId = parseUuidParam(req.params.tableId, 'tableId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    await RestaurantModel.assertReadable(restaurantId, req.user);

    const storageKey = await TableModel.findImageStorageKey(restaurantId, tableId, imageId);
    if (!storageKey) {
      throw new AppError(404, 'Table image not found.', 'NOT_FOUND');
    }

    await sendPrivateFile(res, storageKey);
  },
};
