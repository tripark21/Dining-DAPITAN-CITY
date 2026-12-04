import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { orderService } from '../services/orderService.js';
import { paymentService } from '../services/paymentService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { emptyState } from './badges.js';
import { closeModal, openModal } from './modal.js';
import { closeDrawer } from './notificationsPanel.js';
import { bindFilePreview, hydrateSecureImages, secureImageTag } from './secureMedia.js';
import { showToast } from './toast.js';

export function openCartDrawer() {
  const root = document.getElementById('drawer-root');
  if (!root) return;

  const { cart } = store.state;
  const subtotal = store.getCartSubtotal();

  root.innerHTML = `
    <div class="drawer-backdrop" data-cart-backdrop>
      <div class="drawer-panel" role="dialog" aria-label="Shopping Cart">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            ${icons.bag}
            <div>
              <h3 class="card-title">Your Cart</h3>
              ${cart.restaurantName ? `<p class="text-xs text-muted">${escapeHtml(cart.restaurantName)}</p>` : ''}
            </div>
          </div>
          <button type="button" class="btn btn-ghost btn-icon" data-cart-close aria-label="Close cart">${icons.close}</button>
        </div>

        <div class="modal-body" data-cart-body>
          ${
            cart.items.length === 0
              ? emptyState('Your cart is empty', 'Browse an approved restaurant in Dapitan City and add menu items to begin an order.')
              : `
            <div class="flex-col gap-3">
              ${cart.items
                .map(
                  (item) => `
                <div class="card">
                  <div class="card-body" style="padding:0.85rem;display:flex;gap:0.75rem;">
                    <div style="width:64px;height:64px;border-radius:8px;overflow:hidden;background:var(--color-bg-subtle);flex-shrink:0;display:flex;align-items:center;justify-content:center;">
                      ${item.image_url ? secureImageTag(item.image_url, item.item_name) : icons.utensils}
                    </div>
                    <div style="flex:1;min-width:0;">
                      <div class="flex justify-between gap-2">
                        <strong class="text-sm">${escapeHtml(item.item_name)}</strong>
                        <button type="button" class="btn btn-ghost btn-sm" style="color:var(--color-danger);padding:2px 6px;" data-remove-item="${escapeHtml(item.menu_item_id)}">Remove</button>
                      </div>
                      <div class="text-xs text-muted">${formatCurrency(item.price)} each</div>
                      <div class="flex items-center justify-between mt-2">
                        <div class="flex items-center gap-2">
                          <button type="button" class="btn btn-secondary btn-sm" data-dec-item="${escapeHtml(item.menu_item_id)}">−</button>
                          <span class="font-semibold text-sm">${item.quantity}</span>
                          <button type="button" class="btn btn-secondary btn-sm" data-inc-item="${escapeHtml(item.menu_item_id)}">+</button>
                        </div>
                        <strong class="text-sm text-primary">${formatCurrency(item.price * item.quantity)}</strong>
                      </div>
                      <input type="text" class="input mt-2" style="padding:0.35rem 0.6rem;font-size:0.8rem;" placeholder="Special instructions (optional)" value="${escapeHtml(item.special_instructions || '')}" data-note-item="${escapeHtml(item.menu_item_id)}" />
                    </div>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
            <div class="alert alert-info mt-4 text-xs">
              <span>Estimated subtotal: <strong>${formatCurrency(subtotal)}</strong>. Final item availability, unit prices, delivery fee, and order total are authoritatively computed by the backend upon submission.</span>
            </div>
          `
          }
        </div>

        ${
          cart.items.length > 0
            ? `<div class="modal-footer" style="justify-content:space-between;">
                <button type="button" class="btn btn-ghost btn-sm" data-clear-cart>Clear Cart</button>
                <button type="button" class="btn btn-primary" data-proceed-checkout>Proceed to Checkout</button>
              </div>`
            : ''
        }
      </div>
    </div>
  `;

  hydrateSecureImages(root);

  const backdrop = root.querySelector('[data-cart-backdrop]');
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDrawer();
  });
  root.querySelector('[data-cart-close]')?.addEventListener('click', closeDrawer);
  root.querySelector('[data-clear-cart]')?.addEventListener('click', () => {
    store.clearCart();
    openCartDrawer();
  });

  root.querySelectorAll('[data-remove-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.removeFromCart(btn.dataset.removeItem);
      openCartDrawer();
    });
  });
  root.querySelectorAll('[data-dec-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = store.state.cart.items.find((i) => i.menu_item_id === btn.dataset.decItem);
      if (item) {
        store.updateCartQuantity(item.menu_item_id, item.quantity - 1);
        openCartDrawer();
      }
    });
  });
  root.querySelectorAll('[data-inc-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = store.state.cart.items.find((i) => i.menu_item_id === btn.dataset.incItem);
      if (item) {
        store.updateCartQuantity(item.menu_item_id, item.quantity + 1);
        openCartDrawer();
      }
    });
  });
  root.querySelectorAll('[data-note-item]').forEach((input) => {
    input.addEventListener('change', () => {
      store.updateCartItemNotes(input.dataset.noteItem, input.value);
    });
  });

  root.querySelector('[data-proceed-checkout]')?.addEventListener('click', () => {
    closeDrawer();
    openCheckoutModal();
  });
}

export async function openCheckoutModal() {
  const { user, cart, policies } = store.state;
  if (!user) {
    showToast('Please sign in as a verified customer to checkout.', 'warning');
    window.location.hash = '#/login';
    return;
  }
  if (user.role !== 'CUSTOMER') {
    showToast('Only customer accounts can place orders.', 'warning');
    return;
  }
  if (!store.isVerifiedCustomer()) {
    showToast('Your identity verification must be APPROVED before placing orders.', 'warning');
    window.location.hash = '#/customer/verification';
    return;
  }
  if (!cart.restaurantId || cart.items.length === 0) {
    showToast('Your cart is empty.', 'warning');
    return;
  }

  const dialog = openModal({
    title: `Checkout — ${cart.restaurantName || 'Order'}`,
    size: 'lg',
    bodyHtml: `<div class="state-box"><div class="spinner"></div><p>Loading checkout options, payment methods, and delivery addresses…</p></div>`,
  });

  try {
    const [pmData, addrData, resData] = await Promise.all([
      restaurantService.listPaymentMethods(cart.restaurantId),
      orderService.listDeliveryAddresses(),
      reservationService.listMine({ page: 1, limit: 50 }),
    ]);

    const paymentMethods = (pmData.payment_methods || []).filter((m) => m.is_active);
    const addresses = addrData.delivery_addresses || [];
    const eligibleReservations = (resData.reservations || []).filter(
      (r) =>
        r.restaurant_id === cart.restaurantId &&
        (r.status === 'PENDING' || r.status === 'CONFIRMED')
    );

    const deliveryFee = Number(policies?.delivery?.default_delivery_fee ?? 50);
    const allowedCities = policies?.delivery?.allowed_cities?.join(', ') || 'Dapitan City';
    const subtotal = store.getCartSubtotal();

    const initialFulfillment =
      cart.mode === 'DINE_IN' && eligibleReservations.length > 0 ? 'DINE_IN' : 'PICKUP';

    const bodyEl = dialog.querySelector('.modal-body');
    bodyEl.innerHTML = `
      <form id="checkout-form" class="flex-col gap-4">
        <div class="alert alert-info text-sm">
          <span>
            <strong>Important Payment Policy:</strong> DAPITAN DINE is not a payment gateway and never holds funds.
            For online payments, transfer directly to the restaurant's account below and upload your proof of payment for restaurant verification.
          </span>
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="co-fulfillment">Order Fulfillment <span class="req">*</span></label>
            <select id="co-fulfillment" class="select">
              <option value="PICKUP" ${initialFulfillment === 'PICKUP' ? 'selected' : ''}>Takeout — Self Pickup</option>
              <option value="DELIVERY">Takeout — Restaurant-Managed Delivery (${formatCurrency(deliveryFee)})</option>
              <option value="DINE_IN" ${initialFulfillment === 'DINE_IN' ? 'selected' : ''}>Dine-In Pre-Order (Requires Active Reservation)</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="co-paytype">Payment Method <span class="req">*</span></label>
            <select id="co-paytype" class="select">
              <option value="CASH">Cash (Pay directly to restaurant / rider)</option>
              ${
                paymentMethods.length > 0
                  ? `<option value="ONLINE">Online Transfer (Proof-Based Verification)</option>`
                  : ''
              }
            </select>
          </div>
        </div>

        <div id="co-reservation-box" style="display:none;">
          <div class="form-group">
            <label class="form-label" for="co-reservation">Linked Reservation <span class="req">*</span></label>
            ${
              eligibleReservations.length > 0
                ? `<select id="co-reservation" class="select">
                    ${eligibleReservations
                      .map(
                        (r) =>
                          `<option value="${escapeHtml(r.reservation_id)}" ${r.reservation_id === cart.reservationId ? 'selected' : ''}>
                            Table ${escapeHtml(r.table_code)} — ${escapeHtml(formatDateTime(r.starts_at))} (${escapeHtml(r.status)})
                          </option>`
                      )
                      .join('')}
                  </select>`
                : `<div class="alert alert-warning text-sm">You do not have an active PENDING or CONFIRMED reservation at this restaurant yet. Reserve a table first or switch to Takeout.</div>`
            }
          </div>
        </div>

        <div id="co-delivery-box" style="display:none;">
          <div class="form-group">
            <label class="form-label" for="co-address">Delivery Address <span class="req">*</span></label>
            <p class="form-hint">Restaurant-managed delivery coverage: <strong>${escapeHtml(allowedCities)}</strong>.</p>
            ${
              addresses.length > 0
                ? `<select id="co-address" class="select">
                    ${addresses
                      .map(
                        (a) =>
                          `<option value="${escapeHtml(a.delivery_address_id)}">
                            ${escapeHtml(a.recipient_name)} — ${escapeHtml(a.address_line)}, ${escapeHtml(a.barangay || '')} ${escapeHtml(a.city)}
                          </option>`
                      )
                      .join('')}
                  </select>`
                : `<div class="alert alert-warning text-sm">No saved delivery addresses. Add one in <a href="#/customer/transactions" data-modal-close>My Activity → Delivery Addresses</a> first.</div>`
            }
          </div>
        </div>

        <div id="co-online-box" style="display:none;">
          <div class="form-group">
            <label class="form-label" for="co-method">Select Restaurant Online Account <span class="req">*</span></label>
            <select id="co-method" class="select">
              ${paymentMethods
                .map(
                  (pm) =>
                    `<option value="${escapeHtml(pm.restaurant_payment_method_id)}">
                      ${escapeHtml(pm.provider_name)} — ${escapeHtml(pm.account_name || '')} (${escapeHtml(pm.account_number_masked || 'See instructions')})
                    </option>`
                )
                .join('')}
            </select>
          </div>
          <div id="co-method-details" class="card mt-2"></div>
        </div>

        <div class="form-group">
          <label class="form-label" for="co-notes">Order Notes (optional)</label>
          <textarea id="co-notes" class="textarea" style="min-height:68px;" placeholder="Allergies, utensils, arrival timing…"></textarea>
        </div>

        <div class="card">
          <div class="card-body">
            <h4 class="card-title mb-2">Order Summary</h4>
            ${cart.items
              .map(
                (i) => `
              <div class="flex justify-between text-sm mb-2">
                <span>${i.quantity} × ${escapeHtml(i.item_name)}</span>
                <span>${formatCurrency(i.price * i.quantity)}</span>
              </div>
            `
              )
              .join('')}
            <hr style="border:none;border-top:1px solid var(--color-border);margin:0.5rem 0;" />
            <div class="flex justify-between text-sm">
              <span>Estimated Subtotal</span>
              <span>${formatCurrency(subtotal)}</span>
            </div>
            <div class="flex justify-between text-sm mt-1" id="co-fee-row" style="display:none;">
              <span>Policy Delivery Fee</span>
              <span>${formatCurrency(deliveryFee)}</span>
            </div>
            <div class="flex justify-between font-bold mt-2" style="font-size:1.05rem;color:var(--color-primary);">
              <span>Estimated Total</span>
              <span id="co-total-val">${formatCurrency(subtotal)}</span>
            </div>
            <p class="text-xs text-muted mt-1">Exact prices and total amount are confirmed by the backend when the order is created.</p>
          </div>
        </div>

        <div id="co-error"></div>

        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary" id="co-submit-btn">Place Order</button>
        </div>
      </form>
    `;

    const fulfillmentEl = bodyEl.querySelector('#co-fulfillment');
    const payTypeEl = bodyEl.querySelector('#co-paytype');
    const resBox = bodyEl.querySelector('#co-reservation-box');
    const delBox = bodyEl.querySelector('#co-delivery-box');
    const onlineBox = bodyEl.querySelector('#co-online-box');
    const methodEl = bodyEl.querySelector('#co-method');
    const methodDetailsEl = bodyEl.querySelector('#co-method-details');
    const feeRow = bodyEl.querySelector('#co-fee-row');
    const totalVal = bodyEl.querySelector('#co-total-val');

    function renderPaymentMethodInfo() {
      if (!methodEl || !methodDetailsEl) return;
      const pm = paymentMethods.find((m) => m.restaurant_payment_method_id === methodEl.value);
      if (!pm) return;
      methodDetailsEl.innerHTML = `
        <div class="card-body flex gap-4 flex-wrap items-center">
          <div style="flex:1;min-width:200px;">
            <div class="font-bold">${escapeHtml(pm.provider_name)}</div>
            <div class="text-sm text-secondary">Account Name: ${escapeHtml(pm.account_name || '—')}</div>
            <div class="text-sm text-secondary">Account Number: <span class="mono">${escapeHtml(pm.account_number_masked || '—')}</span></div>
            ${pm.payment_instructions ? `<p class="text-xs text-muted mt-2">${escapeHtml(pm.payment_instructions)}</p>` : ''}
          </div>
          ${
            pm.qr_url
              ? `<div style="width:120px;height:120px;border:1px solid var(--color-border);border-radius:8px;overflow:hidden;">
                  ${secureImageTag(pm.qr_url, `${pm.provider_name} QR Code`)}
                </div>`
              : ''
          }
        </div>
      `;
      hydrateSecureImages(methodDetailsEl);
    }

    function syncVisibility() {
      const f = fulfillmentEl.value;
      resBox.style.display = f === 'DINE_IN' ? 'block' : 'none';
      delBox.style.display = f === 'DELIVERY' ? 'block' : 'none';
      feeRow.style.display = f === 'DELIVERY' ? 'flex' : 'none';
      totalVal.textContent = formatCurrency(f === 'DELIVERY' ? subtotal + deliveryFee : subtotal);

      const p = payTypeEl.value;
      onlineBox.style.display = p === 'ONLINE' ? 'block' : 'none';
      if (p === 'ONLINE') renderPaymentMethodInfo();
    }

    fulfillmentEl.addEventListener('change', syncVisibility);
    payTypeEl.addEventListener('change', syncVisibility);
    methodEl?.addEventListener('change', renderPaymentMethodInfo);
    bodyEl.querySelectorAll('[data-modal-close]').forEach((b) => b.addEventListener('click', closeModal));
    syncVisibility();

    bodyEl.querySelector('#checkout-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = bodyEl.querySelector('#co-error');
      const submitBtn = bodyEl.querySelector('#co-submit-btn');
      errBox.innerHTML = '';

      const fulfillment = fulfillmentEl.value;
      const orderType = fulfillment === 'DINE_IN' ? 'DINE_IN' : 'TAKEOUT';
      const reservationId = fulfillment === 'DINE_IN' ? bodyEl.querySelector('#co-reservation')?.value : null;
      const deliveryAddressId = fulfillment === 'DELIVERY' ? bodyEl.querySelector('#co-address')?.value : null;
      const paymentMethodType = payTypeEl.value;
      const restaurantPaymentMethodId = paymentMethodType === 'ONLINE' ? methodEl?.value : null;

      if (fulfillment === 'DINE_IN' && !reservationId) {
        errBox.innerHTML = `<div class="alert alert-danger">An active reservation is required for Dine-In pre-orders.</div>`;
        return;
      }
      if (fulfillment === 'DELIVERY' && !deliveryAddressId) {
        errBox.innerHTML = `<div class="alert alert-danger">Please select a delivery address.</div>`;
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting Order…';

      try {
        const result = await orderService.create({
          restaurant_id: cart.restaurantId,
          order_type: orderType,
          fulfillment,
          ...(reservationId ? { reservation_id: reservationId } : {}),
          ...(deliveryAddressId ? { delivery_address_id: deliveryAddressId } : {}),
          customer_notes: bodyEl.querySelector('#co-notes').value.trim() || null,
          items: cart.items.map((i) => ({
            menu_item_id: i.menu_item_id,
            quantity: i.quantity,
            ...(i.special_instructions?.trim() ? { special_instructions: i.special_instructions.trim() } : {}),
          })),
          payment_method_type: paymentMethodType,
          ...(restaurantPaymentMethodId ? { restaurant_payment_method_id: restaurantPaymentMethodId } : {}),
        });

        store.clearCart();
        showToast(
          `Order #${result.order.order_number} placed! Authoritative total: ${formatCurrency(result.order.total_amount)}.`,
          'success'
        );

        if (paymentMethodType === 'ONLINE' && result.payment?.payment_id) {
          openUploadProofModal({
            paymentId: result.payment.payment_id,
            amountExpected: result.payment.amount_expected,
            orderNumber: result.order.order_number,
            onDone: () => {
              window.location.hash = '#/customer/transactions';
            },
          });
        } else {
          closeModal();
          window.location.hash = '#/customer/transactions';
        }
      } catch (err) {
        errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Place Order';
      }
    });
  } catch (err) {
    dialog.querySelector('.modal-body').innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
  }
}

