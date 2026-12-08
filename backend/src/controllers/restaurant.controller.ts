import { Request, Response } from 'express';
import { validateOperatingHours } from '../config/policies';
import { withTransaction } from '../db/pool';
import { ReservationModel } from '../models/reservation.model';
import { RestaurantModel } from '../models/restaurant.model';
import { UserModel } from '../models/user.model';
import { hashPassword } from '../services/auth.service';
import {
  deletePrivateFileQuietly,
  savePrivateFile,
  sendPrivateFile,
} from '../services/storage.service';
import { AppError } from '../utils/errors';
import { parseBody, parseQuery, parseUuidParam } from '../utils/validation';
import {
  addStaffSchema,
  businessDocBodySchema,
  createClosureSchema,
  createRestaurantSchema,
  imageUploadBodySchema,
  listPublicRestaurantsQuery,
  replaceOperatingHoursSchema,
  updateRestaurantSchema,
  updateStaffSchema,
} from '../validators/restaurant.validator';
import {
  formatBusinessDocument,
  formatPublicRestaurantList,
  formatRestaurantDetail,
  formatRestaurantImage,
} from '../views/restaurant.view';

export const RestaurantController = {
  async listPublic(req: Request, res: Response): Promise<void> {
    const q = parseQuery(listPublicRestaurantsQuery, req.query);
    const { rows, total } = await RestaurantModel.listPublic(q);
    res.json(formatPublicRestaurantList(rows, q.page, q.limit, total));
  },

  async listMine(req: Request, res: Response): Promise<void> {
    const rows = await RestaurantModel.listByMemberUser(req.user!.userId);
    res.json({ restaurants: rows });
  },

  async create(req: Request, res: Response): Promise<void> {
    const body = parseBody(createRestaurantSchema, req.body);
    const created = await RestaurantModel.createWithOwnerMembership(req.user!.userId, body);
    res.status(201).json({ restaurant: created });
  },

  async getById(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    await RestaurantModel.assertReadable(restaurantId, req.user, {
      checkMembershipWhenApproved: false,
    });

    const detail = await RestaurantModel.findDetailById(restaurantId);
    res.json(formatRestaurantDetail(restaurantId, detail));
  },

  async update(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(updateRestaurantSchema, req.body);

    const updated = await RestaurantModel.update(req.user!.userId, restaurantId, body);
    if (!updated) {
      throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
    }

    res.json({ restaurant: updated });
  },

  async uploadImage(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    if (!req.file) {
      throw new AppError(400, 'Image file (field "image") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(imageUploadBodySchema, req.body);
    const stored = await savePrivateFile('restaurant-images', req.file);

    try {
      const image = await RestaurantModel.addImage(req.user!.userId, restaurantId, {
        storageKey: stored.storageKey,
        imageType: body.image_type,
        caption: body.caption ?? null,
        displayOrder: body.display_order,
      });

      res.status(201).json({
        image: formatRestaurantImage(restaurantId, image),
      });
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  },

  async deleteImage(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');

    const storageKey = await RestaurantModel.deactivateImage(
      req.user!.userId,
      restaurantId,
      imageId
    );
    if (!storageKey) {
      throw new AppError(404, 'Restaurant image not found.', 'NOT_FOUND');
    }

    await deletePrivateFileQuietly(storageKey);
    res.status(204).send();
  },

  async downloadImageFile(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const imageId = parseUuidParam(req.params.imageId, 'imageId');
    await RestaurantModel.assertReadable(restaurantId, req.user, {
      checkMembershipWhenApproved: false,
    });

    const storageKey = await RestaurantModel.findActiveImageStorageKey(restaurantId, imageId);
    if (!storageKey) {
      throw new AppError(404, 'Restaurant image not found.', 'NOT_FOUND');
    }

    await sendPrivateFile(res, storageKey);
  },

  async uploadBusinessDocument(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    if (!req.file) {
      throw new AppError(
        400,
        'Business document file (field "document") is required.',
        'FILE_REQUIRED'
      );
    }

    const body = parseBody(businessDocBodySchema, req.body);
    const stored = await savePrivateFile('business-documents', req.file);

    try {
      const doc = await RestaurantModel.addBusinessDocument(req.user!.userId, restaurantId, {
        documentType: body.document_type,
        storageKey: stored.storageKey,
        originalFilename: stored.originalFilename,
        mimeType: stored.mimeType,
      });

      res.status(201).json({
        business_document: formatBusinessDocument(restaurantId, doc),
      });
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  },

  async resubmit(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const updated = await RestaurantModel.resubmitRejected(req.user!.userId, restaurantId);
    if (!updated) {
      throw new AppError(
        400,
        'Only a REJECTED restaurant can be resubmitted for administrator review.',
        'INVALID_RESTAURANT_STATUS'
      );
    }
    res.json({ restaurant: updated });
  },

  async listBusinessDocuments(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    if (req.user!.role !== 'SYSTEM_ADMIN') {
      const member = await RestaurantModel.findActiveMembership(restaurantId, req.user!.userId, [
        'RESTAURANT_OWNER',
      ]);
      if (!member) {
        throw new AppError(
          403,
          'Only the restaurant owner or a system administrator may view business documents.',
          'FORBIDDEN'
        );
      }
    }

    const docs = await RestaurantModel.listBusinessDocuments(restaurantId);
    res.json({
      business_documents: docs.map((doc) => formatBusinessDocument(restaurantId, doc)),
    });
  },

  async downloadBusinessDocumentFile(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const documentId = parseUuidParam(req.params.documentId, 'documentId');

    if (req.user!.role !== 'SYSTEM_ADMIN') {
      const member = await RestaurantModel.findActiveMembership(restaurantId, req.user!.userId, [
        'RESTAURANT_OWNER',
      ]);
      if (!member) {
        throw new AppError(
          403,
          'Only the restaurant owner or a system administrator may download business documents.',
          'FORBIDDEN'
        );
      }
    }

    const doc = await RestaurantModel.findBusinessDocumentFile(restaurantId, documentId);
    if (!doc) {
      throw new AppError(404, 'Business document not found.', 'NOT_FOUND');
    }

    await sendPrivateFile(res, doc.storage_key, {
      mimeType: doc.mime_type,
      privateCache: true,
    });
  },

  async listOperatingHours(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    await RestaurantModel.assertReadable(restaurantId, req.user, {
      checkMembershipWhenApproved: false,
    });

    const rows = await RestaurantModel.listOperatingHours(restaurantId);
    res.json({ operating_hours: rows });
  },

  async replaceOperatingHours(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(replaceOperatingHoursSchema, req.body);

    const upcoming = await ReservationModel.listUpcomingActiveForRestaurant(restaurantId);
    let conflictCount = 0;
    for (const r of upcoming) {
      try {
        validateOperatingHours(new Date(r.starts_at), new Date(r.ends_at), body.hours);
      } catch {
        conflictCount += 1;
      }
    }
    if (conflictCount > 0) {
      throw new AppError(
        409,
        `Cannot apply these operating hours because ${conflictCount} upcoming active reservation(s) fall outside the proposed schedule. Please resolve or contact an administrator to intervene first.`,
        'ACTIVE_RESERVATIONS_CONFLICT'
      );
    }

    const updated = await RestaurantModel.replaceOperatingHours(
      req.user!.userId,
      restaurantId,
      body.hours
    );
    res.json({ operating_hours: updated });
  },

  async listClosures(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    await RestaurantModel.assertReadable(restaurantId, req.user, {
      checkMembershipWhenApproved: false,
    });

    const rows = await RestaurantModel.listClosures(restaurantId);
    res.json({ closures: rows });
  },

  async createClosure(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(createClosureSchema, req.body);

    const conflicts = await ReservationModel.countActiveOverlappingForRestaurant(
      restaurantId,
      body.starts_at,
      body.ends_at
    );
    if (conflicts > 0) {
      throw new AppError(
        409,
        `Cannot schedule this closure because ${conflicts} active reservation(s) overlap with the selected time window. Please resolve them or request admin intervention first.`,
        'ACTIVE_RESERVATIONS_CONFLICT'
      );
    }

    const closure = await RestaurantModel.createClosure(req.user!.userId, restaurantId, body);
    res.status(201).json({ closure });
  },

  async deleteClosure(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const closureId = parseUuidParam(req.params.closureId, 'closureId');

    const deleted = await RestaurantModel.deleteClosure(req.user!.userId, restaurantId, closureId);
    if (!deleted) {
      throw new AppError(404, 'Closure not found.', 'NOT_FOUND');
    }

    res.status(204).send();
  },

  async listStaff(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const rows = await RestaurantModel.listStaff(restaurantId);
    res.json({ staff: rows });
  },

  async addStaff(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(addStaffSchema, req.body);

    if (
      req.restaurantMembership!.memberRole === 'RESTAURANT_MANAGER' &&
      body.member_role !== 'RESTAURANT_STAFF'
    ) {
      throw new AppError(403, 'Only restaurant owners may add restaurant managers.', 'FORBIDDEN');
    }

    const created = await withTransaction(req.user!.userId, async (client) => {
      let targetUserId = body.user_id;

      if (targetUserId) {
        const existingUser = await UserModel.findActiveByIdForStaff(client, targetUserId);
        if (!existingUser || !existingUser.is_active) {
          throw new AppError(404, 'Target user account not found or inactive.', 'NOT_FOUND');
        }
        if (existingUser.role !== body.member_role) {
          throw new AppError(
            400,
            `Target user account role (${existingUser.role}) must match membership role (${body.member_role}).`,
            'ROLE_MISMATCH'
          );
        }
      } else {
        const passwordHash = await hashPassword(body.password!);
        const newUser = await UserModel.createUser(client, {
          role: body.member_role,
          email: body.email ? body.email.toLowerCase() : null,
          mobile_number: body.mobile_number ?? null,
          password_hash: passwordHash,
          first_name: body.first_name!,
          last_name: body.last_name!,
        });
        targetUserId = newUser.user_id;
      }

      return RestaurantModel.insertStaffMembership(client, {
        restaurantId,
        userId: targetUserId,
        memberRole: body.member_role,
        invitedBy: req.user!.userId,
      });
    });

    res.status(201).json({ membership: created });
  },

  async updateStaff(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const membershipId = parseUuidParam(req.params.membershipId, 'membershipId');
    const body = parseBody(updateStaffSchema, req.body);

    const updated = await withTransaction(req.user!.userId, async (client) => {
      const current = await RestaurantModel.findMembershipForUpdate(
        client,
        membershipId,
        restaurantId
      );
      if (!current) {
        throw new AppError(404, 'Staff membership not found.', 'NOT_FOUND');
      }

      if (current.member_role === 'RESTAURANT_OWNER') {
        throw new AppError(403, 'Restaurant owner membership cannot be modified here.', 'FORBIDDEN');
      }

      if (
        req.restaurantMembership!.memberRole === 'RESTAURANT_MANAGER' &&
        (current.member_role !== 'RESTAURANT_STAFF' ||
          (body.member_role && body.member_role !== 'RESTAURANT_STAFF'))
      ) {
        throw new AppError(403, 'Managers may only manage RESTAURANT_STAFF accounts.', 'FORBIDDEN');
      }

      if (body.member_role && body.member_role !== current.member_role) {
        const hasConflict = await RestaurantModel.hasConflictingActiveMembership(
          client,
          current.user_id,
          membershipId,
          body.member_role
        );
        if (hasConflict) {
          throw new AppError(
            409,
            'Cannot change member_role because user holds an active membership with a different role at another restaurant.',
            'ROLE_CONFLICT'
          );
        }

        await UserModel.updateRole(client, current.user_id, body.member_role);
      }

      return RestaurantModel.updateMembership(
        client,
        membershipId,
        body.is_active ?? null,
        body.member_role ?? null
      );
    });

    res.json({ membership: updated });
  },
};
