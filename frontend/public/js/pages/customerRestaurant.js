import { escapeHtml } from '../core/dom.js';
import {
  DAY_NAMES,
  formatCurrency,
  formatDateTime,
  formatTimeShort,
  getTodayOperatingSummary,
  toManilaIso,
} from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { menuService } from '../services/menuService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { reviewService } from '../services/reviewService.js';
import { tableService } from '../services/tableService.js';
import {
  emptyState,
  errorState,
  loadingState,
  ratingBadge,
  statusBadge,
} from '../components/badges.js';
import { confirmAndAddCartItem, openCartDrawer } from '../components/cartDrawer.js';
import { closeModal, openModal } from '../components/modal.js';
import { renderPublicShell } from '../components/navbar.js';
import { hydrateSecureImages, secureImageTag } from '../components/secureMedia.js';
import { showToast } from '../components/toast.js';

export function renderRestaurantDetailPage(root, restaurantId) {
  renderPublicShell(
    root,
    '#/restaurants',
    `<div id="rest-detail-root">${loadingState('Loading restaurant details and menu…')}</div>`,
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
        const todayHours = getTodayOperatingSummary(operatingHours, closures);
        const isClosedNow = Boolean(todayHours?.isClosed);
        const categories = catData.categories || [];
        const allItems = itemsData.items || [];
        const restaurantReviews = reviewsData.reviews || [];
        const catMap = new Map(categories.map((c) => [c.category_id, c.category_name]));

        let activeTab = 'menu';
        let selectedCategory = 'ALL';
        let menuSearch = '';

        // Guided reservation state
        let selectedTableId = null;
        let lastCheckedTables = null;
        let lastCheckedWindow = null;
        let reservationNotesDraft = '';

        function renderPage() {
          const isDineInCart =
            store.state.cart.restaurantId === restaurantId &&
            store.state.cart.mode === 'DINE_IN' &&
            store.state.cart.reservationId;

          const addressText = [
            restaurant.address_line,
            restaurant.barangay,
            restaurant.city,
            restaurant.province,
          ]
            .filter(Boolean)
            .join(', ');

          container.innerHTML = `
            <nav aria-label="Breadcrumb" class="mb-4">
              <ol class="breadcrumbs">
                <li><a href="#/">Home</a></li>
                <li><a href="#/restaurants">Restaurants</a></li>
                <li aria-current="page">${escapeHtml(restaurant.restaurant_name)}</li>
              </ol>
            </nav>

            <section class="restaurant-hero" aria-label="Restaurant overview">
              <div class="restaurant-hero-info">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="badge" style="background:rgba(255,255,255,0.16);border-color:rgba(255,255,255,0.24);color:#fff;">
                    Approved Partner
                  </span>
                  ${ratingBadge(restaurant.average_rating, restaurant.review_count, { onDark: true })}
                  ${
                    todayHours
                      ? `<span class="badge" style="background:${todayHours.isClosed ? 'rgba(176,37,28,0.45)' : 'rgba(20,108,70,0.45)'};border-color:rgba(255,255,255,0.25);color:#fff;">
                          ${escapeHtml(todayHours.label)}
                        </span>`
                      : ''
                  }
                </div>

                <h1>${escapeHtml(restaurant.restaurant_name)}</h1>
                ${
                  restaurant.description
                    ? `<p style="color:rgba(255,255,255,0.88);max-width:56ch;">${escapeHtml(restaurant.description)}</p>`
                    : ''
                }

                <div class="restaurant-hero-meta">
                  <span>${icons.pin} ${escapeHtml(addressText)}</span>
                  ${restaurant.contact_number ? `<span>${icons.phone} ${escapeHtml(restaurant.contact_number)}</span>` : ''}
                  ${restaurant.email ? `<span>${icons.mail} ${escapeHtml(restaurant.email)}</span>` : ''}
                </div>

                <div class="flex gap-2 flex-wrap mt-2">
                  <button type="button" class="btn btn-accent" data-switch-tab="reserve">
                    ${icons.calendar}<span>Reserve a Table (Dine-In)</span>
                  </button>
                  <button type="button" class="btn btn-secondary" data-switch-tab="menu">
                    ${icons.utensils}<span>Order Food Menu</span>
                  </button>
                </div>
              </div>

              <div class="restaurant-hero-media">
                ${
                  cover?.url
                    ? secureImageTag(cover.url, restaurant.restaurant_name)
                    : `<div class="card-media-placeholder" style="height:100%;color:rgba(255,255,255,0.72);">${icons.store}<span>${escapeHtml(restaurant.restaurant_name)}</span></div>`
                }
              </div>
            </section>

            ${
              isDineInCart
                ? `<div class="alert alert-success mb-5 flex justify-between items-center flex-wrap gap-3">
                    <div class="flex items-center gap-2">
                      <span class="alert-icon">${icons.checkCircle}</span>
                      <span><strong>Dine-In Pre-Order Active:</strong> Items added to your cart are linked to your table reservation.</span>
                    </div>
                    <button type="button" class="btn btn-primary btn-sm" data-open-cart-inline>Review &amp; Checkout Pre-Order</button>
                  </div>`
                : ''
            }

            <div class="tabs mb-6" role="tablist" aria-label="Restaurant sections">
              <button type="button" role="tab" aria-selected="${activeTab === 'menu'}" class="tab-btn ${activeTab === 'menu' ? 'active' : ''}" data-switch-tab="menu">
                ${icons.utensils}<span>Menu</span><span class="tab-count">${allItems.length}</span>
              </button>
              <button type="button" role="tab" aria-selected="${activeTab === 'reserve'}" class="tab-btn ${activeTab === 'reserve' ? 'active' : ''}" data-switch-tab="reserve">
                ${icons.calendar}<span>Dine-In Reservation</span>
              </button>
              <button type="button" role="tab" aria-selected="${activeTab === 'reviews'}" class="tab-btn ${activeTab === 'reviews' ? 'active' : ''}" data-switch-tab="reviews">
                ${icons.star}<span>Reviews</span><span class="tab-count">${restaurantReviews.length}</span>
              </button>
              <button type="button" role="tab" aria-selected="${activeTab === 'info'}" class="tab-btn ${activeTab === 'info' ? 'active' : ''}" data-switch-tab="info">
                ${icons.clock}<span>Hours, Payments &amp; Gallery</span>
              </button>
            </div>

            <div id="rest-tab-body" role="tabpanel"></div>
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

        // ------------------------------------------------------------------
        // Menu Tab
        // ------------------------------------------------------------------
        function renderMenuTab(tabBody) {
          const isDineInCart =
            store.state.cart.restaurantId === restaurantId &&
            store.state.cart.mode === 'DINE_IN' &&
            Boolean(store.state.cart.reservationId);
          const orderingClosed = isClosedNow && !isDineInCart;

          tabBody.innerHTML = `
            ${
              orderingClosed
                ? `<div class="alert alert-danger mb-5 flex justify-between items-center flex-wrap gap-3" role="alert">
                    <div class="flex items-start gap-2">
                      <span class="alert-icon">${icons.clock}</span>
                      <div>
                        <strong>Restaurant Currently Closed (${escapeHtml(todayHours.label)}):</strong>
                        Immediate takeout and delivery ordering is unavailable while closed. You may browse the menu or reserve a table for a future open schedule.
                      </div>
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm shrink-0" data-closed-reserve>Reserve for Later</button>
                  </div>`
                : ''
            }

            <div class="filter-bar">
              <div class="filter-pills" role="group" aria-label="Menu categories">
                <button type="button" class="filter-pill ${selectedCategory === 'ALL' ? 'active' : ''}" data-cat="ALL">All Items (${allItems.length})</button>
                ${categories
                  .map(
                    (c) =>
                      `<button type="button" class="filter-pill ${selectedCategory === c.category_id ? 'active' : ''}" data-cat="${escapeHtml(c.category_id)}">${escapeHtml(c.category_name)}</button>`
                  )
                  .join('')}
              </div>

              <div class="input-group has-prefix" style="width:min(280px,100%);">
                <span class="input-prefix-icon">${icons.search}</span>
                <label for="menu-search" class="sr-only">Filter menu dishes</label>
                <input type="search" class="input" id="menu-search" placeholder="Search dishes…" value="${escapeHtml(menuSearch)}" />
              </div>
            </div>

            <div id="menu-items-stage"></div>
          `;

          tabBody.querySelector('[data-closed-reserve]')?.addEventListener('click', () => {
            activeTab = 'reserve';
            renderPage();
          });

          const gridStage = tabBody.querySelector('#menu-items-stage');

          function renderMenuItems() {
            const filtered = allItems.filter((item) => {
              const catMatch = selectedCategory === 'ALL' || item.category_id === selectedCategory;
              const qMatch =
                !menuSearch ||
                item.item_name.toLowerCase().includes(menuSearch.toLowerCase()) ||
                (item.description || '').toLowerCase().includes(menuSearch.toLowerCase());
              return catMatch && qMatch;
            });

            gridStage.innerHTML =
              filtered.length === 0
                ? emptyState(
                    'No dishes match your filter',
                    'Try choosing another menu category or clearing your search query.',
                    '',
                    icons.utensils
                  )
                : `<div class="entity-grid">
                    ${filtered
                      .map(
                        (item) => `
                      <article class="food-card">
                        <div class="card-media" style="cursor:pointer;" data-open-food="${escapeHtml(item.menu_item_id)}" tabindex="0" role="button" aria-label="Inspect ${escapeHtml(item.item_name)} details">
                          ${
                            item.images?.[0]?.url
                              ? secureImageTag(item.images[0].url, item.item_name)
                              : `<div class="card-media-placeholder">${icons.utensils}<span>${escapeHtml(item.item_name)}</span></div>`
                          }
                          <div class="card-media-overlay">
                            ${
                              item.category_id && catMap.get(item.category_id)
                                ? `<span class="badge badge-neutral" style="background:rgba(255,255,255,0.92);">${escapeHtml(catMap.get(item.category_id))}</span>`
                                : '<span></span>'
                            }
                            ${statusBadge(item.is_available ? 'AVAILABLE' : 'UNAVAILABLE')}
                          </div>
                        </div>

                        <div class="card-body flex-col gap-2 flex-1">
                          <div class="flex justify-between items-start gap-2">
                            <h3 class="card-title">
                              <button type="button" data-open-food="${escapeHtml(item.menu_item_id)}" style="background:none;border:none;padding:0;text-align:left;color:inherit;font:inherit;cursor:pointer;">${escapeHtml(item.item_name)}</button>
                            </h3>
                            <span class="food-card-price">${formatCurrency(item.price)}</span>
                          </div>
                          ${
                            item.description
                              ? `<p class="text-sm text-secondary line-clamp-2">${escapeHtml(item.description)}</p>`
                              : ''
                          }
                          <div class="flex items-center justify-between gap-2 mt-auto" style="padding-top:0.75rem;border-top:1px solid var(--color-border);">
                            ${ratingBadge(item.average_rating, item.review_count)}
                            <div class="flex items-center gap-2">
                              <button type="button" class="btn btn-ghost btn-sm" data-open-food="${escapeHtml(item.menu_item_id)}">Details</button>
                              <button
                                type="button"
                                class="btn btn-primary btn-sm"
                                data-quick-add="${escapeHtml(item.menu_item_id)}"
                                ${!item.is_available || orderingClosed ? 'disabled' : ''}
                              >${!item.is_available ? '<span>Sold Out</span>' : orderingClosed ? '<span>Closed</span>' : `${icons.plus}<span>Add</span>`}</button>
                            </div>
                          </div>
                        </div>
                      </article>
                    `
                      )
                      .join('')}
                  </div>`;

            hydrateSecureImages(gridStage);
            gridStage.querySelectorAll('[data-open-food]').forEach((trigger) => {
              const open = () => {
                const item = allItems.find((i) => i.menu_item_id === trigger.dataset.openFood);
                if (item) openFoodDetailModal(item);
              };
              trigger.addEventListener('click', open);
              if (trigger.tagName !== 'BUTTON') {
                trigger.addEventListener('keydown', (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    open();
                  }
                });
              }
            });
            gridStage.querySelectorAll('[data-quick-add]').forEach((btn) => {
              btn.addEventListener('click', () => {
                if (orderingClosed) {
                  showToast('Restaurant is currently closed for immediate ordering.', 'warning');
                  return;
                }
                const item = allItems.find((i) => i.menu_item_id === btn.dataset.quickAdd);
                if (!item || !item.is_available) return;
                confirmAndAddCartItem({
                  restaurantId,
                  restaurantName: restaurant.restaurant_name,
                  item,
                  quantity: 1,
                });
              });
            });
          }

          tabBody.querySelectorAll('[data-cat]').forEach((b) => {
            b.addEventListener('click', () => {
              selectedCategory = b.dataset.cat;
              tabBody.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('active', x === b));
              renderMenuItems();
            });
          });
          tabBody.querySelector('#menu-search')?.addEventListener('input', (e) => {
            menuSearch = e.target.value;
            renderMenuItems();
          });

          renderMenuItems();
        }

        // ------------------------------------------------------------------
        // Food Item Detail Modal (real fields only — never invented)
        // ------------------------------------------------------------------
        async function openFoodDetailModal(item) {
          const isDineInCart =
            store.state.cart.restaurantId === restaurantId &&
            store.state.cart.mode === 'DINE_IN' &&
            Boolean(store.state.cart.reservationId);
          const orderingClosed = isClosedNow && !isDineInCart;

          const dialog = openModal({
            title: item.item_name,
            size: 'lg',
            bodyHtml: loadingState('Loading dish information and verified food reviews…'),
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

                <div class="flex justify-between items-start flex-wrap gap-3">
                  <div>
                    <h2 class="editorial-heading" style="font-size:1.5rem;">${escapeHtml(item.item_name)}</h2>
                    <div class="flex items-center gap-2 mt-2 flex-wrap">
                      ${ratingBadge(revData.average_rating, foodReviews.length)}
                      ${statusBadge(item.is_available ? 'AVAILABLE' : 'UNAVAILABLE')}
                    </div>
                  </div>
                  <div class="food-card-price" style="font-size:1.5rem;">${formatCurrency(item.price)}</div>
                </div>

                ${
                  item.description
                    ? `<p class="text-sm text-secondary">${escapeHtml(item.description)}</p>`
                    : ''
                }

                ${
                  orderingClosed
                    ? `<div class="alert alert-danger text-sm">
                        <span class="alert-icon">${icons.clock}</span>
                        <div><strong>Restaurant Currently Closed (${escapeHtml(todayHours.label)}):</strong> Ordering is unavailable until the restaurant reopens.</div>
                      </div>`
                    : ''
                }

                <div class="card card-muted">
                  <div class="card-body flex justify-between items-center flex-wrap gap-3" style="padding:1rem;">
                    <div class="flex items-center gap-3">
                      <label class="form-label" for="food-qty">Quantity</label>
                      <input id="food-qty" type="number" min="1" max="50" value="1" class="input tabular-nums" style="width:88px;" ${!item.is_available || orderingClosed ? 'disabled' : ''} />
                    </div>
                    <button type="button" class="btn btn-primary" id="add-food-cart-btn" ${!item.is_available || orderingClosed ? 'disabled' : ''}>
                      ${icons.bag}<span>${!item.is_available ? 'Currently Unavailable' : orderingClosed ? 'Restaurant Closed' : 'Add to Cart'}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <h3 class="card-title mb-2">Verified Food Reviews</h3>
                  ${
                    foodReviews.length === 0
                      ? `<p class="text-sm text-muted">No verified food reviews for this dish yet.</p>`
                      : `<div class="flex-col gap-2">
                          ${foodReviews
                            .map(
                              (rv) => `
                            <div class="card card-muted">
                              <div class="card-body" style="padding:0.85rem;">
                                <div class="flex justify-between items-center gap-2">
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
              const added = await confirmAndAddCartItem({
                restaurantId,
                restaurantName: restaurant.restaurant_name,
                item,
                quantity: qty,
              });
              if (added) closeModal();
            });
          } catch (err) {
            dialog.querySelector('.modal-body').innerHTML = errorState(err.message);
          }
        }

        // ------------------------------------------------------------------
        // Guided Reservation Interface (Manual Table Selection — No Floor Plan)
        // ------------------------------------------------------------------
        function renderReservationTab(tabBody) {
          const policies = store.state.policies?.reservation || {
            min_duration_minutes: 30,
            max_duration_minutes: 240,
            min_advance_booking_minutes: 30,
            max_advance_booking_days: 60,
          };

          const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
          const defaultDate = tomorrow.toISOString().slice(0, 10);

          const stepNum = selectedTableId ? 3 : lastCheckedTables ? 2 : 1;

          tabBody.innerHTML = `
            <div class="card mb-5">
              <div class="card-body" style="padding:0.75rem 1.25rem;">
                <nav aria-label="Reservation progress">
                  <ol class="progress-stepper">
                    <li class="progress-step ${stepNum > 1 ? 'is-done' : 'is-current'}" ${stepNum === 1 ? 'aria-current="step"' : ''}>
                      <span class="progress-dot">${stepNum > 1 ? icons.check : '1'}</span>
                      <span class="progress-label">Date, Time &amp; Guests</span>
                    </li>
                    <li class="progress-step ${stepNum > 2 ? 'is-done' : stepNum === 2 ? 'is-current' : ''}" ${stepNum === 2 ? 'aria-current="step"' : ''}>
                      <span class="progress-dot">${stepNum > 2 ? icons.check : '2'}</span>
                      <span class="progress-label">Select Table</span>
                    </li>
                    <li class="progress-step ${stepNum === 3 ? 'is-current' : ''}" ${stepNum === 3 ? 'aria-current="step"' : ''}>
                      <span class="progress-dot">3</span>
                      <span class="progress-label">Review &amp; Submit</span>
                    </li>
                  </ol>
                </nav>
              </div>
            </div>

            <div class="two-col-layout">
              <div class="flex-col gap-5">
                <section class="card">
                  <div class="card-header">
                    <div>
                      <h2 class="card-title">Step 1: Dine-In Schedule &amp; Party Size</h2>
                      <p class="card-subtitle">Check real-time table availability. Tables are never auto-assigned.</p>
                    </div>
                  </div>
                  <div class="card-body">
                    ${
                      !store.state.user
                        ? `<div class="alert alert-info mb-4"><span class="alert-icon">${icons.info}</span><div>You can preview live available tables right now. Sign in as a verified customer when you are ready to submit your booking.</div></div>`
                        : !store.isVerifiedCustomer() && store.state.user.role === 'CUSTOMER'
                        ? `<div class="alert alert-warning mb-4"><span class="alert-icon">${icons.shield}</span><div>Your identity verification must be <strong>APPROVED</strong> before submitting a booking. <a href="#/customer/verification" class="font-semibold">Manage Verification →</a></div></div>`
                        : ''
                    }

                    <form id="avail-form" class="flex-col gap-4">
                      <div class="form-grid">
                        <div class="form-group">
                          <label class="form-label" for="res-guests">Number of Guests <span class="req">*</span></label>
                          <input id="res-guests" type="number" min="1" max="50" value="${lastCheckedWindow?.guestCount || 2}" class="input tabular-nums" required />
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
                          <label class="form-label" for="res-duration">Dining Duration <span class="req">*</span></label>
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

                      <button type="submit" class="btn btn-primary" id="check-avail-btn">${icons.search}<span>Check Available Tables</span></button>
                    </form>
                  </div>
                </section>

                <div id="avail-results"></div>
              </div>

              <section class="card sticky-panel">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Step 3: Reservation Summary</h2>
                    <p class="card-subtitle">Review your selected table before submitting.</p>
                  </div>
                </div>
                <div class="card-body" id="res-confirm-panel">
                  <p class="text-sm text-muted">Check table availability and choose your preferred table card on the left to inspect its details and confirm your reservation.</p>
                </div>
              </section>
            </div>
          `;

          const resultsEl = tabBody.querySelector('#avail-results');
          const confirmEl = tabBody.querySelector('#res-confirm-panel');
          const stepperEl = tabBody.querySelector('.progress-stepper');

          function syncStepper() {
            if (!stepperEl) return;
            const currentStep = selectedTableId ? 3 : lastCheckedTables ? 2 : 1;
            const items = stepperEl.querySelectorAll('.progress-step');
            items.forEach((li, idx) => {
              const num = idx + 1;
              li.classList.toggle('is-done', currentStep > num);
              li.classList.toggle('is-current', currentStep === num);
              if (currentStep === num) li.setAttribute('aria-current', 'step');
              else li.removeAttribute('aria-current');
              const dot = li.querySelector('.progress-dot');
              if (dot) dot.innerHTML = currentStep > num ? icons.check : String(num);
            });
          }

          function renderTablesAndConfirm() {
            syncStepper();
            if (!lastCheckedTables) return;

            if (lastCheckedTables.closure_blocked) {
              const reasonText =
                lastCheckedTables.availability_blocked_reason ||
                'This restaurant is closed during the selected date and time. Please pick another slot.';
              resultsEl.innerHTML = `<div class="alert alert-danger" role="alert"><span class="alert-icon">${icons.alert}</span><div><strong>Unavailable Time Slot:</strong> ${escapeHtml(reasonText)}</div></div>`;
              confirmEl.innerHTML = `<p class="text-sm text-muted">Choose a time within operating hours on the left to see open tables.</p>`;
              return;
            }

            const guestCount = lastCheckedWindow.guestCount;
            const tables = lastCheckedTables.tables || [];
            const available = tables.filter((t) => t.is_available === true && t.capacity >= guestCount);
            const exactMatches = available.filter((t) => t.capacity === guestCount);
            const largerMatches = available.filter((t) => t.capacity > guestCount);

            // Preserve mandatory exact-capacity-first business rule
            const displayList = exactMatches.length > 0 ? exactMatches : largerMatches;
            const matchHeading =
              exactMatches.length > 0
                ? `Step 2: Choose an Exact-Capacity Table (${guestCount} Guest${guestCount === 1 ? '' : 's'})`
                : largerMatches.length > 0
                ? `Step 2: Choose a Suitable Larger Table (No exact ${guestCount}-seat table open)`
                : `No Available Tables Found`;

            if (displayList.length === 0) {
              resultsEl.innerHTML = `<div class="card">${emptyState(
                'No available tables for this time slot',
                'All active tables fitting your guest count are already reserved during this window. Try a different time, duration, or date.',
                '',
                icons.table
              )}</div>`;
              confirmEl.innerHTML = `<p class="text-sm text-muted">Choose another schedule on the left to check available tables.</p>`;
              return;
            }

            resultsEl.innerHTML = `
              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">${escapeHtml(matchHeading)}</h2>
                    <p class="card-subtitle">${displayList.length} available table${displayList.length === 1 ? '' : 's'} — click one to select.</p>
                  </div>
                </div>
                <div class="card-body flex-col gap-3">
                  ${displayList
                    .map(
                      (t) => `
                    <button
                      type="button"
                      class="table-choice-card selectable ${selectedTableId === t.table_id ? 'selected' : ''}"
                      data-pick-table="${escapeHtml(t.table_id)}"
                      aria-pressed="${selectedTableId === t.table_id}"
                      style="text-align:left;padding:0;width:100%;"
                    >
                      <div class="table-choice-thumb">
                        ${
                          t.images?.[0]?.url
                            ? secureImageTag(t.images[0].url, `Table ${t.table_code}`)
                            : icons.table
                        }
                      </div>
                      <div class="table-choice-body">
                        <div class="flex justify-between items-center gap-2 flex-wrap">
                          <div class="flex items-center gap-2">
                            <strong class="text-base">Table ${escapeHtml(t.table_code)}</strong>
                            ${t.table_type ? `<span class="badge badge-neutral">${escapeHtml(t.table_type)}</span>` : ''}
                          </div>
                          <span class="badge badge-success">Seats ${t.capacity} · Available</span>
                        </div>
                        <p class="text-sm text-secondary">${escapeHtml(t.description || 'Standard dining table.')}</p>
                        <span class="text-xs font-semibold text-primary mt-1">
                          ${selectedTableId === t.table_id ? '✓ Selected for reservation' : 'Select this table →'}
                        </span>
                      </div>
                    </button>
                  `
                    )
                    .join('')}
                </div>
              </section>
            `;

            hydrateSecureImages(resultsEl);

            resultsEl.querySelectorAll('[data-pick-table]').forEach((card) => {
              card.addEventListener('click', () => {
                const existingNotes = confirmEl.querySelector('#res-notes');
                if (existingNotes) reservationNotesDraft = existingNotes.value;
                selectedTableId = card.dataset.pickTable;
                renderTablesAndConfirm();
              });
            });

            const picked = displayList.find((t) => t.table_id === selectedTableId);
            if (!picked) {
              confirmEl.innerHTML = `<p class="text-sm text-muted">Select any available table card on the left to review its photo, schedule summary, and submit your reservation.</p>`;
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

                <div class="card card-muted">
                  <div class="card-body flex-col gap-2" style="padding:1rem;">
                    <div class="flex justify-between items-center gap-2">
                      <h3 class="card-title">Table ${escapeHtml(picked.table_code)}</h3>
                      <span class="badge badge-primary">Capacity: ${picked.capacity}</span>
                    </div>
                    <p class="text-xs text-secondary">${escapeHtml(picked.description || 'Standard dining table.')}</p>
                    <hr class="divider" style="margin:0.4rem 0;" />
                    <div class="flex justify-between text-xs"><span class="text-muted">Restaurant</span><strong>${escapeHtml(restaurant.restaurant_name)}</strong></div>
                    <div class="flex justify-between text-xs"><span class="text-muted">Guests</span><strong>${lastCheckedWindow.guestCount}</strong></div>
                    <div class="flex justify-between text-xs"><span class="text-muted">Start</span><strong>${formatDateTime(lastCheckedWindow.startsAt)}</strong></div>
                    <div class="flex justify-between text-xs"><span class="text-muted">End</span><strong>${formatDateTime(lastCheckedWindow.endsAt)}</strong></div>
                  </div>
                </div>

                <div class="form-group">
                  <label class="form-label" for="res-notes">Special Requests (optional)</label>
                  <textarea id="res-notes" class="textarea" style="min-block-size:70px;" placeholder="High chair, celebration note, seating preference…">${escapeHtml(reservationNotesDraft)}</textarea>
                </div>

                <div class="alert alert-warning text-xs">
                  <span class="alert-icon">${icons.info}</span>
                  <div>
                    <strong>Cancellation Policy:</strong> You may cancel your reservation while its status is <strong>PENDING</strong>. Once confirmed by the restaurant, customer cancellation through the platform is unavailable.
                  </div>
                </div>

                <div id="res-submit-err" aria-live="assertive"></div>

                <div class="flex-col gap-2">
                  <button type="button" class="btn btn-primary btn-lg w-full" id="btn-reserve-only">Submit Reservation</button>
                  <button type="button" class="btn btn-accent w-full" id="btn-reserve-preorder">Reserve Table &amp; Pre-Order Food</button>
                </div>
              </div>
            `;

            hydrateSecureImages(confirmEl);

            async function submitReservation(goToPreOrder) {
              const errBox = confirmEl.querySelector('#res-submit-err');
              errBox.innerHTML = '';

              if (!store.state.user) {
                showToast('Please sign in as a verified customer to submit a reservation.', 'warning');
                window.location.hash = '#/login';
                return;
              }
              if (store.state.user.role !== 'CUSTOMER') {
                errBox.innerHTML = `<div class="alert alert-danger">Only customer accounts can submit table reservations.</div>`;
                return;
              }
              if (!store.isVerifiedCustomer()) {
                errBox.innerHTML = `<div class="alert alert-warning">Identity verification must be APPROVED first. <a href="#/customer/verification" class="font-semibold">Go to Verification</a></div>`;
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
                  window.location.hash = '#/customer/reservations';
                }
              } catch (err) {
                errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
                btn1.disabled = false;
                btn2.disabled = false;
              }
            }

            confirmEl.querySelector('#res-notes')?.addEventListener('input', (e) => {
              reservationNotesDraft = e.target.value;
            });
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
            resultsEl.innerHTML = loadingState('Checking live table availability…');

            try {
              lastCheckedTables = await tableService.list(restaurantId, {
                starts_at: startsAt,
                ends_at: endsAt,
                guest_count: guestCount,
              });
              lastCheckedWindow = { guestCount, date, time, duration, startsAt, endsAt };
              selectedTableId = null;
              renderReservationTab(tabBody);
            } catch (err) {
              resultsEl.innerHTML = errorState(err.message);
              btn.disabled = false;
              btn.innerHTML = `${icons.search}<span>Check Available Tables</span>`;
            }
          });

          if (lastCheckedTables) {
            renderTablesAndConfirm();
          }
        }

        // ------------------------------------------------------------------
        // Reviews Tab
        // ------------------------------------------------------------------
        function renderReviewsTab(tabBody) {
          tabBody.innerHTML = `
            <section class="card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">Verified Restaurant Reviews</h2>
                  <p class="card-subtitle">Submitted exclusively by diners after completed reservations or completed orders.</p>
                </div>
                ${ratingBadge(restaurant.average_rating, restaurant.review_count)}
              </div>
              <div class="card-body">
                ${
                  restaurantReviews.length === 0
                    ? emptyState(
                        'No restaurant reviews yet',
                        'Verified customers can submit a review once their reservation or order is completed.',
                        '',
                        icons.star
                      )
                    : `<div class="list-stack">
                        ${restaurantReviews
                          .map(
                            (rv) => `
                          <article class="list-row" style="align-items:flex-start;">
                            <div class="flex-1">
                              <div class="flex items-center justify-between gap-2 flex-wrap">
                                <strong class="text-sm">${escapeHtml(rv.customer_name)}</strong>
                                <span class="rating-pill"><span class="star-gold">${icons.star}</span> ${rv.rating}/5</span>
                              </div>
                              <p class="text-sm text-secondary mt-1">${escapeHtml(rv.review_text || 'Rated without written comment.')}</p>
                              <span class="text-xs text-muted">${formatDateTime(rv.created_at)}</span>
                            </div>
                          </article>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </section>
          `;
        }

        // ------------------------------------------------------------------
        // Hours, Payments & Gallery Tab
        // ------------------------------------------------------------------
        function renderInfoTab(tabBody) {
          const paymentMethods = detail.payment_methods || [];
          tabBody.innerHTML = `
            <div class="two-col-equal">
              <div class="flex-col gap-5">
                <section class="card">
                  <div class="card-header"><h2 class="card-title">Weekly Operating Hours</h2></div>
                  <div class="card-body">
                    ${
                      operatingHours.length === 0
                        ? `<p class="text-sm text-muted">Operating hours have not been configured yet.</p>`
                        : `<div class="list-stack">
                            ${operatingHours
                              .map(
                                (h) => `
                              <div class="list-row">
                                <span class="font-semibold text-sm">${DAY_NAMES[h.day_of_week]}</span>
                                <span>${h.is_closed ? statusBadge('INACTIVE').replace('INACTIVE', 'Closed') : `<span class="text-sm tabular-nums">${formatTimeShort(h.opens_at)} – ${formatTimeShort(h.closes_at)}</span>`}</span>
                              </div>
                            `
                              )
                              .join('')}
                          </div>`
                    }
                  </div>
                </section>

                ${
                  closures.length > 0
                    ? `<section class="card">
                        <div class="card-header"><h2 class="card-title">Upcoming Scheduled Closures</h2></div>
                        <div class="card-body flex-col gap-2">
                          ${closures
                            .map(
                              (c) => `
                            <div class="alert alert-warning text-sm">
                              <span class="alert-icon">${icons.clock}</span>
                              <div>
                                <strong>${formatDateTime(c.starts_at)} – ${formatDateTime(c.ends_at)}</strong>
                                ${c.reason ? `<div class="text-xs mt-1">${escapeHtml(c.reason)}</div>` : ''}
                              </div>
                            </div>
                          `
                            )
                            .join('')}
                        </div>
                      </section>`
                    : ''
                }
              </div>

              <div class="flex-col gap-5">
                <section class="card">
                  <div class="card-header"><h2 class="card-title">Direct Payment Accounts</h2></div>
                  <div class="card-body">
                    <p class="text-xs text-muted mb-3">
                      Cash is accepted directly at the restaurant or upon delivery. For online transfers, send payment directly to the restaurant's account below and upload your receipt proof during checkout.
                    </p>
                    ${
                      paymentMethods.length === 0
                        ? `<p class="text-sm text-muted">This restaurant currently accepts Cash payments only.</p>`
                        : `<div class="flex-col gap-3">
                            ${paymentMethods
                              .map(
                                (pm) => `
                              <div class="card card-muted">
                                <div class="card-body flex gap-3 items-center flex-wrap" style="padding:0.95rem;">
                                  <div class="flex-1" style="min-width:170px;">
                                    <div class="font-bold text-sm">${escapeHtml(pm.provider_name)}</div>
                                    <div class="text-sm text-secondary">${escapeHtml(pm.account_name || '')}</div>
                                    <div class="text-sm mono">${escapeHtml(pm.account_number_masked || '')}</div>
                                    ${pm.payment_instructions ? `<p class="text-xs text-muted mt-1">${escapeHtml(pm.payment_instructions)}</p>` : ''}
                                  </div>
                                  ${
                                    pm.qr_url
                                      ? `<div style="width:104px;height:104px;border:1px solid var(--color-border);border-radius:8px;overflow:hidden;background:#fff;">${secureImageTag(pm.qr_url, `${pm.provider_name} QR Code`)}</div>`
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
                </section>

                ${
                  images.length > 0
                    ? `<section class="card">
                        <div class="card-header"><h2 class="card-title">Photo Gallery</h2></div>
                        <div class="card-body">
                          <div class="gallery-grid">
                            ${images
                              .map(
                                (img) => `
                              <div class="gallery-tile">
                                <div class="gallery-tile-media">
                                  ${secureImageTag(img.url, img.caption || restaurant.restaurant_name)}
                                </div>
                              </div>
                            `
                              )
                              .join('')}
                          </div>
                        </div>
                      </section>`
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