export function openUploadProofModal({ paymentId, amountExpected, orderNumber, onDone = null }) {
  openModal({
    title: `Upload Payment Proof — Order #${orderNumber}`,
    bodyHtml: `
      <form id="proof-upload-form" class="flex-col gap-4">
        <div class="alert alert-info text-sm">
          <span>Please transfer the exact full amount of <strong>${formatCurrency(amountExpected)}</strong> directly to the restaurant's account, then upload your receipt screenshot or PDF below.</span>
        </div>

        <div class="form-group">
          <label class="form-label" for="proof-ref">Transaction Reference Number</label>
          <input id="proof-ref" type="text" class="input" placeholder="e.g. GCASH-902184712" />
          <span class="form-hint">Must be unique for this restaurant.</span>
        </div>

        <div class="form-group">
          <label class="form-label" for="proof-file">Payment Receipt File (PNG, JPG, WEBP, PDF) <span class="req">*</span></label>
          <div class="upload-box">
            <input id="proof-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" required />
            <div id="proof-preview" class="flex-col gap-2"></div>
          </div>
        </div>

        <div id="proof-error"></div>

        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close>Upload Later</button>
          <button type="submit" class="btn btn-primary" id="proof-submit-btn">Submit Proof for Verification</button>
        </div>
      </form>
    `,
    onMount(el) {
      const fileInput = el.querySelector('#proof-file');
      bindFilePreview(fileInput, el.querySelector('#proof-preview'));
      el.querySelectorAll('[data-modal-close]').forEach((b) =>
        b.addEventListener('click', () => {
          closeModal();
          if (onDone) onDone();
        })
      );

      el.querySelector('#proof-upload-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const file = fileInput.files?.[0];
        const errBox = el.querySelector('#proof-error');
        const btn = el.querySelector('#proof-submit-btn');
        errBox.innerHTML = '';

        if (!file) {
          errBox.innerHTML = `<div class="alert alert-danger">Please select a receipt file.</div>`;
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Uploading…';
        try {
          await paymentService.uploadProof(paymentId, {
            file,
            reference_number: el.querySelector('#proof-ref').value,
          });
          showToast('Payment proof submitted! Status is now AWAITING VERIFICATION.', 'success');
          closeModal();
          if (onDone) onDone();
        } catch (err) {
          errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
          btn.disabled = false;
          btn.textContent = 'Submit Proof for Verification';
        }
      });
    },
  });
}
