import { escapeHtml } from '../core/dom.js';
import {
  DAY_NAMES,
  formatCurrency,
  formatDateTime,
  formatTimeShort,
  toManilaIso,
} from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { menuService } from '../services/menuService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { reviewService } from '../services/reviewService.js';
import { tableService } from '../services/tableService.js';
import { emptyState, errorState, loadingState, ratingBadge, statusBadge } from '../components/badges.js';
import { openCartDrawer } from '../components/cartDrawer.js';
import { closeModal, confirmDialog, openModal } from '../components/modal.js';
import { renderPublicShell } from '../components/navbar.js';
import { hydrateSecureImages, secureImageTag } from '../components/secureMedia.js';
import { showToast } from '../components/toast.js';

export function renderRestaurantDetailPage(root, restaurantId) {
  renderPublicShell(
    root,
    '#/restaurants',
    `<div id="rest-detail-root">${loadingState('Loading restaurant…')}</div>`,
    async (el) => {
      const container = el.querySelector('#rest-detail-root');

      try {
        const [detail, catData, itemsData, reviewsData] = await Promise.all([
          restaurantService.getDetail(restaurantId),
          menuService.listCategories(restaurantId),
          menuService.listItems(restaurantId),
          reviewService.listRestaurantReviews(restaurantId, { page: 1, limit: 20 }),
        ]);

        const restaurant = detail.restaurant;
        const images = detail.images || [];
        const cover = images.find((i) => i.image_type === 'COVER') || images[0];
        const operatingHours = detail.operating_hours || [];
        const closures = detail.upcoming_closures || [];
        const categories = catData.categories || [];
        const allItems = itemsData.items || [];
        const restaurantReviews = reviewsData.reviews || [];

        let activeTab = 'menu';
        let selectedCategory = 'ALL';
        let menuSearch = '';

        // Reservation local state
        let selectedTableId = null;
        let lastCheckedTables = null;
        let lastCheckedWindow = null;

        function renderPage() {
          const isDineInCart =
            store.state.cart.restaurantId === restaurantId &&
            store.state.cart.mode === 'DINE_IN' &&
            store.state.cart.reservationId;

          container.innerHTML = `
            <div class="mb-3">
              <a href="#/restaurants" class="text-sm font-semibold">← Back to All Restaurants</a>
            </div>

            <section class="restaurant-hero">
              <div class="restaurant-hero-info">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="badge" style="background:rgba(255,255,255,0.18);color:#fff;">Approved Partner</span>
                  ${ratingBadge(restaurant.average_rating, restaurant.review_count)}
                </div>
                <h1>${escapeHtml(restaurant.restaurant_name)}</h1>
                <p style="color:rgba(255,255,255,0.88);">${escapeHtml(restaurant.description || '')}</p>
                <div class="text-sm" style="color:rgba(255,255,255,0.82);">
                  ${escapeHtml([restaurant.address_line, restaurant.barangay, restaurant.city, restaurant.province].filter(Boolean).join(', '))}
                  ${restaurant.contact_number ? ` · ${escapeHtml(restaurant.contact_number)}` : ''}
                </div>
                <div class="flex gap-2 flex-wrap mt-2">
                  <button type="button" class="btn btn-accent" data-switch-tab="reserve">${icons.calendar} Reserve a Table (Dine-In)</button>
                  <button type="button" class="btn btn-secondary" data-switch-tab="menu">${icons.utensils} Order Menu (Takeout / Pre-Order)</button>
                </div>
              </div>
              <div class="restaurant-hero-media">
                ${
                  cover?.url
                    ? secureImageTag(cover.url, restaurant.restaurant_name)
                    : `<div class="card-media-placeholder" style="height:100%;color:rgba(255,255,255,0.7);">${icons.store}<span>${escapeHtml(restaurant.restaurant_name)}</span></div>`
                }
              </div>
            </section>

            ${
              isDineInCart
                ? `<div class="alert alert-success mb-4 flex justify-between items-center flex-wrap gap-2">
                    <span><strong>Dine-In Pre-Order Mode Active:</strong> Items added to your cart will be linked to your reservation.</span>
                    <button type="button" class="btn btn-primary btn-sm" data-open-cart-inline>Review & Submit Pre-Order</button>
                  </div>`
                : ''
            }

            <div class="tabs mb-5">
              <button type="button" class="tab-btn ${activeTab === 'menu' ? 'active' : ''}" data-switch-tab="menu">Menu (${allItems.length})</button>
              <button type="button" class="tab-btn ${activeTab === 'reserve' ? 'active' : ''}" data-switch-tab="reserve">Dine-In Reservation</button>
              <button type="button" class="tab-btn ${activeTab === 'reviews' ? 'active' : ''}" data-switch-tab="reviews">Restaurant Reviews (${restaurantReviews.length})</button>
              <button type="button" class="tab-btn ${activeTab === 'info' ? 'active' : ''}" data-switch-tab="info">Hours, Payment & Gallery</button>
            </div>

            <div id="rest-tab-body"></div>
          `;

          hydrateSecureImages(container);
          container.querySelectorAll('[data-switch-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
              activeTab = btn.dataset.switchTab;
              renderPage();
            });
          });
          container.querySelector('[data-open-cart-inline]')?.addEventListener('click', () => openCartDrawer());

          const tabBody = container.querySelector('#rest-tab-body');
          if (activeTab === 'menu') renderMenuTab(tabBody);
          else if (activeTab === 'reserve') renderReservationTab(tabBody);
          else if (activeTab === 'reviews') renderReviewsTab(tabBody);
          else renderInfoTab(tabBody);
        }

        function renderMenuTab(tabBody) {
          const filtered = allItems.filter((item) => {
            const catMatch = selectedCategory === 'ALL' || item.category_id === selectedCategory;
            const qMatch =
              !menuSearch ||
              item.item_name.toLowerCase().includes(menuSearch.toLowerCase()) ||
              (item.description || '').toLowerCase().includes(menuSearch.toLowerCase());
            return catMatch && qMatch;
          });

          tabBody.innerHTML = `
            <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div class="flex gap-2 flex-wrap">
                <button type="button" class="btn btn-sm ${selectedCategory === 'ALL' ? 'btn-primary' : 'btn-secondary'}" data-cat="ALL">All Items</button>
                ${categories
                  .map(
                    (c) =>
                      `<button type="button" class="btn btn-sm ${selectedCategory === c.category_id ? 'btn-primary' : 'btn-secondary'}" data-cat="${escapeHtml(c.category_id)}">${escapeHtml(c.category_name)}</button>`
                  )
                  .join('')}
              </div>
              <input type="search" class="input" id="menu-search" style="max-width:260px;" placeholder="Filter dishes…" value="${escapeHtml(menuSearch)}" />
            </div>

            ${
              filtered.length === 0
                ? emptyState('No menu items found', 'Try selecting another category or clearing your search.')
                : `<div class="entity-grid">
                    ${filtered
                      .map(
                        (item) => `
                      <article class="restaurant-card" data-open-food="${escapeHtml(item.menu_item_id)}" tabindex="0" role="button">
                        <div class="card-media">
                          ${
                            item.images?.[0]?.url
                              ? secureImageTag(item.images[0].url, item.item_name)
                              : `<div class="card-media-placeholder">${icons.utensils}<span>${escapeHtml(item.item_name)}</span></div>`
                          }
                        </div>
                        <div class="card-body flex-col gap-2" style="flex:1;">
                          <div class="flex justify-between items-center gap-2">
                            <h3 class="card-title">${escapeHtml(item.item_name)}</h3>
                            <strong class="text-primary">${formatCurrency(item.price)}</strong>
                          </div>
                          <p class="text-sm text-secondary" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                            ${escapeHtml(item.description || 'Prepared fresh to order.')}
                          </p>
                          <div class="flex justify-between items-center mt-auto" style="padding-top:0.5rem;">
                            ${ratingBadge(item.average_rating, item.review_count)}
                            ${
                              item.is_available
                                ? `<span class="badge badge-success">Available</span>`
                                : `<span class="badge badge-danger">Unavailable</span>`
                            }
                          </div>
                        </div>
                      </article>
                    `
                      )
                      .join('')}
                  </div>`
            }
          `;

          hydrateSecureImages(tabBody);
          tabBody.querySelectorAll('[data-cat]').forEach((b) => {
            b.addEventListener('click', () => {
              selectedCategory = b.dataset.cat;
              renderMenuTab(tabBody);
            });
          });
          tabBody.querySelector('#menu-search')?.addEventListener('input', (e) => {
            menuSearch = e.target.value;
            renderMenuTab(tabBody);
          });
          tabBody.querySelectorAll('[data-open-food]').forEach((card) => {
            const open = () => {
              const item = allItems.find((i) => i.menu_item_id === card.dataset.openFood);
              if (item) openFoodDetailModal(item);
            };
            card.addEventListener('click', open);
            card.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                open();
              }
            });
          });
        }

        async function openFoodDetailModal(item) {
          const dialog = openModal({
            title: item.item_name,
            size: 'lg',
            bodyHtml: loadingState('Loading dish details & food reviews…'),
          });

          try {
            const revData = await reviewService.listFoodReviews(item.menu_item_id, { page: 1, limit: 10 });
            const foodReviews = revData.reviews || [];

            dialog.querySelector('.modal-body').innerHTML = `
              <div class="flex-col gap-4">
                <div class="card-media" style="border-radius:12px;aspect-ratio:16/8;">
                  ${
                    item.images?.[0]?.url
                      ? secureImageTag(item.images[0].url, item.item_name)
                      : `<div class="card-media-placeholder">${icons.utensils}<span>${escapeHtml(item.item_name)}</span></div>`
                  }
                </div>

                <div class="flex justify-between items-center flex-wrap gap-2">
                  <div>
                    <h2 style="font-size:1.45rem;">${escapeHtml(item.item_name)}</h2>
                    <div class="flex items-center gap-2 mt-1">
                      ${ratingBadge(revData.average_rating, foodReviews.length)}
                      ${item.is_available ? `<span class="badge badge-success">Available</span>` : `<span class="badge badge-danger">Currently Unavailable</span>`}
                    </div>
                  </div>
                  <div style="font-size:1.45rem;font-weight:700;color:var(--color-primary);">${formatCurrency(item.price)}</div>
                </div>

                <p class="text-sm text-secondary">${escapeHtml(item.description || 'No description provided.')}</p>
                ${
                  item.ingredients
                    ? `<div class="card"><div class="card-body" style="padding:0.85rem;"><strong class="text-xs text-muted" style="text-transform:uppercase;">Ingredients</strong><p class="text-sm mt-1">${escapeHtml(item.ingredients)}</p></div></div>`
                    : ''
                }

                <div class="card" style="background:var(--color-surface-muted);">
                  <div class="card-body flex justify-between items-center flex-wrap gap-3">
                    <div class="flex items-center gap-2">
                      <label class="form-label" for="food-qty">Quantity:</label>
                      <input id="food-qty" type="number" min="1" max="50" value="1" class="input" style="width:90px;" ${!item.is_available ? 'disabled' : ''} />
                    </div>
                    <button type="button" class="btn btn-primary" id="add-food-cart-btn" ${!item.is_available ? 'disabled' : ''}>
                      ${icons.bag} ${item.is_available ? 'Add to Cart' : 'Unavailable'}
                    </button>
                  </div>
                </div>

                <div>
                  <h4 class="card-title mb-2">Food Item Reviews (Separate from Restaurant Rating)</h4>
                  ${
                    foodReviews.length === 0
                      ? `<p class="text-sm text-muted">No verified food reviews for this dish yet.</p>`
                      : `<div class="flex-col gap-2">
                          ${foodReviews
                            .map(
                              (rv) => `
                            <div class="card">
                              <div class="card-body" style="padding:0.85rem;">
                                <div class="flex justify-between items-center">
                                  <strong class="text-sm">${escapeHtml(rv.customer_name)}</strong>
                                  <span class="rating-pill"><span class="star-gold">${icons.star}</span> ${rv.rating}/5</span>
                                </div>
                                <p class="text-sm text-secondary mt-1">${escapeHtml(rv.review_text || 'Rated without comment.')}</p>
                                <span class="text-xs text-muted">${formatDateTime(rv.created_at)}</span>
                              </div>
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                  }
                </div>
              </div>
            `;

            hydrateSecureImages(dialog);

            dialog.querySelector('#add-food-cart-btn')?.addEventListener('click', async () => {
              const qty = Math.max(1, Number.parseInt(dialog.querySelector('#food-qty').value, 10) || 1);
              const res = store.addToCart({
                restaurantId,
                restaurantName: restaurant.restaurant_name,
                item,
                quantity: qty,
              });
              if (res.conflict) {
                const ok = await confirmDialog({
                  title: 'Switch Restaurant Cart?',
                  message: `Your cart currently contains items from "${res.currentRestaurantName}". Clear it and add items from "${restaurant.restaurant_name}" instead?`,
                  confirmLabel: 'Replace Cart',
                  danger: true,
                });
                if (!ok) return;
                store.clearCart();
                store.addToCart({
                  restaurantId,
                  restaurantName: restaurant.restaurant_name,
                  item,
                  quantity: qty,
                });
              }
              showToast(`Added ${qty} × ${item.item_name} to your cart.`, 'success');
              closeModal();
            });
          } catch (err) {
            dialog.querySelector('.modal-body').innerHTML = errorState(err.message);
          }
        }

        function renderReservationTab(tabBody) {
          const policies = store.state.policies?.reservation || {
            min_duration_minutes: 30,
            max_duration_minutes: 240,
            min_advance_booking_minutes: 30,
            max_advance_booking_days: 60,
          };

          const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
          const defaultDate = tomorrow.toISOString().slice(0, 10);

          tabBody.innerHTML = `
            <div class="two-col-layout">
              <div class="card">
                <div class="card-header">
                  <h3 class="card-title">Step 1: Check Live Table Availability</h3>
                </div>
                <div class="card-body">
                  ${
                    !store.state.user
                      ? `<div class="alert alert-info mb-4">Sign in as a verified Customer to submit a reservation. You can still preview table availability below.</div>`
                      : !store.isVerifiedCustomer() && store.state.user.role === 'CUSTOMER'
                      ? `<div class="alert alert-warning mb-4">Your identity verification must be <strong>APPROVED</strong> before you can submit a reservation. <a href="#/customer/verification" class="font-semibold">Go to Verification →</a></div>`
                      : ''
                  }

                  <form id="avail-form" class="flex-col gap-4">
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label" for="res-guests">Number of Guests <span class="req">*</span></label>
                        <input id="res-guests" type="number" min="1" max="50" value="${lastCheckedWindow?.guestCount || 2}" class="input" required />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="res-date">Reservation Date <span class="req">*</span></label>
                        <input id="res-date" type="date" value="${lastCheckedWindow?.date || defaultDate}" class="input" required />
                      </div>
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label" for="res-time">Start Time (Asia/Manila) <span class="req">*</span></label>
                        <input id="res-time" type="time" value="${lastCheckedWindow?.time || '12:00'}" class="input" required />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="res-duration">Duration (Minutes) <span class="req">*</span></label>
                        <select id="res-duration" class="select">
                          ${[60, 90, 120, 150, 180]
                            .filter(
                              (m) =>
                                m >= policies.min_duration_minutes &&
                                m <= policies.max_duration_minutes
                            )
                            .map(
                              (m) =>
                                `<option value="${m}" ${(lastCheckedWindow?.duration || 120) === m ? 'selected' : ''}>${m} minutes (${(m / 60).toFixed(1).replace('.0', '')} hr)</option>`
                            )
                            .join('')}
                        </select>
                      </div>
                    </div>
                    <button type="submit" class="btn btn-primary" id="check-avail-btn">Check Available Tables</button>
                  </form>

                  <div id="avail-results" class="mt-5"></div>
                </div>
              </div>

              <div class="card">
                <div class="card-header"><h3 class="card-title">Step 2: Confirm Table & Submit</h3></div>
                <div class="card-body" id="res-confirm-panel">
                  <p class="text-sm text-muted">Check availability and select your preferred table from the list on the left to review its photo, details, and submit your reservation.</p>
                </div>
              </div>
            </div>
          `;

          const resultsEl = tabBody.querySelector('#avail-results');
          const confirmEl = tabBody.querySelector('#res-confirm-panel');

          function renderTablesAndConfirm() {
            if (!lastCheckedTables) return;

            if (lastCheckedTables.closure_blocked) {
              resultsEl.innerHTML = `<div class="alert alert-danger">This restaurant has a scheduled closure during the selected date and time. Please choose another time slot.</div>`;
              confirmEl.innerHTML = `<p class="text-sm text-muted">No tables selectable during a restaurant closure.</p>`;
              return;
            }

            const guestCount = lastCheckedWindow.guestCount;
            const tables = lastCheckedTables.tables || [];
            const available = tables.filter((t) => t.is_available === true && t.capacity >= guestCount);
            const exactMatches = available.filter((t) => t.capacity === guestCount);
            const largerMatches = available.filter((t) => t.capacity > guestCount);

            // Mandatory rule: display exact-capacity matches first; show larger-capacity alternatives ONLY when exact-capacity tables are unavailable
            const displayList = exactMatches.length > 0 ? exactMatches : largerMatches;
            const matchHeading =
              exactMatches.length > 0
                ? `Exact-Capacity Available Tables for ${guestCount} Guest(s)`
                : largerMatches.length > 0
                ? `No exact ${guestCount}-seat table available — Showing Suitable Larger Tables`
                : `No Available Tables Found`;

            if (displayList.length === 0) {
              resultsEl.innerHTML = emptyState(
                'No available tables for this time slot',
                'All tables meeting your guest count are currently booked or inactive. Try another time or date.'
              );
              confirmEl.innerHTML = `<p class="text-sm text-muted">Select another time slot to continue.</p>`;
              return;
            }

            resultsEl.innerHTML = `
              <h4 class="card-title mb-3">${escapeHtml(matchHeading)}</h4>
              <div class="flex-col gap-3">
                ${displayList
                  .map(
                    (t) => `
                  <div class="table-choice-card selectable ${selectedTableId === t.table_id ? 'selected' : ''}" data-pick-table="${escapeHtml(t.table_id)}" tabindex="0" role="button">
                    <div class="flex justify-between items-center gap-2">
                      <div>
                        <strong>Table ${escapeHtml(t.table_code)}</strong>
                        ${t.table_type ? `<span class="badge badge-neutral" style="margin-left:0.4rem;">${escapeHtml(t.table_type)}</span>` : ''}
                      </div>
                      <span class="badge badge-success">Seats ${t.capacity} · Available</span>
                    </div>
                    <p class="text-sm text-secondary">${escapeHtml(t.description || 'Standard dining table.')}</p>
                    ${
                      t.images?.length > 0
                        ? `<div class="text-xs text-primary font-semibold">Click to view ${t.images.length} table photo(s) & select</div>`
                        : `<div class="text-xs text-primary font-semibold">Click to select this table</div>`
                    }
                  </div>
                `
                  )
                  .join('')}
              </div>
            `;

            resultsEl.querySelectorAll('[data-pick-table]').forEach((card) => {
              const pick = () => {
                selectedTableId = card.dataset.pickTable;
                renderTablesAndConfirm();
              };
              card.addEventListener('click', pick);
              card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  pick();
                }
              });
            });

            const picked = displayList.find((t) => t.table_id === selectedTableId);
            if (!picked) {
              confirmEl.innerHTML = `<p class="text-sm text-muted">Click any available table on the left to inspect its details and confirm your reservation.</p>`;
              return;
            }

            confirmEl.innerHTML = `
              <div class="flex-col gap-4">
                ${
                  picked.images?.length > 0
                    ? `<div class="card-media" style="border-radius:10px;aspect-ratio:16/10;">
                        ${secureImageTag(picked.images[0].url, `Table ${picked.table_code}`)}
                      </div>`
                    : `<div class="card-media" style="border-radius:10px;aspect-ratio:16/8;">
                        <div class="card-media-placeholder">${icons.table}<span>Table ${escapeHtml(picked.table_code)}</span></div>
                      </div>`
                }

                <div>
                  <div class="flex justify-between items-center">
                    <h4 style="font-size:1.15rem;">Table ${escapeHtml(picked.table_code)}</h4>
                    <span class="badge badge-primary">Capacity: ${picked.capacity}</span>
                  </div>
                  <p class="text-sm text-secondary mt-1">${escapeHtml(picked.description || 'No additional description.')}</p>
                  <div class="text-xs text-muted mt-2">
                    <div><strong>Guests:</strong> ${lastCheckedWindow.guestCount}</div>
                    <div><strong>Time:</strong> ${formatDateTime(lastCheckedWindow.startsAt)} – ${formatDateTime(lastCheckedWindow.endsAt)}</div>
                  </div>
                </div>

                <div class="form-group">
                  <label class="form-label" for="res-notes">Special Requests / Notes (optional)</label>
                  <textarea id="res-notes" class="textarea" style="min-height:70px;" placeholder="High chair, celebration note, seating preference…"></textarea>
                </div>

                <div class="alert alert-warning text-xs">
                  <span>You may cancel your reservation while it is awaiting restaurant confirmation. Once the restaurant confirms your reservation, cancellation through the customer account will no longer be available.</span>
                </div>

                <div id="res-submit-err"></div>

                <div class="flex-col gap-2">
                  <button type="button" class="btn btn-primary w-full" id="btn-reserve-only">Reserve Table Only</button>
                  <button type="button" class="btn btn-accent w-full" id="btn-reserve-preorder">Reserve Table & Pre-Order Food</button>
                </div>
              </div>
            `;

            hydrateSecureImages(confirmEl);

            async function submitReservation(goToPreOrder) {
              const errBox = confirmEl.querySelector('#res-submit-err');
              errBox.innerHTML = '';

              if (!store.state.user) {
                showToast('Please sign in as a customer to submit a reservation.', 'warning');
                window.location.hash = '#/login';
                return;
              }
              if (store.state.user.role !== 'CUSTOMER') {
                errBox.innerHTML = `<div class="alert alert-danger">Only customer accounts can make reservations.</div>`;
                return;
              }
              if (!store.isVerifiedCustomer()) {
                errBox.innerHTML = `<div class="alert alert-warning">Identity verification must be APPROVED first. <a href="#/customer/verification">Verify account</a></div>`;
                return;
              }

              const btn1 = confirmEl.querySelector('#btn-reserve-only');
              const btn2 = confirmEl.querySelector('#btn-reserve-preorder');
              btn1.disabled = true;
              btn2.disabled = true;

              try {
                const res = await reservationService.create({
                  restaurant_id: restaurantId,
                  table_id: picked.table_id,
                  guest_count: lastCheckedWindow.guestCount,
                  starts_at: lastCheckedWindow.startsAt,
                  ends_at: lastCheckedWindow.endsAt,
                  customer_notes: confirmEl.querySelector('#res-notes').value.trim() || null,
                });

                showToast(
                  `Reservation created (Status: ${res.reservation.status}) for Table ${picked.table_code}!`,
                  'success'
                );

                if (goToPreOrder) {
                  if (store.state.cart.restaurantId && store.state.cart.restaurantId !== restaurantId) {
                    store.clearCart();
                  }
                  store.state.cart.restaurantId = restaurantId;
                  store.state.cart.restaurantName = restaurant.restaurant_name;
                  store.setCartMode('DINE_IN', res.reservation.reservation_id);
                  activeTab = 'menu';
                  renderPage();
                } else {
                  window.location.hash = '#/customer/transactions';
                }
              } catch (err) {
                errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
                btn1.disabled = false;
                btn2.disabled = false;
              }
            }

            confirmEl.querySelector('#btn-reserve-only')?.addEventListener('click', () => submitReservation(false));
            confirmEl.querySelector('#btn-reserve-preorder')?.addEventListener('click', () => submitReservation(true));
          }

          tabBody.querySelector('#avail-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const guestCount = Number.parseInt(tabBody.querySelector('#res-guests').value, 10);
            const date = tabBody.querySelector('#res-date').value;
            const time = tabBody.querySelector('#res-time').value;
            const duration = Number.parseInt(tabBody.querySelector('#res-duration').value, 10);

            const startsAt = toManilaIso(date, time);
            const endsAt = new Date(new Date(startsAt).getTime() + duration * 60000).toISOString();

            const btn = tabBody.querySelector('#check-avail-btn');
            btn.disabled = true;
            btn.textContent = 'Checking Availability…';
            resultsEl.innerHTML = loadingState('Querying live table availability…');

            try {
              lastCheckedTables = await tableService.list(restaurantId, {
                starts_at: startsAt,
                ends_at: endsAt,
                guest_count: guestCount,
              });
              lastCheckedWindow = { guestCount, date, time, duration, startsAt, endsAt };
              selectedTableId = null;
              renderTablesAndConfirm();
            } catch (err) {
              resultsEl.innerHTML = errorState(err.message);
            } finally {
              btn.disabled = false;
              btn.textContent = 'Check Available Tables';
            }
          });

          if (lastCheckedTables) {
            renderTablesAndConfirm();
          }
        }

        function renderReviewsTab(tabBody) {
          tabBody.innerHTML = `
            <div class="card">
              <div class="card-header">
                <h3 class="card-title">Verified Restaurant Reviews</h3>
                ${ratingBadge(restaurant.average_rating, restaurant.review_count)}
              </div>
              <div class="card-body">
                ${
                  restaurantReviews.length === 0
                    ? emptyState('No restaurant reviews yet', 'Reviews can be submitted by customers after a completed reservation or completed order.')
                    : `<div class="flex-col gap-3">
                        ${restaurantReviews
                          .map(
                            (rv) => `
                          <div style="padding-bottom:1rem;border-bottom:1px solid var(--color-border);">
                            <div class="flex justify-between items-center">
                              <strong>${escapeHtml(rv.customer_name)}</strong>
                              <span class="rating-pill"><span class="star-gold">${icons.star}</span> ${rv.rating}/5</span>
                            </div>
                            <p class="text-sm text-secondary mt-1">${escapeHtml(rv.review_text || 'Rated without written comment.')}</p>
                            <span class="text-xs text-muted">${formatDateTime(rv.created_at)}</span>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </div>
          `;
        }

        function renderInfoTab(tabBody) {
          const paymentMethods = detail.payment_methods || [];
          tabBody.innerHTML = `
            <div class="two-col-layout">
              <div class="flex-col gap-4">
                <div class="card">
                  <div class="card-header"><h3 class="card-title">Operating Hours</h3></div>
                  <div class="card-body">
                    ${
                      operatingHours.length === 0
                        ? `<p class="text-sm text-muted">No operating hours configured yet.</p>`
                        : operatingHours
                            .map(
                              (h) => `
                          <div class="flex justify-between text-sm mb-2">
                            <span class="font-semibold">${DAY_NAMES[h.day_of_week]}</span>
                            <span>${h.is_closed ? '<span class="badge badge-danger">Closed</span>' : `${formatTimeShort(h.opens_at)} – ${formatTimeShort(h.closes_at)}`}</span>
                          </div>
                        `
                            )
                            .join('')
                    }
                  </div>
                </div>

                ${
                  closures.length > 0
                    ? `<div class="card">
                        <div class="card-header"><h3 class="card-title">Upcoming Scheduled Closures</h3></div>
                        <div class="card-body">
                          ${closures
                            .map(
                              (c) => `
                            <div class="alert alert-warning mb-2 text-sm">
                              <div>
                                <strong>${formatDateTime(c.starts_at)} – ${formatDateTime(c.ends_at)}</strong>
                                ${c.reason ? `<div class="text-xs mt-1">${escapeHtml(c.reason)}</div>` : ''}
                              </div>
                            </div>
                          `
                            )
                            .join('')}
                        </div>
                      </div>`
                    : ''
                }
              </div>

              <div class="flex-col gap-4">
                <div class="card">
                  <div class="card-header"><h3 class="card-title">Direct Online Payment Accounts</h3></div>
                  <div class="card-body">
                    <p class="text-xs text-muted mb-3">Cash is accepted directly at the restaurant/delivery. For online transfers, send funds directly to the restaurant account below and upload your proof.</p>
                    ${
                      paymentMethods.length === 0
                        ? `<p class="text-sm text-muted">This restaurant currently accepts Cash payments only.</p>`
                        : paymentMethods
                            .map(
                              (pm) => `
                          <div class="card mb-3">
                            <div class="card-body flex gap-3 items-center flex-wrap" style="padding:0.9rem;">
                              <div style="flex:1;min-width:180px;">
                                <div class="font-bold">${escapeHtml(pm.provider_name)}</div>
                                <div class="text-sm text-secondary">${escapeHtml(pm.account_name || '')}</div>
                                <div class="text-sm mono">${escapeHtml(pm.account_number_masked || '')}</div>
                                ${pm.payment_instructions ? `<p class="text-xs text-muted mt-1">${escapeHtml(pm.payment_instructions)}</p>` : ''}
                              </div>
                              ${
                                pm.qr_url
                                  ? `<div style="width:100px;height:100px;border:1px solid var(--color-border);border-radius:8px;overflow:hidden;">${secureImageTag(pm.qr_url, pm.provider_name)}</div>`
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

                ${
                  images.length > 0
                    ? `<div class="card">
                        <div class="card-header"><h3 class="card-title">Photo Gallery</h3></div>
                        <div class="card-body">
                          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:0.75rem;">
                            ${images
                              .map(
                                (img) => `
                              <div style="border-radius:8px;overflow:hidden;border:1px solid var(--color-border);aspect-ratio:4/3;">
                                ${secureImageTag(img.url, img.caption || restaurant.restaurant_name)}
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
            </div>
          `;
          hydrateSecureImages(tabBody);
        }

        renderPage();
      } catch (err) {
        container.innerHTML = errorState(err.message);
      }
    }
  );
}
