import { escapeHtml } from '../core/dom.js';
import {
  DAY_NAMES,
  formatCurrency,
  formatDateTime,
  formatTimeShort,
  getTodayOperatingSummary,
} from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { menuService } from '../services/menuService.js';
import { notificationService } from '../services/notificationService.js';
import { orderService } from '../services/orderService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { reviewService } from '../services/reviewService.js';
import {
  emptyState,
  errorState,
  loadingState,
  paginationBar,
  ratingBadge,
  skeletonGrid,
  statusBadge,
} from '../components/badges.js';
import { confirmAndAddCartItem } from '../components/cartDrawer.js';
import { closeModal, openModal } from '../components/modal.js';
import { renderPublicShell } from '../components/navbar.js';
import { hydrateSecureImages, secureImageTag } from '../components/secureMedia.js';

function restaurantCardHtml(r) {
  const addr = [r.address_line, r.barangay, r.city].filter(Boolean).join(', ');
  const href = `#/restaurants/${escapeHtml(r.restaurant_id)}`;
  const openStatus = getTodayOperatingSummary(r.operating_hours || [], r.upcoming_closures || []);
  const statusPill = openStatus
    ? openStatus.isClosed
      ? `<span class="badge badge-danger" style="background:rgba(255,255,255,0.95);">Closed Now</span>`
      : `<span class="badge badge-success" style="background:rgba(255,255,255,0.94);">Open Now</span>`
    : `<span class="badge badge-success" style="background:rgba(255,255,255,0.92);">Approved</span>`;
  return `
    <article class="restaurant-card">
      <a href="${href}" class="card-media" style="text-decoration:none;" aria-label="View ${escapeHtml(r.restaurant_name)}">
        ${
          r.cover_image_url
            ? secureImageTag(r.cover_image_url, r.restaurant_name)
            : `<div class="card-media-placeholder">${icons.store}<span>${escapeHtml(r.restaurant_name)}</span></div>`
        }
        <div class="card-media-overlay">
          ${statusPill}
          ${ratingBadge(r.average_rating, r.review_count)}
        </div>
      </a>
      <div class="card-body flex-col gap-3 flex-1">
        <div>
          <h3 class="card-title">
            <a href="${href}" style="color:var(--color-text);">${escapeHtml(r.restaurant_name)}</a>
          </h3>
          <p class="text-sm text-secondary line-clamp-2 mt-1">
            ${escapeHtml(r.description || 'Approved dining destination in Dapitan City.')}
          </p>
          ${
            openStatus
              ? `<div class="text-xs font-semibold mt-2 ${openStatus.isClosed ? 'text-danger' : 'text-success'}">${escapeHtml(openStatus.label)}</div>`
              : ''
          }
        </div>

        <div class="text-xs text-muted flex items-start gap-1 mt-auto">
          <span class="shrink-0" style="margin-top:2px;">${icons.pin}</span>
          <span>${escapeHtml(addr)}</span>
        </div>

        <div class="flex items-center justify-between gap-2 pt-2" style="border-top:1px solid var(--color-border);padding-top:0.75rem;">
          <button type="button" class="btn btn-ghost btn-sm" data-preview-rest="${escapeHtml(r.restaurant_id)}">Quick Info</button>
          <a href="#/restaurants/${escapeHtml(r.restaurant_id)}" class="btn btn-primary btn-sm">View Restaurant</a>
        </div>
      </div>
    </article>
  `;
}

