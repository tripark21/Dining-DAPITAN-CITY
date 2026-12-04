import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime } from '../core/format.js';
import { store } from '../core/store.js';
import { orderService } from '../services/orderService.js';
import { paymentService } from '../services/paymentService.js';
import { reservationService } from '../services/reservationService.js';
import { emptyState, errorState, loadingState, statusBadge } from '../components/badges.js';
import { closeModal, openModal, openSecureDocumentModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { getRolePrefix, mountRestaurantWorkspace } from './restaurantDashboard.js';

// 1. Restaurant Reservations Management (Owner, Manager, Staff)
export function renderRestaurantReservationsPage(root) {
  const prefix = getRolePrefix(store.state.user?.role);
  let statusFilter = '';

  mountRestaurantWorkspace(root, {
    sectionTitle: 'Reservations Queue',
    activeRoute: `#/${prefix}/reservations`,
    async renderBody(stage, restaurant) {
      async function load() {
        stage.innerHTML = loadingState('Loading reservations…');
        try {
          const data = await reservationService.listForRestaurant(restaurant.restaurant_id, {
            status: statusFilter || undefined,
            page: 1,
            limit: 60,
          });
          const list = data.reservations || [];

          stage.innerHTML = `
            <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div class="flex gap-2 flex-wrap">
                ${['', 'PENDING', 'CONFIRMED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'NO_SHOW']
                  .map(
                    (st) =>
                      `<button type="button" class="btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-secondary'}" data-rf="${st}">${st || 'All'}</button>`
                  )
                  .join('')}
              </div>
              <span class="text-sm text-muted">${list.length} reservation(s)</span>
            </div>

            <div class="card">
              <div class="table-wrap">
                ${
                  list.length === 0
                    ? emptyState('No reservations match this filter', 'Customer table bookings will appear here.')
                    : `<table class="data-table">
                        <thead>
                          <tr>
                            <th>Customer</th>
                            <th>Table & Guests</th>
                            <th>Schedule</th>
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
                                <div class="font-semibold">${escapeHtml(r.customer_name)}</div>
                                ${r.customer_notes ? `<div class="text-xs text-muted">${escapeHtml(r.customer_notes)}</div>` : ''}
                              </td>
                              <td>Table <strong>${escapeHtml(r.table_code)}</strong> · ${r.guest_count}/${r.capacity}</td>
                              <td>
                                <div class="text-sm">${formatDateTime(r.starts_at)}</div>
                                <div class="text-xs text-muted">to ${formatDateTime(r.ends_at)}</div>
                              </td>
                              <td>${statusBadge(r.status)}</td>
                              <td>
                                <div class="flex gap-2 flex-wrap">
                                  ${
                                    r.status === 'PENDING'
                                      ? `<button type="button" class="btn btn-primary btn-sm" data-r-act="CONFIRMED" data-id="${escapeHtml(r.reservation_id)}">Confirm</button>
                                         <button type="button" class="btn btn-danger-outline btn-sm" data-r-reject="${escapeHtml(r.reservation_id)}">Reject</button>`
                                      : ''
                                  }
                                  ${
                                    r.status === 'CONFIRMED'
                                      ? `<button type="button" class="btn btn-primary btn-sm" data-r-act="COMPLETED" data-id="${escapeHtml(r.reservation_id)}">Check-In / Complete</button>
                                         <button type="button" class="btn btn-secondary btn-sm" data-r-act="NO_SHOW" data-id="${escapeHtml(r.reservation_id)}">No-Show</button>`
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
              try {
                await reservationService.updateStatus(b.dataset.id, { status: b.dataset.rAct });
                showToast(`Reservation marked ${b.dataset.rAct}.`, 'success');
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
                bodyHtml: `
                  <form id="rej-res-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Rejection Reason (min 5 chars) <span class="req">*</span></label>
                      <textarea name="reason" class="textarea" required minlength="5"></textarea>
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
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
              ? { next: 'OUT_FOR_DELIVERY', label: 'Dispatch Out for Delivery' }
              : { next: 'COMPLETED', label: 'Mark Completed' };
          case 'OUT_FOR_DELIVERY':
            return { next: 'COMPLETED', label: 'Mark Completed' };
          default:
            return null;
        }
      }

      async function load() {
        stage.innerHTML = loadingState('Loading restaurant orders…');
        try {
          const data = await orderService.listForRestaurant(restaurant.restaurant_id, {
            status: statusFilter || undefined,
            page: 1,
            limit: 60,
          });
          const orders = data.orders || [];

          stage.innerHTML = `
            <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div class="flex gap-2 flex-wrap">
                ${['', 'PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'REJECTED', 'CANCELLED']
                  .map(
                    (st) =>
                      `<button type="button" class="btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-secondary'}" data-of="${st}">${st ? st.replace(/_/g, ' ') : 'All'}</button>`
                  )
                  .join('')}
              </div>
              <span class="text-sm text-muted">${orders.length} order(s)</span>
            </div>

            <div class="card">
              <div class="table-wrap">
                ${
                  orders.length === 0
                    ? emptyState('No orders found', 'Incoming dine-in and takeout orders will appear here.')
                    : `<table class="data-table">
                        <thead>
                          <tr>
                            <th>Order #</th>
                            <th>Customer</th>
                            <th>Type</th>
                            <th>Total</th>
                            <th>Status</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${orders
                            .map((o) => {
                              const act = nextOrderAction(o);
                              return `
                                <tr>
                                  <td>
                                    <strong class="mono">#${escapeHtml(o.order_number)}</strong>
                                    <div class="text-xs text-muted">${formatDateTime(o.created_at)}</div>
                                  </td>
                                  <td class="font-semibold">${escapeHtml(o.customer_name)}</td>
                                  <td><span class="badge badge-neutral">${escapeHtml(o.order_type)} · ${escapeHtml(o.fulfillment)}</span></td>
                                  <td class="font-bold text-primary">${formatCurrency(o.total_amount)}</td>
                                  <td>${statusBadge(o.status)}</td>
                                  <td>
                                    <div class="flex gap-2 flex-wrap">
                                      <button type="button" class="btn btn-secondary btn-sm" data-o-view="${escapeHtml(o.order_id)}">Inspect</button>
                                      ${
                                        act
                                          ? `<button type="button" class="btn btn-primary btn-sm" data-o-step="${escapeHtml(o.order_id)}" data-next="${act.next}">${act.label}</button>`
                                          : ''
                                      }
                                      ${
                                        act?.rejectable
                                          ? `<button type="button" class="btn btn-danger-outline btn-sm" data-o-rej="${escapeHtml(o.order_id)}">Reject</button>`
                                          : ''
                                      }
                                      ${
                                        o.fulfillment === 'DELIVERY' && !['REJECTED', 'CANCELLED'].includes(o.status)
                                          ? `<button type="button" class="btn btn-accent btn-sm" data-o-del="${escapeHtml(o.order_id)}">Delivery Rider</button>`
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
              try {
                await orderService.updateStatus(b.dataset.oStep, { status: b.dataset.next });
                showToast(`Order moved to ${b.dataset.next}.`, 'success');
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
                bodyHtml: `
                  <form id="rej-ord-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Rejection Reason (min 5 chars) <span class="req">*</span></label>
                      <textarea name="reason" class="textarea" required minlength="5"></textarea>
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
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
                bodyHtml: loadingState('Loading order items & address…'),
              });
              try {
                const detail = await orderService.getDetail(b.dataset.oView);
                const o = detail.order;
                dialog.querySelector('.modal-header h3').textContent = `Order #${o.order_number} — ${o.customer_name}`;
                dialog.querySelector('.modal-body').innerHTML = `
                  <div class="flex-col gap-4">
                    <div class="flex justify-between items-center">
                      <span class="badge badge-neutral">${escapeHtml(o.order_type)} · ${escapeHtml(o.fulfillment)}</span>
                      ${statusBadge(o.status)}
                    </div>
                    ${o.customer_notes ? `<div class="alert alert-info text-sm">Customer Notes: ${escapeHtml(o.customer_notes)}</div>` : ''}
                    ${
                      detail.delivery_address
                        ? `<div class="card"><div class="card-body text-sm">
                            <strong>Delivery Address:</strong> ${escapeHtml(detail.delivery_address.recipient_name)} (${escapeHtml(detail.delivery_address.recipient_mobile)})<br/>
                            ${escapeHtml([detail.delivery_address.address_line, detail.delivery_address.barangay, detail.delivery_address.city, detail.delivery_address.province].filter(Boolean).join(', '))}
                          </div></div>`
                        : ''
                    }
                    <div class="card">
                      <div class="card-header"><h4 class="card-title">Order Items</h4></div>
                      <div class="card-body">
                        ${(detail.items || [])
                          .map(
                            (i) => `
                          <div class="flex justify-between text-sm mb-2">
                            <span>${i.quantity} × ${escapeHtml(i.item_name_snapshot)} ${i.special_instructions ? `<em class="text-muted">(${escapeHtml(i.special_instructions)})</em>` : ''}</span>
                            <strong>${formatCurrency(i.line_total)}</strong>
                          </div>
                        `
                          )
                          .join('')}
                        <hr style="border:none;border-top:1px solid var(--color-border);margin:0.5rem 0;" />
                        <div class="flex justify-between font-bold text-primary">
                          <span>Total (incl. ${formatCurrency(o.delivery_fee)} delivery)</span>
                          <span>${formatCurrency(o.total_amount)}</span>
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
              const detail = await orderService.getDetail(b.dataset.oDel);
              const rec = detail.delivery_record || {};
              openModal({
                title: `Restaurant Delivery Tracking — Order #${detail.order.order_number}`,
                size: 'sm',
                bodyHtml: `
                  <form id="del-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Rider Name</label>
                      <input name="delivery_person_name" class="input" value="${escapeHtml(rec.delivery_person_name || '')}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Rider Mobile</label>
                      <input name="delivery_person_mobile" class="input" value="${escapeHtml(rec.delivery_person_mobile || '')}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Delivery Status</label>
                      <select name="status" class="select">
                        ${['PENDING', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'FAILED']
                          .map((s) => `<option value="${s}" ${rec.status === s ? 'selected' : ''}>${s}</option>`)
                          .join('')}
                      </select>
                    </div>
                    <div class="form-group">
                      <label class="form-label">Delivery Notes</label>
                      <textarea name="delivery_notes" class="textarea">${escapeHtml(rec.delivery_notes || '')}</textarea>
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                      <button type="submit" class="btn btn-primary">Update Delivery</button>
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
                      showToast('Delivery record updated.', 'success');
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
        stage.innerHTML = loadingState('Loading payment queue…');
        try {
          const data = await paymentService.listForRestaurant(restaurant.restaurant_id, {
            status: statusFilter || undefined,
            page: 1,
            limit: 60,
          });
          const payments = data.payments || [];

          stage.innerHTML = `
            <div class="alert alert-info mb-4 text-sm">
              <span><strong>Full-Payment Verification Rule:</strong> Online proof approval (<code>sp_review_payment_proof</code>) and Cash confirmation require the confirmed amount to exactly match the full expected order total.</span>
            </div>

            <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div class="flex gap-2 flex-wrap">
                ${['', 'AWAITING_VERIFICATION', 'UNPAID', 'VERIFIED', 'CASH_RECEIVED', 'REJECTED', 'REFUNDED']
                  .map(
                    (st) =>
                      `<button type="button" class="btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-secondary'}" data-pf="${st}">${st ? st.replace(/_/g, ' ') : 'All'}</button>`
                  )
                  .join('')}
              </div>
              <span class="text-sm text-muted">${payments.length} payment record(s)</span>
            </div>

            <div class="card">
              <div class="table-wrap">
                ${
                  payments.length === 0
                    ? emptyState('No payments found', 'Customer payment records and uploaded proofs will appear here.')
                    : `<table class="data-table">
                        <thead>
                          <tr>
                            <th>Order #</th>
                            <th>Method</th>
                            <th>Expected / Confirmed</th>
                            <th>Reference #</th>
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
                                <div class="text-xs text-muted">${formatDateTime(p.created_at)}</div>
                              </td>
                              <td><span class="badge badge-neutral">${escapeHtml(p.method_type)}</span></td>
                              <td>
                                <div class="font-bold">${formatCurrency(p.amount_expected)}</div>
                                ${p.amount_confirmed !== null ? `<div class="text-xs text-success">Confirmed: ${formatCurrency(p.amount_confirmed)}</div>` : ''}
                              </td>
                              <td class="mono text-xs">${escapeHtml(p.reference_number || '—')}</td>
                              <td>${statusBadge(p.status)}</td>
                              <td>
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
              const ordPay = await paymentService.listForOrder(b.dataset.reviewPay);
              const pay = (ordPay.payments || []).find((x) => x.payment_id === b.dataset.payId);
              const submittedProof = (pay?.proofs || []).find((pr) => pr.status === 'SUBMITTED');
              if (!submittedProof) {
                showToast('No pending submitted proof found.', 'warning');
                return;
              }

              openModal({
                title: `Review Payment Proof — Expected ${formatCurrency(b.dataset.expected)}`,
                size: 'lg',
                bodyHtml: `
                  <div class="flex-col gap-4">
                    <div class="flex justify-between items-center flex-wrap gap-2">
                      <div>
                        <div class="text-sm">Reference: <strong class="mono">${escapeHtml(submittedProof.reference_number || pay.reference_number || 'None')}</strong></div>
                        <div class="text-xs text-muted">Submitted ${formatDateTime(submittedProof.submitted_at)}</div>
                      </div>
                      <button type="button" class="btn btn-secondary btn-sm" id="btn-open-proof-file">Open Proof Image / PDF</button>
                    </div>

                    <form id="rev-proof-form" class="flex-col gap-3">
                      <div class="form-group">
                        <label class="form-label">Decision <span class="req">*</span></label>
                        <select name="approve" id="rp-approve" class="select">
                          <option value="true">Approve — Exact Full Payment Verified</option>
                          <option value="false">Reject — Invalid / Unmatched Proof</option>
                        </select>
                      </div>
                      <div class="form-group" id="rp-amt-group">
                        <label class="form-label">Confirmed Amount (must equal ${Number(b.dataset.expected).toFixed(2)}) <span class="req">*</span></label>
                        <input name="amount_confirmed" type="number" step="0.01" class="input" value="${Number(b.dataset.expected).toFixed(2)}" />
                      </div>
                      <div class="form-group">
                        <label class="form-label">Review Remarks (required >=5 chars when rejecting)</label>
                        <textarea name="remarks" class="textarea" placeholder="Verified in merchant app / or reason for rejection…"></textarea>
                      </div>
                      <div id="rp-err"></div>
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
                      filename: submittedProof.original_filename || 'proof',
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
            })
          );

          stage.querySelectorAll('[data-cash-pay]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: 'Confirm Cash Received',
                size: 'sm',
                bodyHtml: `
                  <form id="cash-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Exact Cash Received (PHP) <span class="req">*</span></label>
                      <input name="amount_confirmed" type="number" step="0.01" class="input" required value="${Number(b.dataset.expected).toFixed(2)}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Remarks</label>
                      <input name="remarks" class="input" placeholder="Paid at counter / collected by rider" />
                    </div>
                    <div id="cash-err"></div>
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
                bodyHtml: `
                  <form id="ref-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Refund Reason (min 5 chars) <span class="req">*</span></label>
                      <textarea name="remarks" class="textarea" required minlength="5"></textarea>
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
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

// 4. Restaurant Reports (Real Backend Data Only)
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

        const resCounts = countBy(resData.reservations || [], 'status');
        const ordCounts = countBy(ordData.orders || [], 'status');
        const payList = payData.payments || [];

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
              <div class="stat-card-top"><span>Verified Online Payments</span></div>
              <div class="stat-card-value" style="font-size:1.5rem;">${formatCurrency(verifiedTotal)}</div>
              <div class="stat-card-sub">From vw_restaurant_payment_summary</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Cash Payments Confirmed</span></div>
              <div class="stat-card-value" style="font-size:1.5rem;">${formatCurrency(cashTotal)}</div>
              <div class="stat-card-sub">Status: CASH_RECEIVED</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Refunded Total</span></div>
              <div class="stat-card-value" style="font-size:1.5rem;color:var(--color-danger);">${formatCurrency(refundedTotal)}</div>
              <div class="stat-card-sub">Status: REFUNDED</div>
            </div>
          </div>

          <div class="two-col-layout">
            <div class="card">
              <div class="card-header"><h3 class="card-title">Reservations by Status (${resData.pagination?.total ?? 0} total)</h3></div>
              <div class="card-body">
                ${
                  Object.keys(resCounts).length === 0
                    ? `<p class="text-sm text-muted">No reservation records yet.</p>`
                    : Object.entries(resCounts)
                        .map(
                          ([st, cnt]) =>
                            `<div class="flex justify-between items-center mb-2">${statusBadge(st)}<strong>${cnt}</strong></div>`
                        )
                        .join('')
                }
              </div>
            </div>

            <div class="card">
              <div class="card-header"><h3 class="card-title">Orders by Status (${ordData.pagination?.total ?? 0} total)</h3></div>
              <div class="card-body">
                ${
                  Object.keys(ordCounts).length === 0
                    ? `<p class="text-sm text-muted">No order records yet.</p>`
                    : Object.entries(ordCounts)
                        .map(
                          ([st, cnt]) =>
                            `<div class="flex justify-between items-center mb-2">${statusBadge(st)}<strong>${cnt}</strong></div>`
                        )
                        .join('')
                }
              </div>
            </div>
          </div>
        `;
      } catch (err) {
        stage.innerHTML = errorState(err.message);
      }
    },
  });
}
