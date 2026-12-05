import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { orderService } from '../services/orderService.js';
import { paymentService } from '../services/paymentService.js';
import { reservationService } from '../services/reservationService.js';
import {
  emptyState,
  errorState,
  horizontalBarChart,
  loadingState,
  orderProgressStepper,
  skeletonRows,
  statusBadge,
} from '../components/badges.js';
import { closeModal, confirmDialog, openModal, openSecureDocumentModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { getRolePrefix, mountRestaurantWorkspace } from './restaurantDashboard.js';

// 1. Restaurant Reservations Queue (Owner, Manager, Staff)
export function renderRestaurantReservationsPage(root) {
  const prefix = getRolePrefix(store.state.user?.role);
  let statusFilter = '';

  mountRestaurantWorkspace(root, {
    sectionTitle: 'Reservations Queue',
    activeRoute: `#/${prefix}/reservations`,
    async renderBody(stage, restaurant) {
      async function load() {
        stage.innerHTML = skeletonRows(6);
        try {
          const data = await reservationService.listForRestaurant(restaurant.restaurant_id, {
            status: statusFilter || undefined,
            page: 1,
            limit: 60,
          });
          const list = data.reservations || [];

          stage.innerHTML = `
            <div class="filter-bar">
              <div class="filter-pills" role="group" aria-label="Filter reservations by status">
                ${['', 'PENDING', 'CONFIRMED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'NO_SHOW']
                  .map(
                    (st) =>
                      `<button type="button" class="filter-pill ${statusFilter === st ? 'active' : ''}" data-rf="${st}">${st ? st.replace(/_/g, ' ') : 'All'}</button>`
                  )
                  .join('')}
              </div>
              <span class="text-sm text-muted tabular-nums">${list.length} reservation${list.length === 1 ? '' : 's'}</span>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="Restaurant reservations queue">
                ${
                  list.length === 0
                    ? emptyState('No reservations match this filter', 'Customer table bookings will appear here.', '', icons.calendar)
                    : `<table class="data-table responsive-stack">
                        <thead>
                          <tr>
                            <th scope="col">Customer</th>
                            <th scope="col">Table &amp; Guests</th>
                            <th scope="col">Schedule</th>
                            <th scope="col">Status</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${list
                            .map(
                              (r) => `
                            <tr>
                              <td data-label="Customer">
                                <div class="font-semibold text-sm">${escapeHtml(r.customer_name)}</div>
                                ${r.customer_notes ? `<div class="text-xs text-muted mt-1">Note: ${escapeHtml(r.customer_notes)}</div>` : ''}
                              </td>
                              <td data-label="Table">
                                <div class="font-semibold text-sm">Table ${escapeHtml(r.table_code)}</div>
                                <div class="text-xs text-muted">${r.guest_count} / ${r.capacity} seats</div>
                              </td>
                              <td data-label="Schedule">
                                <div class="text-sm">${formatDateTime(r.starts_at)}</div>
                                <div class="text-xs text-muted">to ${formatDateTime(r.ends_at)}</div>
                              </td>
                              <td data-label="Status">${statusBadge(r.status)}</td>
                              <td data-label="Actions">
                                <div class="flex gap-2 flex-wrap">
                                  ${
                                    r.status === 'PENDING'
                                      ? `<button type="button" class="btn btn-primary btn-sm" data-r-act="CONFIRMED" data-id="${escapeHtml(r.reservation_id)}" data-label="${escapeHtml(r.customer_name)} (Table ${escapeHtml(r.table_code)})">Confirm</button>
                                         <button type="button" class="btn btn-danger-outline btn-sm" data-r-reject="${escapeHtml(r.reservation_id)}">Reject</button>`
                                      : ''
                                  }
                                  ${
                                    r.status === 'CONFIRMED'
                                      ? `<button type="button" class="btn btn-primary btn-sm" data-r-act="COMPLETED" data-id="${escapeHtml(r.reservation_id)}" data-label="${escapeHtml(r.customer_name)} (Table ${escapeHtml(r.table_code)})">Check-In / Complete</button>
                                         <button type="button" class="btn btn-danger-outline btn-sm" data-r-act="NO_SHOW" data-id="${escapeHtml(r.reservation_id)}" data-label="${escapeHtml(r.customer_name)} (Table ${escapeHtml(r.table_code)})">No-Show</button>`
                                      : ''
                                  }
                                  ${
                                    !['PENDING', 'CONFIRMED'].includes(r.status)
                                      ? `<span class="text-xs text-muted">Closed</span>`
                                      : ''
                                  }
                                </div>
                              </td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>`
                }
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-rf]').forEach((b) =>
            b.addEventListener('click', () => {
              statusFilter = b.dataset.rf;
              load();
            })
          );

          stage.querySelectorAll('[data-r-act]').forEach((b) =>
            b.addEventListener('click', async () => {
              const nextStatus = b.dataset.rAct;
              const isNoShow = nextStatus === 'NO_SHOW';
              const ok = await confirmDialog({
                title: `Mark Reservation ${nextStatus.replace(/_/g, ' ')}`,
                message: `Update ${b.dataset.label} to ${nextStatus.replace(/_/g, ' ')}?${
                  nextStatus === 'CONFIRMED'
                    ? ' Once confirmed, the customer can no longer self-cancel.'
                    : ''
                }`,
                confirmLabel: `Confirm ${nextStatus.replace(/_/g, ' ')}`,
                danger: isNoShow,
              });
              if (!ok) return;
              try {
                await reservationService.updateStatus(b.dataset.id, { status: nextStatus });
                showToast(`Reservation marked ${nextStatus}.`, 'success');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          stage.querySelectorAll('[data-r-reject]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: 'Reject Reservation',
                size: 'sm',
                lightDismiss: false,
                bodyHtml: `
                  <form id="rej-res-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label" for="rej-res-reason">Rejection Reason (min 5 characters) <span class="req">*</span></label>
                      <textarea id="rej-res-reason" name="reason" class="textarea" required minlength="5" placeholder="Explain why this booking cannot be accommodated…"></textarea>
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close autofocus>Cancel</button>
                      <button type="submit" class="btn btn-danger">Reject Reservation</button>
                    </div>
                  </form>
                `,
                onMount(el) {
                  el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                  el.querySelector('#rej-res-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    try {
                      await reservationService.updateStatus(b.dataset.rReject, {
                        status: 'REJECTED',
                        reason: new FormData(e.target).get('reason').trim(),
                      });
                      showToast('Reservation rejected.', 'info');
                      closeModal();
                      load();
                    } catch (err) {
                      showToast(err.message, 'danger');
                    }
                  });
                },
              });
            })
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
  });
}

// 2. Restaurant Orders & Delivery Tracking
export function renderRestaurantOrdersPage(root) {
  const prefix = getRolePrefix(store.state.user?.role);
  let statusFilter = '';

  mountRestaurantWorkspace(root, {
    sectionTitle: 'Orders & Delivery Board',
    activeRoute: `#/${prefix}/orders`,
    async renderBody(stage, restaurant) {
      function nextOrderAction(order) {
        switch (order.status) {
          case 'PENDING':
            return { next: 'CONFIRMED', label: 'Confirm Order', rejectable: true };
          case 'CONFIRMED':
            return { next: 'PREPARING', label: 'Start Preparing' };
          case 'PREPARING':
            return { next: 'READY', label: 'Mark Ready' };
          case 'READY':
            return order.fulfillment === 'DELIVERY'
              ? { next: 'OUT_FOR_DELIVERY', label: 'Dispatch Delivery' }
              : { next: 'COMPLETED', label: 'Mark Completed' };
          case 'OUT_FOR_DELIVERY':
            return { next: 'COMPLETED', label: 'Mark Completed' };
          default:
            return null;
        }
      }

      async function load() {
        stage.innerHTML = skeletonRows(6);
        try {
          const data = await orderService.listForRestaurant(restaurant.restaurant_id, {
            status: statusFilter || undefined,
            page: 1,
            limit: 60,
          });
          const orders = data.orders || [];

          stage.innerHTML = `
            <div class="filter-bar">
              <div class="filter-pills" role="group" aria-label="Filter orders by status">
                ${['', 'PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'REJECTED', 'CANCELLED']
                  .map(
                    (st) =>
                      `<button type="button" class="filter-pill ${statusFilter === st ? 'active' : ''}" data-of="${st}">${st ? st.replace(/_/g, ' ') : 'All'}</button>`
                  )
                  .join('')}
              </div>
              <span class="text-sm text-muted tabular-nums">${orders.length} order${orders.length === 1 ? '' : 's'}</span>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="Restaurant orders">
                ${
                  orders.length === 0
                    ? emptyState('No orders found', 'Incoming dine-in, pickup, and delivery orders will appear here.', '', icons.bag)
                    : `<table class="data-table responsive-stack">
                        <thead>
                          <tr>
                            <th scope="col">Order #</th>
                            <th scope="col">Customer</th>
                            <th scope="col">Fulfillment</th>
                            <th scope="col">Total</th>
                            <th scope="col">Status</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${orders
                            .map((o) => {
                              const act = nextOrderAction(o);
                              return `
                                <tr>
                                  <td data-label="Order #">
                                    <strong class="mono">#${escapeHtml(o.order_number)}</strong>
                                    <div class="text-xs text-muted">${formatDateTime(o.created_at)}</div>
                                  </td>
                                  <td data-label="Customer" class="font-semibold text-sm">${escapeHtml(o.customer_name)}</td>
                                  <td data-label="Fulfillment"><span class="badge badge-neutral">${escapeHtml(o.order_type)} · ${escapeHtml(o.fulfillment)}</span></td>
                                  <td data-label="Total" class="font-bold text-primary tabular-nums">${formatCurrency(o.total_amount)}</td>
                                  <td data-label="Status">${statusBadge(o.status)}</td>
                                  <td data-label="Actions">
                                    <div class="flex gap-2 flex-wrap">
                                      <button type="button" class="btn btn-secondary btn-sm" data-o-view="${escapeHtml(o.order_id)}">Inspect</button>
                                      ${
                                        act
                                          ? `<button type="button" class="btn btn-primary btn-sm" data-o-step="${escapeHtml(o.order_id)}" data-next="${act.next}" data-ord-num="${escapeHtml(o.order_number)}">${act.label}</button>`
                                          : ''
                                      }
                                      ${
                                        act?.rejectable
                                          ? `<button type="button" class="btn btn-danger-outline btn-sm" data-o-rej="${escapeHtml(o.order_id)}">Reject</button>`
                                          : ''
                                      }
                                      ${
                                        o.fulfillment === 'DELIVERY' && !['REJECTED', 'CANCELLED'].includes(o.status)
                                          ? `<button type="button" class="btn btn-accent btn-sm" data-o-del="${escapeHtml(o.order_id)}">${icons.truck}<span>Rider</span></button>`
                                          : ''
                                      }
                                    </div>
                                  </td>
                                </tr>
                              `;
                            })
                            .join('')}
                        </tbody>
                      </table>`
                }
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-of]').forEach((b) =>
            b.addEventListener('click', () => {
              statusFilter = b.dataset.of;
              load();
            })
          );

          stage.querySelectorAll('[data-o-step]').forEach((b) =>
            b.addEventListener('click', async () => {
              const nextStatus = b.dataset.next;
              const ok = await confirmDialog({
                title: `Update Order #${b.dataset.ordNum}`,
                message: `Move order #${b.dataset.ordNum} to ${nextStatus.replace(/_/g, ' ')}?`,
                confirmLabel: `Move to ${nextStatus.replace(/_/g, ' ')}`,
              });
              if (!ok) return;
              try {
                await orderService.updateStatus(b.dataset.oStep, { status: nextStatus });
                showToast(`Order moved to ${nextStatus.replace(/_/g, ' ')}.`, 'success');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          stage.querySelectorAll('[data-o-rej]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: 'Reject Pending Order',
                size: 'sm',
                lightDismiss: false,
                bodyHtml: `
                  <form id="rej-ord-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label" for="rej-ord-reason">Rejection Reason (min 5 characters) <span class="req">*</span></label>
                      <textarea id="rej-ord-reason" name="reason" class="textarea" required minlength="5" placeholder="Explain why this order cannot be fulfilled…"></textarea>
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close autofocus>Cancel</button>
                      <button type="submit" class="btn btn-danger">Reject Order</button>
                    </div>
                  </form>
                `,
                onMount(el) {
                  el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                  el.querySelector('#rej-ord-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    try {
                      await orderService.updateStatus(b.dataset.oRej, {
                        status: 'REJECTED',
                        reason: new FormData(e.target).get('reason').trim(),
                      });
                      showToast('Order rejected.', 'info');
                      closeModal();
                      load();
                    } catch (err) {
                      showToast(err.message, 'danger');
                    }
                  });
                },
              });
            })
          );

          stage.querySelectorAll('[data-o-view]').forEach((b) =>
            b.addEventListener('click', async () => {
              const dialog = openModal({
                title: 'Order Details',
                size: 'lg',
                bodyHtml: loadingState('Loading order items and delivery information…'),
              });
              try {
                const detail = await orderService.getDetail(b.dataset.oView);
                const o = detail.order;
                const titleEl = dialog.querySelector('#dd-modal-title');
                if (titleEl) titleEl.textContent = `Order #${o.order_number} — ${o.customer_name}`;

                dialog.querySelector('.modal-body').innerHTML = `
                  <div class="flex-col gap-4">
                    <div class="flex justify-between items-center flex-wrap gap-2">
                      <span class="badge badge-neutral">${escapeHtml(o.order_type)} · ${escapeHtml(o.fulfillment)}</span>
                      ${statusBadge(o.status)}
                    </div>

                    ${orderProgressStepper(o.status, o.fulfillment)}

                    ${o.customer_notes ? `<div class="alert alert-info text-sm"><span class="alert-icon">${icons.info}</span><div><strong>Customer Notes:</strong> ${escapeHtml(o.customer_notes)}</div></div>` : ''}

                    ${
                      detail.delivery_address
                        ? `<div class="card card-muted"><div class="card-body text-sm" style="padding:1rem;">
                            <strong>Delivery Destination:</strong> ${escapeHtml(detail.delivery_address.recipient_name)} (${escapeHtml(detail.delivery_address.recipient_mobile)})<br/>
                            ${escapeHtml([detail.delivery_address.address_line, detail.delivery_address.barangay, detail.delivery_address.city, detail.delivery_address.province].filter(Boolean).join(', '))}
                            ${detail.delivery_address.landmark ? `<div class="text-xs text-muted mt-1">Landmark: ${escapeHtml(detail.delivery_address.landmark)}</div>` : ''}
                          </div></div>`
                        : ''
                    }

                    <div class="card card-muted">
                      <div class="card-header"><h2 class="card-title">Order Items</h2></div>
                      <div class="card-body">
                        <div class="list-stack">
                          ${(detail.items || [])
                            .map(
                              (i) => `
                            <div class="list-row text-sm">
                              <span><strong class="tabular-nums">${i.quantity} ×</strong> ${escapeHtml(i.item_name_snapshot)} ${i.special_instructions ? `<em class="text-muted">(${escapeHtml(i.special_instructions)})</em>` : ''}</span>
                              <strong class="tabular-nums">${formatCurrency(i.line_total)}</strong>
                            </div>
                          `
                            )
                            .join('')}
                        </div>
                        <hr class="divider" />
                        <div class="flex justify-between font-bold text-primary">
                          <span>Total (incl. ${formatCurrency(o.delivery_fee)} delivery)</span>
                          <span class="tabular-nums">${formatCurrency(o.total_amount)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                `;
              } catch (err) {
                dialog.querySelector('.modal-body').innerHTML = errorState(err.message);
              }
            })
          );

          stage.querySelectorAll('[data-o-del]').forEach((b) =>
            b.addEventListener('click', async () => {
              try {
                const detail = await orderService.getDetail(b.dataset.oDel);
                const rec = detail.delivery_record || {};
                openModal({
                  title: `Delivery Rider — Order #${detail.order.order_number}`,
                  size: 'sm',
                  bodyHtml: `
                    <form id="del-form" class="flex-col gap-3">
                      <div class="form-group">
                        <label class="form-label" for="dl-name">Rider Name</label>
                        <input id="dl-name" name="delivery_person_name" class="input" value="${escapeHtml(rec.delivery_person_name || '')}" placeholder="Restaurant delivery rider name" />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="dl-mob">Rider Mobile</label>
                        <input id="dl-mob" name="delivery_person_mobile" type="tel" class="input" value="${escapeHtml(rec.delivery_person_mobile || '')}" placeholder="+639..." />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="dl-stat">Delivery Status</label>
                        <select id="dl-stat" name="status" class="select">
                          ${['PENDING', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'FAILED']
                            .map((s) => `<option value="${s}" ${rec.status === s ? 'selected' : ''}>${s.replace(/_/g, ' ')}</option>`)
                            .join('')}
                        </select>
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="dl-notes">Delivery Notes</label>
                        <textarea id="dl-notes" name="delivery_notes" class="textarea">${escapeHtml(rec.delivery_notes || '')}</textarea>
                      </div>
                      <div class="flex justify-end gap-2">
                        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                        <button type="submit" class="btn btn-primary">Save Delivery Update</button>
                      </div>
                    </form>
                  `,
                  onMount(el) {
                    el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                    el.querySelector('#del-form').addEventListener('submit', async (e) => {
                      e.preventDefault();
                      const fd = new FormData(e.target);
                      try {
                        await orderService.updateDelivery(b.dataset.oDel, {
                          delivery_person_name: fd.get('delivery_person_name').trim() || null,
                          delivery_person_mobile: fd.get('delivery_person_mobile').trim() || null,
                          status: fd.get('status'),
                          delivery_notes: fd.get('delivery_notes').trim() || null,
                        });
                        showToast('Delivery tracking updated.', 'success');
                        closeModal();
                        load();
                      } catch (err) {
                        showToast(err.message, 'danger');
                      }
                    });
                  },
                });
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
  });
}

// 3. Payment Verification & Refunds
export function renderRestaurantPaymentsPage(root) {
  const role = store.state.user?.role;
  const prefix = getRolePrefix(role);
  const canRefund = role === 'RESTAURANT_OWNER' || role === 'RESTAURANT_MANAGER';
  let statusFilter = '';

  mountRestaurantWorkspace(root, {
    sectionTitle: 'Payment Verification',
    activeRoute: `#/${prefix}/payments`,
    async renderBody(stage, restaurant) {
      async function load() {
        stage.innerHTML = skeletonRows(6);
        try {
          const data = await paymentService.listForRestaurant(restaurant.restaurant_id, {
            status: statusFilter || undefined,
            page: 1,
            limit: 60,
          });
          const payments = data.payments || [];

          stage.innerHTML = `
            <div class="alert alert-info mb-4 text-sm">
              <span class="alert-icon">${icons.info}</span>
              <div>
                <strong>Full-Payment Verification Rule:</strong> Online transfer proof approval and cash payment confirmation require the confirmed amount to match the exact full expected order total.
              </div>
            </div>

            <div class="filter-bar">
              <div class="filter-pills" role="group" aria-label="Filter payments by status">
                ${['', 'AWAITING_VERIFICATION', 'UNPAID', 'VERIFIED', 'CASH_RECEIVED', 'REJECTED', 'REFUNDED']
                  .map(
                    (st) =>
                      `<button type="button" class="filter-pill ${statusFilter === st ? 'active' : ''}" data-pf="${st}">${st ? st.replace(/_/g, ' ') : 'All'}</button>`
                  )
                  .join('')}
              </div>
              <span class="text-sm text-muted tabular-nums">${payments.length} record${payments.length === 1 ? '' : 's'}</span>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="Restaurant payment records">
                ${
                  payments.length === 0
                    ? emptyState('No payment records found', 'Customer order payment records and uploaded proofs will appear here.', '', icons.creditCard)
                    : `<table class="data-table responsive-stack">
                        <thead>
                          <tr>
                            <th scope="col">Order #</th>
                            <th scope="col">Method</th>
                            <th scope="col">Expected / Confirmed</th>
                            <th scope="col">Reference #</th>
                            <th scope="col">Status</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${payments
                            .map(
                              (p) => `
                            <tr>
                              <td data-label="Order #">
                                <strong class="mono">#${escapeHtml(p.order_number)}</strong>
                                <div class="text-xs text-muted">${formatDateTime(p.created_at)}</div>
                              </td>
                              <td data-label="Method"><span class="badge badge-neutral">${escapeHtml(p.method_type)}</span></td>
                              <td data-label="Amount">
                                <div class="font-bold tabular-nums">${formatCurrency(p.amount_expected)}</div>
                                ${p.amount_confirmed !== null ? `<div class="text-xs text-success tabular-nums">Confirmed: ${formatCurrency(p.amount_confirmed)}</div>` : ''}
                              </td>
                              <td data-label="Reference" class="mono text-xs">${escapeHtml(p.reference_number || '—')}</td>
                              <td data-label="Status">${statusBadge(p.status)}</td>
                              <td data-label="Actions">
                                <div class="flex gap-2 flex-wrap">
                                  ${
                                    p.method_type === 'ONLINE' && p.status === 'AWAITING_VERIFICATION'
                                      ? `<button type="button" class="btn btn-primary btn-sm" data-review-pay="${escapeHtml(p.order_id)}" data-pay-id="${escapeHtml(p.payment_id)}" data-expected="${p.amount_expected}">Review Proof</button>`
                                      : ''
                                  }
                                  ${
                                    p.method_type === 'CASH' && p.status === 'UNPAID'
                                      ? `<button type="button" class="btn btn-primary btn-sm" data-cash-pay="${escapeHtml(p.payment_id)}" data-expected="${p.amount_expected}">Confirm Cash</button>`
                                      : ''
                                  }
                                  ${
                                    canRefund && (p.status === 'VERIFIED' || p.status === 'CASH_RECEIVED')
                                      ? `<button type="button" class="btn btn-danger-outline btn-sm" data-refund-pay="${escapeHtml(p.payment_id)}">Mark Refunded</button>`
                                      : ''
                                  }
                                </div>
                              </td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>`
                }
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-pf]').forEach((b) =>
            b.addEventListener('click', () => {
              statusFilter = b.dataset.pf;
              load();
            })
          );

          stage.querySelectorAll('[data-review-pay]').forEach((b) =>
            b.addEventListener('click', async () => {
              try {
                const ordPay = await paymentService.listForOrder(b.dataset.reviewPay);
                const pay = (ordPay.payments || []).find((x) => x.payment_id === b.dataset.payId);
                const submittedProof = (pay?.proofs || []).find((pr) => pr.status === 'SUBMITTED');
                if (!submittedProof) {
                  showToast('No pending submitted proof found for this payment.', 'warning');
                  return;
                }

                openModal({
                  title: `Review Payment Proof — Expected ${formatCurrency(b.dataset.expected)}`,
                  size: 'lg',
                  lightDismiss: false,
                  bodyHtml: `
                    <div class="flex-col gap-4">
                      <div class="card card-muted">
                        <div class="card-body flex justify-between items-center flex-wrap gap-3" style="padding:1rem;">
                          <div>
                            <div class="text-sm">Reference: <strong class="mono">${escapeHtml(submittedProof.reference_number || pay.reference_number || 'None provided')}</strong></div>
                            <div class="text-xs text-muted mt-1">Submitted ${formatDateTime(submittedProof.submitted_at)}</div>
                          </div>
                          <button type="button" class="btn btn-secondary btn-sm" id="btn-open-proof-file">Inspect Receipt Image / PDF</button>
                        </div>
                      </div>

                      <form id="rev-proof-form" class="flex-col gap-4">
                        <div class="form-group">
                          <label class="form-label" for="rp-approve">Verification Decision <span class="req">*</span></label>
                          <select name="approve" id="rp-approve" class="select">
                            <option value="true">Approve — Exact Full Payment Verified</option>
                            <option value="false">Reject — Invalid / Unmatched Proof</option>
                          </select>
                        </div>
                        <div class="form-group" id="rp-amt-group">
                          <label class="form-label" for="rp-amt">Confirmed Amount (must equal ${Number(b.dataset.expected).toFixed(2)}) <span class="req">*</span></label>
                          <input id="rp-amt" name="amount_confirmed" type="number" step="0.01" class="input tabular-nums" value="${Number(b.dataset.expected).toFixed(2)}" />
                        </div>
                        <div class="form-group">
                          <label class="form-label" for="rp-rem">Review Remarks (required ≥ 5 chars when rejecting)</label>
                          <textarea id="rp-rem" name="remarks" class="textarea" placeholder="Verified in merchant wallet / or clear rejection reason…"></textarea>
                        </div>
                        <div id="rp-err" aria-live="assertive"></div>
                        <div class="flex justify-end gap-2">
                          <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                          <button type="submit" class="btn btn-primary">Submit Verification Decision</button>
                        </div>
                      </form>
                    </div>
                  `,
                  onMount(el) {
                    el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                    el.querySelector('#btn-open-proof-file')?.addEventListener('click', () => {
                      openSecureDocumentModal({
                        title: 'Customer Payment Proof',
                        downloadUrl: submittedProof.download_url,
                        filename: submittedProof.original_filename || 'payment-proof',
                      });
                    });
                    const appSel = el.querySelector('#rp-approve');
                    const amtGroup = el.querySelector('#rp-amt-group');
                    appSel.addEventListener('change', () => {
                      amtGroup.style.display = appSel.value === 'true' ? 'flex' : 'none';
                    });

                    el.querySelector('#rev-proof-form').addEventListener('submit', async (e) => {
                      e.preventDefault();
                      const fd = new FormData(e.target);
                      const approve = fd.get('approve') === 'true';
                      try {
                        await paymentService.reviewProof(submittedProof.payment_proof_id, {
                          approve,
                          amount_confirmed: approve ? Number(fd.get('amount_confirmed')) : null,
                          remarks: fd.get('remarks').trim() || null,
                        });
                        showToast(approve ? 'Payment proof VERIFIED!' : 'Payment proof rejected.', approve ? 'success' : 'info');
                        closeModal();
                        load();
                      } catch (err) {
                        el.querySelector('#rp-err').innerHTML = errorState(err.message);
                      }
                    });
                  },
                });
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          stage.querySelectorAll('[data-cash-pay]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: 'Confirm Cash Payment Received',
                size: 'sm',
                lightDismiss: false,
                bodyHtml: `
                  <form id="cash-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label" for="cash-amt">Exact Cash Received (PHP) <span class="req">*</span></label>
                      <input id="cash-amt" name="amount_confirmed" type="number" step="0.01" class="input tabular-nums" required value="${Number(b.dataset.expected).toFixed(2)}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="cash-rem">Remarks</label>
                      <input id="cash-rem" name="remarks" class="input" placeholder="Paid at counter / collected by rider" />
                    </div>
                    <div id="cash-err" aria-live="assertive"></div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                      <button type="submit" class="btn btn-primary">Confirm Cash Received</button>
                    </div>
                  </form>
                `,
                onMount(el) {
                  el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                  el.querySelector('#cash-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const fd = new FormData(e.target);
                    try {
                      await paymentService.confirmCash(b.dataset.cashPay, {
                        amount_confirmed: Number(fd.get('amount_confirmed')),
                        remarks: fd.get('remarks').trim() || null,
                      });
                      showToast('Cash payment marked CASH_RECEIVED.', 'success');
                      closeModal();
                      load();
                    } catch (err) {
                      el.querySelector('#cash-err').innerHTML = errorState(err.message);
                    }
                  });
                },
              });
            })
          );

          stage.querySelectorAll('[data-refund-pay]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: 'Mark Payment as Refunded',
                size: 'sm',
                lightDismiss: false,
                bodyHtml: `
                  <form id="ref-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label" for="ref-rem">Refund Reason (min 5 characters) <span class="req">*</span></label>
                      <textarea id="ref-rem" name="remarks" class="textarea" required minlength="5" placeholder="Document refund method and reason…"></textarea>
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close autofocus>Cancel</button>
                      <button type="submit" class="btn btn-danger">Mark Refunded</button>
                    </div>
                  </form>
                `,
                onMount(el) {
                  el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                  el.querySelector('#ref-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    try {
                      await paymentService.refund(b.dataset.refundPay, new FormData(e.target).get('remarks').trim());
                      showToast('Payment marked REFUNDED.', 'info');
                      closeModal();
                      load();
                    } catch (err) {
                      showToast(err.message, 'danger');
                    }
                  });
                },
              });
            })
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
  });
}

