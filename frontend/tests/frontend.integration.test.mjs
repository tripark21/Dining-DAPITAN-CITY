import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFrontendServer } = require('../server.js');

// Wire the frontend ES modules to the live test backend URL supplied via env
const API_BASE_URL = process.env.TEST_API_BASE_URL || 'http://localhost:4000/api/v1';
globalThis.__DAPITAN_API_BASE_URL__ = API_BASE_URL;

// Import actual frontend modules (testing real frontend service layer + store!)
const { store } = await import('../public/js/core/store.js');
const { authService } = await import('../public/js/services/authService.js');
const { verificationService } = await import('../public/js/services/verificationService.js');
const { restaurantService } = await import('../public/js/services/restaurantService.js');
const { tableService } = await import('../public/js/services/tableService.js');
const { menuService } = await import('../public/js/services/menuService.js');
const { reservationService } = await import('../public/js/services/reservationService.js');
const { orderService } = await import('../public/js/services/orderService.js');
const { paymentService } = await import('../public/js/services/paymentService.js');
const { reviewService } = await import('../public/js/services/reviewService.js');
const { notificationService } = await import('../public/js/services/notificationService.js');
const { adminService } = await import('../public/js/services/adminService.js');

const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const TINY_PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf-8');

function makeFile(buffer, name, type) {
  return new File([buffer], name, { type });
}

