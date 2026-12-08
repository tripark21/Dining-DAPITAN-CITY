import { PoolClient } from 'pg';
import { OperatingHourRow } from '../config/policies';
import { query, withTransaction } from '../db/pool';
import { NotificationModel } from './notification.model';
import { AuthenticatedUser, RestaurantMemberRole, RestaurantStatus } from '../types/domain';
import { AppError } from '../utils/errors';
import { ListAdminRestaurantsQuery } from '../validators/admin.validator';
import {
  CreateClosureInput,
  CreateRestaurantInput,
  ListPublicRestaurantsQuery,
  OperatingHourItemInput,
  UpdateRestaurantInput,
} from '../validators/restaurant.validator';

export interface ActiveRestaurantMembership {
  membershipId: string;
  restaurantId: string;
  memberRole: RestaurantMemberRole;
  restaurantStatus?: RestaurantStatus;
}

export const RestaurantModel = {
  async findActiveMembership(
    restaurantId: string,
    userId: string,
    allowedRoles?: RestaurantMemberRole[]
  ): Promise<ActiveRestaurantMembership | null> {
    const result = await query<{
      membership_id: string;
      restaurant_id: string;
      member_role: RestaurantMemberRole;
      restaurant_status: RestaurantStatus;
    }>(
      `SELECT rm.membership_id, rm.restaurant_id, rm.member_role, r.status AS restaurant_status
       FROM restaurant_memberships rm
       JOIN users u ON u.user_id = rm.user_id
       JOIN restaurants r ON r.restaurant_id = rm.restaurant_id
       WHERE rm.restaurant_id = $1
         AND rm.user_id = $2
         AND rm.is_active = true
         AND u.is_active = true
         AND u.deleted_at IS NULL
         AND r.deleted_at IS NULL
         AND u.role = rm.member_role`,
      [restaurantId, userId]
    );

    const row = result.rows[0];
    if (!row) return null;
    if (allowedRoles && !allowedRoles.includes(row.member_role)) return null;

    return {
      membershipId: row.membership_id,
      restaurantId: row.restaurant_id,
      memberRole: row.member_role,
      restaurantStatus: row.restaurant_status,
    };
  },

  async assertReadable(
    restaurantId: string,
    user?: AuthenticatedUser,
    options: { checkMembershipWhenApproved?: boolean } = {}
  ): Promise<{ restaurant_id: string; status: string; isMemberOrAdmin: boolean; isApproved: boolean }> {
    const restRes = await query<{ restaurant_id: string; status: string }>(
      `SELECT restaurant_id, status FROM restaurants WHERE restaurant_id = $1 AND deleted_at IS NULL`,
      [restaurantId]
    );
    const rest = restRes.rows[0];
    if (!rest) {
      throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
    }

    const isApproved = rest.status === 'APPROVED';
    const checkMembershipWhenApproved = options.checkMembershipWhenApproved ?? true;

    let isMemberOrAdmin = false;
    if (user && (!isApproved || checkMembershipWhenApproved)) {
      if (user.role === 'SYSTEM_ADMIN') {
        isMemberOrAdmin = true;
      } else {
        const mem = await RestaurantModel.findActiveMembership(restaurantId, user.userId);
        isMemberOrAdmin = Boolean(mem);
      }
    }

    if (!isApproved && !isMemberOrAdmin) {
      throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
    }

    return {
      restaurant_id: rest.restaurant_id,
      status: rest.status,
      isMemberOrAdmin,
      isApproved,
    };
  },

  async listPublic(q: ListPublicRestaurantsQuery) {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (q.q) {
      params.push(`%${q.q}%`);
      conditions.push(
        `(v.restaurant_name ILIKE $${params.length} OR v.description ILIKE $${params.length})`
      );
    }
    if (q.barangay) {
      params.push(q.barangay);
      conditions.push(`lower(v.barangay) = lower($${params.length})`);
    }
    if (q.city) {
      params.push(q.city);
      conditions.push(`lower(v.city) = lower($${params.length})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (q.page - 1) * q.limit;

    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_public_restaurants v ${whereClause}`,
      params
    );

    const dataParams = [...params, q.limit, offset];
    const listRes = await query<
      {
        restaurant_id: string;
        average_rating: string;
        review_count: string;
        cover_image_id: string | null;
        operating_hours: Array<{
          day_of_week: number;
          opens_at: string;
          closes_at: string;
          is_closed: boolean;
        }>;
        upcoming_closures: Array<{
          closure_id: string;
          starts_at: string;
          ends_at: string;
          reason: string | null;
        }>;
      } & Record<string, unknown>
    >(
      `SELECT v.*,
              (SELECT ri.restaurant_image_id
               FROM restaurant_images ri
               WHERE ri.restaurant_id = v.restaurant_id AND ri.is_active = true AND ri.image_type = 'COVER'
               ORDER BY ri.display_order ASC, ri.created_at DESC
               LIMIT 1) AS cover_image_id,
              COALESCE(
                (SELECT json_agg(
                          json_build_object(
                            'day_of_week', oh.day_of_week,
                            'opens_at', oh.opens_at::text,
                            'closes_at', oh.closes_at::text,
                            'is_closed', oh.is_closed
                          )
                          ORDER BY oh.day_of_week ASC, oh.opens_at ASC
                        )
                 FROM restaurant_operating_hours oh
                 WHERE oh.restaurant_id = v.restaurant_id),
                '[]'::json
              ) AS operating_hours,
              COALESCE(
                (SELECT json_agg(
                          json_build_object(
                            'closure_id', rc.closure_id,
                            'starts_at', rc.starts_at,
                            'ends_at', rc.ends_at,
                            'reason', rc.reason
                          )
                          ORDER BY rc.starts_at ASC
                        )
                 FROM restaurant_closures rc
                 WHERE rc.restaurant_id = v.restaurant_id
                   AND rc.ends_at >= now()),
                '[]'::json
              ) AS upcoming_closures
       FROM vw_public_restaurants v
       ${whereClause}
       ORDER BY v.average_rating DESC, v.restaurant_name ASC
       LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
      dataParams
    );

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async listByMemberUser(userId: string) {
    const result = await query(
      `SELECT r.*, rm.membership_id, rm.member_role
       FROM restaurants r
       JOIN restaurant_memberships rm ON rm.restaurant_id = r.restaurant_id
       WHERE rm.user_id = $1 AND rm.is_active = true AND r.deleted_at IS NULL
       ORDER BY r.created_at DESC`,
      [userId]
    );
    return result.rows;
  },

  async createWithOwnerMembership(ownerId: string, input: CreateRestaurantInput) {
    return withTransaction(ownerId, async (client) => {
      const restRes = await client.query(
        `INSERT INTO restaurants
           (owner_user_id, restaurant_name, description, contact_number, email,
            address_line, barangay, city, province, latitude, longitude, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING')
         RETURNING *`,
        [
          ownerId,
          input.restaurant_name,
          input.description ?? null,
          input.contact_number ?? null,
          input.email ?? null,
          input.address_line,
          input.barangay ?? null,
          input.city,
          input.province,
          input.latitude ?? null,
          input.longitude ?? null,
        ]
      );
      const restaurant = restRes.rows[0];

      await client.query(
        `INSERT INTO restaurant_memberships (restaurant_id, user_id, member_role, is_active, invited_by)
         VALUES ($1, $2, 'RESTAURANT_OWNER', true, $2)`,
        [restaurant.restaurant_id, ownerId]
      );

      const ownerRes = await client.query<{ first_name: string; last_name: string }>(
        `SELECT first_name, last_name FROM users WHERE user_id = $1`,
        [ownerId]
      );
      const ownerName = ownerRes.rows[0]
        ? `${ownerRes.rows[0].first_name} ${ownerRes.rows[0].last_name}`.trim()
        : 'A restaurant owner';
      const location = [restaurant.barangay, restaurant.city].filter(Boolean).join(', ');

      await NotificationModel.notifySystemAdmins(client, {
        title: `New Restaurant Application: ${restaurant.restaurant_name}`,
        message: `${ownerName} registered "${restaurant.restaurant_name}"${location ? ` (${location})` : ''} and is awaiting administrator approval.`,
        notificationType: 'RESTAURANT_SUBMITTED',
        relatedEntityType: 'restaurants',
        relatedEntityId: restaurant.restaurant_id,
      });

      return restaurant;
    });
  },

  async findDetailById(restaurantId: string) {
    const [restRes, imagesRes, hoursRes, closuresRes, paymentMethodsRes, ratingRes] =
      await Promise.all([
        query(
          `SELECT restaurant_id, owner_user_id, restaurant_name, description, contact_number, email,
                  address_line, barangay, city, province, latitude, longitude, status,
                  approved_at, rejection_reason, created_at, updated_at
           FROM restaurants
           WHERE restaurant_id = $1 AND deleted_at IS NULL`,
          [restaurantId]
        ),
        query<{ restaurant_image_id: string } & Record<string, unknown>>(
          `SELECT restaurant_image_id, image_type, caption, display_order, created_at
           FROM restaurant_images
           WHERE restaurant_id = $1 AND is_active = true
           ORDER BY image_type ASC, display_order ASC, created_at ASC`,
          [restaurantId]
        ),
        query(
          `SELECT operating_hour_id, day_of_week, opens_at, closes_at, is_closed
           FROM restaurant_operating_hours
           WHERE restaurant_id = $1
           ORDER BY day_of_week ASC, opens_at ASC`,
          [restaurantId]
        ),
        query(
          `SELECT closure_id, starts_at, ends_at, reason
           FROM restaurant_closures
           WHERE restaurant_id = $1 AND ends_at >= now()
           ORDER BY starts_at ASC`,
          [restaurantId]
        ),
        query<
          { restaurant_payment_method_id: string; has_qr: boolean } & Record<string, unknown>
        >(
          `SELECT restaurant_payment_method_id, provider_name, account_name, account_number_masked,
                  payment_instructions, (qr_storage_key IS NOT NULL) AS has_qr, is_active
           FROM restaurant_payment_methods
           WHERE restaurant_id = $1 AND is_active = true
           ORDER BY created_at ASC`,
          [restaurantId]
        ),
        query<{ average_rating: string; review_count: string }>(
          `SELECT fn_restaurant_average_rating($1)::text AS average_rating,
                  (SELECT COUNT(*)::text FROM restaurant_reviews WHERE restaurant_id = $1 AND status = 'VISIBLE') AS review_count`,
          [restaurantId]
        ),
      ]);

    return {
      restaurant: restRes.rows[0],
      averageRating: ratingRes.rows[0]?.average_rating,
      reviewCount: ratingRes.rows[0]?.review_count,
      images: imagesRes.rows,
      operatingHours: hoursRes.rows,
      upcomingClosures: closuresRes.rows,
      paymentMethods: paymentMethodsRes.rows,
    };
  },

  async update(actorId: string, restaurantId: string, input: UpdateRestaurantInput) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query(
        `UPDATE restaurants
         SET restaurant_name = COALESCE($1, restaurant_name),
             description = COALESCE($2, description),
             contact_number = COALESCE($3, contact_number),
             email = COALESCE($4, email),
             address_line = COALESCE($5, address_line),
             barangay = COALESCE($6, barangay),
             city = COALESCE($7, city),
             province = COALESCE($8, province),
             latitude = COALESCE($9, latitude),
             longitude = COALESCE($10, longitude),
             updated_at = now()
         WHERE restaurant_id = $11 AND deleted_at IS NULL
         RETURNING *`,
        [
          input.restaurant_name ?? null,
          input.description ?? null,
          input.contact_number ?? null,
          input.email ?? null,
          input.address_line ?? null,
          input.barangay ?? null,
          input.city ?? null,
          input.province ?? null,
          input.latitude ?? null,
          input.longitude ?? null,
          restaurantId,
        ]
      );
      return result.rows[0] ?? null;
    });
  },

  async addImage(
    actorId: string,
    restaurantId: string,
    input: {
      storageKey: string;
      imageType: 'COVER' | 'GALLERY';
      caption: string | null;
      displayOrder: number;
    }
  ) {
    return withTransaction(actorId, async (client) => {
      const result = await client.query<
        { restaurant_image_id: string } & Record<string, unknown>
      >(
        `INSERT INTO restaurant_images (restaurant_id, storage_key, image_type, caption, display_order)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING restaurant_image_id, restaurant_id, image_type, caption, display_order, is_active, created_at`,
        [restaurantId, input.storageKey, input.imageType, input.caption, input.displayOrder]
      );
      return result.rows[0];
    });
  },

  async deactivateImage(
    actorId: string,
    restaurantId: string,
    imageId: string
  ): Promise<string | null> {
    return withTransaction(actorId, async (client) => {
      const result = await client.query<{ storage_key: string }>(
        `UPDATE restaurant_images SET is_active = false
         WHERE restaurant_image_id = $1 AND restaurant_id = $2 AND is_active = true
         RETURNING storage_key`,
        [imageId, restaurantId]
      );
      return result.rows[0]?.storage_key ?? null;
    });
  },

  async resubmitRejected(actorId: string, restaurantId: string) {
    return withTransaction(actorId, async (client) => {
      const res = await client.query(
        `UPDATE restaurants
         SET status = 'PENDING',
             rejection_reason = NULL,
             updated_at = now()
         WHERE restaurant_id = $1
           AND status = 'REJECTED'
           AND deleted_at IS NULL
         RETURNING *`,
        [restaurantId]
      );
      const updated = res.rows[0];
      if (!updated) return null;

      await NotificationModel.notifySystemAdmins(client, {
        title: `Restaurant Re-Submitted: ${updated.restaurant_name}`,
        message: `"${updated.restaurant_name}" updated their application and resubmitted for administrator review.`,
        notificationType: 'RESTAURANT_SUBMITTED',
        relatedEntityType: 'restaurants',
        relatedEntityId: restaurantId,
      });

      return updated;
    });
  },

  async findActiveImageStorageKey(restaurantId: string, imageId: string): Promise<string | null> {
    const result = await query<{ storage_key: string }>(
      `SELECT storage_key FROM restaurant_images
       WHERE restaurant_image_id = $1 AND restaurant_id = $2 AND is_active = true`,
      [imageId, restaurantId]
    );
    return result.rows[0]?.storage_key ?? null;
  },

  async addBusinessDocument(
    actorId: string,
    restaurantId: string,
    input: {
      documentType: string;
      storageKey: string;
      originalFilename: string;
      mimeType: string;
    }
  ) {
    return withTransaction(actorId, async (client) => {
      await client.query(
        `UPDATE restaurant_business_documents
         SET is_current = false
         WHERE restaurant_id = $1 AND lower(document_type) = lower($2) AND is_current = true`,
        [restaurantId, input.documentType]
      );

      const inserted = await client.query<
        { business_document_id: string } & Record<string, unknown>
      >(
        `INSERT INTO restaurant_business_documents
           (restaurant_id, document_type, storage_key, original_filename, mime_type, is_current)
         VALUES ($1, $2, $3, $4, $5, true)
         RETURNING business_document_id, restaurant_id, document_type, original_filename, mime_type, uploaded_at, is_current`,
        [
          restaurantId,
          input.documentType,
          input.storageKey,
          input.originalFilename,
          input.mimeType,
        ]
      );
      const restRes = await client.query<{ restaurant_name: string }>(
        `SELECT restaurant_name FROM restaurants WHERE restaurant_id = $1`,
        [restaurantId]
      );
      const restName = restRes.rows[0]?.restaurant_name || 'a restaurant';

      await NotificationModel.notifySystemAdmins(client, {
        title: `Business Permit Uploaded: ${restName}`,
        message: `A ${input.documentType.replace(/_/g, ' ')} document was uploaded for "${restName}" and is ready for review.`,
        notificationType: 'BUSINESS_DOCUMENT_UPLOADED',
        relatedEntityType: 'restaurants',
        relatedEntityId: restaurantId,
      });

      return inserted.rows[0];
    });
  },

  async listBusinessDocuments(restaurantId: string) {
    const result = await query<{ business_document_id: string } & Record<string, unknown>>(
      `SELECT business_document_id, restaurant_id, document_type, original_filename, mime_type, uploaded_at, is_current
       FROM restaurant_business_documents
       WHERE restaurant_id = $1
       ORDER BY uploaded_at DESC`,
      [restaurantId]
    );
    return result.rows;
  },

  async findBusinessDocumentFile(restaurantId: string, documentId: string) {
    const result = await query<{ storage_key: string; mime_type: string | null }>(
      `SELECT storage_key, mime_type FROM restaurant_business_documents
       WHERE business_document_id = $1 AND restaurant_id = $2`,
      [documentId, restaurantId]
    );
    return result.rows[0] ?? null;
  },

  async listOperatingHours(restaurantId: string) {
    const result = await query<OperatingHourRow & { operating_hour_id: string }>(
      `SELECT operating_hour_id, day_of_week, opens_at::text, closes_at::text, is_closed
       FROM restaurant_operating_hours
       WHERE restaurant_id = $1
       ORDER BY day_of_week ASC, opens_at ASC`,
      [restaurantId]
    );
    return result.rows;
  },

  async listOperatingHoursForValidation(
    client: PoolClient,
    restaurantId: string
  ): Promise<OperatingHourRow[]> {
    const hoursRes = await client.query<OperatingHourRow>(
      `SELECT day_of_week, opens_at::text, closes_at::text, is_closed
       FROM restaurant_operating_hours
       WHERE restaurant_id = $1`,
      [restaurantId]
    );
    return hoursRes.rows;
  },

  async replaceOperatingHours(
    actorId: string,
    restaurantId: string,
    hours: OperatingHourItemInput[]
  ) {
    return withTransaction(actorId, async (client) => {
      await client.query(`DELETE FROM restaurant_operating_hours WHERE restaurant_id = $1`, [
        restaurantId,
      ]);

      const insertedRows = [];
      for (const item of hours) {
        const resRow = await client.query(
          `INSERT INTO restaurant_operating_hours (restaurant_id, day_of_week, opens_at, closes_at, is_closed)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING operating_hour_id, day_of_week, opens_at, closes_at, is_closed`,
          [restaurantId, item.day_of_week, item.opens_at, item.closes_at, item.is_closed]
        );
        insertedRows.push(resRow.rows[0]);
      }
      return insertedRows;
    });
  },

  async listClosures(restaurantId: string) {
    const result = await query(
      `SELECT closure_id, restaurant_id, starts_at, ends_at, reason, created_at
       FROM restaurant_closures
       WHERE restaurant_id = $1
       ORDER BY starts_at DESC`,
      [restaurantId]
    );
    return result.rows;
  },

  async findOverlappingClosure(
    restaurantId: string,
    startsAt: string,
    endsAt: string,
    client?: PoolClient
  ): Promise<{ reason: string | null } | null> {
    const runner = client ? client.query.bind(client) : query;
    const res = await runner<{ reason: string | null }>(
      `SELECT reason FROM restaurant_closures
       WHERE restaurant_id = $1
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
       LIMIT 1`,
      [restaurantId, startsAt, endsAt]
    );
    return res.rows[0] ?? null;
  },

  async createClosure(actorId: string, restaurantId: string, input: CreateClosureInput) {
    return withTransaction(actorId, async (client) => {
      const inserted = await client.query(
        `INSERT INTO restaurant_closures (restaurant_id, starts_at, ends_at, reason, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING closure_id, restaurant_id, starts_at, ends_at, reason, created_by, created_at`,
        [restaurantId, input.starts_at, input.ends_at, input.reason ?? null, actorId]
      );
      return inserted.rows[0];
    });
  },

  async deleteClosure(actorId: string, restaurantId: string, closureId: string): Promise<boolean> {
    return withTransaction(actorId, async (client) => {
      const del = await client.query(
        `DELETE FROM restaurant_closures WHERE closure_id = $1 AND restaurant_id = $2`,
        [closureId, restaurantId]
      );
      return (del.rowCount ?? 0) > 0;
    });
  },

  async listStaff(restaurantId: string) {
    const result = await query(
      `SELECT rm.membership_id, rm.restaurant_id, rm.user_id, rm.member_role, rm.is_active, rm.created_at,
              u.email, u.mobile_number, u.first_name, u.last_name, u.role AS account_role, u.is_active AS user_is_active
       FROM restaurant_memberships rm
       JOIN users u ON u.user_id = rm.user_id
       WHERE rm.restaurant_id = $1 AND u.deleted_at IS NULL
       ORDER BY rm.created_at ASC`,
      [restaurantId]
    );
    return result.rows;
  },

  async insertStaffMembership(
    client: PoolClient,
    input: {
      restaurantId: string;
      userId: string;
      memberRole: RestaurantMemberRole;
      invitedBy: string;
    }
  ) {
    const memRes = await client.query(
      `INSERT INTO restaurant_memberships (restaurant_id, user_id, member_role, is_active, invited_by)
       VALUES ($1, $2, $3, true, $4)
       RETURNING membership_id, restaurant_id, user_id, member_role, is_active, created_at`,
      [input.restaurantId, input.userId, input.memberRole, input.invitedBy]
    );
    return memRes.rows[0];
  },

  async findMembershipForUpdate(client: PoolClient, membershipId: string, restaurantId: string) {
    const res = await client.query<{
      membership_id: string;
      user_id: string;
      member_role: RestaurantMemberRole;
      is_active: boolean;
    }>(
      `SELECT membership_id, user_id, member_role, is_active
       FROM restaurant_memberships
       WHERE membership_id = $1 AND restaurant_id = $2
       FOR UPDATE`,
      [membershipId, restaurantId]
    );
    return res.rows[0] ?? null;
  },

  async hasConflictingActiveMembership(
    client: PoolClient,
    userId: string,
    excludeMembershipId: string,
    nextRole: RestaurantMemberRole
  ): Promise<boolean> {
    const res = await client.query(
      `SELECT 1 FROM restaurant_memberships
       WHERE user_id = $1 AND membership_id <> $2 AND is_active = true AND member_role <> $3
       LIMIT 1`,
      [userId, excludeMembershipId, nextRole]
    );
    return Boolean(res.rowCount && res.rowCount > 0);
  },

  async updateMembership(
    client: PoolClient,
    membershipId: string,
    isActive: boolean | null,
    memberRole: RestaurantMemberRole | null
  ) {
    const updRes = await client.query(
      `UPDATE restaurant_memberships
       SET is_active = COALESCE($1, is_active),
           member_role = COALESCE($2, member_role)
       WHERE membership_id = $3
       RETURNING membership_id, restaurant_id, user_id, member_role, is_active, created_at`,
      [isActive, memberRole, membershipId]
    );
    return updRes.rows[0];
  },

  async listForAdmin(q: ListAdminRestaurantsQuery) {
    const params: unknown[] = [];
    const conditions: string[] = ['r.deleted_at IS NULL'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`r.status = $${params.length}`);
    }
    if (q.q) {
      params.push(`%${q.q}%`);
      conditions.push(
        `(r.restaurant_name ILIKE $${params.length} OR r.barangay ILIKE $${params.length})`
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const offset = (q.page - 1) * q.limit;

    const [countRes, listRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM restaurants r ${whereClause}`,
        params
      ),
      query(
        `SELECT r.*, u.first_name || ' ' || u.last_name AS owner_name, u.email AS owner_email
         FROM restaurants r
         JOIN users u ON u.user_id = r.owner_user_id
         ${whereClause}
         ORDER BY r.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, q.limit, offset]
      ),
    ]);

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async findForAdminDecision(client: PoolClient, restaurantId: string) {
    const res = await client.query<{
      restaurant_id: string;
      owner_user_id: string;
      restaurant_name: string;
    }>(
      `SELECT restaurant_id, owner_user_id, restaurant_name
       FROM restaurants WHERE restaurant_id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [restaurantId]
    );
    return res.rows[0] ?? null;
  },

  async businessDocumentExistsForRestaurant(
    client: PoolClient,
    businessDocumentId: string,
    restaurantId: string
  ): Promise<boolean> {
    const res = await client.query(
      `SELECT 1 FROM restaurant_business_documents
       WHERE business_document_id = $1 AND restaurant_id = $2`,
      [businessDocumentId, restaurantId]
    );
    return Boolean(res.rowCount && res.rowCount > 0);
  },

  async applyAdminDecision(
    client: PoolClient,
    input: {
      restaurantId: string;
      adminId: string;
      nextStatus: RestaurantStatus;
      decision: 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'REACTIVATED';
      businessDocumentId: string | null;
      remarks: string | null;
    }
  ) {
    const updRest = await client.query(
      `UPDATE restaurants
       SET status = $1::restaurant_status,
           approved_by = CASE WHEN $1 = 'APPROVED' THEN COALESCE(approved_by, $2::uuid) ELSE approved_by END,
           approved_at = CASE WHEN $1 = 'APPROVED' THEN COALESCE(approved_at, now()) ELSE approved_at END,
           rejection_reason = CASE WHEN $1 IN ('REJECTED', 'SUSPENDED') THEN $3 ELSE NULL END,
           updated_at = now()
       WHERE restaurant_id = $4
       RETURNING *`,
      [input.nextStatus, input.adminId, input.remarks, input.restaurantId]
    );

    const approvalRes = await client.query(
      `INSERT INTO restaurant_approvals
         (restaurant_id, business_document_id, reviewed_by, decision, remarks)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        input.restaurantId,
        input.businessDocumentId,
        input.adminId,
        input.decision,
        input.remarks,
      ]
    );

    return {
      restaurant: updRest.rows[0],
      approvalRecord: approvalRes.rows[0],
    };
  },
};