// 4. Restaurant Reports (100% Real Backend Data & Meaningful Charts)
export function renderRestaurantReportsPage(root) {
  const prefix = getRolePrefix(store.state.user?.role);
  mountRestaurantWorkspace(root, {
    sectionTitle: 'Operational Reports',
    activeRoute: `#/${prefix}/reports`,
    async renderBody(stage, restaurant) {
      try {
        const [resData, ordData, payData] = await Promise.all([
          reservationService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
          orderService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
          paymentService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
        ]);

        const countBy = (arr, field) => {
          const map = {};
          for (const item of arr) {
            const k = item[field] || 'UNKNOWN';
            map[k] = (map[k] || 0) + 1;
          }
          return map;
        };

        const reservations = resData.reservations || [];
        const orders = ordData.orders || [];
        const payList = payData.payments || [];

        const resCounts = countBy(reservations, 'status');
        const ordCounts = countBy(orders, 'status');
        const fulfillCounts = countBy(orders, 'fulfillment');

        const verifiedTotal = payList
          .filter((p) => p.status === 'VERIFIED')
          .reduce((s, p) => s + Number(p.amount_confirmed || 0), 0);
        const cashTotal = payList
          .filter((p) => p.status === 'CASH_RECEIVED')
          .reduce((s, p) => s + Number(p.amount_confirmed || 0), 0);
        const refundedTotal = payList
          .filter((p) => p.status === 'REFUNDED')
          .reduce((s, p) => s + Number(p.amount_confirmed || p.amount_expected || 0), 0);

        stage.innerHTML = `
          <div class="stats-grid mb-6">
            <div class="stat-card">
              <div class="stat-card-top"><span>Verified Online Payments</span><span class="stat-card-icon">${icons.creditCard}</span></div>
              <div class="stat-card-value is-currency">${formatCurrency(verifiedTotal)}</div>
              <div class="stat-card-sub">Confirmed from verified online proofs</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Cash Payments Confirmed</span><span class="stat-card-icon">${icons.checkCircle}</span></div>
              <div class="stat-card-value is-currency">${formatCurrency(cashTotal)}</div>
              <div class="stat-card-sub">Status: CASH_RECEIVED</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Combined Confirmed Revenue</span><span class="stat-card-icon">${icons.chart}</span></div>
              <div class="stat-card-value is-currency">${formatCurrency(verifiedTotal + cashTotal)}</div>
              <div class="stat-card-sub">Based on ${payList.length} loaded payment record(s)</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Refunded Total</span><span class="stat-card-icon is-danger">${icons.xCircle}</span></div>
              <div class="stat-card-value is-currency" style="color:var(--color-danger);">${formatCurrency(refundedTotal)}</div>
              <div class="stat-card-sub">Status: REFUNDED</div>
            </div>
          </div>

          <div class="two-col-equal mb-6">
            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Reservations by Status (${resData.pagination?.total ?? reservations.length})</h2>
              </div>
              <div class="card-body">
                ${horizontalBarChart({
                  caption: 'Exact counts from restaurant reservation records.',
                  rows: Object.entries(resCounts).map(([st, cnt]) => ({
                    label: st.replace(/_/g, ' '),
                    value: cnt,
                    tone: st === 'CONFIRMED' || st === 'COMPLETED' ? 'success' : st === 'PENDING' ? 'warning' : 'danger',
                  })),
                })}
              </div>
            </section>

            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Orders by Status (${ordData.pagination?.total ?? orders.length})</h2>
              </div>
              <div class="card-body">
                ${horizontalBarChart({
                  caption: 'Exact counts from restaurant order records.',
                  rows: Object.entries(ordCounts).map(([st, cnt]) => ({
                    label: st.replace(/_/g, ' '),
                    value: cnt,
                    tone:
                      st === 'COMPLETED' || st === 'CONFIRMED'
                        ? 'success'
                        : st === 'READY' || st === 'OUT_FOR_DELIVERY'
                        ? 'info'
                        : st === 'PENDING' || st === 'PREPARING'
                        ? 'warning'
                        : 'danger',
                  })),
                })}
              </div>
            </section>
          </div>

          <section class="card">
            <div class="card-header">
              <h2 class="card-title">Order Mix by Fulfillment Method</h2>
            </div>
            <div class="card-body">
              ${horizontalBarChart({
                caption: 'Distribution across Dine-In Pre-Order, Self Pickup, and Restaurant-Managed Delivery.',
                rows: Object.entries(fulfillCounts).map(([f, cnt]) => ({
                  label: f.replace(/_/g, ' '),
                  value: cnt,
                  tone: f === 'DELIVERY' ? 'info' : f === 'DINE_IN' ? 'warning' : 'success',
                })),
              })}
            </div>
          </section>
        `;
      } catch (err) {
        stage.innerHTML = errorState(err.message);
      }
    },
  });
}