describe('DAPITAN DINE Frontend Integration QA Suite (All 5 Roles)', () => {
  let feServer;
  let fePort;

  const tokens = {};
  const ids = {};

  function actAs(roleKey) {
    store.setTokens(tokens[roleKey].access, tokens[roleKey].refresh);
  }

  before(async () => {
    feServer = createFrontendServer();
    await new Promise((resolve) => feServer.listen(0, '127.0.0.1', resolve));
    fePort = feServer.address().port;
  });

  after(async () => {
    if (feServer) {
      await new Promise((resolve) => feServer.close(resolve));
    }
  });

  it('01. Frontend static server serves SPA, runtime /config.js, CSS & ES modules cleanly', async () => {
    const htmlRes = await fetch(`http://127.0.0.1:${fePort}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('DAPITAN DINE'));

    const cfgRes = await fetch(`http://127.0.0.1:${fePort}/config.js`);
    assert.equal(cfgRes.status, 200);
    const cfgJs = await cfgRes.text();
    assert.ok(cfgJs.includes('__DAPITAN_CONFIG__'));

    const healthRes = await fetch(`http://127.0.0.1:${fePort}/frontend-health`);
    assert.equal(healthRes.status, 200);
  });

  it('02. Authentication: Valid login (Admin), invalid login error, Customer & Owner registration', async () => {
    const policies = await authService.loadPolicies();
    assert.ok(policies.reservation.min_duration_minutes > 0);

    // Invalid login returns clean 401 ApiError
    await assert.rejects(
      () => authService.login({ identifier: 'admin@dapitandine.local', password: 'WrongPassword!' }),
      (err) => err.status === 401
    );

    // Valid Admin login
    const adminLogin = await authService.login({
      email: process.env.ADMIN_EMAIL || 'admin@dapitandine.local',
      password: process.env.ADMIN_PASSWORD || 'ChangeMeAdmin123!',
    });
    assert.equal(adminLogin.user.role, 'SYSTEM_ADMIN');
    tokens.admin = { access: adminLogin.access_token, refresh: adminLogin.refresh_token };

    // Register Customer
    const custReg = await authService.register({
      role: 'CUSTOMER',
      email: 'fe.customer@dapitan.ph',
      mobile_number: '+639179000001',
      password: 'Password123!',
      first_name: 'Ana',
      last_name: 'Reyes',
      barangay: 'Dawo',
    });
    assert.equal(custReg.user.role, 'CUSTOMER');
    tokens.customer = { access: custReg.access_token, refresh: custReg.refresh_token };

    // Register Owner 1
    const owner1Reg = await authService.register({
      role: 'RESTAURANT_OWNER',
      email: 'fe.owner1@dapitan.ph',
      mobile_number: '+639179000002',
      password: 'Password123!',
      first_name: 'Carlo',
      last_name: 'Mendoza',
    });
    tokens.owner1 = { access: owner1Reg.access_token, refresh: owner1Reg.refresh_token };

    // Register Owner 2 (for cross-restaurant isolation test)
    const owner2Reg = await authService.register({
      role: 'RESTAURANT_OWNER',
      email: 'fe.owner2@dapitan.ph',
      mobile_number: '+639179000003',
      password: 'Password123!',
      first_name: 'Rosa',
      last_name: 'Villanueva',
    });
    tokens.owner2 = { access: owner2Reg.access_token, refresh: owner2Reg.refresh_token };
  });

  it('03. Customer Verification: Submit ID document & Admin approval via frontend services', async () => {
    actAs('customer');
    const uploaded = await verificationService.uploadDocument({
      document_type: 'PHILSYS_ID',
      document_number: 'PSN-FE-9999',
      file: makeFile(TINY_PNG_BYTES, 'id.png', 'image/png'),
    });
    assert.equal(uploaded.verification_record.status, 'PENDING');
    ids.verificationRecordId = uploaded.verification_record.verification_record_id;

    actAs('admin');
    const approved = await adminService.reviewVerification(ids.verificationRecordId, {
      status: 'APPROVED',
      review_remarks: 'Verified via QA suite',
    });
    assert.equal(approved.verification_record.status, 'APPROVED');

    actAs('customer');
    const myVer = await verificationService.getMyVerifications();
    assert.equal(myVer.is_verified, true);
  });

  it('04. Restaurant Onboarding, Approval, Discovery, Manager & Staff setup, Menu & Tables', async () => {
    actAs('owner1');
    const r1 = await restaurantService.create({
      restaurant_name: 'Dapitan Heritage Kitchen',
      description: 'Authentic Zamboanga del Norte cuisine',
      address_line: 'Rizal Avenue',
      barangay: 'Dawo',
      city: 'Dapitan City',
      province: 'Zamboanga del Norte',
    });
    ids.restaurant1Id = r1.restaurant.restaurant_id;
    assert.equal(r1.restaurant.status, 'PENDING');

    await restaurantService.uploadBusinessDocument(ids.restaurant1Id, {
      document_type: 'MAYORS_PERMIT',
      file: makeFile(TINY_PDF_BYTES, 'permit.pdf', 'application/pdf'),
    });

    // Owner 2 creates Restaurant 2
    actAs('owner2');
    const r2 = await restaurantService.create({
      restaurant_name: 'Other Bistro',
      address_line: 'Sunset Blvd',
      city: 'Dapitan City',
      province: 'Zamboanga del Norte',
    });
    ids.restaurant2Id = r2.restaurant.restaurant_id;

    // Admin approves Restaurant 1
    actAs('admin');
    const decision = await adminService.decideRestaurant(ids.restaurant1Id, {
      decision: 'APPROVED',
      remarks: 'Approved in QA suite',
    });
    assert.equal(decision.restaurant.status, 'APPROVED');

    // Public discovery loads approved Restaurant 1 only (Restaurant 2 is still PENDING)
    const pubList = await restaurantService.listPublic();
    assert.equal(pubList.restaurants.length, 1);
    assert.equal(pubList.restaurants[0].restaurant_id, ids.restaurant1Id);

    // Owner 1 sets hours, creates Manager & Staff
    actAs('owner1');
    await restaurantService.replaceOperatingHours(
      ids.restaurant1Id,
      Array.from({ length: 7 }, (_, d) => ({
        day_of_week: d,
        opens_at: '08:00',
        closes_at: '22:00',
        is_closed: false,
      }))
    );

    await restaurantService.addStaff(ids.restaurant1Id, {
      member_role: 'RESTAURANT_MANAGER',
      email: 'fe.manager@dapitan.ph',
      password: 'Password123!',
      first_name: 'Luis',
      last_name: 'Manager',
    });
    await restaurantService.addStaff(ids.restaurant1Id, {
      member_role: 'RESTAURANT_STAFF',
      email: 'fe.staff@dapitan.ph',
      password: 'Password123!',
      first_name: 'Nora',
      last_name: 'Staff',
    });

    const mgrLogin = await authService.login({ email: 'fe.manager@dapitan.ph', password: 'Password123!' });
    tokens.manager = { access: mgrLogin.access_token, refresh: mgrLogin.refresh_token };

    const staffLogin = await authService.login({ email: 'fe.staff@dapitan.ph', password: 'Password123!' });
    tokens.staff = { access: staffLogin.access_token, refresh: staffLogin.refresh_token };

    // Manager creates Tables (cap 2 and cap 4) & Menu (available + unavailable items) & Online Payment Method
    actAs('manager');
    const t2 = await tableService.create(ids.restaurant1Id, { table_code: 'T2', capacity: 2, table_type: 'INDOOR' });
    const t4 = await tableService.create(ids.restaurant1Id, { table_code: 'T4', capacity: 4, table_type: 'WINDOW' });
    ids.table2Id = t2.table.table_id;
    ids.table4Id = t4.table.table_id;

    const cat = await menuService.createCategory(ids.restaurant1Id, { category_name: 'Mains', display_order: 1 });
    const availItem = await menuService.createItem(ids.restaurant1Id, {
      category_id: cat.category.category_id,
      item_name: 'Inihaw na Tangigue',
      price: 300.0,
      is_available: true,
    });
    const unavailItem = await menuService.createItem(ids.restaurant1Id, {
      category_id: cat.category.category_id,
      item_name: 'Sold Out Crab',
      price: 450.0,
      is_available: false,
    });
    ids.availItemId = availItem.item.menu_item_id;
    ids.unavailItemId = unavailItem.item.menu_item_id;

    // Manager updates menu item price
    const updatedItem = await menuService.updateItem(ids.restaurant1Id, ids.availItemId, { price: 320.0 });
    assert.equal(updatedItem.item.price, 320);

    const pm = await restaurantService.createPaymentMethod(ids.restaurant1Id, {
      provider_name: 'GCash',
      account_name: 'Dapitan Heritage Kitchen',
      account_number_masked: '0917***1111',
    });
    ids.paymentMethodId = pm.payment_method.restaurant_payment_method_id;
  });

  it('05. Reservations: Check availability, exact-capacity booking, cancel pending, confirm booking', async () => {
    const start = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    start.setUTCHours(4, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

    actAs('customer');
    const avail = await tableService.list(ids.restaurant1Id, {
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      guest_count: 2,
    });
    const exactMatch = avail.tables.filter((t) => t.is_available && t.capacity === 2);
    assert.equal(exactMatch.length, 1);
    assert.equal(exactMatch[0].table_id, ids.table2Id);

    // Submit reservation #1 -> Cancel while PENDING
    const rPending = await reservationService.create({
      restaurant_id: ids.restaurant1Id,
      table_id: ids.table2Id,
      guest_count: 2,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
    });
    assert.equal(rPending.reservation.status, 'PENDING');

    const cancelled = await reservationService.cancelPending(
      rPending.reservation.reservation_id,
      'Change of plans'
    );
    assert.equal(cancelled.reservation.status, 'CANCELLED');

    // Submit reservation #2 -> Staff confirms
    const rMain = await reservationService.create({
      restaurant_id: ids.restaurant1Id,
      table_id: ids.table2Id,
      guest_count: 2,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
    });
    ids.reservationId = rMain.reservation.reservation_id;

    actAs('staff');
    const confirmed = await reservationService.updateStatus(ids.reservationId, { status: 'CONFIRMED' });
    assert.equal(confirmed.reservation.status, 'CONFIRMED');
  });

  it('06. Ordering, Unavailable Item Rejection, Payment Proof Upload & Staff Verification, Order Completion & Reviews', async () => {
    actAs('customer');

    // Ordering an unavailable item MUST fail cleanly
    await assert.rejects(
      () =>
        orderService.create({
          restaurant_id: ids.restaurant1Id,
          order_type: 'TAKEOUT',
          fulfillment: 'PICKUP',
          items: [{ menu_item_id: ids.unavailItemId, quantity: 1 }],
        }),
      (err) => err.status === 400
    );

    // Valid dine-in pre-order linked to confirmed reservation
    const createdOrder = await orderService.create({
      restaurant_id: ids.restaurant1Id,
      order_type: 'DINE_IN',
      fulfillment: 'DINE_IN',
      reservation_id: ids.reservationId,
      items: [{ menu_item_id: ids.availItemId, quantity: 2 }],
      payment_method_type: 'ONLINE',
      restaurant_payment_method_id: ids.paymentMethodId,
    });
    assert.equal(createdOrder.order.total_amount, 640); // 2 * 320.00
    ids.orderId = createdOrder.order.order_id;
    ids.orderItemId = createdOrder.items[0].order_item_id;
    ids.paymentId = createdOrder.payment.payment_id;

    // Customer uploads payment proof
    const proofRes = await paymentService.uploadProof(ids.paymentId, {
      file: makeFile(TINY_PNG_BYTES, 'proof.png', 'image/png'),
      reference_number: 'FE-GCASH-001',
    });
    assert.equal(proofRes.payment.status, 'AWAITING_VERIFICATION');
    ids.proofId = proofRes.proof.payment_proof_id;

    // Staff verifies proof with exact full amount
    actAs('staff');
    const verified = await paymentService.reviewProof(ids.proofId, {
      approve: true,
      amount_confirmed: 640,
      remarks: 'Exact full transfer confirmed',
    });
    assert.equal(verified.payment.status, 'VERIFIED');

    // Staff processes order through full state machine to COMPLETED + marks reservation COMPLETED
    for (const status of ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED']) {
      const upd = await orderService.updateStatus(ids.orderId, { status });
      assert.equal(upd.order.status, status);
    }
    await reservationService.updateStatus(ids.reservationId, { status: 'COMPLETED' });

    // Customer submits separate restaurant review & food review + checks notifications
    actAs('customer');
    const rr = await reviewService.submitRestaurantReview({
      restaurant_id: ids.restaurant1Id,
      reservation_id: ids.reservationId,
      rating: 5,
      review_text: 'Wonderful experience!',
    });
    assert.equal(rr.review.rating, 5);

    const fr = await reviewService.submitFoodReview({
      menu_item_id: ids.availItemId,
      order_item_id: ids.orderItemId,
      rating: 5,
      review_text: 'Perfectly grilled!',
    });
    assert.equal(fr.review.rating, 5);

    const notifs = await notificationService.list({ page: 1, limit: 10 });
    assert.ok(notifs.notifications.length > 0);
  });

  it('07. Authorization & Cross-Restaurant Data Isolation', async () => {
    // Owner 2 CANNOT access Owner 1's reservations, orders, payments, or staff
    actAs('owner2');
    await assert.rejects(
      () => reservationService.listForRestaurant(ids.restaurant1Id),
      (err) => err.status === 403
    );
    await assert.rejects(
      () => orderService.listForRestaurant(ids.restaurant1Id),
      (err) => err.status === 403
    );
    await assert.rejects(
      () => paymentService.listForRestaurant(ids.restaurant1Id),
      (err) => err.status === 403
    );

    // Staff CANNOT edit menu price or add staff
    actAs('staff');
    await assert.rejects(
      () => menuService.updateItem(ids.restaurant1Id, ids.availItemId, { price: 10.0 }),
      (err) => err.status === 403
    );
    await assert.rejects(
      () => restaurantService.listStaff(ids.restaurant1Id),
      (err) => err.status === 403
    );

    // Manager CANNOT add another Manager
    actAs('manager');
    await assert.rejects(
      () =>
        restaurantService.addStaff(ids.restaurant1Id, {
          member_role: 'RESTAURANT_MANAGER',
          email: 'illegal.mgr@dapitan.ph',
          password: 'Password123!',
          first_name: 'No',
          last_name: 'Way',
        }),
      (err) => err.status === 403
    );

    // Customer CANNOT access admin audit logs
    actAs('customer');
    await assert.rejects(
      () => adminService.listAuditLogs(),
      (err) => err.status === 403
    );
  });
});
