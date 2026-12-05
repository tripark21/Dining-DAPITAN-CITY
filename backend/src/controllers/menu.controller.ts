import { Request, Response } from 'express';
import { MenuModel } from '../models/menu.model';
import { RestaurantModel } from '../models/restaurant.model';
import {
  deletePrivateFileQuietly,
  savePrivateFile,
  sendPrivateFile,
} from '../services/storage.service';
import { AppError } from '../utils/errors';
import { parseBody, parseQuery, parseUuidParam } from '../utils/validation';
import {
  createCategorySchema,
  createItemSchema,
  listItemsQuery,
  updateCategorySchema,
  updateItemSchema,
  uploadItemImageSchema,
} from '../validators/menu.validator';
import {
  formatMenuItem,
  formatMenuItemDetail,
  formatMenuItemImage,
  formatMenuItemList,
} from '../views/menu.view';

export const MenuController = {
  async listCategories(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const { isMemberOrAdmin } = await RestaurantModel.assertReadable(restaurantId, req.user);
    const includeInactive = req.query.include_inactive === 'true' && isMemberOrAdmin;

    const categories = await MenuModel.listCategories(restaurantId, includeInactive);
    res.json({ categories });
  },

  async createCategory(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createCategorySchema, req.body);

    const category = await MenuModel.createCategory(req.user!.userId, restaurantId, body);
    res.status(201).json({ category });
  },

  async updateCategory(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const categoryId = parseUuidParam(req.params.categoryId, 'categoryId');
    const body = parseBody(updateCategorySchema, req.body);

    const category = await MenuModel.updateCategory(
      req.user!.userId,
      restaurantId,
      categoryId,
      body
    );
    if (!category) {
      throw new AppError(404, 'Menu category not found.', 'NOT_FOUND');
    }

    res.json({ category });
  },

  async deleteCategory(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const categoryId = parseUuidParam(req.params.categoryId, 'categoryId');

    const deactivated = await MenuModel.deactivateCategory(
      req.user!.userId,
      restaurantId,
      categoryId
    );
    if (!deactivated) {
      throw new AppError(404, 'Menu category not found.', 'NOT_FOUND');
    }

    res.status(204).send();
  },

  async listItems(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listItemsQuery, req.query);
    const { isMemberOrAdmin, isApproved } = await RestaurantModel.assertReadable(
      restaurantId,
      req.user
    );

    const usePublicView = isApproved && !(q.include_inactive && isMemberOrAdmin);
    const items = await MenuModel.listItems(restaurantId, q, { usePublicView });
    const itemIds = items.map((i) => i.menu_item_id);
    const images = await MenuModel.findImagesByItemIds(itemIds);

    res.json(formatMenuItemList(restaurantId, items, images));
  },

  async getItem(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const { isMemberOrAdmin } = await RestaurantModel.assertReadable(restaurantId, req.user);

    const item = await MenuModel.findItemById(restaurantId, menuItemId, isMemberOrAdmin);
    if (!item) {
      throw new AppError(404, 'Menu item not found.', 'NOT_FOUND');
    }

    const images = await MenuModel.findImagesByItemId(menuItemId);
    res.json(formatMenuItemDetail(restaurantId, menuItemId, item, images));
  },

  async createItem(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createItemSchema, req.body);

    const item = await MenuModel.createItem(req.user!.userId, restaurantId, body);
    res.status(201).json({ item: formatMenuItem(item) });
  },

  async updateItem(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const body = parseBody(updateItemSchema, req.body);

    if (req.restaurantMembership!.memberRole === 'RESTAURANT_STAFF') {
      const allowedKeys = Object.keys(body).every((k) => k === 'is_available');
      if (!allowedKeys || body.is_available === undefined) {
        throw new AppError(
          403,
          'Restaurant staff may only toggle menu item availability (is_available).',
          'FORBIDDEN'
        );
      }
    }

    const item = await MenuModel.updateItem(req.user!.userId, restaurantId, menuItemId, body);
    if (!item) {
      throw new AppError(404, 'Menu item not found.', 'NOT_FOUND');
    }

    res.json({ item: formatMenuItem(item) });
  },

  async deleteItem(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');

    const deleted = await MenuModel.softDeleteItem(req.user!.userId, restaurantId, menuItemId);
    if (!deleted) {
      throw new AppError(404, 'Menu item not found.', 'NOT_FOUND');
    }

    res.status(204).send();
  },

  async uploadItemImage(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');

    if (!req.file) {
      throw new AppError(400, 'Image file (field "image") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(uploadItemImageSchema, req.body);

    const exists = await MenuModel.itemExistsInRestaurant(menuItemId, restaurantId);
    if (!exists) {
      throw new AppError(404, 'Menu item not found.', 'NOT_FOUND');
    }

    const stored = await savePrivateFile('menu-item-images', req.file);
    try {
      const image = await MenuModel.addItemImage(req.user!.userId, menuItemId, {
        storageKey: stored.storageKey,
        caption: body.caption ?? null,
        displayOrder: body.display_order,
      });

      res.status(201).json({
        image: formatMenuItemImage(restaurantId, menuItemId, image),
      });
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  },

  async deleteItemImage(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    const storageKey = await MenuModel.deleteItemImage(
      req.user!.userId,
      restaurantId,
      menuItemId,
      imageId
    );
    if (!storageKey) {
      throw new AppError(404, 'Menu item image not found.', 'NOT_FOUND');
    }

    await deletePrivateFileQuietly(storageKey);
    res.status(204).send();
  },

  async downloadItemImageFile(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    await RestaurantModel.assertReadable(restaurantId, req.user);

    const storageKey = await MenuModel.findItemImageStorageKey(restaurantId, menuItemId, imageId);
    if (!storageKey) {
      throw new AppError(404, 'Menu item image not found.', 'NOT_FOUND');
    }

    await sendPrivateFile(res, storageKey);
  },
};
