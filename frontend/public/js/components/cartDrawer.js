import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime, getTodayOperatingSummary } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { orderService } from '../services/orderService.js';
import { paymentService } from '../services/paymentService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { emptyState, loadingState } from './badges.js';
import { closeModal, confirmDialog, openModal } from './modal.js';
import { closeDrawer, openDrawerDialog } from './notificationsPanel.js';
import { bindFilePreview, hydrateSecureImages, secureImageTag } from './secureMedia.js';
import { showToast } from './toast.js';

export function openCartDrawer() {
  const { cart } = store.state;
  const subtotal = store.getCartSubtotal();
  const count = store.getCartCount();

  const dialog = openDrawerDialog({
    title: `Your Cart${count > 0 ? ` (${count})` : ''}`,
    subtitle: cart.restaurantName || 'Single-restaurant order cart',
    iconHtml: icons.bag,
    bodyHtml:
      cart.items.length === 0
        ? emptyState(
            'Your cart is empty',
            'Explore approved restaurants in Dapitan City and add dishes to start a takeout, delivery, or dine-in pre-order.',
            `<a href="#/restaurants" class="btn btn-primary btn-sm" data-go-discover>Browse Restaurants</a>`,
            icons.bag
          )
        : `
          <div class="flex-col gap-3">
            ${cart.items
              .map(
                (item) => `
              <article class="card">
                <div class="card-body flex gap-3" style="padding:0.9rem;">
                  <div style="width:66px;height:66px;border-radius:10px;overflow:hidden;background:var(--color-bg-subtle);flex-shrink:0;display:flex;align-items:center;justify-content:center;color:var(--color-sage);">
                    ${item.image_url ? secureImageTag(item.image_url, item.item_name) : icons.utensils}
                  </div>
                  <div class="flex-1">
                    <div class="flex justify-between items-start gap-2">
                      <strong class="text-sm">${escapeHtml(item.item_name)}</strong>
                      <button type="button" class="btn btn-ghost btn-sm" style="color:var(--color-danger);padding:2px 6px;min-block-size:28px;" data-remove-item="${escapeHtml(item.menu_item_id)}" aria-label="Remove ${escapeHtml(item.item_name)}">Remove</button>
                    </div>
                    <div class="text-xs text-muted tabular-nums">${formatCurrency(item.price)} each</div>
                    <div class="flex items-center justify-between mt-2">
                      <div class="flex items-center gap-2">
                        <button type="button" class="btn btn-secondary btn-icon btn-sm" data-dec-item="${escapeHtml(item.menu_item_id)}" aria-label="Decrease quantity of ${escapeHtml(item.item_name)}">${icons.minus}</button>
                        <span class="font-semibold text-sm tabular-nums" style="min-width:22px;text-align:center;">${item.quantity}</span>
                        <button type="button" class="btn btn-secondary btn-icon btn-sm" data-inc-item="${escapeHtml(item.menu_item_id)}" aria-label="Increase quantity of ${escapeHtml(item.item_name)}">${icons.plus}</button>
                      </div>
                      <strong class="text-sm text-primary tabular-nums">${formatCurrency(item.price * item.quantity)}</strong>
                    </div>
                    <label class="sr-only" for="note-${escapeHtml(item.menu_item_id)}">Special instructions for ${escapeHtml(item.item_name)}</label>
                    <input
                      id="note-${escapeHtml(item.menu_item_id)}"
                      type="text"
                      class="input mt-2"
                      style="min-block-size:34px;padding:0.35rem 0.65rem;font-size:0.8rem;"
                      placeholder="Special instructions (optional)"
                      value="${escapeHtml(item.special_instructions || '')}"
                      data-note-item="${escapeHtml(item.menu_item_id)}"
                    />
                  </div>
                </div>
              </article>
            `
              )
              .join('')}
          </div>

          <div class="card card-muted mt-4">
            <div class="card-body" style="padding:1rem;">
              <div class="flex justify-between items-center font-bold">
                <span>Estimated Subtotal</span>
                <span class="text-primary tabular-nums">${formatCurrency(subtotal)}</span>
              </div>
              <p class="text-xs text-muted mt-1">
                Final item availability, unit prices, delivery fee (if delivery is chosen), and total are authoritatively computed by the backend upon submission.
              </p>
            </div>
          </div>
        `,
    footerHtml:
      cart.items.length > 0
        ? `
          <div class="flex justify-between items-center w-full gap-2">
            <button type="button" class="btn btn-ghost btn-sm" data-clear-cart>Clear Cart</button>
            <button type="button" class="btn btn-primary" data-proceed-checkout>Proceed to Checkout</button>
          </div>
        `
        : '',
  });

  if (!dialog) return;
  hydrateSecureImages(dialog);

  dialog.querySelector('[data-go-discover]')?.addEventListener('click', () => closeDrawer());
  dialog.querySelector('[data-clear-cart]')?.addEventListener('click', () => {
    store.clearCart();
    openCartDrawer();
  });

  dialog.querySelectorAll('[data-remove-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.removeFromCart(btn.dataset.removeItem);
      openCartDrawer();
    });
  });
  dialog.querySelectorAll('[data-dec-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = store.state.cart.items.find((i) => i.menu_item_id === btn.dataset.decItem);
      if (item) {
        store.updateCartQuantity(item.menu_item_id, item.quantity - 1);
        openCartDrawer();
      }
    });
  });
  dialog.querySelectorAll('[data-inc-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = store.state.cart.items.find((i) => i.menu_item_id === btn.dataset.incItem);
      if (item) {
        store.updateCartQuantity(item.menu_item_id, item.quantity + 1);
        openCartDrawer();
      }
    });
  });
  dialog.querySelectorAll('[data-note-item]').forEach((input) => {
    const syncNote = () => store.updateCartItemNotes(input.dataset.noteItem, input.value);
    input.addEventListener('input', syncNote);
    input.addEventListener('change', syncNote);
  });

  dialog.querySelector('[data-proceed-checkout]')?.addEventListener('click', () => {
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
    showToast('Only customer accounts can place food orders.', 'warning');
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
    lightDismiss: false,
    bodyHtml: loadingState('Loading checkout options, payment accounts, and delivery addresses…'),
  });

  try {
    const [pmData, addrData, resData, restDetail] = await Promise.all([
      restaurantService.listPaymentMethods(cart.restaurantId),
      orderService.listDeliveryAddresses(),
      reservationService.listMine({ page: 1, limit: 50 }),
      restaurantService.getDetail(cart.restaurantId),
    ]);

    const paymentMethods = (pmData.payment_methods || []).filter((m) => m.is_active);
    const addresses = addrData.delivery_addresses || [];
    const eligibleReservations = (resData.reservations || []).filter(
      (r) =>
        r.restaurant_id === cart.restaurantId &&
        (r.status === 'PENDING' || r.status === 'CONFIRMED')
    );

    const openStatus = getTodayOperatingSummary(
      restDetail.operating_hours || [],
      restDetail.upcoming_closures || []
    );
    const isClosedNow = Boolean(openStatus?.isClosed);

    const deliveryFee = Number(policies?.delivery?.default_delivery_fee ?? 50);
    const allowedCities = policies?.delivery?.allowed_cities?.join(', ') || 'Dapitan City';
    const subtotal = store.getCartSubtotal();

    const initialFulfillment = isClosedNow
      ? eligibleReservations.length > 0
        ? 'DINE_IN'
        : 'PICKUP'
      : cart.mode === 'DINE_IN' && eligibleReservations.length > 0
      ? 'DINE_IN'
      : 'PICKUP';

    const bodyEl = dialog.querySelector('.modal-body');
    bodyEl.innerHTML = `
      <form id="checkout-form" class="flex-col gap-5">
        ${
          isClosedNow
            ? `<div class="alert alert-danger text-sm" role="alert">
                <span class="alert-icon">${icons.clock}</span>
                <div>
                  <strong>Restaurant Currently Closed (${escapeHtml(openStatus.label)}):</strong>
                  Immediate Self Pickup and Delivery orders cannot be placed while the restaurant is closed.
                  ${
                    eligibleReservations.length > 0
                      ? 'You may still submit a <strong>Dine-In Pre-Order</strong> linked to your upcoming open reservation.'
                      : 'Please return during operating hours or reserve a table for a future open schedule.'
                  }
                </div>
              </div>`
            : ''
        }

        <div class="alert alert-info text-sm">
          <span class="alert-icon">${icons.info}</span>
          <div>
            <strong>Direct Restaurant Payment Notice:</strong> DAPITAN DINE does not process or hold customer funds. Pay cash directly to the restaurant/rider or transfer directly to the restaurant's listed account and upload your proof for verification.
          </div>
        </div>

        <fieldset style="border:none;padding:0;margin:0;">
          <legend class="form-label mb-2">1. Choose Order Fulfillment <span class="req">*</span></legend>
          <div class="choice-grid">
            <label class="choice-card ${isClosedNow ? 'is-disabled' : ''}">
              <input type="radio" name="fulfillment" value="PICKUP" ${initialFulfillment === 'PICKUP' && !isClosedNow ? 'checked' : ''} ${isClosedNow ? 'disabled' : ''} />
              <span>
                <span class="choice-card-title">Self Pickup</span>
                <span class="choice-card-desc">${isClosedNow ? 'Unavailable while restaurant is closed' : 'Collect directly at the restaurant · No delivery fee'}</span>
              </span>
            </label>
            <label class="choice-card ${isClosedNow ? 'is-disabled' : ''}">
              <input type="radio" name="fulfillment" value="DELIVERY" ${isClosedNow ? 'disabled' : ''} />
              <span>
                <span class="choice-card-title">Restaurant Delivery</span>
                <span class="choice-card-desc">${isClosedNow ? 'Unavailable while restaurant is closed' : `Restaurant-managed rider · ${formatCurrency(deliveryFee)} fee`}</span>
              </span>
            </label>
            <label class="choice-card">
              <input type="radio" name="fulfillment" value="DINE_IN" ${initialFulfillment === 'DINE_IN' ? 'checked' : ''} />
              <span>
                <span class="choice-card-title">Dine-In Pre-Order</span>
                <span class="choice-card-desc">Linked to an active table reservation</span>
              </span>
            </label>
          </div>
        </fieldset>

        <div id="co-reservation-box" hidden>
          <div class="form-group">
            <label class="form-label" for="co-reservation">Linked Active Reservation <span class="req">*</span></label>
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
                : `<div class="alert alert-warning text-sm">
                    <span class="alert-icon">${icons.alert}</span>
                    <div>You do not have an active PENDING or CONFIRMED reservation at this restaurant yet. Reserve a table first or switch to Self Pickup / Delivery when open.</div>
                  </div>`
            }
          </div>
        </div>

        <div id="co-delivery-box" hidden>
          <div class="form-group">
            <label class="form-label" for="co-address">Delivery Address <span class="req">*</span></label>
            <span class="form-hint">Restaurant-managed delivery coverage: <strong>${escapeHtml(allowedCities)}</strong> (no centralized delivery fleet).</span>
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
                : `<div class="alert alert-warning text-sm">
                    <span class="alert-icon">${icons.alert}</span>
                    <div>No saved delivery addresses yet. Add one in <a href="#/customer/addresses" data-modal-close class="font-semibold">Delivery Addresses</a> first.</div>
                  </div>`
            }
          </div>
        </div>

        <fieldset style="border:none;padding:0;margin:0;">
          <legend class="form-label mb-2">2. Payment Arrangement <span class="req">*</span></legend>
          <div class="choice-grid">
            <label class="choice-card">
              <input type="radio" name="payment_method_type" value="CASH" checked />
              <span>
                <span class="choice-card-title">Cash Payment</span>
                <span class="choice-card-desc">Pay exact amount directly to restaurant or rider</span>
              </span>
            </label>
            <label class="choice-card ${paymentMethods.length === 0 ? 'is-disabled' : ''}">
              <input type="radio" name="payment_method_type" value="ONLINE" ${paymentMethods.length === 0 ? 'disabled' : ''} />
              <span>
                <span class="choice-card-title">Direct Online Transfer${paymentMethods.length === 0 ? ' (Not Set Up)' : ''}</span>
                <span class="choice-card-desc">
                  ${
                    paymentMethods.length > 0
                      ? 'Transfer to restaurant account &amp; upload receipt proof'
                      : 'This restaurant has not added an online payment account (GCash, Maya, or Bank) yet — Cash only for now.'
                  }
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <div id="co-online-box" hidden>
          <div class="form-group">
            <label class="form-label" for="co-method">Select Restaurant Account <span class="req">*</span></label>
            <select id="co-method" class="select">
              ${paymentMethods
                .map(
                  (pm) =>
                    `<option value="${escapeHtml(pm.restaurant_payment_method_id)}">
                      ${escapeHtml(pm.provider_name)} — ${escapeHtml(pm.account_name || '')} (${escapeHtml(pm.account_number_masked || 'See details')})
                    </option>`
                )
                .join('')}
            </select>
          </div>
          <div id="co-method-details" class="card card-muted mt-3"></div>
        </div>

        <div class="form-group">
          <label class="form-label" for="co-notes">Order Notes (optional)</label>
          <textarea id="co-notes" class="textarea" style="min-block-size:70px;" placeholder="Allergies, utensils, arrival timing…"></textarea>
        </div>

        <div class="card card-muted">
          <div class="card-body">
            <h2 class="card-title mb-3">Order Summary</h2>
            <div class="flex-col gap-2">
              ${cart.items
                .map(
                  (i) => `
                <div class="flex justify-between text-sm">
                  <span><strong class="tabular-nums">${i.quantity} ×</strong> ${escapeHtml(i.item_name)}</span>
                  <span class="tabular-nums">${formatCurrency(i.price * i.quantity)}</span>
                </div>
              `
                )
                .join('')}
            </div>
            <hr class="divider" />
            <div class="flex justify-between text-sm text-secondary">
              <span>Estimated Subtotal</span>
              <span class="tabular-nums">${formatCurrency(subtotal)}</span>
            </div>
            <div class="flex justify-between text-sm text-secondary mt-1" id="co-fee-row" hidden>
              <span>Delivery Fee (Policy)</span>
              <span class="tabular-nums">${formatCurrency(deliveryFee)}</span>
            </div>
            <div class="flex justify-between font-bold mt-2" style="font-size:1.06rem;color:var(--color-primary);">
              <span>Estimated Total</span>
              <span id="co-total-val" class="tabular-nums">${formatCurrency(subtotal)}</span>
            </div>
            <p class="text-xs text-muted mt-2">
              Exact prices and total are computed authoritatively by the server when the order is created. You can cancel only while the order remains PENDING.
            </p>
          </div>
        </div>

        <div id="co-error" aria-live="assertive"></div>

        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-lg" id="co-submit-btn">Place Order</button>
        </div>
      </form>
    `;

    const resBox = bodyEl.querySelector('#co-reservation-box');
    const delBox = bodyEl.querySelector('#co-delivery-box');
    const onlineBox = bodyEl.querySelector('#co-online-box');
    const methodEl = bodyEl.querySelector('#co-method');
    const methodDetailsEl = bodyEl.querySelector('#co-method-details');
    const feeRow = bodyEl.querySelector('#co-fee-row');
    const totalVal = bodyEl.querySelector('#co-total-val');
    const submitBtnEl = bodyEl.querySelector('#co-submit-btn');

    const getFulfillment = () =>
      bodyEl.querySelector('input[name="fulfillment"]:checked')?.value || (isClosedNow ? '' : 'PICKUP');
    const getPayType = () =>
      bodyEl.querySelector('input[name="payment_method_type"]:checked')?.value || 'CASH';

    function renderPaymentMethodInfo() {
      if (!methodEl || !methodDetailsEl) return;
      const pm = paymentMethods.find((m) => m.restaurant_payment_method_id === methodEl.value);
      if (!pm) return;
      methodDetailsEl.innerHTML = `
        <div class="card-body flex gap-4 flex-wrap items-center" style="padding:1rem;">
          <div class="flex-1" style="min-width:200px;">
            <div class="font-bold text-base">${escapeHtml(pm.provider_name)}</div>
            <div class="text-sm text-secondary mt-1">Account Name: <strong>${escapeHtml(pm.account_name || '—')}</strong></div>
            <div class="text-sm text-secondary">Account Number: <span class="mono font-semibold">${escapeHtml(pm.account_number_masked || '—')}</span></div>
            ${pm.payment_instructions ? `<p class="text-xs text-muted mt-2">${escapeHtml(pm.payment_instructions)}</p>` : ''}
          </div>
          ${
            pm.qr_url
              ? `<div style="width:124px;height:124px;border:1px solid var(--color-border);border-radius:10px;overflow:hidden;background:#fff;">
                  ${secureImageTag(pm.qr_url, `${pm.provider_name} QR Code`)}
                </div>`
              : ''
          }
        </div>
      `;
      hydrateSecureImages(methodDetailsEl);
    }

    function syncVisibility() {
      const f = getFulfillment();
      resBox.hidden = f !== 'DINE_IN';
      delBox.hidden = f !== 'DELIVERY';
      feeRow.hidden = f !== 'DELIVERY';
      totalVal.textContent = formatCurrency(f === 'DELIVERY' ? subtotal + deliveryFee : subtotal);

      const blockedByClosure = isClosedNow && f !== 'DINE_IN';
      if (submitBtnEl) {
        submitBtnEl.disabled = blockedByClosure;
        submitBtnEl.textContent = blockedByClosure ? 'Restaurant Currently Closed' : 'Place Order';
      }

      const p = getPayType();
      onlineBox.hidden = p !== 'ONLINE';
      if (p === 'ONLINE') renderPaymentMethodInfo();
    }

    bodyEl.querySelectorAll('input[name="fulfillment"], input[name="payment_method_type"]').forEach((r) => {
      r.addEventListener('change', syncVisibility);
    });
    methodEl?.addEventListener('change', renderPaymentMethodInfo);
    bodyEl.querySelectorAll('[data-modal-close]').forEach((b) => b.addEventListener('click', closeModal));
    syncVisibility();

    bodyEl.querySelector('#checkout-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = bodyEl.querySelector('#co-error');
      const submitBtn = bodyEl.querySelector('#co-submit-btn');
      errBox.innerHTML = '';

      const fulfillment = getFulfillment();
      if (isClosedNow && fulfillment !== 'DINE_IN') {
        errBox.innerHTML = `<div class="alert alert-danger">This restaurant is currently closed (${escapeHtml(openStatus.label)}). Immediate pickup and delivery orders cannot be submitted right now.</div>`;
        return;
      }
      const orderType = fulfillment === 'DINE_IN' ? 'DINE_IN' : 'TAKEOUT';
      const reservationId = fulfillment === 'DINE_IN' ? bodyEl.querySelector('#co-reservation')?.value : null;
      const deliveryAddressId = fulfillment === 'DELIVERY' ? bodyEl.querySelector('#co-address')?.value : null;
      const paymentMethodType = getPayType();
      const restaurantPaymentMethodId = paymentMethodType === 'ONLINE' ? methodEl?.value : null;

      if (fulfillment === 'DINE_IN' && !reservationId) {
        errBox.innerHTML = `<div class="alert alert-danger">An active PENDING or CONFIRMED reservation is required for Dine-In pre-orders.</div>`;
        return;
      }
      if (fulfillment === 'DELIVERY' && !deliveryAddressId) {
        errBox.innerHTML = `<div class="alert alert-danger">Please select a delivery address before placing a delivery order.</div>`;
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

        const goToOrders = () => {
          if (window.location.hash === '#/customer/orders') {
            window.dispatchEvent(new Event('hashchange'));
          } else {
            window.location.hash = '#/customer/orders';
          }
        };

        if (paymentMethodType === 'ONLINE' && result.payment?.payment_id) {
          openUploadProofModal({
            paymentId: result.payment.payment_id,
            amountExpected: result.payment.amount_expected,
            orderNumber: result.order.order_number,
            onDone: goToOrders,
          });
        } else {
          closeModal();
          goToOrders();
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

export function openUploadProofModal({ paymentId, amountExpected, orderNumber, onDone = null, stack = false }) {
  openModal({
    title: `Upload Payment Proof — Order #${orderNumber}`,
    lightDismiss: false,
    stack,
    bodyHtml: `
      <form id="proof-upload-form" class="flex-col gap-4">
        <div class="alert alert-info text-sm">
          <span class="alert-icon">${icons.info}</span>
          <div>
            Transfer the exact full amount of <strong class="tabular-nums">${formatCurrency(amountExpected)}</strong> directly to the restaurant's account, then upload your receipt screenshot or PDF. Your payment will remain <strong>AWAITING VERIFICATION</strong> until confirmed by the restaurant.
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="proof-ref">Transaction Reference Number</label>
          <input id="proof-ref" type="text" class="input mono" placeholder="e.g. GCASH-902184712" autocomplete="off" />
          <span class="form-hint">Must be unique for this restaurant.</span>
        </div>

        <div class="form-group">
          <label class="form-label" for="proof-file">Payment Receipt File (PNG, JPG, WEBP, PDF) <span class="req">*</span></label>
          <div class="upload-box">
            <input id="proof-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" required />
            <div id="proof-preview" class="flex-col gap-2"></div>
          </div>
        </div>

        <div id="proof-error" aria-live="assertive"></div>

        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary" data-proof-later>Upload Later</button>
          <button type="submit" class="btn btn-primary" id="proof-submit-btn">${icons.upload}<span>Submit Proof for Verification</span></button>
        </div>
      </form>
    `,
    onMount(el) {
      const fileInput = el.querySelector('#proof-file');
      bindFilePreview(fileInput, el.querySelector('#proof-preview'));
      el.querySelector('[data-proof-later]')?.addEventListener('click', () => {
        closeModal();
        if (onDone) onDone();
      });

      el.querySelector('#proof-upload-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const file = fileInput.files?.[0];
        const errBox = el.querySelector('#proof-error');
        const btn = el.querySelector('#proof-submit-btn');
        errBox.innerHTML = '';

        if (!file) {
          errBox.innerHTML = `<div class="alert alert-danger">Please select a receipt image or PDF file.</div>`;
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Uploading…';
        try {
          await paymentService.uploadProof(paymentId, {
            file,
            reference_number: el.querySelector('#proof-ref').value,
          });
          showToast('Payment proof submitted — status is AWAITING VERIFICATION.', 'success');
          closeModal();
          if (onDone) onDone();
        } catch (err) {
          errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
          btn.disabled = false;
          btn.innerHTML = `${icons.upload}<span>Submit Proof for Verification</span>`;
        }
      });
    },
  });
}

export async function confirmAndAddCartItem({ restaurantId, restaurantName, item, quantity = 1 }) {
  const res = store.addToCart({
    restaurantId,
    restaurantName,
    item,
    quantity,
  });
  if (res.conflict) {
    const ok = await confirmDialog({
      title: 'Switch Restaurant Cart?',
      message: `Your cart currently contains items from "${res.currentRestaurantName}". Clear it and add items from "${restaurantName}" instead?`,
      confirmLabel: 'Replace Cart',
      danger: true,
    });
    if (!ok) return false;
    store.clearCart();
    store.addToCart({
      restaurantId,
      restaurantName,
      item,
      quantity,
    });
  }
  showToast(`Added ${quantity} × ${item.item_name} to cart.`, 'success');
  return true;
}
