import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import request from 'supertest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configure fast test bcrypt & isolated temporary storage before importing compiled app
process.env.NODE_ENV = 'test';
process.env.BCRYPT_ROUNDS = '4';
const tempStorageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'dapitan-dine-storage-'));
process.env.STORAGE_ROOT = tempStorageRoot;

const { createApp } = await import('../dist/app.js');
const { closePool, getPool, withTransaction } = await import('../dist/db/pool.js');
const { hashPassword } = await import('../dist/services/auth.service.js');

const app = createApp();

// Minimal valid 1x1 PNG buffer for image/document upload tests
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

// Minimal valid PDF buffer
const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf-8');

describe('Dapitan Dine End-to-End Backend Integration Tests (PostgreSQL)', () => {
  let adminToken;
  let adminUserId;
  let ownerToken;
  let ownerUserId;
  let staffToken;
  let staffUserId;
  let customerToken;
  let customerUserId;
  let otherCustomerToken;

  let restaurantId;
  let businessDocId;
  let table1Id;
  let table2Id;
  let categoryId;
  let itemTunaId;
  let itemKinilawId;
  let gcashMethodId;
  let deliveryAddressId;
  let invalidDeliveryAddressId;

  let completedReservationId;
  let completedOrderId;
  let completedOrderItemId;
  let onlinePaymentId;
  let rejectedProofId;
  let verifiedProofId;
  let restaurantReviewId;

  before(async () => {
    const schemaPath = path.resolve(__dirname, '../../DAPITAN_DINE_UPDATED_DATABASE_SCHEMA.sql');
    const sql = await fs.readFile(schemaPath, 'utf-8');
    const pool = getPool();

    // Ensure clean schema for test database
    await pool.query('DROP SCHEMA IF EXISTS dapitan_dine CASCADE');
    await pool.query(sql);

    // Seed SYSTEM_ADMIN
    const adminHash = await hashPassword('AdminPass123!');
    const adminRes = await withTransaction(null, async (client) => {
      const r = await client.query(
        `INSERT INTO users (role, email, mobile_number, password_hash, first_name, last_name, is_active)
         VALUES ('SYSTEM_ADMIN', 'admin@dapitan.test', '+639170000001', $1, 'System', 'Admin', true)
         RETURNING user_id`,
        [adminHash]
      );
      return r.rows[0];
    });
    adminUserId = adminRes.user_id;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@dapitan.test', password: 'AdminPass123!' });
    assert.equal(loginRes.status, 200);
    adminToken = loginRes.body.access_token;
  });

  after(async () => {
    await closePool();
    await fs.rm(tempStorageRoot, { recursive: true, force: true });
  });

  it('1. Health check and configurable policies endpoints work', async () => {
    const health = await request(app).get('/api/v1/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    assert.equal(health.body.schema_ready, true);

    const policies = await request(app).get('/api/v1/policies');
    assert.equal(policies.status, 200);
    assert.equal(typeof policies.body.policies.reservation.min_duration_minutes, 'number');
    assert.ok(Array.isArray(policies.body.policies.delivery.allowed_cities));
  });

  it('2. Account registration, login, refresh, profile update, and RBAC enforcement', async () => {
    // Reject self-registration as SYSTEM_ADMIN
    const badRole = await request(app).post('/api/v1/auth/register').send({
      role: 'SYSTEM_ADMIN',
      email: 'hacker@dapitan.test',
      password: 'Password123!',
      first_name: 'Bad',
      last_name: 'Actor',
    });
    assert.equal(badRole.status, 400);

    // Register CUSTOMER
    const custReg = await request(app).post('/api/v1/auth/register').send({
      role: 'CUSTOMER',
      email: 'maria@dapitan.test',
      mobile_number: '+639171112222',
      password: 'Password123!',
      first_name: 'Maria',
      last_name: 'Santos',
      barangay: 'Dawo',
    });
    assert.equal(custReg.status, 201);
    customerToken = custReg.body.access_token;
    customerUserId = custReg.body.user.user_id;

    // Duplicate email -> 409
    const dupReg = await request(app).post('/api/v1/auth/register').send({
      role: 'CUSTOMER',
      email: 'MARIA@dapitan.test',
      password: 'Password123!',
      first_name: 'Maria',
      last_name: 'Clone',
    });
    assert.equal(dupReg.status, 409);

    // Register second customer for authorization boundary tests
    const otherReg = await request(app).post('/api/v1/auth/register').send({
      role: 'CUSTOMER',
      mobile_number: '+639173334444',
      password: 'Password123!',
      first_name: 'Pedro',
      last_name: 'Cruz',
    });
    assert.equal(otherReg.status, 201);
    otherCustomerToken = otherReg.body.access_token;

    // Register RESTAURANT_OWNER
    const ownerReg = await request(app).post('/api/v1/auth/register').send({
      role: 'RESTAURANT_OWNER',
      email: 'owner@dakakgrill.test',
      mobile_number: '+639175556666',
      password: 'Password123!',
      first_name: 'Jose',
      last_name: 'Rizalino',
    });
    assert.equal(ownerReg.status, 201);
    ownerToken = ownerReg.body.access_token;
    ownerUserId = ownerReg.body.user.user_id;

    // Refresh token works
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: custReg.body.refresh_token });
    assert.equal(refreshRes.status, 200);
    assert.ok(refreshRes.body.access_token);

    // GET /me & PATCH /me
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.customer_profile.city, 'Dapitan City');

    const patchMe = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ address_line: 'Sunset Blvd, Dawo' });
    assert.equal(patchMe.status, 200);
    assert.equal(patchMe.body.customer_profile.address_line, 'Sunset Blvd, Dawo');

    // RBAC: customer cannot hit admin endpoints
    const forbiddenAdmin = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(forbiddenAdmin.status, 403);
  });

  it('3. Restaurant onboarding, private business permit, admin approval, hours, closures, staff', async () => {
    // Owner creates restaurant (PENDING)
    const createRest = await request(app)
      .post('/api/v1/restaurants')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        restaurant_name: 'Dapitan Sunset Grill',
        description: 'Fresh seafood by the bay',
        contact_number: '+639175556666',
        address_line: 'Rizal Boulevard',
        barangay: 'Dawo',
        city: 'Dapitan City',
        province: 'Zamboanga del Norte',
      });
    assert.equal(createRest.status, 201);
    restaurantId = createRest.body.restaurant.restaurant_id;
    assert.equal(createRest.body.restaurant.status, 'PENDING');

    // Pending restaurant is NOT listed publicly
    const pubBefore = await request(app).get('/api/v1/restaurants');
    assert.equal(pubBefore.status, 200);
    assert.equal(pubBefore.body.restaurants.length, 0);

    // Upload cover image & private business permit
    const coverUpload = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/images`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('image_type', 'COVER')
      .field('caption', 'Bayfront view')
      .attach('image', TINY_PNG, { filename: 'cover.png', contentType: 'image/png' });
    assert.equal(coverUpload.status, 201);

    const permitUpload = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/business-documents`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('document_type', 'Mayor Permit')
      .attach('document', TINY_PDF, { filename: 'permit.pdf', contentType: 'application/pdf' });
    assert.equal(permitUpload.status, 201);
    businessDocId = permitUpload.body.business_document.business_document_id;

    // Customer CANNOT download private business permit
    const custPermitDenied = await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/business-documents/${businessDocId}/file`)
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(custPermitDenied.status, 403);

    // Admin CAN download private business permit
    const adminPermitOk = await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/business-documents/${businessDocId}/file`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminPermitOk.status, 200);

    // Admin approves restaurant
    const approveRest = await request(app)
      .post(`/api/v1/admin/restaurants/${restaurantId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'APPROVED',
        business_document_id: businessDocId,
        remarks: 'Business permit verified and approved.',
      });
    assert.equal(approveRest.status, 200);
    assert.equal(approveRest.body.restaurant.status, 'APPROVED');

    // Now visible in vw_public_restaurants
    const pubAfter = await request(app).get('/api/v1/restaurants?q=Sunset');
    assert.equal(pubAfter.status, 200);
    assert.equal(pubAfter.body.restaurants.length, 1);
    assert.ok(pubAfter.body.restaurants[0].cover_image_url);

    // Configure operating hours (open every day 08:00-22:00)
    const hours = Array.from({ length: 7 }, (_, d) => ({
      day_of_week: d,
      opens_at: '08:00',
      closes_at: '22:00',
      is_closed: false,
    }));
    const hoursRes = await request(app)
      .put(`/api/v1/restaurants/${restaurantId}/operating-hours`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ hours });
    assert.equal(hoursRes.status, 200);
    assert.equal(hoursRes.body.operating_hours.length, 7);

    // Owner adds a RESTAURANT_STAFF account
    const staffAdd = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        member_role: 'RESTAURANT_STAFF',
        email: 'staff@dakakgrill.test',
        password: 'StaffPassword123!',
        first_name: 'Ana',
        last_name: 'Server',
      });
    assert.equal(staffAdd.status, 201);
    staffUserId = staffAdd.body.membership.user_id;

    const staffLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'staff@dakakgrill.test', password: 'StaffPassword123!' });
    assert.equal(staffLogin.status, 200);
    staffToken = staffLogin.body.access_token;
  });

  it('4. Tables, menu categories, menu items, payment methods, and staff RBAC', async () => {
    // Create tables
    const t1 = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/tables`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ table_code: 'T1', capacity: 4, table_type: 'Seaview' });
    assert.equal(t1.status, 201);
    table1Id = t1.body.table.table_id;

    const t2 = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/tables`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ table_code: 'T2', capacity: 2, table_type: 'Indoor' });
    assert.equal(t2.status, 201);
    table2Id = t2.body.table.table_id;

    // Create menu category & items
    const cat = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/menu/categories`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ category_name: 'Seafood Specials', display_order: 1 });
    assert.equal(cat.status, 201);
    categoryId = cat.body.category.category_id;

    const tuna = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/menu/items`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category_id: categoryId,
        item_name: 'Grilled Tuna Panga',
        price: 250.0,
        is_available: true,
      });
    assert.equal(tuna.status, 201);
    itemTunaId = tuna.body.item.menu_item_id;

    const kinilaw = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/menu/items`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category_id: categoryId,
        item_name: 'Dapitan Kinilaw',
        price: 180.0,
        is_available: true,
      });
    assert.equal(kinilaw.status, 201);
    itemKinilawId = kinilaw.body.item.menu_item_id;

    // Staff CANNOT edit price (403), CAN toggle is_available
    const staffPriceDenied = await request(app)
      .patch(`/api/v1/restaurants/${restaurantId}/menu/items/${itemTunaId}`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ price: 999 });
    assert.equal(staffPriceDenied.status, 403);

    const staffToggleOk = await request(app)
      .patch(`/api/v1/restaurants/${restaurantId}/menu/items/${itemTunaId}`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ is_available: true });
    assert.equal(staffToggleOk.status, 200);

    // Owner configures GCash payment method with QR image
    const pmRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payment-methods`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('provider_name', 'GCash')
      .field('account_name', 'Dapitan Sunset Grill')
      .field('account_number_masked', '0917****666')
      .attach('qr_image', TINY_PNG, { filename: 'gcash-qr.png', contentType: 'image/png' });
    assert.equal(pmRes.status, 201);
    gcashMethodId = pmRes.body.payment_method.restaurant_payment_method_id;
    assert.ok(pmRes.body.payment_method.qr_url);
  });

  it('5. Customer identity verification gate, private ID download, and approval workflow', async () => {
    // Compute a valid future dining slot (tomorrow 12:00 - 13:30 Asia/Manila = 04:00 - 05:30 UTC)
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const yyyy = tomorrow.getUTCFullYear();
    const mm = String(tomorrow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(tomorrow.getUTCDate()).padStart(2, '0');
    const startsAt = `${yyyy}-${mm}-${dd}T12:00:00+08:00`;
    const endsAt = `${yyyy}-${mm}-${dd}T13:30:00+08:00`;

    // Unverified customer CANNOT reserve (sp_create_reservation raises exception -> 403)
    const unverifiedRes = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        table_id: table1Id,
        guest_count: 2,
        starts_at: startsAt,
        ends_at: endsAt,
      });
    assert.equal(unverifiedRes.status, 403);

    // Customer uploads ID document
    const idUpload1 = await request(app)
      .post('/api/v1/verifications/documents')
      .set('Authorization', `Bearer ${customerToken}`)
      .field('document_type', 'National ID')
      .field('document_number', 'PHL-1234-5678-9012')
      .attach('document', TINY_PNG, { filename: 'id-front.png', contentType: 'image/png' });
    assert.equal(idUpload1.status, 201);
    const docId1 = idUpload1.body.identity_document.identity_document_id;
    const verId1 = idUpload1.body.verification_record.verification_record_id;

    // Another customer CANNOT download Maria's identity document
    const otherDenied = await request(app)
      .get(`/api/v1/verifications/documents/${docId1}/file`)
      .set('Authorization', `Bearer ${otherCustomerToken}`);
    assert.equal(otherDenied.status, 403);

    // Maria & Admin CAN download it
    const selfOk = await request(app)
      .get(`/api/v1/verifications/documents/${docId1}/file`)
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(selfOk.status, 200);

    const adminOk = await request(app)
      .get(`/api/v1/verifications/documents/${docId1}/file`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminOk.status, 200);

    // Admin requests resubmission, customer uploads clearer ID, admin approves
    const resub = await request(app)
      .post(`/api/v1/admin/verifications/${verId1}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'RESUBMISSION_REQUIRED', review_remarks: 'Image was blurry, please reupload.' });
    assert.equal(resub.status, 200);

    const idUpload2 = await request(app)
      .post('/api/v1/verifications/documents')
      .set('Authorization', `Bearer ${customerToken}`)
      .field('document_type', 'National ID')
      .attach('document', TINY_PNG, { filename: 'id-clear.png', contentType: 'image/png' });
    assert.equal(idUpload2.status, 201);
    const verId2 = idUpload2.body.verification_record.verification_record_id;

    const approveVer = await request(app)
      .post(`/api/v1/admin/verifications/${verId2}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED', review_remarks: 'Identity verified cleanly.' });
    assert.equal(approveVer.status, 200);
    assert.equal(approveVer.body.verification_record.status, 'APPROVED');
  });

  it('6. Reservations: sp_create_reservation, overlap exclusion, cancel policy, staff transitions, admin emergency cancel', async () => {
    const day2 = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const dStr = `${day2.getUTCFullYear()}-${String(day2.getUTCMonth() + 1).padStart(2, '0')}-${String(day2.getUTCDate()).padStart(2, '0')}`;
    const start1 = `${dStr}T12:00:00+08:00`;
    const end1 = `${dStr}T13:30:00+08:00`;

    // Exceeding capacity (T2 has cap 2) -> rejected
    const overCap = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        table_id: table2Id,
        guest_count: 5,
        starts_at: start1,
        ends_at: end1,
      });
    assert.equal(overCap.status, 400);

    // Create valid reservation on T1
    const res1 = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        table_id: table1Id,
        guest_count: 4,
        starts_at: start1,
        ends_at: end1,
        customer_notes: 'Window seat please',
      });
    assert.equal(res1.status, 201);
    const pendingResId = res1.body.reservation.reservation_id;

    // Overlapping booking on T1 -> 409 Conflict
    const overlap = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        table_id: table1Id,
        guest_count: 2,
        starts_at: `${dStr}T12:30:00+08:00`,
        ends_at: `${dStr}T14:00:00+08:00`,
      });
    assert.equal(overlap.status, 409);

    // Table availability endpoint reflects T1 unavailable, T2 available
    const avail = await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/tables`)
      .query({ starts_at: start1, ends_at: end1 });
    assert.equal(avail.status, 200);
    const t1State = avail.body.tables.find((t) => t.table_id === table1Id);
    const t2State = avail.body.tables.find((t) => t.table_id === table2Id);
    assert.equal(t1State.is_available, false);
    assert.equal(t2State.is_available, true);

    // Customer cancels own PENDING reservation -> succeeds and frees T1
    const cancelPending = await request(app)
      .post(`/api/v1/reservations/${pendingResId}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Changed dining schedule' });
    assert.equal(cancelPending.status, 200);
    assert.equal(cancelPending.body.reservation.status, 'CANCELLED');

    // Re-book same slot on T1 -> now succeeds!
    const res2 = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        table_id: table1Id,
        guest_count: 3,
        starts_at: start1,
        ends_at: end1,
      });
    assert.equal(res2.status, 201);
    completedReservationId = res2.body.reservation.reservation_id;

    // Staff confirms reservation
    const confirmRes = await request(app)
      .patch(`/api/v1/reservations/${completedReservationId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'CONFIRMED' });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.body.reservation.status, 'CONFIRMED');

    // Customer CANNOT cancel a CONFIRMED reservation (trigger + SP guard!)
    const cancelConfirmedDenied = await request(app)
      .post(`/api/v1/reservations/${completedReservationId}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Trying to cancel confirmed' });
    assert.equal(cancelConfirmedDenied.status, 403);

    // Book T2, confirm it, then Admin emergency-cancels it via sp_admin_emergency_cancel
    const res3 = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        table_id: table2Id,
        guest_count: 2,
        starts_at: start1,
        ends_at: end1,
      });
    assert.equal(res3.status, 201);
    const emergencyResId = res3.body.reservation.reservation_id;

    await request(app)
      .patch(`/api/v1/reservations/${emergencyResId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'CONFIRMED' });

    const emergCancel = await request(app)
      .post('/api/v1/admin/emergency-cancel')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        target: 'RESERVATION',
        record_id: emergencyResId,
        reason: 'Severe typhoon warning issued for Dapitan City',
      });
    assert.equal(emergCancel.status, 200);
    assert.equal(emergCancel.body.record.status, 'CANCELLED');
    assert.equal(emergCancel.body.record.admin_intervened_by, adminUserId);
  });

  it('7. Orders: dine-in pre-order, delivery coverage policy, price snapshot immutability, state machine, delivery tracking', async () => {
    // Save valid Dapitan City delivery address + out-of-coverage address
    const addr1 = await request(app)
      .post('/api/v1/delivery-addresses')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        recipient_name: 'Maria Santos',
        recipient_mobile: '+639171112222',
        address_line: '123 Sunset Blvd',
        barangay: 'Dawo',
        city: 'Dapitan City',
        province: 'Zamboanga del Norte',
      });
    assert.equal(addr1.status, 201);
    deliveryAddressId = addr1.body.delivery_address.delivery_address_id;

    const addrOut = await request(app)
      .post('/api/v1/delivery-addresses')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        recipient_name: 'Far Away',
        recipient_mobile: '+639179999999',
        address_line: '999 Highway',
        city: 'Manila',
        province: 'Metro Manila',
      });
    assert.equal(addrOut.status, 201);
    invalidDeliveryAddressId = addrOut.body.delivery_address.delivery_address_id;

    // Out-of-coverage delivery order rejected by policy
    const badDelivery = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        order_type: 'TAKEOUT',
        fulfillment: 'DELIVERY',
        delivery_address_id: invalidDeliveryAddressId,
        items: [{ menu_item_id: itemTunaId, quantity: 1 }],
      });
    assert.equal(badDelivery.status, 400);

    // Valid Dine-in pre-order attached to confirmed reservation (2x Tuna 250 + 1x Kinilaw 180 = 680)
    const dineInOrder = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        order_type: 'DINE_IN',
        fulfillment: 'DINE_IN',
        reservation_id: completedReservationId,
        items: [
          { menu_item_id: itemTunaId, quantity: 2, special_instructions: 'Extra calamansi' },
          { menu_item_id: itemKinilawId, quantity: 1 },
        ],
        payment_method_type: 'ONLINE',
        restaurant_payment_method_id: gcashMethodId,
      });
    assert.equal(dineInOrder.status, 201);
    assert.equal(dineInOrder.body.order.subtotal, 680);
    assert.equal(dineInOrder.body.order.total_amount, 680);
    assert.equal(dineInOrder.body.payment.amount_expected, 680);
    completedOrderId = dineInOrder.body.order.order_id;
    completedOrderItemId = dineInOrder.body.items[0].order_item_id;
    onlinePaymentId = dineInOrder.body.payment.payment_id;

    // Update menu price AFTER order creation -> order snapshot remains 250.00!
    await request(app)
      .patch(`/api/v1/restaurants/${restaurantId}/menu/items/${itemTunaId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ price: 320.0 });

    const fetchedOrder = await request(app)
      .get(`/api/v1/orders/${completedOrderId}`)
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(fetchedOrder.status, 200);
    assert.equal(fetchedOrder.body.items[0].unit_price_snapshot, 250);
    assert.equal(fetchedOrder.body.order.total_amount, 680);

    // Valid Takeout DELIVERY order inside Dapitan City (1x Kinilaw 180 + 50 delivery fee = 230)
    const delOrderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        order_type: 'TAKEOUT',
        fulfillment: 'DELIVERY',
        delivery_address_id: deliveryAddressId,
        items: [{ menu_item_id: itemKinilawId, quantity: 1 }],
        payment_method_type: 'CASH',
      });
    assert.equal(delOrderRes.status, 201);
    assert.equal(delOrderRes.body.order.delivery_fee, 50);
    assert.equal(delOrderRes.body.order.total_amount, 230);
    assert.equal(delOrderRes.body.delivery_record.status, 'PENDING');
    const delOrderId = delOrderRes.body.order.order_id;
    const cashPaymentId = delOrderRes.body.payment.payment_id;

    // Staff confirms exact full CASH payment
    const confirmCash = await request(app)
      .post(`/api/v1/payments/${cashPaymentId}/confirm-cash`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ amount_confirmed: 230, remarks: 'Received exact cash on delivery' });
    assert.equal(confirmCash.status, 200);
    assert.equal(confirmCash.body.payment.status, 'CASH_RECEIVED');

    // Invalid jump PENDING -> COMPLETED rejected
    const badJump = await request(app)
      .patch(`/api/v1/orders/${delOrderId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'COMPLETED' });
    assert.equal(badJump.status, 400);

    // Progress DELIVERY order & delivery_records cleanly
    for (const st of ['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED']) {
      const r = await request(app)
        .patch(`/api/v1/orders/${delOrderId}/status`)
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ status: st });
      assert.equal(r.status, 200);
      assert.equal(r.body.order.status, st);
    }

    const delTrack = await request(app)
      .patch(`/api/v1/orders/${delOrderId}/delivery`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        delivery_person_name: 'Kuya Ben',
        delivery_person_mobile: '+639178889999',
        status: 'DELIVERED',
        delivery_notes: 'Handed to recipient at gate',
      });
    assert.equal(delTrack.status, 200);
    assert.equal(delTrack.body.delivery_record.status, 'DELIVERED');
    assert.ok(delTrack.body.delivery_record.delivered_at);

    // Customer cancels a PENDING pickup order via sp_customer_cancel_order
    const pickupRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        order_type: 'TAKEOUT',
        fulfillment: 'PICKUP',
        items: [{ menu_item_id: itemKinilawId, quantity: 1 }],
      });
    assert.equal(pickupRes.status, 201);
    const cancelPickup = await request(app)
      .post(`/api/v1/orders/${pickupRes.body.order.order_id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Ordered by mistake' });
    assert.equal(cancelPickup.status, 200);
    assert.equal(cancelPickup.body.order.status, 'CANCELLED');
  });

  it('8. Online payment proof upload, sp_review_payment_proof full-payment rule, rejection & re-submission, verification', async () => {
    // Customer uploads first payment proof
    const proof1 = await request(app)
      .post(`/api/v1/payments/${onlinePaymentId}/proofs`)
      .set('Authorization', `Bearer ${customerToken}`)
      .field('reference_number', 'GCASH-REF-1001')
      .attach('proof', TINY_PNG, { filename: 'receipt1.png', contentType: 'image/png' });
    assert.equal(proof1.status, 201);
    assert.equal(proof1.body.payment.status, 'AWAITING_VERIFICATION');
    rejectedProofId = proof1.body.proof.payment_proof_id;

    // Partial payment confirmation REJECTED by sp_review_payment_proof!
    const partialApprove = await request(app)
      .post(`/api/v1/payments/proofs/${rejectedProofId}/review`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ approve: true, amount_confirmed: 500, remarks: 'Partial' });
    assert.equal(partialApprove.status, 400);

    // Staff rejects proof with meaningful remarks
    const rejectProof = await request(app)
      .post(`/api/v1/payments/proofs/${rejectedProofId}/review`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ approve: false, remarks: 'Receipt screenshot cropped, reference unreadable.' });
    assert.equal(rejectProof.status, 200);
    assert.equal(rejectProof.body.payment.status, 'REJECTED');

    // Customer uploads second proof -> staff approves with exact full amount (680)
    const proof2 = await request(app)
      .post(`/api/v1/payments/${onlinePaymentId}/proofs`)
      .set('Authorization', `Bearer ${customerToken}`)
      .field('reference_number', 'GCASH-REF-1002')
      .attach('proof', TINY_PNG, { filename: 'receipt2.png', contentType: 'image/png' });
    assert.equal(proof2.status, 201);
    verifiedProofId = proof2.body.proof.payment_proof_id;

    const approveProof = await request(app)
      .post(`/api/v1/payments/proofs/${verifiedProofId}/review`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ approve: true, amount_confirmed: 680, remarks: 'Exact full payment verified.' });
    assert.equal(approveProof.status, 200);
    assert.equal(approveProof.body.payment.status, 'VERIFIED');
    assert.equal(approveProof.body.payment.amount_confirmed, 680);

    // Verify private proof download: unrelated customer denied, staff allowed
    const proofDenied = await request(app)
      .get(`/api/v1/payments/${onlinePaymentId}/proofs/${verifiedProofId}/file`)
      .set('Authorization', `Bearer ${otherCustomerToken}`);
    assert.equal(proofDenied.status, 403);

    const proofAllowed = await request(app)
      .get(`/api/v1/payments/${onlinePaymentId}/proofs/${verifiedProofId}/file`)
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(proofAllowed.status, 200);
  });

  it('9. Complete reservation & order, submit validated reviews, and moderate review', async () => {
    // Trying to review BEFORE completion -> rejected by DB trigger
    const prematureReview = await request(app)
      .post('/api/v1/reviews/restaurants')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        reservation_id: completedReservationId,
        rating: 5,
        review_text: 'Too early!',
      });
    assert.equal(prematureReview.status, 400);

    // Complete reservation and dine-in order
    await request(app)
      .patch(`/api/v1/reservations/${completedReservationId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'COMPLETED' });

    for (const st of ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED']) {
      const r = await request(app)
        .patch(`/api/v1/orders/${completedOrderId}/status`)
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ status: st });
      assert.equal(r.status, 200);
    }

    // Submit restaurant review & food review
    const restReview = await request(app)
      .post('/api/v1/reviews/restaurants')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        restaurant_id: restaurantId,
        reservation_id: completedReservationId,
        rating: 5,
        review_text: 'Amazing sunset view and fresh seafood!',
      });
    assert.equal(restReview.status, 201);
    restaurantReviewId = restReview.body.review.restaurant_review_id;

    const foodReview = await request(app)
      .post('/api/v1/reviews/food')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        menu_item_id: itemTunaId,
        order_item_id: completedOrderItemId,
        rating: 4,
        review_text: 'Juicy grilled tuna panga!',
      });
    assert.equal(foodReview.status, 201);

    // Public reviews endpoints compute average ratings via SQL functions
    const pubRestRev = await request(app).get(`/api/v1/reviews/restaurants/${restaurantId}`);
    assert.equal(pubRestRev.status, 200);
    assert.equal(pubRestRev.body.average_rating, 5);
    assert.equal(pubRestRev.body.reviews.length, 1);

    const pubFoodRev = await request(app).get(`/api/v1/reviews/menu-items/${itemTunaId}`);
    assert.equal(pubFoodRev.status, 200);
    assert.equal(pubFoodRev.body.average_rating, 4);

    // Admin moderates restaurant review -> HIDDEN
    const mod = await request(app)
      .post(`/api/v1/admin/reviews/RESTAURANT/${restaurantReviewId}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'HIDDEN', reason: 'Temporarily hidden during content audit.' });
    assert.equal(mod.status, 200);
    assert.equal(mod.body.review.status, 'HIDDEN');

    const pubRestRevAfter = await request(app).get(`/api/v1/reviews/restaurants/${restaurantId}`);
    assert.equal(pubRestRevAfter.body.reviews.length, 0);
    assert.equal(pubRestRevAfter.body.average_rating, 0);
  });

  it('10. Notifications and sanitized audit logs with app.user_id tracking', async () => {
    // Customer has unread notifications from verification, reservation, order, payment events
    const notifRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.body.unread_count >= 5);

    const readAll = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(readAll.status, 200);
    assert.ok(readAll.body.marked_read >= 5);

    // Admin queries audit logs -> password_hash is redacted and changed_by is captured
    const auditUsers = await request(app)
      .get('/api/v1/admin/audit-logs?table_name=users')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(auditUsers.status, 200);
    assert.ok(auditUsers.body.audit_logs.length > 0);
    for (const log of auditUsers.body.audit_logs) {
      if (log.new_data?.password_hash) {
        assert.equal(log.new_data.password_hash, '[REDACTED]');
      }
    }

    const auditPayments = await request(app)
      .get('/api/v1/admin/audit-logs?table_name=payments&operation=UPDATE')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(auditPayments.status, 200);
    assert.ok(auditPayments.body.audit_logs.some((l) => l.changed_by === staffUserId));
  });
});
