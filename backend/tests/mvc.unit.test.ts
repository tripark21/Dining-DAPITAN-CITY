import http from 'node:http';
import { Socket } from 'node:net';
import { Express } from 'express';
import { Pool, PoolClient } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';

import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { getAllowedNextOrderStatuses } from '../src/controllers/order.controller';
import * as poolModule from '../src/db/pool';
import { AuditLogModel } from '../src/models/auditLog.model';
import { DeliveryAddressModel } from '../src/models/deliveryAddress.model';
import { MenuModel } from '../src/models/menu.model';
import { NotificationModel } from '../src/models/notification.model';
import { OrderModel } from '../src/models/order.model';
import { PaymentModel } from '../src/models/payment.model';
import { PaymentMethodModel } from '../src/models/paymentMethod.model';
import { ReservationModel } from '../src/models/reservation.model';
import { RestaurantModel } from '../src/models/restaurant.model';
import { ReviewModel } from '../src/models/review.model';
import { SystemModel } from '../src/models/system.model';
import { TableModel } from '../src/models/table.model';
import { UserModel } from '../src/models/user.model';
import { VerificationModel } from '../src/models/verification.model';
import { hashPassword, signAccessToken, signRefreshToken } from '../src/services/auth.service';
import * as storageService from '../src/services/storage.service';
import * as supabaseService from '../src/services/supabase.service';
import { AccountRole } from '../src/types/domain';
import { registerSchema } from '../src/validators/auth.validator';
import { createRestaurantReviewSchema } from '../src/validators/review.validator';
import { sanitizeAuditJson } from '../src/views/admin.view';
import { formatErrorResponse, formatPagination } from '../src/views/common.view';
import { formatOrderRecord } from '../src/views/order.view';
import { formatVerificationSummary } from '../src/views/verification.view';

const app = createApp();

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';
const UUID_5 = '55555555-5555-4555-8555-555555555555';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

/**
 * Dispatches an HTTP request directly through the Express application pipeline
 * in-memory (no TCP port binding required) while exercising full routing,
 * middleware, controllers, views, and error handling.
 */
async function dispatch(
  expressApp: Express,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: unknown;
    rawBody?: Buffer;
  }
): Promise<{ status: number; body: Record<string, any> }> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' });

    const req = new http.IncomingMessage(socket);
    req.method = options.method.toUpperCase();
    req.url = options.path;
    req.headers = { host: 'localhost' };

    if (options.headers) {
      for (const [k, v] of Object.entries(options.headers)) {
        req.headers[k.toLowerCase()] = v;
      }
    }

    let payload: Buffer | null = null;
    if (options.rawBody) {
      payload = options.rawBody;
      req.headers['content-length'] = String(payload.length);
    } else if (options.body !== undefined) {
      payload = Buffer.from(JSON.stringify(options.body), 'utf-8');
      req.headers['content-type'] = 'application/json';
      req.headers['content-length'] = String(payload.length);
    }

    const res = new http.ServerResponse(req);
    const chunks: Buffer[] = [];

    res.write = ((chunk: string | Buffer) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    }) as typeof res.write;

    const origEnd = res.end.bind(res);
    res.end = ((chunk?: string | Buffer) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const text = Buffer.concat(chunks).toString('utf-8');
      let parsed: Record<string, any> = {};
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = { raw: text };
        }
      }
      resolve({ status: res.statusCode, body: parsed });
      return origEnd();
    }) as typeof res.end;

    expressApp(req, res, (err: unknown) => {
      if (err) reject(err);
    });

    if (payload) {
      req.push(payload);
    }
    req.push(null);
  });
}

function buildMultipartBody(
  fields: Record<string, string>,
  file?: { fieldName: string; filename: string; contentType: string; content: Buffer }
): { contentType: string; buffer: Buffer } {
  const boundary = '----DapitanDineTestBoundary12345';
  const parts: Buffer[] = [];

  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        'utf-8'
      )
    );
  }

  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        'utf-8'
      )
    );
    parts.push(file.content);
    parts.push(Buffer.from('\r\n', 'utf-8'));
  }

  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf-8'));

  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    buffer: Buffer.concat(parts),
  };
}

const ALL_WEEK_OPEN_HOURS = [0, 1, 2, 3, 4, 5, 6].map((day_of_week) => ({
  day_of_week,
  opens_at: '00:00:00',
  closes_at: '23:59:00',
  is_closed: false,
}));

function mockAuthUser(userId: string, role: AccountRole, tokenVersion = 1) {
  const token = signAccessToken(userId, role, tokenVersion);
  vi.spyOn(UserModel, 'findActiveAuthUser').mockResolvedValue({
    userId,
    role,
    email: `${role.toLowerCase()}@example.com`,
    mobileNumber: '+639171234567',
    firstName: 'Test',
    lastName: role,
    tokenVersion,
  });
  return token;
}

function mockWithTransaction() {
  const fakeClient = {} as PoolClient;
  return vi.spyOn(poolModule, 'withTransaction').mockImplementation(async (_userId, fn) => {
    return fn(fakeClient);
  });
}

