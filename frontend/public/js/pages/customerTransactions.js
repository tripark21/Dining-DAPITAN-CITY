import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime } from '../core/format.js';
import { store } from '../core/store.js';
import { orderService } from '../services/orderService.js';
import { paymentService } from '../services/paymentService.js';
import { reservationService } from '../services/reservationService.js';
import { reviewService } from '../services/reviewService.js';
import { emptyState, errorState, loadingState, statusBadge } from '../components/badges.js';
import { openUploadProofModal } from '../components/cartDrawer.js';
import { closeModal, confirmDialog, openModal, openSecureDocumentModal } from '../components/modal.js';
import { renderPublicShell } from '../components/navbar.js';
import { showToast } from '../components/toast.js';

export function renderCustomerTransactionsPage(root) {
  let activeTab = 'reservations';

  renderPublicShell(
    root,
    '#/customer/transactions',
    `
    <div class="flex justify-between items-center flex-wrap gap-3 mb-5">
      <div>
        <h1 style="font-size:1.9rem;color:var(--color-primary);">My Dining & Order Activity</h1>
        <p class="text-sm text-secondary mt-1">Monitor your reservations, food orders, payment proofs, reviews, and saved delivery addresses.</p>
      </div>
      <a href="#/restaurants" class="btn btn-primary">Explore Restaurants</a>
    </div>

    <div class="tabs mb-5" id="tx-tabs">
      <button type="button" class="tab-btn active" data-tx-tab="reservations">Reservations</button>
      <button type="button" class="tab-btn" data-tx-tab="orders">Food Orders</button>
      <button type="button" class="tab-btn" data-tx-tab="payments">Payment Records</button>
      <button type="button" class="tab-btn" data-tx-tab="addresses">Delivery Addresses</button>
    </div>

    <div id="tx-stage">${loadingState('Loading…')}</div>
    `,
    (el) => {
      const stage = el.querySelector('#tx-stage');
      const tabsEl = el.querySelector('#tx-tabs');

      function switchTab(tab) {
        activeTab = tab;
        tabsEl.querySelectorAll('[data-tx-tab]').forEach((b) => {
          b.classList.toggle('active', b.dataset.txTab === tab);
        });
        if (tab === 'reservations') loadReservations();
        else if (tab === 'orders') loadOrders();
        else if (tab === 'payments') loadPayments();
        else loadAddresses();
      }

      tabsEl.querySelectorAll('[data-tx-tab]').forEach((b) => {
        b.addEventListener('click', () => switchTab(b.dataset.txTab));
      });

      async function loadReservations() {
        stage.innerHTML = loadingState('Loading reservations…');
        try {
          const data = await reservationService.listMine({ page: 1, limit: 50 });
          const list = data.reservations || [];
          if (list.length === 0) {
            stage.innerHTML = emptyState('No reservations yet', 'Book a table at any approved restaurant in Dapitan City.');
            return;
          }

          stage.innerHTML = `
            <div class="card">
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Restaurant & Table</th>
                      <th>Schedule</th>
                      <th>Guests</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${list
                      .map(
                        (r) => `
                      <tr>
                        <td>
                          <div class="font-semibold">${escapeHtml(r.restaurant_name)}</div>
                          <div class="text-xs text-muted">Table ${escapeHtml(r.table_code)} (Cap ${r.capacity})</div>
                        </td>
                        <td>
                          <div class="text-sm">${formatDateTime(r.starts_at)}</div>
                          <div class="text-xs text-muted">to ${formatDateTime(r.ends_at)}</div>
                        </td>
                        <td>${r.guest_count}</td>
                        <td>
                          ${statusBadge(r.status)}
                          ${r.cancellation_reason ? `<div class="text-xs text-muted mt-1">${escapeHtml(r.cancellation_reason)}</div>` : ''}
                        </td>
                        <td>
                          <div class="flex gap-2 flex-wrap">
                            <button type="button" class="btn btn-secondary btn-sm" data-res-detail="${escapeHtml(r.reservation_id)}">Details</button>
                            ${
                              r.status === 'PENDING'
                                ? `<button type="button" class="btn btn-danger-outline btn-sm" data-res-cancel="${escapeHtml(r.reservation_id)}">Cancel Pending</button>`
                                : ''
                            }
                            ${
                              r.status === 'PENDING' || r.status === 'CONFIRMED'
                                ? `<button type="button" class="btn btn-primary btn-sm" data-res-preorder="${escapeHtml(r.reservation_id)}" data-rest-id="${escapeHtml(r.restaurant_id)}" data-rest-name="${escapeHtml(r.restaurant_name)}">Pre-Order Food</button>`
                                : ''
                            }
                            ${
                              r.status === 'COMPLETED'
                                ? `<button type="button" class="btn btn-accent btn-sm" data-review-res="${escapeHtml(r.reservation_id)}" data-rest-id="${escapeHtml(r.restaurant_id)}" data-rest-name="${escapeHtml(r.restaurant_name)}">Write Review</button>`
                                : ''
                            }
                          </div>
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-res-detail]').forEach((b) =>
            b.addEventListener('click', () => openReservationDetailModal(b.dataset.resDetail))
          );

          stage.querySelectorAll('[data-res-cancel]').forEach((b) =>
            b.addEventListener('click', () => openCancelModal('reservation', b.dataset.resCancel, loadReservations))
          );

          stage.querySelectorAll('[data-res-preorder]').forEach((b) =>
            b.addEventListener('click', () => {
              if (store.state.cart.restaurantId && store.state.cart.restaurantId !== b.dataset.restId) {
                store.clearCart();
              }
              store.state.cart.restaurantId = b.dataset.restId;
              store.state.cart.restaurantName = b.dataset.restName;
              store.setCartMode('DINE_IN', b.dataset.resPreorder);
              window.location.hash = `#/restaurants/${b.dataset.restId}`;
            })
          );

          stage.querySelectorAll('[data-review-res]').forEach((b) =>
            b.addEventListener('click', () =>
              openRestaurantReviewModal({
                restaurantId: b.dataset.restId,
                restaurantName: b.dataset.restName,
                reservationId: b.dataset.reviewRes,
              })
            )
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }

      async function loadOrders() {
        stage.innerHTML = loadingState('Loading food orders…');
        try {
          const data = await orderService.listMine({ page: 1, limit: 50 });
          const list = data.orders || [];
          if (list.length === 0) {
            stage.innerHTML = emptyState('No food orders yet', 'Browse a restaurant menu and add dishes to your cart.');
            return;
          }

          stage.innerHTML = `
            <div class="card">
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Order #</th>
                      <th>Restaurant</th>
                      <th>Type / Fulfillment</th>
                      <th>Total</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${list
                      .map(
                        (o) => `
                      <tr>
                        <td>
                          <strong class="mono">#${escapeHtml(o.order_number)}</strong>
                          <div class="text-xs text-muted">${formatDateTime(o.created_at)}</div>
                        </td>
                        <td class="font-semibold">${escapeHtml(o.restaurant_name)}</td>
                        <td><span class="badge badge-neutral">${escapeHtml(o.order_type)} · ${escapeHtml(o.fulfillment)}</span></td>
                        <td class="font-bold text-primary">${formatCurrency(o.total_amount)}</td>
                        <td>${statusBadge(o.status)}</td>
                        <td>
                          <div class="flex gap-2 flex-wrap">
                            <button type="button" class="btn btn-secondary btn-sm" data-ord-detail="${escapeHtml(o.order_id)}">Details & Payment</button>
                            ${
                              o.status === 'PENDING'
                                ? `<button type="button" class="btn btn-danger-outline btn-sm" data-ord-cancel="${escapeHtml(o.order_id)}">Cancel Pending</button>`
                                : ''
                            }
                            ${
                              o.status === 'COMPLETED'
                                ? `<button type="button" class="btn btn-accent btn-sm" data-review-ord="${escapeHtml(o.order_id)}" data-rest-id="${escapeHtml(o.restaurant_id)}" data-rest-name="${escapeHtml(o.restaurant_name)}">Review Restaurant</button>`
                                : ''
                            }
                          </div>
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-ord-detail]').forEach((b) =>
            b.addEventListener('click', () => openOrderDetailModal(b.dataset.ordDetail, loadOrders))
          );
          stage.querySelectorAll('[data-ord-cancel]').forEach((b) =>
            b.addEventListener('click', () => openCancelModal('order', b.dataset.ordCancel, loadOrders))
          );
          stage.querySelectorAll('[data-review-ord]').forEach((b) =>
            b.addEventListener('click', () =>
              openRestaurantReviewModal({
                restaurantId: b.dataset.restId,
                restaurantName: b.dataset.restName,
                orderId: b.dataset.reviewOrd,
              })
            )
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }

      async function loadPayments() {
        stage.innerHTML = loadingState('Loading payment records…');
        try {
          const ordData = await orderService.listMine({ page: 1, limit: 25 });
          const orders = ordData.orders || [];
          const paymentGroups = await Promise.all(
            orders.map(async (o) => {
              const pData = await paymentService.listForOrder(o.order_id);
              return (pData.payments || []).map((p) => ({
                ...p,
                order_number: o.order_number,
                restaurant_name: o.restaurant_name,
              }));
            })
          );
          const payments = paymentGroups.flat();

          if (payments.length === 0) {
            stage.innerHTML = emptyState('No payment records yet', 'Payment records are created when you place food orders.');
            return;
          }

          stage.innerHTML = `
            <div class="card">
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Method</th>
                      <th>Expected / Confirmed</th>
                      <th>Reference</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${payments
                      .map(
                        (p) => `
                      <tr>
                        <td>
                          <strong class="mono">#${escapeHtml(p.order_number)}</strong>
                          <div class="text-xs text-muted">${escapeHtml(p.restaurant_name)}</div>
                        </td>
                        <td><span class="badge badge-neutral">${escapeHtml(p.method_type)}</span></td>
                        <td>
                          <div class="font-semibold">${formatCurrency(p.amount_expected)}</div>
                          ${p.amount_confirmed !== null ? `<div class="text-xs text-success">Confirmed: ${formatCurrency(p.amount_confirmed)}</div>` : ''}
                        </td>
                        <td class="mono text-xs">${escapeHtml(p.reference_number || '—')}</td>
                        <td>
                          ${statusBadge(p.status)}
                          ${p.review_remarks ? `<div class="text-xs text-muted mt-1">${escapeHtml(p.review_remarks)}</div>` : ''}
                        </td>
                        <td>
                          <div class="flex gap-2 flex-wrap">
                            ${
                              p.method_type === 'ONLINE' && (p.status === 'UNPAID' || p.status === 'REJECTED')
                                ? `<button type="button" class="btn btn-primary btn-sm" data-upload-proof="${escapeHtml(p.payment_id)}" data-amount="${p.amount_expected}" data-ord-num="${escapeHtml(p.order_number)}">
                                    ${p.status === 'REJECTED' ? 'Resubmit Proof' : 'Upload Proof'}
                                  </button>`
                                : ''
                            }
                            ${
                              p.proofs?.[0]?.download_url
                                ? `<button type="button" class="btn btn-secondary btn-sm" data-view-proof="${escapeHtml(p.proofs[0].download_url)}">View Proof</button>`
                                : ''
                            }
                          </div>
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-upload-proof]').forEach((b) =>
            b.addEventListener('click', () =>
              openUploadProofModal({
                paymentId: b.dataset.uploadProof,
                amountExpected: Number(b.dataset.amount),
                orderNumber: b.dataset.ordNum,
                onDone: loadPayments,
              })
            )
          );
          stage.querySelectorAll('[data-view-proof]').forEach((b) =>
            b.addEventListener('click', () =>
              openSecureDocumentModal({
                title: 'Submitted Payment Proof',
                downloadUrl: b.dataset.viewProof,
                filename: 'payment-proof',
              })
            )
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }

      async function loadAddresses() {
        stage.innerHTML = loadingState('Loading delivery addresses…');
        try {
          const data = await orderService.listDeliveryAddresses();
          const list = data.delivery_addresses || [];
          const allowedCities = store.state.policies?.delivery?.allowed_cities?.join(', ') || 'Dapitan City';

          stage.innerHTML = `
            <div class="two-col-layout">
              <div class="card">
                <div class="card-header"><h3 class="card-title">Saved Delivery Addresses</h3></div>
                <div class="card-body">
                  ${
                    list.length === 0
                      ? emptyState('No saved addresses', 'Add an address to place takeout delivery orders.')
                      : `<div class="flex-col gap-3">
                          ${list
                            .map(
                              (a) => `
                            <div class="card">
                              <div class="card-body flex justify-between items-start gap-2" style="padding:0.9rem;">
                                <div>
                                  <div class="font-semibold">${escapeHtml(a.recipient_name)} · ${escapeHtml(a.recipient_mobile)}</div>
                                  <div class="text-sm text-secondary">${escapeHtml([a.address_line, a.barangay, a.city, a.province].filter(Boolean).join(', '))}</div>
                                  ${a.landmark ? `<div class="text-xs text-muted">Landmark: ${escapeHtml(a.landmark)}</div>` : ''}
                                </div>
                                <button type="button" class="btn btn-danger-outline btn-sm" data-del-addr="${escapeHtml(a.delivery_address_id)}">Delete</button>
                              </div>
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                  }
                </div>
              </div>

              <div class="card">
                <div class="card-header"><h3 class="card-title">Add New Delivery Address</h3></div>
                <div class="card-body">
                  <p class="text-xs text-muted mb-3">Delivery coverage policy: <strong>${escapeHtml(allowedCities)}</strong>.</p>
                  <form id="add-addr-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Recipient Name <span class="req">*</span></label>
                      <input name="recipient_name" class="input" required />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Recipient Mobile <span class="req">*</span></label>
                      <input name="recipient_mobile" class="input" required placeholder="+63917..." />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Address Line <span class="req">*</span></label>
                      <input name="address_line" class="input" required />
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label">Barangay</label>
                        <input name="barangay" class="input" placeholder="e.g. Talisay" />
                      </div>
                      <div class="form-group">
                        <label class="form-label">City <span class="req">*</span></label>
                        <input name="city" class="input" required value="Dapitan City" />
                      </div>
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label">Province <span class="req">*</span></label>
                        <input name="province" class="input" required value="Zamboanga del Norte" />
                      </div>
                      <div class="form-group">
                        <label class="form-label">Landmark</label>
                        <input name="landmark" class="input" />
                      </div>
                    </div>
                    <div id="addr-err"></div>
                    <button type="submit" class="btn btn-primary">Save Delivery Address</button>
                  </form>
                </div>
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-del-addr]').forEach((b) =>
            b.addEventListener('click', async () => {
              const ok = await confirmDialog({
                title: 'Delete Delivery Address',
                message: 'Are you sure you want to delete this saved address?',
                confirmLabel: 'Delete',
                danger: true,
              });
              if (!ok) return;
              try {
                await orderService.deleteDeliveryAddress(b.dataset.delAddr);
                showToast('Address deleted.', 'success');
                loadAddresses();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          stage.querySelector('#add-addr-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const errBox = stage.querySelector('#addr-err');
            errBox.innerHTML = '';
            try {
              await orderService.createDeliveryAddress(Object.fromEntries(fd.entries()));
              showToast('Delivery address saved!', 'success');
              loadAddresses();
            } catch (err) {
              errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
            }
          });
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }

      loadReservations();
    }
  );
}

async function openReservationDetailModal(reservationId) {
  const dialog = openModal({
    title: 'Reservation Details',
    size: 'lg',
    bodyHtml: loadingState('Loading reservation details…'),
  });
  try {
    const data = await reservationService.getDetail(reservationId);
    const r = data.reservation;
    const hist = data.status_history || [];
    const linkedOrders = data.dine_in_orders || [];

    dialog.querySelector('.modal-body').innerHTML = `
      <div class="flex-col gap-4">
        <div class="flex justify-between items-center flex-wrap gap-2">
          <div>
            <h3>${escapeHtml(r.restaurant_name)} — Table ${escapeHtml(r.table_code)}</h3>
            <div class="text-sm text-secondary">${formatDateTime(r.starts_at)} – ${formatDateTime(r.ends_at)} · ${r.guest_count} guest(s)</div>
          </div>
          ${statusBadge(r.status)}
        </div>
        ${r.customer_notes ? `<div class="text-sm"><strong>Notes:</strong> ${escapeHtml(r.customer_notes)}</div>` : ''}
        ${r.cancellation_reason ? `<div class="alert alert-warning text-sm"><strong>Reason:</strong> ${escapeHtml(r.cancellation_reason)}</div>` : ''}
        ${r.admin_intervention_reason ? `<div class="alert alert-danger text-sm"><strong>Administrative Intervention:</strong> ${escapeHtml(r.admin_intervention_reason)}</div>` : ''}

        <div>
          <h4 class="card-title mb-2">Status Timeline</h4>
          ${hist
            .map(
              (h) => `
            <div class="flex justify-between items-center text-sm mb-2">
              <span>${h.old_status ? `${escapeHtml(h.old_status)} → ` : ''}<strong>${escapeHtml(h.new_status)}</strong> ${h.change_reason ? `(${escapeHtml(h.change_reason)})` : ''}</span>
              <span class="text-xs text-muted">${formatDateTime(h.changed_at)}</span>
            </div>
          `
            )
            .join('')}
        </div>

        ${
          linkedOrders.length > 0
            ? `<div>
                <h4 class="card-title mb-2">Linked Dine-In Pre-Orders</h4>
                ${linkedOrders
                  .map(
                    (o) => `
                  <div class="flex justify-between items-center text-sm mb-2">
                    <span class="mono font-semibold">Order #${escapeHtml(o.order_number)}</span>
                    <span>${formatCurrency(o.total_amount)} ${statusBadge(o.status)}</span>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>
    `;
  } catch (err) {
    dialog.querySelector('.modal-body').innerHTML = errorState(err.message);
  }
}

async function openOrderDetailModal(orderId, onRefresh) {
  const dialog = openModal({
    title: 'Order Details',
    size: 'lg',
    bodyHtml: loadingState('Loading order details…'),
  });
  try {
    const data = await orderService.getDetail(orderId);
    const o = data.order;
    const items = data.items || [];
    const hist = data.status_history || [];
    const delivery = data.delivery_record;
    const payments = data.payments || [];

    dialog.querySelector('.modal-header h3').textContent = `Order #${o.order_number} — ${o.restaurant_name}`;
    dialog.querySelector('.modal-body').innerHTML = `
      <div class="flex-col gap-4">
        <div class="flex justify-between items-center flex-wrap gap-2">
          <div>
            <span class="badge badge-neutral">${escapeHtml(o.order_type)} · ${escapeHtml(o.fulfillment)}</span>
            <span class="text-xs text-muted" style="margin-left:0.5rem;">${formatDateTime(o.created_at)}</span>
          </div>
          ${statusBadge(o.status)}
        </div>

        <div class="card">
          <div class="card-header"><h4 class="card-title">Ordered Items (Price Snapshots)</h4></div>
          <div class="card-body">
            ${items
              .map(
                (i) => `
              <div class="flex justify-between items-center flex-wrap gap-2 mb-2" style="padding-bottom:0.5rem;border-bottom:1px solid var(--color-border);">
                <div>
                  <div class="font-semibold text-sm">${i.quantity} × ${escapeHtml(i.item_name_snapshot)}</div>
                  <div class="text-xs text-muted">${formatCurrency(i.unit_price_snapshot)} each ${i.special_instructions ? `· ${escapeHtml(i.special_instructions)}` : ''}</div>
                </div>
                <div class="flex items-center gap-2">
                  <strong class="text-sm">${formatCurrency(i.line_total)}</strong>
                  ${
                    o.status === 'COMPLETED' && i.menu_item_id
                      ? `<button type="button" class="btn btn-accent btn-sm" data-rate-food="${escapeHtml(i.order_item_id)}" data-menu-id="${escapeHtml(i.menu_item_id)}" data-item-name="${escapeHtml(i.item_name_snapshot)}">Rate Dish</button>`
                      : ''
                  }
                </div>
              </div>
            `
              )
              .join('')}
            <div class="flex justify-between text-sm mt-2"><span>Subtotal</span><span>${formatCurrency(o.subtotal)}</span></div>
            <div class="flex justify-between text-sm"><span>Delivery Fee</span><span>${formatCurrency(o.delivery_fee)}</span></div>
            <div class="flex justify-between font-bold mt-2" style="color:var(--color-primary);"><span>Total</span><span>${formatCurrency(o.total_amount)}</span></div>
          </div>
        </div>

        ${
          delivery
            ? `<div class="card">
                <div class="card-header"><h4 class="card-title">Restaurant Delivery Tracking</h4>${statusBadge(delivery.status)}</div>
                <div class="card-body text-sm">
                  <div>Rider: ${escapeHtml(delivery.delivery_person_name || 'Not assigned yet')} ${delivery.delivery_person_mobile ? `(${escapeHtml(delivery.delivery_person_mobile)})` : ''}</div>
                  ${delivery.delivery_notes ? `<div class="text-xs text-muted mt-1">${escapeHtml(delivery.delivery_notes)}</div>` : ''}
                </div>
              </div>`
            : ''
        }

        <div class="card">
          <div class="card-header"><h4 class="card-title">Payments</h4></div>
          <div class="card-body">
            ${
              payments.length === 0
                ? `<p class="text-sm text-muted">No payment record initialized yet.</p>`
                : payments
                    .map(
                      (p) => `
                  <div class="flex justify-between items-center flex-wrap gap-2 mb-2">
                    <div>
                      <span class="badge badge-neutral">${escapeHtml(p.method_type)}</span>
                      <strong class="text-sm" style="margin-left:0.4rem;">${formatCurrency(p.amount_expected)}</strong>
                      ${p.reference_number ? `<span class="mono text-xs text-muted">Ref: ${escapeHtml(p.reference_number)}</span>` : ''}
                    </div>
                    <div class="flex items-center gap-2">
                      ${statusBadge(p.status)}
                      ${
                        p.method_type === 'ONLINE' && (p.status === 'UNPAID' || p.status === 'REJECTED')
                          ? `<button type="button" class="btn btn-primary btn-sm" data-modal-proof="${escapeHtml(p.payment_id)}" data-amt="${p.amount_expected}">Upload Proof</button>`
                          : ''
                      }
                    </div>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>

        <div>
          <h4 class="card-title mb-2">Order Status History</h4>
          ${hist
            .map(
              (h) => `
            <div class="flex justify-between text-sm mb-1">
              <span>${h.old_status ? `${escapeHtml(h.old_status)} → ` : ''}<strong>${escapeHtml(h.new_status)}</strong></span>
              <span class="text-xs text-muted">${formatDateTime(h.changed_at)}</span>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;

    dialog.querySelectorAll('[data-modal-proof]').forEach((b) =>
      b.addEventListener('click', () =>
        openUploadProofModal({
          paymentId: b.dataset.modalProof,
          amountExpected: Number(b.dataset.amt),
          orderNumber: o.order_number,
          onDone: onRefresh,
        })
      )
    );

    dialog.querySelectorAll('[data-rate-food]').forEach((b) =>
      b.addEventListener('click', () =>
        openFoodReviewModal({
          orderItemId: b.dataset.rateFood,
          menuItemId: b.dataset.menuId,
          itemName: b.dataset.itemName,
        })
      )
    );
  } catch (err) {
    dialog.querySelector('.modal-body').innerHTML = errorState(err.message);
  }
}

function openCancelModal(kind, id, onDone) {
  openModal({
    title: `Cancel Pending ${kind === 'reservation' ? 'Reservation' : 'Order'}`,
    size: 'sm',
    bodyHtml: `
      <form id="cancel-tx-form" class="flex-col gap-3">
        <p class="text-sm text-secondary">Only PENDING ${kind}s may be cancelled from your customer account.</p>
        <div class="form-group">
          <label class="form-label" for="cancel-reason">Cancellation Reason <span class="req">*</span></label>
          <textarea id="cancel-reason" class="textarea" required minlength="3" placeholder="Please explain why you are cancelling…"></textarea>
        </div>
        <div id="cancel-err"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close>Keep It</button>
          <button type="submit" class="btn btn-danger">Confirm Cancellation</button>
        </div>
      </form>
    `,
    onMount(el) {
      el.querySelectorAll('[data-modal-close]').forEach((b) => b.addEventListener('click', closeModal));
      el.querySelector('#cancel-tx-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const reason = el.querySelector('#cancel-reason').value.trim();
        try {
          if (kind === 'reservation') {
            await reservationService.cancelPending(id, reason);
          } else {
            await orderService.cancelPending(id, reason);
          }
          showToast(`Pending ${kind} cancelled.`, 'success');
          closeModal();
          if (onDone) onDone();
        } catch (err) {
          el.querySelector('#cancel-err').innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
        }
      });
    },
  });
}

function openRestaurantReviewModal({ restaurantId, restaurantName, reservationId = null, orderId = null }) {
  openModal({
    title: `Review ${restaurantName}`,
    size: 'sm',
    bodyHtml: `
      <form id="rest-rev-form" class="flex-col gap-3">
        <div class="form-group">
          <label class="form-label" for="rr-rating">Rating (1–5 Stars) <span class="req">*</span></label>
          <select id="rr-rating" class="select">
            <option value="5">5 — Excellent</option>
            <option value="4">4 — Very Good</option>
            <option value="3">3 — Good</option>
            <option value="2">2 — Fair</option>
            <option value="1">1 — Poor</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="rr-text">Review Comment</label>
          <textarea id="rr-text" class="textarea" placeholder="Share your experience with this restaurant…"></textarea>
        </div>
        <div id="rr-err"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary">Submit Restaurant Review</button>
        </div>
      </form>
    `,
    onMount(el) {
      el.querySelectorAll('[data-modal-close]').forEach((b) => b.addEventListener('click', closeModal));
      el.querySelector('#rest-rev-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await reviewService.submitRestaurantReview({
            restaurant_id: restaurantId,
            ...(reservationId ? { reservation_id: reservationId } : { order_id: orderId }),
            rating: Number(el.querySelector('#rr-rating').value),
            review_text: el.querySelector('#rr-text').value.trim() || null,
          });
          showToast('Thank you! Your restaurant review has been published.', 'success');
          closeModal();
        } catch (err) {
          el.querySelector('#rr-err').innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
        }
      });
    },
  });
}

function openFoodReviewModal({ menuItemId, orderItemId, itemName }) {
  openModal({
    title: `Rate Dish — ${itemName}`,
    size: 'sm',
    bodyHtml: `
      <form id="food-rev-form" class="flex-col gap-3">
        <div class="form-group">
          <label class="form-label" for="fr-rating">Dish Rating (1–5 Stars) <span class="req">*</span></label>
          <select id="fr-rating" class="select">
            <option value="5">5 — Delicious</option>
            <option value="4">4 — Very Good</option>
            <option value="3">3 — Good</option>
            <option value="2">2 — Fair</option>
            <option value="1">1 — Poor</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="fr-text">Dish Comment</label>
          <textarea id="fr-text" class="textarea" placeholder="How was the flavor, portion, and presentation?"></textarea>
        </div>
        <div id="fr-err"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary">Submit Food Review</button>
        </div>
      </form>
    `,
    onMount(el) {
      el.querySelectorAll('[data-modal-close]').forEach((b) => b.addEventListener('click', closeModal));
      el.querySelector('#food-rev-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await reviewService.submitFoodReview({
            menu_item_id: menuItemId,
            order_item_id: orderItemId,
            rating: Number(el.querySelector('#fr-rating').value),
            review_text: el.querySelector('#fr-text').value.trim() || null,
          });
          showToast('Thank you! Your food review has been published.', 'success');
          closeModal();
        } catch (err) {
          el.querySelector('#fr-err').innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
        }
      });
    },
  });
}
