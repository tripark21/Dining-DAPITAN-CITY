import { escapeHtml } from '../core/dom.js';
import { DAY_NAMES, formatCurrency, formatDateTime, formatTimeShort } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { notificationService } from '../services/notificationService.js';
import { orderService } from '../services/orderService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { reviewService } from '../services/reviewService.js';
import { emptyState, errorState, loadingState, ratingBadge, statusBadge } from '../components/badges.js';
import { closeModal, openModal } from '../components/modal.js';
import { renderPublicShell } from '../components/navbar.js';
import { hydrateSecureImages, secureImageTag } from '../components/secureMedia.js';

export function renderDiscoveryPage(root) {
  let searchQuery = '';
  let barangayFilter = '';
  let sortMode = 'rating';
  let currentPage = 1;

  renderPublicShell(
    root,
    '#/restaurants',
    `
    <section class="hero-banner">
      <div>
        <span class="badge" style="background:rgba(255,255,255,0.16);color:#fff;margin-bottom:0.75rem;">Dapitan City, Zamboanga del Norte</span>
        <h1>Reserve Your Table & Order Fresh Local Dining</h1>
        <p>Discover verified participating restaurants across Dapitan City. Compare real diner ratings, choose your exact table, and order pickup, delivery, or dine-in pre-orders.</p>
        <form id="discover-search-form" class="hero-search-row">
          <input id="discover-q" type="search" class="input" placeholder="Search restaurants or cuisine…" />
          <input id="discover-barangay" type="text" class="input" style="max-width:210px;" placeholder="Barangay (e.g. Dawo)" />
          <button type="submit" class="btn btn-accent">Search</button>
        </form>
      </div>
      <div class="hero-side-card">
        <div class="text-xs" style="letter-spacing:0.06em;text-transform:uppercase;opacity:0.8;">How DAPITAN DINE Works</div>
        <div class="text-sm"><strong>1. Browse Approved Venues</strong> — Only verified Dapitan restaurants appear here.</div>
        <div class="text-sm"><strong>2. Pick Your Exact Table</strong> — Live availability with exact guest-capacity matches first.</div>
        <div class="text-sm"><strong>3. Direct Restaurant Payment</strong> — Pay cash or transfer directly with proof verification.</div>
      </div>
    </section>

    <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
      <div>
        <h2 style="font-size:1.35rem;">Approved Restaurants</h2>
        <p class="text-sm text-muted" id="discover-count">Loading restaurants…</p>
      </div>
      <div class="flex items-center gap-2">
        <label class="text-sm text-secondary" for="discover-sort">Sort by:</label>
        <select id="discover-sort" class="select" style="width:auto;">
          <option value="rating">Highest Rated</option>
          <option value="reviews">Most Reviewed</option>
          <option value="name">Name (A–Z)</option>
        </select>
      </div>
    </div>

    <div id="discover-stage">${loadingState('Loading approved restaurants…')}</div>
    <div id="discover-pagination"></div>
    `,
    (el) => {
      const stage = el.querySelector('#discover-stage');
      const countEl = el.querySelector('#discover-count');
      const pagEl = el.querySelector('#discover-pagination');

      async function loadRestaurants() {
        stage.innerHTML = loadingState('Loading approved restaurants…');
        try {
          const data = await restaurantService.listPublic({
            q: searchQuery || undefined,
            barangay: barangayFilter || undefined,
            page: currentPage,
            limit: 12,
          });
          let list = [...(data.restaurants || [])];

          if (sortMode === 'reviews') {
            list.sort((a, b) => Number(b.review_count) - Number(a.review_count));
          } else if (sortMode === 'name') {
            list.sort((a, b) => a.restaurant_name.localeCompare(b.restaurant_name));
          } else {
            list.sort((a, b) => Number(b.average_rating) - Number(a.average_rating));
          }

          const total = data.pagination?.total ?? list.length;
          countEl.textContent = `${total} approved restaurant${total === 1 ? '' : 's'} available`;

          if (list.length === 0) {
            stage.innerHTML = emptyState(
              'No restaurants found',
              'No approved restaurants match your current filter. Try clearing your search or check back soon.'
            );
            pagEl.innerHTML = '';
            return;
          }

          stage.innerHTML = `
            <div class="entity-grid">
              ${list
                .map(
                  (r) => `
                <article class="restaurant-card" data-preview-rest="${escapeHtml(r.restaurant_id)}" tabindex="0" role="button" aria-label="Preview ${escapeHtml(r.restaurant_name)}">
                  <div class="card-media">
                    ${
                      r.cover_image_url
                        ? secureImageTag(r.cover_image_url, r.restaurant_name)
                        : `<div class="card-media-placeholder">${icons.store}<span>${escapeHtml(r.restaurant_name)}</span></div>`
                    }
                  </div>
                  <div class="card-body flex-col gap-2" style="flex:1;">
                    <div class="flex justify-between items-center gap-2">
                      <h3 class="card-title">${escapeHtml(r.restaurant_name)}</h3>
                      ${ratingBadge(r.average_rating, r.review_count)}
                    </div>
                    <p class="text-sm text-secondary" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                      ${escapeHtml(r.description || 'Local dining in Dapitan City.')}
                    </p>
                    <div class="text-xs text-muted flex items-center gap-1 mt-auto" style="padding-top:0.5rem;">
                      ${icons.pin}
                      <span>${escapeHtml([r.address_line, r.barangay, r.city].filter(Boolean).join(', '))}</span>
                    </div>
                  </div>
                </article>
              `
                )
                .join('')}
            </div>
          `;

          hydrateSecureImages(stage);

          stage.querySelectorAll('[data-preview-rest]').forEach((card) => {
            const open = () => openRestaurantPreviewModal(card.dataset.previewRest);
            card.addEventListener('click', open);
            card.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                open();
              }
            });
          });

          const totalPages = Math.max(1, Math.ceil(total / (data.pagination?.limit || 12)));
          pagEl.innerHTML =
            totalPages > 1
              ? `
            <div class="pagination-bar">
              <span class="text-sm text-muted">Page ${currentPage} of ${totalPages}</span>
              <div class="flex gap-2">
                <button type="button" class="btn btn-secondary btn-sm" id="pg-prev" ${currentPage <= 1 ? 'disabled' : ''}>Previous</button>
                <button type="button" class="btn btn-secondary btn-sm" id="pg-next" ${currentPage >= totalPages ? 'disabled' : ''}>Next</button>
              </div>
            </div>
          `
              : '';
          pagEl.querySelector('#pg-prev')?.addEventListener('click', () => {
            currentPage -= 1;
            loadRestaurants();
          });
          pagEl.querySelector('#pg-next')?.addEventListener('click', () => {
            currentPage += 1;
            loadRestaurants();
          });
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }

      el.querySelector('#discover-search-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        searchQuery = el.querySelector('#discover-q').value.trim();
        barangayFilter = el.querySelector('#discover-barangay').value.trim();
        currentPage = 1;
        loadRestaurants();
      });

      el.querySelector('#discover-sort')?.addEventListener('change', (e) => {
        sortMode = e.target.value;
        loadRestaurants();
      });

      loadRestaurants();
    }
  );
}