// ------------------------------------------------------------------
// 1. Customer Landing Homepage (#/)
// ------------------------------------------------------------------
export function renderLandingHomePage(root) {
  renderPublicShell(
    root,
    '#/',
    `
    <section class="landing-hero" aria-label="Welcome to DAPITAN DINE">
      <div class="landing-hero-content">
        <div class="hero-location">${icons.pin}<span>Dapitan City, Zamboanga del Norte</span></div>
        <h1>Discover. Reserve. Dine.</h1>
        <p class="landing-hero-desc">
          Explore restaurants in Dapitan, reserve your table, and enjoy your favorite meals with ease.
        </p>

        <search>
          <form id="home-search-form" class="hero-search-form" aria-label="Search restaurants">
            <div class="input-group has-prefix">
              <span class="input-prefix-icon">${icons.search}</span>
              <label for="home-q" class="sr-only">Search restaurants or cuisine</label>
              <input id="home-q" name="q" type="search" class="input" placeholder="Search restaurants or dishes…" />
            </div>
            <div class="input-group has-prefix hero-search-divider">
              <span class="input-prefix-icon">${icons.pin}</span>
              <label for="home-barangay" class="sr-only">Barangay</label>
              <input id="home-barangay" name="barangay" type="text" class="input" placeholder="Barangay (e.g. Dawo)" />
            </div>
            <button type="submit" class="btn btn-accent btn-lg">Explore</button>
          </form>
        </search>

        <div class="flex items-center gap-3 flex-wrap mt-5">
          <a href="#/restaurants" class="btn btn-secondary">Browse All Restaurants</a>
          ${
            !store.state.user
              ? `<a href="#/register-owner" class="btn btn-ghost" style="color:rgba(255,255,255,0.92);">Partner Your Restaurant →</a>`
              : ''
          }
        </div>
      </div>

      <div class="hero-trust-strip" aria-label="Platform highlights">
        <div class="hero-trust-item">
          <span class="hero-trust-icon">${icons.store}</span>
          <div>
            <strong>Verified Local Restaurants</strong>
            <span>Every listed venue is reviewed and approved by DAPITAN DINE administrators.</span>
          </div>
        </div>
        <div class="hero-trust-item">
          <span class="hero-trust-icon">${icons.table}</span>
          <div>
            <strong>Choose Your Exact Table</strong>
            <span>Inspect available tables, capacities, and real photos before booking.</span>
          </div>
        </div>
        <div class="hero-trust-item">
          <span class="hero-trust-icon">${icons.creditCard}</span>
          <div>
            <strong>Transparent Direct Payments</strong>
            <span>Pay cash directly or upload transfer proof for restaurant verification.</span>
          </div>
        </div>
      </div>
    </section>

    <section class="section-block" aria-labelledby="featured-rest-heading">
      <div class="section-head">
        <div>
          <h2 id="featured-rest-heading" class="editorial-heading">Featured Restaurants in Dapitan</h2>
          <p>Approved participating venues ready for reservations, pickup, and local delivery.</p>
        </div>
        <a href="#/restaurants" class="btn btn-secondary btn-sm">View Full Directory ${icons.chevronRight}</a>
      </div>
      <div id="home-featured-restaurants">${skeletonGrid(3)}</div>
    </section>

    <section class="section-block" id="home-dishes-section" aria-labelledby="popular-dishes-heading" hidden>
      <div class="section-head">
        <div>
          <h2 id="popular-dishes-heading" class="editorial-heading">Available Dishes from Local Menus</h2>
          <p>Real menu offerings currently available from approved Dapitan City kitchens.</p>
        </div>
        <a href="#/restaurants" class="btn btn-secondary btn-sm">Explore More Menus</a>
      </div>
      <div id="home-popular-dishes"></div>
    </section>

    <section class="section-block" aria-labelledby="how-works-heading">
      <div class="section-head">
        <div>
          <h2 id="how-works-heading" class="editorial-heading">How DAPITAN DINE Works</h2>
          <p>Simple, trustworthy dining from discovery to your table or doorstep.</p>
        </div>
      </div>
      <div class="how-grid">
        <article class="how-card">
          <span class="how-step-num" aria-hidden="true">1</span>
          <h3 class="card-title">Discover Approved Venues</h3>
          <p class="text-sm text-secondary">
            Search restaurants by name or barangay, check operating hours, inspect authentic menus, and read verified diner reviews.
          </p>
        </article>
        <article class="how-card">
          <span class="how-step-num" aria-hidden="true">2</span>
          <h3 class="card-title">Select Your Table or Order</h3>
          <p class="text-sm text-secondary">
            Check live table availability and manually pick the exact table for your party, or build a pickup, delivery, or dine-in pre-order.
          </p>
        </article>
        <article class="how-card">
          <span class="how-step-num" aria-hidden="true">3</span>
          <h3 class="card-title">Pay Directly &amp; Track Status</h3>
          <p class="text-sm text-secondary">
            Pay cash or transfer directly to the restaurant's listed account and upload your receipt proof. Follow every real-time status update.
          </p>
        </article>
      </div>
    </section>
    `,
    async (el) => {
      el.querySelector('#home-search-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = el.querySelector('#home-q').value.trim();
        const b = el.querySelector('#home-barangay').value.trim();
        const sp = new URLSearchParams();
        if (q) sp.set('q', q);
        if (b) sp.set('barangay', b);
        const qs = sp.toString();
        window.location.hash = qs ? `#/restaurants?${qs}` : '#/restaurants';
      });

      const restStage = el.querySelector('#home-featured-restaurants');
      const dishSection = el.querySelector('#home-dishes-section');
      const dishStage = el.querySelector('#home-popular-dishes');

      try {
        const data = await restaurantService.listPublic({ page: 1, limit: 6 });
        const restaurants = [...(data.restaurants || [])].sort(
          (a, b) => Number(b.average_rating || 0) - Number(a.average_rating || 0)
        );

        if (restaurants.length === 0) {
          restStage.innerHTML = emptyState(
            'No approved restaurants yet',
            'Participating Dapitan City restaurants will appear here once approved by platform administrators.',
            `<a href="#/register-owner" class="btn btn-primary btn-sm">Partner Your Restaurant</a>`,
            icons.store
          );
          return;
        }

        restStage.innerHTML = `<div class="entity-grid">${restaurants.map(restaurantCardHtml).join('')}</div>`;
        hydrateSecureImages(restStage);
        restStage.querySelectorAll('[data-preview-rest]').forEach((btn) => {
          btn.addEventListener('click', () => openRestaurantPreviewModal(btn.dataset.previewRest));
        });

        // Fetch real available dishes from up to 4 approved restaurants (no fabricated data)
        const menuBatches = await Promise.all(
          restaurants.slice(0, 4).map(async (r) => {
            const restOpenStatus = getTodayOperatingSummary(
              r.operating_hours || [],
              r.upcoming_closures || []
            );
            const isClosedNow = Boolean(restOpenStatus?.isClosed);
            try {
              const mData = await menuService.listItems(r.restaurant_id);
              return (mData.items || [])
                .filter((i) => i.is_available)
                .map((i) => ({
                  ...i,
                  restaurant_id: r.restaurant_id,
                  restaurant_name: r.restaurant_name,
                  is_closed_now: isClosedNow,
                }));
            } catch {
              return [];
            }
          })
        );

        const realDishes = menuBatches
          .flat()
          .sort((a, b) => Number(b.average_rating || 0) - Number(a.average_rating || 0))
          .slice(0, 8);

        if (realDishes.length > 0) {
          dishSection.hidden = false;
          dishStage.innerHTML = `
            <div class="entity-grid-compact">
              ${realDishes
                .map(
                  (item) => `
                <article class="food-card">
                  <a href="#/restaurants/${escapeHtml(item.restaurant_id)}" class="card-media" style="aspect-ratio:16/10;text-decoration:none;" aria-label="View ${escapeHtml(item.item_name)} at ${escapeHtml(item.restaurant_name)}">
                    ${
                      item.images?.[0]?.url
                        ? secureImageTag(item.images[0].url, item.item_name)
                        : `<div class="card-media-placeholder">${icons.utensils}<span>${escapeHtml(item.item_name)}</span></div>`
                    }
                  </a>
                  <div class="card-body flex-col gap-2 flex-1" style="padding:1rem;">
                    <div class="flex justify-between items-start gap-2">
                      <h3 class="card-title" style="font-size:0.96rem;">
                        <a href="#/restaurants/${escapeHtml(item.restaurant_id)}" style="color:var(--color-text);">${escapeHtml(item.item_name)}</a>
                      </h3>
                      <span class="food-card-price">${formatCurrency(item.price)}</span>
                    </div>
                    <a href="#/restaurants/${escapeHtml(item.restaurant_id)}" class="text-xs text-primary font-semibold">
                      ${escapeHtml(item.restaurant_name)}
                    </a>
                    ${
                      item.description
                        ? `<p class="text-xs text-secondary line-clamp-2">${escapeHtml(item.description)}</p>`
                        : ''
                    }
                    <div class="flex items-center justify-between gap-2 mt-auto" style="padding-top:0.5rem;">
                      ${ratingBadge(item.average_rating, item.review_count)}
                      <button
                        type="button"
                        class="btn btn-subtle btn-sm"
                        data-home-add="${escapeHtml(item.menu_item_id)}"
                        data-rest-id="${escapeHtml(item.restaurant_id)}"
                        ${item.is_closed_now ? 'disabled' : ''}
                      >${item.is_closed_now ? '<span>Closed</span>' : `${icons.plus}<span>Add</span>`}</button>
                    </div>
                  </div>
                </article>
              `
                )
                .join('')}
            </div>
          `;
          hydrateSecureImages(dishStage);
          dishStage.querySelectorAll('[data-home-add]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const dish = realDishes.find((d) => d.menu_item_id === btn.dataset.homeAdd);
              if (!dish || dish.is_closed_now) return;
              confirmAndAddCartItem({
                restaurantId: dish.restaurant_id,
                restaurantName: dish.restaurant_name,
                item: dish,
                quantity: 1,
              });
            });
          });
        }
      } catch (err) {
        restStage.innerHTML = errorState(err.message);
      }
    }
  );
}

