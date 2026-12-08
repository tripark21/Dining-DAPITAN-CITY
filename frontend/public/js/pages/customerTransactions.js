import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { orderService } from '../services/orderService.js';
import { paymentService } from '../services/paymentService.js';
import { reservationService } from '../services/reservationService.js';
import { reviewService } from '../services/reviewService.js';
import {
  emptyState,
  errorState,
  loadingState,
  orderProgressStepper,
  skeletonRows,
  statusBadge,
} from '../components/badges.js';
import { openUploadProofModal } from '../components/cartDrawer.js';
import { closeModal, confirmDialog, openModal, openSecureDocumentModal } from '../components/modal.js';
import { renderPublicShell } from '../components/navbar.js';
import { showToast } from '../components/toast.js';

export function renderCustomerTransactionsPage(root, initialTab = 'reservations') {
  let activeTab = initialTab || 'reservations';

  const activeRouteMap = {
    reservations: '#/customer/reservations',
    orders: '#/customer/orders',
    payments: '#/customer/payments',
    addresses: '#/customer/addresses',
  };

  renderPublicShell(
    root,
    activeRouteMap[activeTab] || '#/customer/transactions',
    `
    <div class="page-header">
      <div>
        <nav aria-label="Breadcrumb" class="mb-2">
          <ol class="breadcrumbs">
            <li><a href="#/">Home</a></li>
            <li><a href="#/customer/dashboard">Dashboard</a></li>
            <li aria-current="page">My Dining &amp; Orders</li>
          </ol>
        </nav>
        <h1 class="editorial-heading page-title">My Reservations &amp; Orders</h1>
        <p class="page-lead">Track table reservations, live food order progress, direct payment proofs, and saved Dapitan City delivery addresses.</p>
      </div>
      <a href="#/restaurants" class="btn btn-primary">${icons.store}<span>Explore Restaurants</span></a>
    </div>

    <div class="tabs mb-5" id="tx-tabs" role="tablist" aria-label="Customer activity sections">
      <button type="button" role="tab" aria-selected="${activeTab === 'reservations'}" class="tab-btn ${activeTab === 'reservations' ? 'active' : ''}" data-tx-tab="reservations">
        ${icons.calendar}<span>My Reservations</span>
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'orders'}" class="tab-btn ${activeTab === 'orders' ? 'active' : ''}" data-tx-tab="orders">
        ${icons.bag}<span>My Orders</span>
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'payments'}" class="tab-btn ${activeTab === 'payments' ? 'active' : ''}" data-tx-tab="payments">
        ${icons.creditCard}<span>Payments &amp; Proofs</span>
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'addresses'}" class="tab-btn ${activeTab === 'addresses' ? 'active' : ''}" data-tx-tab="addresses">
        ${icons.pin}<span>Delivery Addresses</span>
      </button>
    </div>

    <div id="tx-stage" role="tabpanel">${skeletonRows(5)}</div>
    `,
    (el) => {
      const stage = el.querySelector('#tx-stage');
      const tabsEl = el.querySelector('#tx-tabs');

      function switchTab(tab, syncUrl = true) {
        activeTab = tab;
        tabsEl.querySelectorAll('[data-tx-tab]').forEach((b) => {
          const on = b.dataset.txTab === tab;
          b.classList.toggle('active', on);
          b.setAttribute('aria-selected', String(on));
        });
        const targetHash = activeRouteMap[tab] || '#/customer/transactions';
        if (syncUrl && window.location.hash !== targetHash && typeof history.replaceState === 'function') {
          history.replaceState(null, '', targetHash);
        }
        document.querySelectorAll('.topbar-nav .nav-pill').forEach((pill) => {
          const href = pill.getAttribute('href');
          const match = href === targetHash;
          pill.classList.toggle('active', match);
          if (match) pill.setAttribute('aria-current', 'page');
          else pill.removeAttribute('aria-current');
        });
        if (tab === 'reservations') loadReservations();
        else if (tab === 'orders') loadOrders();
        else if (tab === 'payments') loadPayments();
        else loadAddresses();
      }

      tabsEl.querySelectorAll('[data-tx-tab]').forEach((b) => {
        b.addEventListener('click', () => switchTab(b.dataset.txTab));
      });

      // --------------------------------------------------------------
      // 1. Customer Reservations
      // --------------------------------------------------------------
      async function loadReservations() {
        stage.innerHTML = skeletonRows(5);
        try {
          const data = await reservationService.listMine({ page: 1, limit: 50 });
          const list = data.reservations || [];
          if (list.length === 0) {
            stage.innerHTML = `<div class="card">${emptyState(
              'No reservations yet',
              'Browse approved Dapitan City restaurants, check live table availability, and reserve your preferred table.',
              `<a href="#/restaurants" class="btn btn-primary btn-sm">Explore Restaurants</a>`,
              icons.calendar
            )}</div>`;
            return;
          }

          stage.innerHTML = `
            <div class="alert alert-info mb-4 text-sm">
              <span class="alert-icon">${icons.info}</span>
              <div>
                <strong>Reservation Cancellation Policy:</strong> Customers can cancel only their own <strong>PENDING</strong> reservations. Once confirmed by the restaurant, cancellation through the customer account is unavailable.
              </div>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="My table reservations">
                <table class="data-table responsive-stack">
                  <thead>
                    <tr>
                      <th scope="col">Reference &amp; Restaurant</th>
                      <th scope="col">Table &amp; Guests</th>
                      <th scope="col">Date &amp; Time</th>
                      <th scope="col">Status</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${list
                      .map(
                        (r) => `
                      <tr>
                        <td data-label="Restaurant">
                          <div class="font-semibold">${escapeHtml(r.restaurant_name)}</div>
                          <div class="text-xs text-muted mono">Ref: ${escapeHtml((r.reservation_id || '').slice(0, 8).toUpperCase())} · Booked ${formatDateTime(r.created_at)}</div>
                        </td>
                        <td data-label="Table">
                          <div class="font-semibold text-sm">Table ${escapeHtml(r.table_code)}</div>
                          <div class="text-xs text-muted">${r.guest_count} guest${r.guest_count === 1 ? '' : 's'} (Seats ${r.capacity})</div>
                        </td>
                        <td data-label="Schedule">
                          <div class="text-sm">${formatDateTime(r.starts_at)}</div>
                          <div class="text-xs text-muted">to ${formatDateTime(r.ends_at)}</div>
                        </td>
                        <td data-label="Status">
                          <div>${statusBadge(r.status)}</div>
                          ${
                            r.status === 'CONFIRMED'
                              ? `<div class="text-xs text-muted mt-1">Confirmed — platform cancellation unavailable</div>`
                              : ''
                          }
                          ${r.cancellation_reason ? `<div class="text-xs text-muted mt-1">${escapeHtml(r.cancellation_reason)}</div>` : ''}
                        </td>
                        <td data-label="Actions">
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

      // --------------------------------------------------------------
      // 2. Customer Food Orders (with live progress stepper)
      // --------------------------------------------------------------
      async function loadOrders() {
        stage.innerHTML = skeletonRows(5);
        try {
          const data = await orderService.listMine({ page: 1, limit: 50 });
          const list = data.orders || [];
          if (list.length === 0) {
            stage.innerHTML = `<div class="card">${emptyState(
              'No food orders yet',
              'Add dishes from an approved restaurant to place a pickup, delivery, or dine-in pre-order.',
              `<a href="#/restaurants" class="btn btn-primary btn-sm">Browse Menus</a>`,
              icons.bag
            )}</div>`;
            return;
          }

          stage.innerHTML = `
            <div class="alert alert-info mb-4 text-sm">
              <span class="alert-icon">${icons.info}</span>
              <div>
                <strong>Order Cancellation Policy:</strong> Customers can cancel only their own <strong>PENDING</strong> orders. After the restaurant accepts an order, customer cancellation is unavailable.
              </div>
            </div>

            <div class="flex-col gap-4">
              ${list
                .map(
                  (o) => `
                <article class="card">
                  <div class="card-header">
                    <div class="flex items-center gap-3 flex-wrap">
                      <span class="mono font-bold text-base">#${escapeHtml(o.order_number)}</span>
                      <span class="font-semibold">${escapeHtml(o.restaurant_name)}</span>
                      <span class="badge badge-neutral">${escapeHtml(o.order_type)} · ${escapeHtml(o.fulfillment)}</span>
                    </div>
                    <div class="flex items-center gap-3">
                      <strong class="text-primary tabular-nums">${formatCurrency(o.total_amount)}</strong>
                      ${statusBadge(o.status)}
                    </div>
                  </div>
                  <div class="card-body">
                    ${orderProgressStepper(o.status, o.fulfillment)}

                    <div class="flex justify-between items-center flex-wrap gap-3 mt-4" style="padding-top:0.85rem;border-top:1px solid var(--color-border);">
                      <div class="text-xs text-muted">
                        Placed ${formatDateTime(o.created_at)}
                        ${
                          ['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'].includes(o.status)
                            ? ` · <span>Accepted by restaurant — cancellation unavailable</span>`
                            : ''
                        }
                      </div>
                      <div class="flex gap-2 flex-wrap">
                        <button type="button" class="btn btn-secondary btn-sm" data-ord-detail="${escapeHtml(o.order_id)}">Items, Delivery &amp; Payment</button>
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
                    </div>
                  </div>
                </article>
              `
                )
                .join('')}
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

      // --------------------------------------------------------------
      // 3. Direct Payments & Proof Submissions
      // --------------------------------------------------------------
      async function loadPayments() {
        stage.innerHTML = skeletonRows(5);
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
            stage.innerHTML = `<div class="card">${emptyState(
              'No payment records yet',
              'Payment records are created when you submit food orders.',
              '',
              icons.creditCard
            )}</div>`;
            return;
          }

          stage.innerHTML = `
            <div class="alert alert-info mb-4 text-sm">
              <span class="alert-icon">${icons.info}</span>
              <div>
                <strong>Direct Restaurant Settlement:</strong> DAPITAN DINE does not process or hold funds. Online payments are marked <strong>VERIFIED</strong> only after the participating restaurant reviews your uploaded proof.
              </div>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="Payment records">
                <table class="data-table responsive-stack">
                  <thead>
                    <tr>
                      <th scope="col">Order</th>
                      <th scope="col">Method</th>
                      <th scope="col">Expected / Confirmed</th>
                      <th scope="col">Reference</th>
                      <th scope="col">Verification Status</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${payments
                      .map(
                        (p) => `
                      <tr>
                        <td data-label="Order">
                          <strong class="mono">#${escapeHtml(p.order_number)}</strong>
                          <div class="text-xs text-muted">${escapeHtml(p.restaurant_name)}</div>
                        </td>
                        <td data-label="Method"><span class="badge badge-neutral">${escapeHtml(p.method_type)}</span></td>
                        <td data-label="Amount">
                          <div class="font-semibold tabular-nums">${formatCurrency(p.amount_expected)}</div>
                          ${p.amount_confirmed !== null ? `<div class="text-xs text-success tabular-nums">Confirmed: ${formatCurrency(p.amount_confirmed)}</div>` : ''}
                        </td>
                        <td data-label="Reference" class="mono text-xs">${escapeHtml(p.reference_number || '—')}</td>
                        <td data-label="Status">
                          <div>${statusBadge(p.status)}</div>
                          ${p.review_remarks ? `<div class="text-xs text-danger mt-1">Remarks: ${escapeHtml(p.review_remarks)}</div>` : ''}
                        </td>
                        <td data-label="Actions">
                          <div class="flex gap-2 flex-wrap">
                            ${
                              p.method_type === 'ONLINE' && (p.status === 'UNPAID' || p.status === 'REJECTED')
                                ? `<button type="button" class="btn btn-primary btn-sm" data-upload-proof="${escapeHtml(p.payment_id)}" data-amount="${p.amount_expected}" data-ord-num="${escapeHtml(p.order_number)}">
                                    ${icons.upload}<span>${p.status === 'REJECTED' ? 'Resubmit Proof' : 'Upload Proof'}</span>
                                  </button>`
                                : ''
                            }
                            ${
                              p.proofs?.[0]?.download_url
                                ? `<button type="button" class="btn btn-secondary btn-sm" data-view-proof="${escapeHtml(p.proofs[0].download_url)}">View Receipt</button>`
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

      // --------------------------------------------------------------
      // 4. Saved Delivery Addresses
      // --------------------------------------------------------------
      async function loadAddresses() {
        stage.innerHTML = skeletonRows(3);
        try {
          const data = await orderService.listDeliveryAddresses();
          const list = data.delivery_addresses || [];
          const allowedCities = store.state.policies?.delivery?.allowed_cities?.join(', ') || 'Dapitan City';

          stage.innerHTML = `
            <div class="two-col-layout">
              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Saved Delivery Addresses (${list.length})</h2>
                    <p class="card-subtitle">Used when selecting restaurant-managed delivery at checkout.</p>
                  </div>
                </div>
                <div class="card-body">
                  ${
                    list.length === 0
                      ? emptyState('No saved addresses', 'Add a Dapitan City delivery address using the form on the right.', '', icons.pin)
                      : `<div class="flex-col gap-3">
                          ${list
                            .map(
                              (a) => `
                            <article class="card card-muted">
                              <div class="card-body flex justify-between items-start gap-3" style="padding:1rem;">
                                <div>
                                  <div class="font-semibold text-sm">${escapeHtml(a.recipient_name)} · ${escapeHtml(a.recipient_mobile)}</div>
                                  <div class="text-sm text-secondary mt-1">${escapeHtml([a.address_line, a.barangay, a.city, a.province].filter(Boolean).join(', '))}</div>
                                  ${a.landmark ? `<div class="text-xs text-muted mt-1">Landmark: ${escapeHtml(a.landmark)}</div>` : ''}
                                </div>
                                <button type="button" class="btn btn-danger-outline btn-sm shrink-0" data-del-addr="${escapeHtml(a.delivery_address_id)}">Delete</button>
                              </div>
                            </article>
                          `
                            )
                            .join('')}
                        </div>`
                  }
                </div>
              </section>

              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Add Delivery Address</h2>
                    <p class="card-subtitle">Delivery service coverage: <strong>${escapeHtml(allowedCities)}</strong></p>
                  </div>
                </div>
                <div class="card-body">
                  <form id="add-addr-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label" for="addr-name">Recipient Name <span class="req">*</span></label>
                      <input id="addr-name" name="recipient_name" class="input" required autocomplete="name" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="addr-mobile">Recipient Mobile <span class="req">*</span></label>
                      <input id="addr-mobile" name="recipient_mobile" type="tel" class="input" required autocomplete="tel" placeholder="+63917..." />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="addr-line">Street / Address Line <span class="req">*</span></label>
                      <input id="addr-line" name="address_line" class="input" required autocomplete="street-address" />
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label" for="addr-brgy">Barangay</label>
                        <input id="addr-brgy" name="barangay" class="input" placeholder="e.g. Talisay" />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="addr-city">City <span class="req">*</span></label>
                        <input id="addr-city" name="city" class="input" required value="Dapitan City" />
                      </div>
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label" for="addr-prov">Province <span class="req">*</span></label>
                        <input id="addr-prov" name="province" class="input" required value="Zamboanga del Norte" />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="addr-lm">Landmark</label>
                        <input id="addr-lm" name="landmark" class="input" placeholder="Near plaza / gate color" />
                      </div>
                    </div>
                    <div id="addr-err" aria-live="assertive"></div>
                    <button type="submit" class="btn btn-primary mt-1">Save Delivery Address</button>
                  </form>
                </div>
              </section>
            </div>
          `;

          stage.querySelectorAll('[data-del-addr]').forEach((b) =>
            b.addEventListener('click', async () => {
              const ok = await confirmDialog({
                title: 'Delete Delivery Address',
                message: 'Are you sure you want to remove this saved delivery address?',
                confirmLabel: 'Delete Address',
                danger: true,
              });
              if (!ok) return;
              try {
                await orderService.deleteDeliveryAddress(b.dataset.delAddr);
                showToast('Delivery address deleted.', 'success');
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

      switchTab(activeTab, false);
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
        <div class="flex justify-between items-start flex-wrap gap-2">
          <div>
            <h2 class="card-title" style="font-size:1.2rem;">${escapeHtml(r.restaurant_name)} — Table ${escapeHtml(r.table_code)}</h2>
            <div class="text-sm text-secondary mt-1">${formatDateTime(r.starts_at)} – ${formatDateTime(r.ends_at)} · ${r.guest_count} guest${r.guest_count === 1 ? '' : 's'}</div>
            <div class="text-xs text-muted mono mt-1">ID: ${escapeHtml(r.reservation_id)}</div>
          </div>
          ${statusBadge(r.status)}
        </div>

        ${
          r.status === 'CONFIRMED'
            ? `<div class="alert alert-info text-xs"><span class="alert-icon">${icons.info}</span><div>This reservation is confirmed by the restaurant. Cancellation through your customer account is no longer available.</div></div>`
            : ''
        }
        ${r.customer_notes ? `<div class="card card-muted"><div class="card-body text-sm" style="padding:0.85rem;"><strong>Your Notes:</strong> ${escapeHtml(r.customer_notes)}</div></div>` : ''}
        ${r.cancellation_reason ? `<div class="alert alert-warning text-sm"><strong>Cancellation Reason:</strong> ${escapeHtml(r.cancellation_reason)}</div>` : ''}
        ${r.admin_intervention_reason ? `<div class="alert alert-danger text-sm"><strong>Administrative Intervention:</strong> ${escapeHtml(r.admin_intervention_reason)}</div>` : ''}

        <div class="card card-muted">
          <div class="card-header"><h3 class="card-title">Status Timeline</h3></div>
          <div class="card-body">
            <div class="list-stack">
              ${hist
                .map(
                  (h) => `
                <div class="list-row text-sm">
                  <span>${h.old_status ? `${escapeHtml(h.old_status)} → ` : ''}<strong>${escapeHtml(h.new_status)}</strong> ${h.change_reason ? `<span class="text-muted">(${escapeHtml(h.change_reason)})</span>` : ''}</span>
                  <span class="text-xs text-muted">${formatDateTime(h.changed_at)}</span>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        ${
          linkedOrders.length > 0
            ? `<div class="card card-muted">
                <div class="card-header"><h3 class="card-title">Linked Dine-In Pre-Orders</h3></div>
                <div class="card-body">
                  <div class="list-stack">
                    ${linkedOrders
                      .map(
                        (o) => `
                      <div class="list-row text-sm">
                        <span class="mono font-semibold">Order #${escapeHtml(o.order_number)}</span>
                        <div class="flex items-center gap-2">
                          <strong class="tabular-nums">${formatCurrency(o.total_amount)}</strong>
                          ${statusBadge(o.status)}
                        </div>
                      </div>
                    `
                      )
                      .join('')}
                  </div>
                </div>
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
    bodyHtml: loadingState('Loading order breakdown, delivery info, and payments…'),
  });
  try {
    const data = await orderService.getDetail(orderId);
    const o = data.order;
    const items = data.items || [];
    const hist = data.status_history || [];
    const delivery = data.delivery_record;
    const payments = data.payments || [];

    const titleEl = dialog.querySelector('.modal-title');
    if (titleEl) titleEl.textContent = `Order #${o.order_number} — ${o.restaurant_name}`;

    dialog.querySelector('.modal-body').innerHTML = `
      <div class="flex-col gap-4">
        <div class="flex justify-between items-center flex-wrap gap-2">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="badge badge-neutral">${escapeHtml(o.order_type)} · ${escapeHtml(o.fulfillment)}</span>
            <span class="text-xs text-muted">${formatDateTime(o.created_at)}</span>
          </div>
          ${statusBadge(o.status)}
        </div>

        ${orderProgressStepper(o.status, o.fulfillment)}

        <div class="card card-muted">
          <div class="card-header"><h2 class="card-title">Ordered Items (Authoritative Snapshots)</h2></div>
          <div class="card-body">
            <div class="list-stack">
              ${items
                .map(
                  (i) => `
                <div class="list-row">
                  <div>
                    <div class="font-semibold text-sm"><span class="tabular-nums">${i.quantity} ×</span> ${escapeHtml(i.item_name_snapshot)}</div>
                    <div class="text-xs text-muted tabular-nums">${formatCurrency(i.unit_price_snapshot)} each ${i.special_instructions ? `· ${escapeHtml(i.special_instructions)}` : ''}</div>
                  </div>
                  <div class="flex items-center gap-2">
                    <strong class="text-sm tabular-nums">${formatCurrency(i.line_total)}</strong>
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
            </div>
            <hr class="divider" />
            <div class="flex justify-between text-sm text-secondary"><span>Subtotal</span><span class="tabular-nums">${formatCurrency(o.subtotal)}</span></div>
            <div class="flex justify-between text-sm text-secondary mt-1"><span>Delivery Fee</span><span class="tabular-nums">${formatCurrency(o.delivery_fee)}</span></div>
            <div class="flex justify-between font-bold mt-2" style="color:var(--color-primary);font-size:1.05rem;"><span>Total Amount</span><span class="tabular-nums">${formatCurrency(o.total_amount)}</span></div>
          </div>
        </div>

        ${
          delivery
            ? `<div class="card card-muted">
                <div class="card-header"><h2 class="card-title">Restaurant Delivery Tracking</h2>${statusBadge(delivery.status)}</div>
                <div class="card-body text-sm flex-col gap-1">
                  <div><strong>Rider:</strong> ${escapeHtml(delivery.delivery_person_name || 'Pending assignment')} ${delivery.delivery_person_mobile ? `(${escapeHtml(delivery.delivery_person_mobile)})` : ''}</div>
                  ${delivery.delivery_notes ? `<div class="text-xs text-muted">${escapeHtml(delivery.delivery_notes)}</div>` : ''}
                </div>
              </div>`
            : ''
        }

        <div class="card card-muted">
          <div class="card-header"><h2 class="card-title">Payments</h2></div>
          <div class="card-body">
            ${
              payments.length === 0
                ? `<p class="text-sm text-muted">No payment record initialized yet.</p>`
                : `<div class="list-stack">
                    ${payments
                      .map(
                        (p) => `
                      <div class="list-row">
                        <div>
                          <span class="badge badge-neutral">${escapeHtml(p.method_type)}</span>
                          <strong class="text-sm tabular-nums" style="margin-left:0.4rem;">${formatCurrency(p.amount_expected)}</strong>
                          ${p.reference_number ? `<span class="mono text-xs text-muted" style="margin-left:0.4rem;">Ref: ${escapeHtml(p.reference_number)}</span>` : ''}
                          ${p.review_remarks ? `<div class="text-xs text-danger mt-1">${escapeHtml(p.review_remarks)}</div>` : ''}
                        </div>
                        <div class="flex items-center gap-2">
                          ${statusBadge(p.status)}
                          ${
                            p.method_type === 'ONLINE' && (p.status === 'UNPAID' || p.status === 'REJECTED')
                              ? `<button type="button" class="btn btn-primary btn-sm" data-modal-proof="${escapeHtml(p.payment_id)}" data-amt="${p.amount_expected}">${p.status === 'REJECTED' ? 'Resubmit Proof' : 'Upload Proof'}</button>`
                              : ''
                          }
                        </div>
                      </div>
                    `
                      )
                      .join('')}
                  </div>`
            }
          </div>
        </div>

        <div class="card card-muted">
          <div class="card-header"><h2 class="card-title">Order Status History</h2></div>
          <div class="card-body">
            <div class="list-stack">
              ${hist
                .map(
                  (h) => `
                <div class="list-row text-sm">
                  <span>${h.old_status ? `${escapeHtml(h.old_status)} → ` : ''}<strong>${escapeHtml(h.new_status)}</strong></span>
                  <span class="text-xs text-muted">${formatDateTime(h.changed_at)}</span>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    dialog.querySelectorAll('[data-modal-proof]').forEach((b) =>
      b.addEventListener('click', () =>
        openUploadProofModal({
          paymentId: b.dataset.modalProof,
          amountExpected: Number(b.dataset.amt),
          orderNumber: o.order_number,
          stack: true,
          onDone: () => {
            if (onRefresh) onRefresh();
            openOrderDetailModal(orderId, onRefresh);
          },
        })
      )
    );

    dialog.querySelectorAll('[data-rate-food]').forEach((b) =>
      b.addEventListener('click', () =>
        openFoodReviewModal({
          orderItemId: b.dataset.rateFood,
          menuItemId: b.dataset.menuId,
          itemName: b.dataset.itemName,
          stack: true,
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
    lightDismiss: false,
    bodyHtml: `
      <form id="cancel-tx-form" class="flex-col gap-4">
        <p class="text-sm text-secondary">Only PENDING ${kind}s may be cancelled from your customer account. Please share a brief reason.</p>
        <div class="form-group">
          <label class="form-label" for="cancel-reason">Cancellation Reason <span class="req">*</span></label>
          <textarea id="cancel-reason" class="textarea" required minlength="3" placeholder="Explain why you are cancelling…"></textarea>
        </div>
        <div id="cancel-err" aria-live="assertive"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close autofocus>Keep It</button>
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
      <form id="rest-rev-form" class="flex-col gap-4">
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
          <textarea id="rr-text" class="textarea" placeholder="Share your experience with service, ambiance, and dining…"></textarea>
        </div>
        <div id="rr-err" aria-live="assertive"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary">Submit Review</button>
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

function openFoodReviewModal({ menuItemId, orderItemId, itemName, stack = false }) {
  openModal({
    title: `Rate Dish — ${itemName}`,
    size: 'sm',
    stack,
    bodyHtml: `
      <form id="food-rev-form" class="flex-col gap-4">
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
          <textarea id="fr-text" class="textarea" placeholder="How was the taste, portion, and preparation?"></textarea>
        </div>
        <div id="fr-err" aria-live="assertive"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary">Submit Dish Review</button>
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