async function openRestaurantPreviewModal(restaurantId) {
  const dialog = openModal({
    title: 'Restaurant Preview',
    size: 'lg',
    bodyHtml: loadingState('Loading restaurant details and reviews…'),
  });

  try {
    const [detail, revData] = await Promise.all([
      restaurantService.getDetail(restaurantId),
      reviewService.listRestaurantReviews(restaurantId, { page: 1, limit: 5 }),
    ]);
    const r = detail.restaurant;
    const cover = (detail.images || []).find((i) => i.image_type === 'COVER') || detail.images?.[0];
    const hours = detail.operating_hours || [];
    const reviews = revData.reviews || [];

    dialog.querySelector('.modal-header h3').textContent = r.restaurant_name;
    dialog.querySelector('.modal-body').innerHTML = `
      <div class="flex-col gap-4">
        <div class="card-media" style="border-radius:12px;aspect-ratio:21/9;">
          ${
            cover?.url
              ? secureImageTag(cover.url, r.restaurant_name)
              : `<div class="card-media-placeholder">${icons.store}<span>${escapeHtml(r.restaurant_name)}</span></div>`
          }
        </div>

        <div class="flex justify-between items-center flex-wrap gap-2">
          <div>
            <h2 style="font-size:1.45rem;">${escapeHtml(r.restaurant_name)}</h2>
            <p class="text-sm text-secondary mt-1">${escapeHtml([r.address_line, r.barangay, r.city, r.province].filter(Boolean).join(', '))}</p>
          </div>
          ${ratingBadge(r.average_rating, r.review_count)}
        </div>

        <p class="text-sm text-secondary">${escapeHtml(r.description || 'No description provided.')}</p>

        <div class="form-grid">
          <div class="card">
            <div class="card-body" style="padding:1rem;">
              <h4 class="text-sm font-bold mb-2">Contact Information</h4>
              <div class="text-sm text-secondary">Phone: ${escapeHtml(r.contact_number || 'Not provided')}</div>
              <div class="text-sm text-secondary mt-1">Email: ${escapeHtml(r.email || 'Not provided')}</div>
            </div>
          </div>

          <div class="card">
            <div class="card-body" style="padding:1rem;">
              <h4 class="text-sm font-bold mb-2">Operating Hours</h4>
              ${
                hours.length === 0
                  ? `<p class="text-xs text-muted">Operating hours not yet posted.</p>`
                  : hours
                      .map(
                        (h) => `
                    <div class="flex justify-between text-xs mb-1">
                      <span class="font-semibold">${DAY_NAMES[h.day_of_week]}</span>
                      <span>${h.is_closed ? 'Closed' : `${formatTimeShort(h.opens_at)} – ${formatTimeShort(h.closes_at)}`}</span>
                    </div>
                  `
                      )
                      .join('')
              }
            </div>
          </div>
        </div>

        <div>
          <h4 class="card-title mb-2">Recent Diner Reviews (${Number(r.review_count || 0)})</h4>
          ${
            reviews.length === 0
              ? `<p class="text-sm text-muted">No customer reviews yet.</p>`
              : `<div class="flex-col gap-2">
                  ${reviews
                    .map(
                      (rv) => `
                    <div class="card">
                      <div class="card-body" style="padding:0.85rem;">
                        <div class="flex justify-between items-center">
                          <strong class="text-sm">${escapeHtml(rv.customer_name)}</strong>
                          ${ratingBadge(rv.rating, 1).replace('(1)', '')}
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

    let footer = dialog.querySelector('.modal-footer');
    if (!footer) {
      footer = document.createElement('div');
      footer.className = 'modal-footer';
      dialog.appendChild(footer);
    }
    footer.innerHTML = `
      <button type="button" class="btn btn-secondary" data-modal-close>Close</button>
      <a href="#/restaurants/${escapeHtml(r.restaurant_id)}" class="btn btn-primary" data-go-restaurant>View Restaurant</a>
    `;

    hydrateSecureImages(dialog);
    footer.querySelector('[data-modal-close]')?.addEventListener('click', closeModal);
    footer.querySelector('[data-go-restaurant]')?.addEventListener('click', closeModal);
  } catch (err) {
    dialog.querySelector('.modal-body').innerHTML = errorState(err.message);
  }
}

export function renderCustomerDashboard(root) {
  const { user, latestVerification } = store.state;
  renderPublicShell(
    root,
    '#/customer/dashboard',
    `
    <div class="flex justify-between items-center flex-wrap gap-3 mb-6">
      <div>
        <h1 style="font-size:1.9rem;color:var(--color-primary);">Welcome, ${escapeHtml(user?.first_name || '')}</h1>
        <p class="text-sm text-secondary mt-1">Track your dining reservations, active food orders, and verification status.</p>
      </div>
      <div class="flex gap-2">
        <a href="#/restaurants" class="btn btn-primary">${icons.store} Discover Restaurants</a>
        <a href="#/customer/transactions" class="btn btn-secondary">All Transactions</a>
      </div>
    </div>

    <div id="cust-dash-stage">${loadingState('Loading your dashboard…')}</div>
    `,
    async (el) => {
      const stage = el.querySelector('#cust-dash-stage');
      try {
        const [resData, ordData, notifData] = await Promise.all([
          reservationService.listMine({ page: 1, limit: 20 }),
          orderService.listMine({ page: 1, limit: 20 }),
          notificationService.list({ page: 1, limit: 6 }),
        ]);

        const reservations = resData.reservations || [];
        const orders = ordData.orders || [];
        const notifications = notifData.notifications || [];

        const pendingRes = reservations.filter((r) => r.status === 'PENDING');
        const confirmedRes = reservations.filter((r) => r.status === 'CONFIRMED');
        const activeOrders = orders.filter((o) =>
          ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'].includes(o.status)
        );

        stage.innerHTML = `
          <div class="stats-grid mb-6">
            <div class="stat-card">
              <div class="stat-card-top"><span>Identity Status</span>${icons.shield}</div>
              <div class="mt-1">${statusBadge(latestVerification?.status || 'NOT_SUBMITTED')}</div>
              <div class="stat-card-sub"><a href="#/customer/verification">Manage verification →</a></div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Pending Reservations</span>${icons.clock}</div>
              <div class="stat-card-value">${pendingRes.length}</div>
              <div class="stat-card-sub">Awaiting restaurant confirmation</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Confirmed Reservations</span>${icons.calendar}</div>
              <div class="stat-card-value">${confirmedRes.length}</div>
              <div class="stat-card-sub">Upcoming confirmed tables</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Active Food Orders</span>${icons.bag}</div>
              <div class="stat-card-value">${activeOrders.length}</div>
              <div class="stat-card-sub">In progress or awaiting confirmation</div>
            </div>
          </div>

          <div class="two-col-layout">
            <div class="flex-col gap-4">
              <div class="card">
                <div class="card-header">
                  <h3 class="card-title">Upcoming & Pending Reservations</h3>
                  <a href="#/customer/transactions" class="text-sm font-semibold">View all</a>
                </div>
                <div class="card-body">
                  ${
                    pendingRes.length + confirmedRes.length === 0
                      ? emptyState('No active reservations', 'Explore Dapitan City restaurants to book a table.', `<a href="#/restaurants" class="btn btn-primary btn-sm">Browse Restaurants</a>`)
                      : `<div class="flex-col gap-3">
                          ${[...pendingRes, ...confirmedRes]
                            .slice(0, 5)
                            .map(
                              (r) => `
                            <div class="flex justify-between items-center flex-wrap gap-2" style="padding-bottom:0.75rem;border-bottom:1px solid var(--color-border);">
                              <div>
                                <div class="font-semibold">${escapeHtml(r.restaurant_name)} — Table ${escapeHtml(r.table_code)}</div>
                                <div class="text-xs text-muted">${formatDateTime(r.starts_at)} · ${r.guest_count} guest(s)</div>
                              </div>
                              ${statusBadge(r.status)}
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                  }
                </div>
              </div>

              <div class="card">
                <div class="card-header">
                  <h3 class="card-title">Active & Recent Orders</h3>
                  <a href="#/customer/transactions" class="text-sm font-semibold">View all</a>
                </div>
                <div class="card-body">
                  ${
                    orders.length === 0
                      ? emptyState('No orders yet', 'Add menu items from any approved restaurant to place your first order.')
                      : `<div class="flex-col gap-3">
                          ${orders
                            .slice(0, 5)
                            .map(
                              (o) => `
                            <div class="flex justify-between items-center flex-wrap gap-2" style="padding-bottom:0.75rem;border-bottom:1px solid var(--color-border);">
                              <div>
                                <div class="font-semibold">Order #${escapeHtml(o.order_number)} · ${escapeHtml(o.restaurant_name)}</div>
                                <div class="text-xs text-muted">${escapeHtml(o.order_type)} (${escapeHtml(o.fulfillment)}) · ${formatCurrency(o.total_amount)}</div>
                              </div>
                              ${statusBadge(o.status)}
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                  }
                </div>
              </div>
            </div>

            <div class="card">
              <div class="card-header">
                <h3 class="card-title">Recent Notifications</h3>
                <span class="badge badge-primary">${notifData.unread_count || 0} unread</span>
              </div>
              <div class="card-body">
                ${
                  notifications.length === 0
                    ? emptyState('No notifications yet', 'Updates about your reservations and orders appear here.')
                    : `<div class="flex-col gap-3">
                        ${notifications
                          .map(
                            (n) => `
                          <div style="padding-bottom:0.75rem;border-bottom:1px solid var(--color-border);">
                            <div class="font-semibold text-sm">${escapeHtml(n.title)}</div>
                            <p class="text-xs text-secondary mt-1">${escapeHtml(n.message)}</p>
                            <span class="text-xs text-muted">${formatDateTime(n.created_at)}</span>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </div>
          </div>
        `;
      } catch (err) {
        stage.innerHTML = errorState(err.message);
      }
    }
  );
}