// ------------------------------------------------------------------
// 2. Dedicated Restaurant Discovery Page (#/restaurants)
// ------------------------------------------------------------------
export function renderDiscoveryPage(root) {
  const hashQuery = window.location.hash.includes('?')
    ? new URLSearchParams(window.location.hash.split('?')[1])
    : new URLSearchParams();

  let searchQuery = hashQuery.get('q') || '';
  let barangayFilter = hashQuery.get('barangay') || '';
  let sortMode = 'rating';
  let currentPage = 1;

  renderPublicShell(
    root,
    '#/restaurants',
    `
    <div class="page-header">
      <div>
        <nav aria-label="Breadcrumb" class="mb-2">
          <ol class="breadcrumbs">
            <li><a href="#/">Home</a></li>
            <li aria-current="page">Restaurants</li>
          </ol>
        </nav>
        <h1 class="editorial-heading page-title">Discover Dapitan Restaurants</h1>
        <p class="page-lead">Search verified participating restaurants across Dapitan City, compare ratings, check operating hours, and reserve or order online.</p>
      </div>
    </div>

    <section class="card mb-6" aria-label="Filter restaurants">
      <div class="card-body" style="padding:1rem 1.25rem;">
        <search>
          <form id="discover-search-form" class="flex items-end gap-3 flex-wrap">
            <div class="form-group flex-1" style="min-width:210px;">
              <label class="form-label" for="discover-q">Restaurant or Keyword</label>
              <div class="input-group has-prefix">
                <span class="input-prefix-icon">${icons.search}</span>
                <input id="discover-q" type="search" class="input" placeholder="Search by name or description…" value="${escapeHtml(searchQuery)}" />
              </div>
            </div>
            <div class="form-group" style="min-width:180px;flex:0.7;">
              <label class="form-label" for="discover-barangay">Barangay</label>
              <div class="input-group has-prefix">
                <span class="input-prefix-icon">${icons.pin}</span>
                <input id="discover-barangay" type="text" class="input" placeholder="e.g. Dawo, Talisay" value="${escapeHtml(barangayFilter)}" />
              </div>
            </div>
            <div class="form-group" style="min-width:170px;">
              <label class="form-label" for="discover-sort">Sort Results</label>
              <select id="discover-sort" class="select">
                <option value="rating">Highest Rated</option>
                <option value="reviews">Most Reviewed</option>
                <option value="name">Name (A–Z)</option>
              </select>
            </div>
            <div class="flex gap-2">
              <button type="submit" class="btn btn-primary">Search</button>
              <button type="button" class="btn btn-ghost" id="discover-clear" ${!searchQuery && !barangayFilter ? 'hidden' : ''}>Reset</button>
            </div>
          </form>
        </search>
      </div>
    </section>

    <div class="flex justify-between items-center flex-wrap gap-2 mb-4">
      <p class="text-sm text-secondary font-medium" id="discover-count">Loading approved restaurants…</p>
    </div>

    <div id="discover-stage">${skeletonGrid(6)}</div>
    <div id="discover-pagination"></div>
    `,
    (el) => {
      const stage = el.querySelector('#discover-stage');
      const countEl = el.querySelector('#discover-count');
      const pagEl = el.querySelector('#discover-pagination');
      const clearBtn = el.querySelector('#discover-clear');

      async function loadRestaurants() {
        stage.innerHTML = skeletonGrid(6);
        clearBtn.hidden = !searchQuery && !barangayFilter;
        try {
          const data = await restaurantService.listPublic({
            q: searchQuery || undefined,
            barangay: barangayFilter || undefined,
            page: currentPage,
            limit: 12,
          });
          const list = [...(data.restaurants || [])];

          if (sortMode === 'reviews') {
            list.sort((a, b) => Number(b.review_count || 0) - Number(a.review_count || 0));
          } else if (sortMode === 'name') {
            list.sort((a, b) => a.restaurant_name.localeCompare(b.restaurant_name));
          } else {
            list.sort((a, b) => Number(b.average_rating || 0) - Number(a.average_rating || 0));
          }

          const total = data.pagination?.total ?? list.length;
          countEl.textContent = `${total} approved restaurant${total === 1 ? '' : 's'} found`;

          if (list.length === 0) {
            stage.innerHTML = emptyState(
              'No restaurants match your filters',
              'Try adjusting your search keywords or clearing the barangay filter to view all approved restaurants in Dapitan City.',
              `<button type="button" class="btn btn-secondary btn-sm" id="empty-reset-btn">Clear Filters</button>`,
              icons.store
            );
            stage.querySelector('#empty-reset-btn')?.addEventListener('click', () => {
              searchQuery = '';
              barangayFilter = '';
              el.querySelector('#discover-q').value = '';
              el.querySelector('#discover-barangay').value = '';
              currentPage = 1;
              loadRestaurants();
            });
            pagEl.innerHTML = '';
            return;
          }

          stage.innerHTML = `<div class="entity-grid">${list.map(restaurantCardHtml).join('')}</div>`;
          hydrateSecureImages(stage);

          stage.querySelectorAll('[data-preview-rest]').forEach((btn) => {
            btn.addEventListener('click', () => openRestaurantPreviewModal(btn.dataset.previewRest));
          });

          const totalPages = Math.max(1, Math.ceil(total / (data.pagination?.limit || 12)));
          pagEl.innerHTML = paginationBar({
            page: currentPage,
            totalPages,
            total,
            itemLabel: 'restaurants',
            idPrefix: 'disc-pg',
          });
          pagEl.querySelector('#disc-pg-prev')?.addEventListener('click', () => {
            currentPage -= 1;
            loadRestaurants();
          });
          pagEl.querySelector('#disc-pg-next')?.addEventListener('click', () => {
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

      clearBtn?.addEventListener('click', () => {
        searchQuery = '';
        barangayFilter = '';
        el.querySelector('#discover-q').value = '';
        el.querySelector('#discover-barangay').value = '';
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

// ------------------------------------------------------------------
// Quick Restaurant Preview Modal
// ------------------------------------------------------------------
async function openRestaurantPreviewModal(restaurantId) {
  const dialog = openModal({
    title: 'Restaurant Information',
    size: 'lg',
    bodyHtml: loadingState('Loading restaurant details, hours, and recent reviews…'),
  });

  try {
    const [detail, revData] = await Promise.all([
      restaurantService.getDetail(restaurantId),
      reviewService.listRestaurantReviews(restaurantId, { page: 1, limit: 4 }),
    ]);
    const r = detail.restaurant;
    const cover = (detail.images || []).find((i) => i.image_type === 'COVER') || detail.images?.[0];
    const hours = detail.operating_hours || [];
    const todayHours = getTodayOperatingSummary(hours, detail.upcoming_closures || []);
    const reviews = revData.reviews || [];

    const titleEl = dialog.querySelector('.modal-title');
    if (titleEl) titleEl.textContent = r.restaurant_name;

    dialog.querySelector('.modal-body').innerHTML = `
      <div class="flex-col gap-4">
        <div class="card-media" style="border-radius:12px;aspect-ratio:21/9;">
          ${
            cover?.url
              ? secureImageTag(cover.url, r.restaurant_name)
              : `<div class="card-media-placeholder">${icons.store}<span>${escapeHtml(r.restaurant_name)}</span></div>`
          }
        </div>

        <div class="flex justify-between items-start flex-wrap gap-3">
          <div>
            <h2 class="editorial-heading" style="font-size:1.45rem;">${escapeHtml(r.restaurant_name)}</h2>
            <p class="text-sm text-secondary mt-1 flex items-center gap-1">
              ${icons.pin}
              <span>${escapeHtml([r.address_line, r.barangay, r.city, r.province].filter(Boolean).join(', '))}</span>
            </p>
            ${
              todayHours
                ? `<div class="mt-2"><span class="badge ${todayHours.isClosed ? 'badge-danger' : 'badge-success'}">${escapeHtml(todayHours.label)}</span></div>`
                : ''
            }
          </div>
          ${ratingBadge(r.average_rating, r.review_count)}
        </div>

        <p class="text-sm text-secondary">${escapeHtml(r.description || 'No description provided.')}</p>

        <div class="form-grid">
          <div class="card card-muted">
            <div class="card-body" style="padding:1rem;">
              <h3 class="text-sm font-bold mb-2">Contact Information</h3>
              <div class="text-sm text-secondary flex items-center gap-2">${icons.phone}<span>${escapeHtml(r.contact_number || 'Not provided')}</span></div>
              <div class="text-sm text-secondary flex items-center gap-2 mt-1">${icons.mail}<span>${escapeHtml(r.email || 'Not provided')}</span></div>
            </div>
          </div>

          <div class="card card-muted">
            <div class="card-body" style="padding:1rem;">
              <h3 class="text-sm font-bold mb-2">Weekly Operating Hours</h3>
              ${
                hours.length === 0
                  ? `<p class="text-xs text-muted">Operating hours not posted yet.</p>`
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
          <h3 class="card-title mb-2">Verified Diner Reviews (${Number(r.review_count || 0)})</h3>
          ${
            reviews.length === 0
              ? `<p class="text-sm text-muted">No verified customer reviews yet.</p>`
              : `<div class="flex-col gap-2">
                  ${reviews
                    .map(
                      (rv) => `
                    <div class="card card-muted">
                      <div class="card-body" style="padding:0.85rem;">
                        <div class="flex justify-between items-center gap-2">
                          <strong class="text-sm">${escapeHtml(rv.customer_name)}</strong>
                          <span class="rating-pill"><span class="star-gold">${icons.star}</span> ${rv.rating}/5</span>
                        </div>
                        <p class="text-sm text-secondary mt-1">${escapeHtml(rv.review_text || 'Rated without written comment.')}</p>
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
      <a href="#/restaurants/${escapeHtml(r.restaurant_id)}" class="btn btn-primary" data-go-restaurant>View Full Menu &amp; Reserve</a>
    `;

    hydrateSecureImages(dialog);
    footer.querySelector('[data-modal-close]')?.addEventListener('click', closeModal);
    footer.querySelector('[data-go-restaurant]')?.addEventListener('click', closeModal);
  } catch (err) {
    dialog.querySelector('.modal-body').innerHTML = errorState(err.message);
  }
}

// ------------------------------------------------------------------
// 3. Customer Dashboard (#/customer/dashboard)
// ------------------------------------------------------------------
export function renderCustomerDashboard(root) {
  const { user, latestVerification } = store.state;
  renderPublicShell(
    root,
    '#/customer/dashboard',
    `
    <div class="page-header">
      <div>
        <nav aria-label="Breadcrumb" class="mb-2">
          <ol class="breadcrumbs">
            <li><a href="#/">Home</a></li>
            <li aria-current="page">Customer Dashboard</li>
          </ol>
        </nav>
        <h1 class="editorial-heading page-title">Welcome back, ${escapeHtml(user?.first_name || '')}</h1>
        <p class="page-lead">Overview of your table reservations, active food orders, verification status, and notifications.</p>
      </div>
      <div class="flex gap-2 flex-wrap">
        <a href="#/restaurants" class="btn btn-primary">${icons.store}<span>Explore Restaurants</span></a>
        <a href="#/customer/reservations" class="btn btn-secondary">${icons.calendar}<span>My Reservations</span></a>
        <a href="#/customer/orders" class="btn btn-secondary">${icons.bag}<span>My Orders</span></a>
      </div>
    </div>

    <div id="cust-dash-stage">${loadingState('Loading your dining activity…')}</div>
    `,
    async (el) => {
      const stage = el.querySelector('#cust-dash-stage');
      try {
        const [resData, ordData, notifData] = await Promise.all([
          reservationService.listMine({ page: 1, limit: 25 }),
          orderService.listMine({ page: 1, limit: 25 }),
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
              <div class="stat-card-top">
                <span>Identity Verification</span>
                <span class="stat-card-icon ${latestVerification?.status === 'APPROVED' ? '' : 'is-warning'}">${icons.shield}</span>
              </div>
              <div class="mt-1">${statusBadge(latestVerification?.status || 'NOT_SUBMITTED')}</div>
              <div class="stat-card-sub"><a href="#/customer/verification">Manage verification →</a></div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top">
                <span>Pending Reservations</span>
                <span class="stat-card-icon is-warning">${icons.clock}</span>
              </div>
              <div class="stat-card-value">${pendingRes.length}</div>
              <div class="stat-card-sub">Awaiting restaurant confirmation</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top">
                <span>Confirmed Tables</span>
                <span class="stat-card-icon">${icons.calendar}</span>
              </div>
              <div class="stat-card-value">${confirmedRes.length}</div>
              <div class="stat-card-sub"><a href="#/customer/reservations">View schedule →</a></div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top">
                <span>Active Food Orders</span>
                <span class="stat-card-icon is-info">${icons.bag}</span>
              </div>
              <div class="stat-card-value">${activeOrders.length}</div>
              <div class="stat-card-sub"><a href="#/customer/orders">Track live status →</a></div>
            </div>
          </div>

          <div class="two-col-layout">
            <div class="flex-col gap-5">
              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Upcoming &amp; Pending Reservations</h2>
                    <p class="card-subtitle">Only PENDING bookings may be cancelled through your account.</p>
                  </div>
                  <a href="#/customer/reservations" class="btn btn-secondary btn-sm">Manage All</a>
                </div>
                <div class="card-body">
                  ${
                    pendingRes.length + confirmedRes.length === 0
                      ? emptyState(
                          'No active reservations',
                          'Explore approved Dapitan City restaurants to check live table availability.',
                          `<a href="#/restaurants" class="btn btn-primary btn-sm">Browse Restaurants</a>`,
                          icons.calendar
                        )
                      : `<div class="list-stack">
                          ${[...pendingRes, ...confirmedRes]
                            .slice(0, 5)
                            .map(
                              (r) => `
                            <div class="list-row">
                              <div>
                                <div class="font-semibold text-sm">${escapeHtml(r.restaurant_name)} · Table ${escapeHtml(r.table_code)}</div>
                                <div class="text-xs text-muted mt-1">${formatDateTime(r.starts_at)} · ${r.guest_count} guest${r.guest_count === 1 ? '' : 's'}</div>
                              </div>
                              ${statusBadge(r.status)}
                            </div>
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
                    <h2 class="card-title">Recent Food Orders</h2>
                    <p class="card-subtitle">Pickup, delivery, and dine-in pre-order status.</p>
                  </div>
                  <a href="#/customer/orders" class="btn btn-secondary btn-sm">View All Orders</a>
                </div>
                <div class="card-body">
                  ${
                    orders.length === 0
                      ? emptyState(
                          'No orders placed yet',
                          'Add menu items from an approved restaurant to place a pickup, delivery, or dine-in pre-order.',
                          '',
                          icons.bag
                        )
                      : `<div class="list-stack">
                          ${orders
                            .slice(0, 5)
                            .map(
                              (o) => `
                            <div class="list-row">
                              <div>
                                <div class="font-semibold text-sm"><span class="mono">#${escapeHtml(o.order_number)}</span> · ${escapeHtml(o.restaurant_name)}</div>
                                <div class="text-xs text-muted mt-1">${escapeHtml(o.order_type)} (${escapeHtml(o.fulfillment)}) · <strong class="tabular-nums">${formatCurrency(o.total_amount)}</strong></div>
                              </div>
                              ${statusBadge(o.status)}
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                  }
                </div>
              </section>
            </div>

            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Recent Notifications</h2>
                <span class="badge badge-primary">${notifData.unread_count || 0} unread</span>
              </div>
              <div class="card-body">
                ${
                  notifications.length === 0
                    ? emptyState('No notifications yet', 'Reservation approvals, order status changes, and payment updates appear here.', '', icons.bell)
                    : `<div class="list-stack">
                        ${notifications
                          .map(
                            (n) => `
                          <div class="list-row" style="align-items:flex-start;">
                            <div class="flex-1">
                              <div class="font-semibold text-sm">${escapeHtml(n.title)}</div>
                              <p class="text-xs text-secondary mt-1">${escapeHtml(n.message)}</p>
                              <span class="text-xs text-muted">${formatDateTime(n.created_at)}</span>
                            </div>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </section>
          </div>
        `;
      } catch (err) {
        stage.innerHTML = errorState(err.message);
      }
    }
  );
}