describe('MVC Architecture Unit & Route-Wiring Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('System routes -> SystemController -> SystemModel -> system.view', () => {
    it('returns health status formatted by system view', async () => {
      vi.spyOn(SystemModel, 'isSchemaReady').mockResolvedValue(true);

      const res = await dispatch(app, { method: 'GET', path: '/api/v1/health' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.service).toBe('dapitan-dine-backend');
      expect(res.body.schema_ready).toBe(true);
      expect(typeof res.body.timestamp).toBe('string');
    });

    it('returns public policies formatted by system view', async () => {
      const res = await dispatch(app, { method: 'GET', path: '/api/v1/policies' });
      expect(res.status).toBe(200);
      expect(res.body.policies).toBeDefined();
      expect(res.body.policies.reservation).toBeDefined();
      expect(res.body.policies.delivery).toBeDefined();
    });

    it('returns standardized 404 error envelope from common view', async () => {
      const res = await dispatch(app, { method: 'GET', path: '/api/v1/non-existent-route' });
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: {
          code: 'NOT_FOUND',
          message: 'Route GET /api/v1/non-existent-route not found.',
        },
      });
    });
  });

  describe('Auth MVC flow', () => {
    it('registers a customer with profile inside a transaction', async () => {
      mockWithTransaction();
      vi.spyOn(UserModel, 'createUser').mockResolvedValue({
        user_id: UUID_1,
        role: 'CUSTOMER',
        email: 'new@example.com',
        mobile_number: null,
        first_name: 'Ana',
        last_name: 'Cruz',
        is_active: true,
        created_at: '2026-12-05T00:00:00Z',
      });
      const profileSpy = vi.spyOn(UserModel, 'createCustomerProfile').mockResolvedValue(undefined);

      const res = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/auth/register',
        body: {
          role: 'CUSTOMER',
          email: 'New@Example.com',
          password: 'Password123!',
          first_name: 'Ana',
          last_name: 'Cruz',
        },
      });

      expect(res.status).toBe(201);
      expect(profileSpy).toHaveBeenCalledTimes(1);
      expect(res.body.user.email).toBe('new@example.com');
      expect(typeof res.body.access_token).toBe('string');
      expect(typeof res.body.refresh_token).toBe('string');
    });

    it('validates login input using auth validator', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/auth/login',
        body: { password: 'secret' },
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('authenticates active user and shapes login response without password_hash', async () => {
      const passwordHash = await hashPassword('ValidPass123!');
      vi.spyOn(UserModel, 'findByLoginIdentifier').mockResolvedValue({
        user_id: UUID_1,
        role: 'CUSTOMER',
        email: 'customer@example.com',
        mobile_number: '+639171234567',
        password_hash: passwordHash,
        first_name: 'Ana',
        last_name: 'Cruz',
        is_active: true,
      });
      const touchSpy = vi.spyOn(UserModel, 'touchLastLogin').mockResolvedValue(undefined);

      const res = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/auth/login',
        body: { email: 'customer@example.com', password: 'ValidPass123!' },
      });

      expect(res.status).toBe(200);
      expect(touchSpy).toHaveBeenCalledWith(UUID_1);
      expect(res.body.user.password_hash).toBeUndefined();
      expect(typeof res.body.access_token).toBe('string');
    });

    it('refreshes tokens and retrieves /auth/me profile summary', async () => {
      const refreshToken = signRefreshToken(UUID_1, 'CUSTOMER');
      vi.spyOn(UserModel, 'findActiveRoleById').mockResolvedValue({
        user_id: UUID_1,
        role: 'CUSTOMER',
      });

      const refreshRes = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/auth/refresh',
        body: { refresh_token: refreshToken },
      });
      expect(refreshRes.status).toBe(200);
      expect(typeof refreshRes.body.access_token).toBe('string');

      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      vi.spyOn(UserModel, 'findProfileDetails').mockResolvedValue({
        user: { user_id: UUID_1, role: 'CUSTOMER' },
        customerProfile: { city: 'Dapitan City' },
        latestVerification: { status: 'APPROVED' },
        restaurantMemberships: [],
      });

      const meRes = await dispatch(app, {
        method: 'GET',
        path: '/api/v1/auth/me',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(meRes.status).toBe(200);
      expect(meRes.body.customer_profile.city).toBe('Dapitan City');
      expect(meRes.body.latest_verification.status).toBe('APPROVED');
    });
  });

  describe('Verification MVC flow (Multer upload + rollback cleanup)', () => {
    it('uploads identity document and returns formatted download_url', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      vi.spyOn(VerificationModel, 'findLatestStatus').mockResolvedValue(null);
      vi.spyOn(storageService, 'savePrivateFile').mockResolvedValue({
        storageKey: 'identity-documents/mock.png',
        originalFilename: 'id.png',
        mimeType: 'image/png',
        fileSizeBytes: TINY_PNG.length,
      });
      vi.spyOn(VerificationModel, 'createDocumentAndPendingRecord').mockResolvedValue({
        identityDocument: {
          identity_document_id: UUID_2,
          customer_id: UUID_1,
          document_type: 'PhilSys ID',
          original_filename: 'id.png',
          mime_type: 'image/png',
          file_size_bytes: TINY_PNG.length,
          uploaded_at: '2026-12-05T00:00:00Z',
          is_current: true,
        },
        verificationRecord: {
          verification_record_id: UUID_3,
          status: 'PENDING',
        },
      });

      const form = buildMultipartBody(
        { document_type: 'PhilSys ID', document_number: '1234-5678' },
        { fieldName: 'document', filename: 'id.png', contentType: 'image/png', content: TINY_PNG }
      );

      const res = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/verifications/documents',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': form.contentType,
        },
        rawBody: form.buffer,
      });

      expect(res.status).toBe(201);
      expect(res.body.identity_document.download_url).toBe(
        `/api/v1/verifications/documents/${UUID_2}/file`
      );
      expect(res.body.verification_record.status).toBe('PENDING');
    });

    it('cleans up private file if DB persistence throws', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      vi.spyOn(VerificationModel, 'findLatestStatus').mockResolvedValue(null);
      vi.spyOn(storageService, 'savePrivateFile').mockResolvedValue({
        storageKey: 'identity-documents/rollback.png',
        originalFilename: 'id.png',
        mimeType: 'image/png',
        fileSizeBytes: TINY_PNG.length,
      });
      const cleanupSpy = vi
        .spyOn(storageService, 'deletePrivateFileQuietly')
        .mockResolvedValue(undefined);
      vi.spyOn(VerificationModel, 'createDocumentAndPendingRecord').mockRejectedValue(
        new Error('DB failure')
      );

      const form = buildMultipartBody(
        { document_type: 'Passport' },
        { fieldName: 'document', filename: 'id.png', contentType: 'image/png', content: TINY_PNG }
      );

      const res = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/verifications/documents',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': form.contentType,
        },
        rawBody: form.buffer,
      });

      expect(res.status).toBe(500);
      expect(cleanupSpy).toHaveBeenCalledWith('identity-documents/rollback.png');
    });
  });

  describe('Restaurant, Table, Menu & PaymentMethod nested MVC routes', () => {
    it('lists public restaurants with coerced numeric metrics and cover_image_url', async () => {
      vi.spyOn(RestaurantModel, 'listPublic').mockResolvedValue({
        rows: [
          {
            restaurant_id: UUID_1,
            restaurant_name: 'Sunset Grill',
            average_rating: '4.75',
            review_count: '12',
            cover_image_id: UUID_2,
          },
        ],
        total: 1,
      });

      const res = await dispatch(app, {
        method: 'GET',
        path: '/api/v1/restaurants?page=1&limit=10',
      });
      expect(res.status).toBe(200);
      expect(res.body.restaurants[0].average_rating).toBe(4.75);
      expect(res.body.restaurants[0].review_count).toBe(12);
      expect(res.body.restaurants[0].cover_image_url).toBe(
        `/api/v1/restaurants/${UUID_1}/images/${UUID_2}/file`
      );
      expect(res.body.pagination).toEqual({ page: 1, limit: 10, total: 1 });
    });

    it('restricts RESTAURANT_STAFF to toggling is_available on menu item PATCH', async () => {
      const token = mockAuthUser(UUID_1, 'RESTAURANT_STAFF');
      vi.spyOn(RestaurantModel, 'findActiveMembership').mockResolvedValue({
        membershipId: UUID_3,
        restaurantId: UUID_2,
        memberRole: 'RESTAURANT_STAFF',
      });

      const forbidden = await dispatch(app, {
        method: 'PATCH',
        path: `/api/v1/restaurants/${UUID_2}/menu/items/${UUID_4}`,
        headers: { Authorization: `Bearer ${token}` },
        body: { price: 999 },
      });
      expect(forbidden.status).toBe(403);

      vi.spyOn(MenuModel, 'updateItem').mockResolvedValue({
        menu_item_id: UUID_4,
        item_name: 'Kinilaw',
        price: '250.00',
        is_available: false,
      });

      const allowed = await dispatch(app, {
        method: 'PATCH',
        path: `/api/v1/restaurants/${UUID_2}/menu/items/${UUID_4}`,
        headers: { Authorization: `Bearer ${token}` },
        body: { is_available: false },
      });
      expect(allowed.status).toBe(200);
      expect(allowed.body.item.price).toBe(250);
      expect(allowed.body.item.is_available).toBe(false);
    });

    it('resolves mergeParams for nested menu items, tables, and payment methods', async () => {
      vi.spyOn(RestaurantModel, 'assertReadable').mockResolvedValue({
        restaurant_id: UUID_1,
        status: 'APPROVED',
        isMemberOrAdmin: false,
        isApproved: true,
      });
      vi.spyOn(MenuModel, 'listItems').mockResolvedValue([
        {
          menu_item_id: UUID_2,
          restaurant_id: UUID_1,
          item_name: 'Kinilaw',
          price: '245.50',
          average_rating: '4.9',
          review_count: '8',
        },
      ]);
      vi.spyOn(MenuModel, 'findImagesByItemIds').mockResolvedValue([
        {
          menu_item_image_id: UUID_3,
          menu_item_id: UUID_2,
          caption: 'Fresh catch',
          display_order: 0,
        },
      ]);

      const menuRes = await dispatch(app, {
        method: 'GET',
        path: `/api/v1/restaurants/${UUID_1}/menu/items`,
      });
      expect(menuRes.status).toBe(200);
      expect(menuRes.body.items[0].price).toBe(245.5);
      expect(menuRes.body.items[0].images[0].url).toBe(
        `/api/v1/restaurants/${UUID_1}/menu/items/${UUID_2}/images/${UUID_3}/file`
      );

      vi.spyOn(TableModel, 'listByRestaurant').mockResolvedValue([
        { table_id: UUID_2, table_code: 'T-01', capacity: 4, is_available: null },
      ]);
      vi.spyOn(TableModel, 'findImagesByTableIds').mockResolvedValue([]);

      const tableRes = await dispatch(app, {
        method: 'GET',
        path: `/api/v1/restaurants/${UUID_1}/tables`,
      });
      expect(tableRes.status).toBe(200);
      expect(tableRes.body.tables[0].table_code).toBe('T-01');

      vi.spyOn(PaymentMethodModel, 'listByRestaurant').mockResolvedValue([
        {
          restaurant_payment_method_id: UUID_2,
          restaurant_id: UUID_1,
          provider_name: 'GCash',
          account_name: 'Sunset Grill',
          account_number_masked: '0917***1234',
          payment_instructions: 'Upload screenshot',
          has_qr: true,
          is_active: true,
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        },
      ]);

      const pmRes = await dispatch(app, {
        method: 'GET',
        path: `/api/v1/restaurants/${UUID_1}/payment-methods`,
      });
      expect(pmRes.status).toBe(200);
      expect(pmRes.body.payment_methods[0].qr_url).toBe(
        `/api/v1/restaurants/${UUID_1}/payment-methods/${UUID_2}/qr`
      );
    });
  });

  describe('Reservation, Order & Payment MVC transactional workflows', () => {
    it('creates a reservation via sp_create_reservation and notifies restaurant members', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      mockWithTransaction();

      vi.spyOn(RestaurantModel, 'listOperatingHoursForValidation').mockResolvedValue(
        ALL_WEEK_OPEN_HOURS
      );
      vi.spyOn(RestaurantModel, 'findOverlappingClosure').mockResolvedValue(null);
      const spSpy = vi
        .spyOn(ReservationModel, 'callCreateReservation')
        .mockResolvedValue(UUID_4);
      vi.spyOn(ReservationModel, 'findDetailViewById').mockResolvedValue({
        reservation_id: UUID_4,
        restaurant_id: UUID_2,
        table_code: 'T-01',
        status: 'PENDING',
      });
      const notifySpy = vi
        .spyOn(NotificationModel, 'notifyRestaurantMembers')
        .mockResolvedValue(undefined);

      const start = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const end = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const res = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/reservations',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          restaurant_id: UUID_2,
          table_id: UUID_3,
          guest_count: 2,
          starts_at: start,
          ends_at: end,
        },
      });

      expect(res.status).toBe(201);
      expect(spSpy).toHaveBeenCalledTimes(1);
      expect(notifySpy).toHaveBeenCalledTimes(1);
      expect(res.body.reservation.reservation_id).toBe(UUID_4);
    });

    it('creates a DELIVERY order atomically via sp_create_order, items, delivery record & payment', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      mockWithTransaction();

      vi.spyOn(RestaurantModel, 'listOperatingHoursForValidation').mockResolvedValue(
        ALL_WEEK_OPEN_HOURS
      );
      vi.spyOn(RestaurantModel, 'findOverlappingClosure').mockResolvedValue(null);
      vi.spyOn(DeliveryAddressModel, 'findCityProvinceByCustomer').mockResolvedValue({
        city: 'Dapitan City',
        province: 'Zamboanga del Norte',
      });
      const spSpy = vi.spyOn(OrderModel, 'callCreateOrder').mockResolvedValue(UUID_4);
      vi.spyOn(OrderModel, 'insertOrderItem').mockResolvedValue({
        order_item_id: UUID_5,
        menu_item_id: UUID_3,
        quantity: 2,
        unit_price_snapshot: '150.00',
        line_total: '300.00',
      });
      vi.spyOn(OrderModel, 'findById').mockResolvedValue({
        order_id: UUID_4,
        order_number: 'ORD-001',
        restaurant_id: UUID_2,
        subtotal: '300.00',
        delivery_fee: '50.00',
        total_amount: '350.00',
      });
      vi.spyOn(OrderModel, 'insertDeliveryRecord').mockResolvedValue({
        delivery_record_id: UUID_5,
        status: 'PENDING',
      });
      vi.spyOn(PaymentModel, 'insertPayment').mockResolvedValue({
        payment_id: UUID_5,
        method_type: 'CASH',
        amount_expected: '350.00',
        amount_confirmed: null,
        status: 'UNPAID',
      });
      const notifySpy = vi
        .spyOn(NotificationModel, 'notifyRestaurantMembers')
        .mockResolvedValue(undefined);

      const res = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/orders',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          restaurant_id: UUID_2,
          order_type: 'TAKEOUT',
          fulfillment: 'DELIVERY',
          delivery_address_id: UUID_3,
          items: [{ menu_item_id: UUID_3, quantity: 2 }],
          payment_method_type: 'CASH',
        },
      });

      expect(res.status).toBe(201);
      expect(spSpy).toHaveBeenCalledTimes(1);
      expect(notifySpy).toHaveBeenCalledTimes(1);
      expect(res.body.order.subtotal).toBe(300);
      expect(res.body.order.delivery_fee).toBe(50);
      expect(res.body.order.total_amount).toBe(350);
      expect(res.body.items[0].line_total).toBe(300);
      expect(res.body.delivery_record.status).toBe('PENDING');
      expect(res.body.payment.amount_expected).toBe(350);
    });

    it('blocks TAKEOUT orders when the restaurant is closed today or under an active closure', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      mockWithTransaction();

      // Case 1: All days marked closed in operating hours
      vi.spyOn(RestaurantModel, 'listOperatingHoursForValidation').mockResolvedValue(
        [0, 1, 2, 3, 4, 5, 6].map((day_of_week) => ({
          day_of_week,
          opens_at: '09:00:00',
          closes_at: '21:00:00',
          is_closed: true,
        }))
      );
      const spSpy = vi.spyOn(OrderModel, 'callCreateOrder').mockResolvedValue(UUID_4);

      const closedDayRes = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/orders',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          restaurant_id: UUID_2,
          order_type: 'TAKEOUT',
          fulfillment: 'PICKUP',
          items: [{ menu_item_id: UUID_3, quantity: 1 }],
          payment_method_type: 'CASH',
        },
      });
      expect(closedDayRes.status).toBe(400);
      expect(closedDayRes.body.error.code).toBe('RESTAURANT_CLOSED');
      expect(spSpy).not.toHaveBeenCalled();

      // Case 2: Open hours but active scheduled temporary closure right now
      vi.spyOn(RestaurantModel, 'listOperatingHoursForValidation').mockResolvedValue(
        ALL_WEEK_OPEN_HOURS
      );
      vi.spyOn(RestaurantModel, 'findOverlappingClosure').mockResolvedValue({
        reason: 'Private holiday event',
      });

      const closureRes = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/orders',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          restaurant_id: UUID_2,
          order_type: 'TAKEOUT',
          fulfillment: 'PICKUP',
          items: [{ menu_item_id: UUID_3, quantity: 1 }],
          payment_method_type: 'CASH',
        },
      });
      expect(closureRes.status).toBe(400);
      expect(closureRes.body.error.code).toBe('RESTAURANT_CLOSED');
      expect(closureRes.body.error.message).toContain('Private holiday event');
      expect(spSpy).not.toHaveBeenCalled();
    });

    it('reviews payment proof via sp_review_payment_proof and notifies customer', async () => {
      const token = mockAuthUser(UUID_1, 'RESTAURANT_STAFF');
      mockWithTransaction();

      const spSpy = vi.spyOn(PaymentModel, 'callReviewPaymentProof').mockResolvedValue(undefined);
      vi.spyOn(PaymentModel, 'findPaymentAndOrderByProofId').mockResolvedValue({
        payment_id: UUID_2,
        customer_id: UUID_3,
        order_number: 'ORD-001',
        amount_expected: '350.00',
        amount_confirmed: '350.00',
        status: 'VERIFIED',
      });
      vi.spyOn(PaymentModel, 'findProofSummaryById').mockResolvedValue({
        payment_proof_id: UUID_4,
        status: 'VERIFIED',
      });
      const notifySpy = vi.spyOn(NotificationModel, 'create').mockResolvedValue(undefined);

      const res = await dispatch(app, {
        method: 'POST',
        path: `/api/v1/payments/proofs/${UUID_4}/review`,
        headers: { Authorization: `Bearer ${token}` },
        body: { approve: true, amount_confirmed: 350, remarks: 'Verified GCash ref' },
      });

      expect(res.status).toBe(200);
      expect(spSpy).toHaveBeenCalledTimes(1);
      expect(notifySpy).toHaveBeenCalledTimes(1);
      expect(res.body.payment.amount_confirmed).toBe(350);
      expect(res.body.proof.status).toBe('VERIFIED');
    });
  });

  describe('Protected customer & admin routes with middleware + models + views', () => {
    it('enforces auth & CUSTOMER role on delivery addresses and prevents deleting in-use address', async () => {
      const unauth = await dispatch(app, { method: 'GET', path: '/api/v1/delivery-addresses' });
      expect(unauth.status).toBe(401);

      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      vi.spyOn(DeliveryAddressModel, 'listByCustomerId').mockResolvedValue([
        { delivery_address_id: UUID_2, city: 'Dapitan City' },
      ]);

      const listRes = await dispatch(app, {
        method: 'GET',
        path: '/api/v1/delivery-addresses',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(listRes.status).toBe(200);
      expect(listRes.body.delivery_addresses).toHaveLength(1);

      mockWithTransaction();
      vi.spyOn(DeliveryAddressModel, 'isReferencedByOrders').mockResolvedValue(true);
      const delRes = await dispatch(app, {
        method: 'DELETE',
        path: `/api/v1/delivery-addresses/${UUID_2}`,
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(delRes.status).toBe(409);
      expect(delRes.body.error.code).toBe('ADDRESS_IN_USE');
    });

    it('lists notifications with unread_count via NotificationModel and notification.view', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      vi.spyOn(NotificationModel, 'listByUser').mockResolvedValue({
        unreadCount: 3,
        rows: [{ notification_id: UUID_2, title: 'Confirmed', is_read: false }],
        total: 1,
      });

      const res = await dispatch(app, {
        method: 'GET',
        path: '/api/v1/notifications',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      expect(res.body.unread_count).toBe(3);
      expect(res.body.notifications).toHaveLength(1);
    });

    it('lists public restaurant reviews via ReviewModel and review.view', async () => {
      vi.spyOn(ReviewModel, 'listRestaurantReviews').mockResolvedValue({
        averageRating: '4.5',
        rows: [{ restaurant_review_id: UUID_2, rating: 5 }],
        total: 1,
      });

      const res = await dispatch(app, {
        method: 'GET',
        path: `/api/v1/reviews/restaurants/${UUID_1}`,
      });
      expect(res.status).toBe(200);
      expect(res.body.average_rating).toBe(4.5);
      expect(res.body.reviews).toHaveLength(1);
    });

    it('enforces SYSTEM_ADMIN role on admin endpoints, redacts audit logs, and runs emergency cancel', async () => {
      const customerToken = mockAuthUser(UUID_1, 'CUSTOMER');
      const forbidden = await dispatch(app, {
        method: 'GET',
        path: '/api/v1/admin/audit-logs',
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      expect(forbidden.status).toBe(403);

      const adminToken = mockAuthUser(UUID_3, 'SYSTEM_ADMIN');
      vi.spyOn(AuditLogModel, 'list').mockResolvedValue({
        rows: [
          {
            audit_log_id: 1,
            table_name: 'users',
            operation: 'UPDATE',
            old_data: { email: 'a@b.com', password_hash: 'secret-old' },
            new_data: { email: 'a@b.com', password_hash: 'secret-new' },
          },
        ],
        total: 1,
      });

      const auditRes = await dispatch(app, {
        method: 'GET',
        path: '/api/v1/admin/audit-logs',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(auditRes.status).toBe(200);
      expect(auditRes.body.audit_logs[0].old_data.password_hash).toBe('[REDACTED]');
      expect(auditRes.body.audit_logs[0].new_data.password_hash).toBe('[REDACTED]');

      mockWithTransaction();
      const cancelSpSpy = vi
        .spyOn(AuditLogModel, 'callAdminEmergencyCancel')
        .mockResolvedValue(undefined);
      vi.spyOn(ReservationModel, 'findById').mockResolvedValue({
        reservation_id: UUID_4,
        customer_id: UUID_1,
        restaurant_id: UUID_2,
        status: 'CANCELLED',
      });
      vi.spyOn(OrderModel, 'adminCancelActiveDineInByReservation').mockResolvedValue([]);
      const notifyUserSpy = vi.spyOn(NotificationModel, 'create').mockResolvedValue(undefined);
      const notifyRestSpy = vi
        .spyOn(NotificationModel, 'notifyRestaurantMembers')
        .mockResolvedValue(undefined);

      const emergRes = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/admin/emergency-cancel',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          target: 'RESERVATION',
          record_id: UUID_4,
          reason: 'Typhoon safety closure',
        },
      });

      expect(emergRes.status).toBe(200);
      expect(cancelSpSpy).toHaveBeenCalledTimes(1);
      expect(notifyUserSpy).toHaveBeenCalledTimes(1);
      expect(notifyRestSpy).toHaveBeenCalledTimes(1);
      expect(emergRes.body.target).toBe('RESERVATION');
      expect(emergRes.body.record.status).toBe('CANCELLED');
    });
  });

  describe('Pure View, Validator, and Domain Workflow helpers', () => {
    it('enforces order status transitions by fulfillment type', () => {
      expect(getAllowedNextOrderStatuses('READY', 'DELIVERY')).toEqual(['OUT_FOR_DELIVERY']);
      expect(getAllowedNextOrderStatuses('READY', 'PICKUP')).toEqual(['COMPLETED']);
      expect(getAllowedNextOrderStatuses('PENDING', 'DINE_IN')).toEqual(['CONFIRMED', 'REJECTED']);
      expect(getAllowedNextOrderStatuses('COMPLETED', 'DELIVERY')).toEqual([]);
    });

    it('formats views cleanly', () => {
      expect(formatPagination(2, 20, 45)).toEqual({ page: 2, limit: 20, total: 45 });
      expect(formatErrorResponse('BAD', 'Oops')).toEqual({ error: { code: 'BAD', message: 'Oops' } });
      expect(sanitizeAuditJson({ password_hash: 'abc', name: 'x' })).toEqual({
        password_hash: '[REDACTED]',
        name: 'x',
      });
      expect(
        formatOrderRecord({ subtotal: '100.50', delivery_fee: '50.00', total_amount: '150.50' })
      ).toEqual({
        subtotal: 100.5,
        delivery_fee: 50,
        total_amount: 150.5,
      });
      expect(
        formatVerificationSummary(
          [{ identity_document_id: UUID_1 }],
          [{ status: 'APPROVED' }]
        )
      ).toEqual({
        is_verified: true,
        latest_verification: { status: 'APPROVED' },
        verification_history: [{ status: 'APPROVED' }],
        identity_documents: [
          {
            identity_document_id: UUID_1,
            download_url: `/api/v1/verifications/documents/${UUID_1}/file`,
          },
        ],
      });
    });

    it('validates schemas strictly', () => {
      expect(
        registerSchema.safeParse({
          password: 'Password123!',
          first_name: 'A',
          last_name: 'B',
        }).success
      ).toBe(false);

      expect(
        createRestaurantReviewSchema.safeParse({
          restaurant_id: UUID_1,
          reservation_id: UUID_2,
          order_id: UUID_3,
          rating: 5,
        }).success
      ).toBe(false);
    });
  });

  describe('Supabase Storage driver & Supavisor compatibility', () => {
    it('uploads, downloads via REST endpoint with RBAC headers, and deletes files using Supabase Storage', async () => {
      const originalDriver = env.storageDriver;
      const originalBucket = env.supabase.storageBucket;
      (env as { storageDriver: string }).storageDriver = 'supabase';
      env.supabase.storageBucket = 'dapitan-dine-private';

      const uploadMock = vi.fn().mockResolvedValue({ data: { path: 'ok' }, error: null });
      const downloadMock = vi.fn().mockResolvedValue({
        data: new Blob([TINY_PNG], { type: 'image/png' }),
        error: null,
      });
      const removeMock = vi.fn().mockResolvedValue({ data: [], error: null });
      const fromMock = vi.fn().mockReturnValue({
        upload: uploadMock,
        download: downloadMock,
        remove: removeMock,
      });

      vi.spyOn(supabaseService, 'getSupabaseAdminClient').mockReturnValue({
        storage: { from: fromMock },
      } as any);

      try {
        const stored = await storageService.savePrivateFile('identity-documents', {
          buffer: TINY_PNG,
          mimetype: 'image/png',
          originalname: 'id.png',
          size: TINY_PNG.length,
        } as Express.Multer.File);

        expect(fromMock).toHaveBeenCalledWith('dapitan-dine-private');
        expect(uploadMock).toHaveBeenCalledTimes(1);
        expect(stored.storageKey).toMatch(/^identity-documents\/.+\.png$/);

        // Stream private file through authenticated REST endpoint
        const token = mockAuthUser(UUID_1, 'CUSTOMER');
        vi.spyOn(VerificationModel, 'findDocumentFileById').mockResolvedValue({
          identity_document_id: UUID_2,
          customer_id: UUID_1,
          storage_key: stored.storageKey,
          original_filename: 'id.png',
          mime_type: 'image/png',
        });

        const downloadRes = await dispatch(app, {
          method: 'GET',
          path: `/api/v1/verifications/documents/${UUID_2}/file`,
          headers: { Authorization: `Bearer ${token}` },
        });
        expect(downloadRes.status).toBe(200);
        expect(downloadMock).toHaveBeenCalledWith(stored.storageKey);

        // Quiet cleanup on rollback
        await storageService.deletePrivateFileQuietly(stored.storageKey);
        expect(removeMock).toHaveBeenCalledWith([stored.storageKey]);
      } finally {
        (env as { storageDriver: string }).storageDriver = originalDriver;
        env.supabase.storageBucket = originalBucket;
      }
    });

    it('uses SET LOCAL search_path per query when dbPoolMode is transaction (Supavisor :6543)', async () => {
      const originalMode = env.dbPoolMode;
      (env as { dbPoolMode: string }).dbPoolMode = 'transaction';

      const executedSql: string[] = [];
      const fakeClient = {
        query: vi.fn(async (sql: string) => {
          executedSql.push(sql);
          return { rows: [{ ok: true }], rowCount: 1 };
        }),
        release: vi.fn(),
      };
      vi.spyOn(Pool.prototype, 'connect').mockResolvedValue(fakeClient as any);

      try {
        const res = await poolModule.query('SELECT 1 AS ok');
        expect(res.rows[0]).toEqual({ ok: true });
        expect(executedSql).toEqual([
          'BEGIN',
          'SET LOCAL search_path TO dapitan_dine, public, extensions',
          'SELECT 1 AS ok',
          'COMMIT',
        ]);
        expect(fakeClient.release).toHaveBeenCalledTimes(1);
      } finally {
        (env as { dbPoolMode: string }).dbPoolMode = originalMode;
        await poolModule.closePool();
      }
    });
  });

  describe('QA Security & Policy Hardening Regression Tests (P0 & P1)', () => {
    it('[P0-02] blocks RESTAURANT_STAFF and RESTAURANT_MANAGER from viewing business permits', async () => {
      const staffToken = mockAuthUser(UUID_1, 'RESTAURANT_STAFF');
      vi.spyOn(RestaurantModel, 'findActiveMembership').mockResolvedValue(null);

      const staffRes = await dispatch(app, {
        method: 'GET',
        path: `/api/v1/restaurants/${UUID_2}/business-documents`,
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      expect(staffRes.status).toBe(403);

      const mgrToken = mockAuthUser(UUID_3, 'RESTAURANT_MANAGER');
      const mgrRes = await dispatch(app, {
        method: 'GET',
        path: `/api/v1/restaurants/${UUID_2}/business-documents`,
        headers: { Authorization: `Bearer ${mgrToken}` },
      });
      expect(mgrRes.status).toBe(403);
    });

    it('[P0-03] blocks RESTAURANT_MANAGER from modifying restaurant payment accounts', async () => {
      const mgrToken = mockAuthUser(UUID_1, 'RESTAURANT_MANAGER');
      vi.spyOn(RestaurantModel, 'findActiveMembership').mockResolvedValue(null);

      const res = await dispatch(app, {
        method: 'POST',
        path: `/api/v1/restaurants/${UUID_2}/payment-methods`,
        headers: { Authorization: `Bearer ${mgrToken}` },
        body: { provider_name: 'GCash', account_name: 'Rogue', account_number_masked: '09170001111' },
      });
      expect(res.status).toBe(403);
    });

    it('[P0-04] enforces Dapitan City delivery coverage on address save & locks active-order addresses', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');

      const outOfArea = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/delivery-addresses',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          recipient_name: 'Ana Cruz',
          recipient_mobile: '09171234567',
          address_line: '123 Ayala Ave',
          city: 'Makati City',
          province: 'Metro Manila',
        },
      });
      expect(outOfArea.status).toBe(400);

      mockWithTransaction();
      vi.spyOn(DeliveryAddressModel, 'findByIdAndCustomerForUpdate').mockResolvedValue({
        delivery_address_id: UUID_2,
        city: 'Dapitan City',
        province: 'Zamboanga del Norte',
      });
      vi.spyOn(DeliveryAddressModel, 'isReferencedByActiveOrders').mockResolvedValue(true);

      const lockedEdit = await dispatch(app, {
        method: 'PATCH',
        path: `/api/v1/delivery-addresses/${UUID_2}`,
        headers: { Authorization: `Bearer ${token}` },
        body: { city: 'Dipolog City' },
      });
      expect(lockedEdit.status).toBe(409);
      expect(lockedEdit.body.error.code).toBe('ADDRESS_LOCKED_BY_ACTIVE_ORDER');
    });

    it('[P0-05] revokes stale JWTs via token_version and supports POST /auth/logout', async () => {
      const staleToken = signAccessToken(UUID_1, 'CUSTOMER', 1);
      vi.spyOn(UserModel, 'findActiveAuthUser').mockResolvedValue({
        userId: UUID_1,
        role: 'CUSTOMER',
        email: 'c@example.com',
        mobileNumber: null,
        firstName: 'Ana',
        lastName: 'Cruz',
        tokenVersion: 2,
      });

      const revokedRes = await dispatch(app, {
        method: 'GET',
        path: '/api/v1/auth/me',
        headers: { Authorization: `Bearer ${staleToken}` },
      });
      expect(revokedRes.status).toBe(401);
      expect(revokedRes.body.error.code).toBe('TOKEN_REVOKED');

      const freshToken = mockAuthUser(UUID_1, 'CUSTOMER', 2);
      const incSpy = vi.spyOn(UserModel, 'incrementTokenVersion').mockResolvedValue(3);
      const logoutRes = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/auth/logout',
        headers: { Authorization: `Bearer ${freshToken}` },
      });
      expect(logoutRes.status).toBe(200);
      expect(incSpy).toHaveBeenCalledWith(UUID_1);
    });

    it('[P0-06] requires payment_method_type on order creation & blocks preparing unpaid ONLINE orders', async () => {
      const custToken = mockAuthUser(UUID_1, 'CUSTOMER');
      const missingPayRes = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/orders',
        headers: { Authorization: `Bearer ${custToken}` },
        body: {
          restaurant_id: UUID_2,
          order_type: 'TAKEOUT',
          fulfillment: 'PICKUP',
          items: [{ menu_item_id: UUID_3, quantity: 1 }],
        },
      });
      expect(missingPayRes.status).toBe(400);
      expect(missingPayRes.body.error.code).toBe('VALIDATION_ERROR');

      const staffToken = mockAuthUser(UUID_3, 'RESTAURANT_STAFF');
      mockWithTransaction();
      vi.spyOn(OrderModel, 'findForUpdate').mockResolvedValue({
        order_id: UUID_4,
        order_number: 'ORD-99',
        restaurant_id: UUID_2,
        customer_id: UUID_1,
        fulfillment: 'PICKUP',
        status: 'CONFIRMED',
      });
      vi.spyOn(RestaurantModel, 'findActiveMembership').mockResolvedValue({
        membershipId: UUID_5,
        restaurantId: UUID_2,
        memberRole: 'RESTAURANT_STAFF',
        restaurantStatus: 'APPROVED',
      });
      vi.spyOn(PaymentModel, 'findLatestActiveForOrder').mockResolvedValue({
        payment_id: UUID_5,
        method_type: 'ONLINE',
        status: 'UNPAID',
      });

      const prepRes = await dispatch(app, {
        method: 'PATCH',
        path: `/api/v1/orders/${UUID_4}/status`,
        headers: { Authorization: `Bearer ${staffToken}` },
        body: { status: 'PREPARING' },
      });
      expect(prepRes.status).toBe(400);
      expect(prepRes.body.error.code).toBe('PAYMENT_NOT_VERIFIED');
    });

    it('[P1-02] blocks cash confirmation on CANCELLED orders', async () => {
      const staffToken = mockAuthUser(UUID_1, 'RESTAURANT_STAFF');
      mockWithTransaction();
      vi.spyOn(PaymentModel, 'findForCashConfirmation').mockResolvedValue({
        payment_id: UUID_4,
        restaurant_id: UUID_2,
        method_type: 'CASH',
        status: 'UNPAID',
        amount_expected: '250.00',
        customer_id: UUID_3,
        order_number: 'ORD-77',
        order_status: 'CANCELLED',
      });
      vi.spyOn(RestaurantModel, 'findActiveMembership').mockResolvedValue({
        membershipId: UUID_5,
        restaurantId: UUID_2,
        memberRole: 'RESTAURANT_STAFF',
        restaurantStatus: 'APPROVED',
      });

      const res = await dispatch(app, {
        method: 'POST',
        path: `/api/v1/payments/${UUID_4}/confirm-cash`,
        headers: { Authorization: `Bearer ${staffToken}` },
        body: { amount_confirmed: 250 },
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_ORDER_STATUS');
    });

    it('[P1-03] freezes operational mutations on SUSPENDED restaurants', async () => {
      const ownerToken = mockAuthUser(UUID_1, 'RESTAURANT_OWNER');
      vi.spyOn(RestaurantModel, 'findActiveMembership').mockResolvedValue({
        membershipId: UUID_3,
        restaurantId: UUID_2,
        memberRole: 'RESTAURANT_OWNER',
        restaurantStatus: 'SUSPENDED',
      });

      const res = await dispatch(app, {
        method: 'POST',
        path: `/api/v1/restaurants/${UUID_2}/menu/categories`,
        headers: { Authorization: `Bearer ${ownerToken}` },
        body: { category_name: 'Blocked Category' },
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('RESTAURANT_SUSPENDED');
    });

    it('[P1-05] fails closed on TAKEOUT orders when restaurant has 0 operating hours configured', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      mockWithTransaction();
      vi.spyOn(RestaurantModel, 'listOperatingHoursForValidation').mockResolvedValue([]);

      const res = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/orders',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          restaurant_id: UUID_2,
          order_type: 'TAKEOUT',
          fulfillment: 'PICKUP',
          items: [{ menu_item_id: UUID_3, quantity: 1 }],
          payment_method_type: 'CASH',
        },
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('RESTAURANT_CLOSED');
    });

    it('[P1-06] blocks duplicate verification uploads for PENDING or APPROVED customers before storage upload', async () => {
      const token = mockAuthUser(UUID_1, 'CUSTOMER');
      vi.spyOn(VerificationModel, 'findLatestStatus').mockResolvedValue('APPROVED');
      const saveSpy = vi.spyOn(storageService, 'savePrivateFile');

      const form = buildMultipartBody(
        { document_type: 'PhilSys ID' },
        { fieldName: 'document', filename: 'id.png', contentType: 'image/png', content: TINY_PNG }
      );

      const approvedRes = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/verifications/documents',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': form.contentType },
        rawBody: form.buffer,
      });
      expect(approvedRes.status).toBe(409);
      expect(approvedRes.body.error.code).toBe('ALREADY_VERIFIED');
      expect(saveSpy).not.toHaveBeenCalled();

      vi.spyOn(VerificationModel, 'findLatestStatus').mockResolvedValue('PENDING');
      const pendingRes = await dispatch(app, {
        method: 'POST',
        path: '/api/v1/verifications/documents',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': form.contentType },
        rawBody: form.buffer,
      });
      expect(pendingRes.status).toBe(409);
      expect(pendingRes.body.error.code).toBe('VERIFICATION_PENDING');
      expect(saveSpy).not.toHaveBeenCalled();
    });

    it('[P2-01] prevents staff from prematurely marking future reservations COMPLETED or NO_SHOW', async () => {
      const staffToken = mockAuthUser(UUID_1, 'RESTAURANT_STAFF');
      mockWithTransaction();
      const futureStart = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const futureEnd = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      vi.spyOn(ReservationModel, 'findForUpdate').mockResolvedValue({
        reservation_id: UUID_4,
        restaurant_id: UUID_2,
        customer_id: UUID_3,
        status: 'CONFIRMED',
        starts_at: futureStart,
        ends_at: futureEnd,
      });
      vi.spyOn(RestaurantModel, 'findActiveMembership').mockResolvedValue({
        membershipId: UUID_5,
        restaurantId: UUID_2,
        memberRole: 'RESTAURANT_STAFF',
        restaurantStatus: 'APPROVED',
      });

      const earlyComplete = await dispatch(app, {
        method: 'PATCH',
        path: `/api/v1/reservations/${UUID_4}/status`,
        headers: { Authorization: `Bearer ${staffToken}` },
        body: { status: 'COMPLETED' },
      });
      expect(earlyComplete.status).toBe(400);
      expect(earlyComplete.body.error.code).toBe('TOO_EARLY_TO_COMPLETE');

      const earlyNoShow = await dispatch(app, {
        method: 'PATCH',
        path: `/api/v1/reservations/${UUID_4}/status`,
        headers: { Authorization: `Bearer ${staffToken}` },
        body: { status: 'NO_SHOW' },
      });
      expect(earlyNoShow.status).toBe(400);
      expect(earlyNoShow.body.error.code).toBe('GRACE_PERIOD_ACTIVE');
    });
  });
});
