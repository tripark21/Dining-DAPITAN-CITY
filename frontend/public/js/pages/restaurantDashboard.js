import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { authService } from '../services/authService.js';
import { menuService } from '../services/menuService.js';
import { orderService } from '../services/orderService.js';
import { paymentService } from '../services/paymentService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { emptyState, errorState, loadingState, statusBadge } from '../components/badges.js';
import { renderDashboardShell } from '../components/dashboardShell.js';
import { bindFilePreview } from '../components/secureMedia.js';
import { showToast } from '../components/toast.js';

export function getRolePrefix(role) {
  if (role === 'RESTAURANT_OWNER') return 'owner';
  if (role === 'RESTAURANT_MANAGER') return 'manager';
  return 'staff';
}

export function buildRestaurantNav(role) {
  const prefix = getRolePrefix(role);
  if (role === 'RESTAURANT_STAFF') {
    return [
      { href: `#/${prefix}/dashboard`, label: 'Shift Dashboard', icon: icons.home },
      { href: `#/${prefix}/reservations`, label: 'Reservations', icon: icons.calendar },
      { href: `#/${prefix}/orders`, label: 'Orders & Delivery', icon: icons.bag },
      { href: `#/${prefix}/payments`, label: 'Payment Verification', icon: icons.creditCard },
      { href: `#/${prefix}/menu`, label: 'Menu Availability', icon: icons.utensils },
    ];
  }

  const items = [
    { href: `#/${prefix}/dashboard`, label: 'Dashboard', icon: icons.home },
    { href: `#/${prefix}/reservations`, label: 'Reservations', icon: icons.calendar },
    { href: `#/${prefix}/orders`, label: 'Orders & Delivery', icon: icons.bag },
    { href: `#/${prefix}/payments`, label: 'Payments & Proofs', icon: icons.creditCard },
    { href: `#/${prefix}/menu`, label: 'Menu Management', icon: icons.utensils },
    { href: `#/${prefix}/tables`, label: 'Tables', icon: icons.table },
    { href: `#/${prefix}/hours`, label: 'Hours & Closures', icon: icons.clock },
    { href: `#/${prefix}/profile`, label: 'Profile & Permits', icon: icons.store },
    { href: `#/${prefix}/payment-methods`, label: 'Payment Accounts', icon: icons.file },
    { href: `#/${prefix}/staff`, label: 'Staff Members', icon: icons.users },
    { href: `#/${prefix}/reports`, label: 'Reports', icon: icons.chart },
  ];

  if (role === 'RESTAURANT_OWNER') {
    items.push({ href: '#/owner/new-restaurant', label: '+ Register Restaurant', icon: icons.store });
  }
  return items;
}

export async function mountRestaurantWorkspace(root, { sectionTitle, activeRoute, renderBody }) {
  const role = store.state.user?.role;
  const navItems = buildRestaurantNav(role);

  renderDashboardShell(root, {
    title: sectionTitle,
    activeRoute,
    navItems,
    contentHtml: loadingState('Loading restaurant workspace…'),
  });

  try {
    const mineData = await restaurantService.listMine();
    const myRestaurants = mineData.restaurants || [];

    if (myRestaurants.length === 0) {
      if (role === 'RESTAURANT_OWNER') {
        renderOwnerNewRestaurantPage(root, true);
        return;
      }
      renderDashboardShell(root, {
        title: sectionTitle,
        activeRoute,
        navItems,
        contentHtml: emptyState(
          'No Active Restaurant Assignment',
          'Your account is not currently assigned to an active restaurant. Please contact your restaurant owner or manager.'
        ),
      });
      return;
    }

    let activeRestaurant =
      myRestaurants.find((r) => r.restaurant_id === store.state.activeRestaurantId) ||
      myRestaurants[0];
    store.setActiveRestaurant(activeRestaurant.restaurant_id);

    renderDashboardShell(root, {
      title: `${sectionTitle} — ${activeRestaurant.restaurant_name}`,
      activeRoute,
      navItems,
      restaurantSwitcher: {
        options: myRestaurants,
        activeId: activeRestaurant.restaurant_id,
        onChange(newId) {
          store.setActiveRestaurant(newId);
          mountRestaurantWorkspace(root, { sectionTitle, activeRoute, renderBody });
        },
      },
      contentHtml: `<div id="rw-stage">${loadingState('Loading section data…')}</div>`,
      onMountContent(contentEl) {
        const stage = contentEl.querySelector('#rw-stage');
        renderBody(stage, activeRestaurant, role);
      },
    });
  } catch (err) {
    renderDashboardShell(root, {
      title: sectionTitle,
      activeRoute,
      navItems,
      contentHtml: errorState(err.message),
    });
  }
}

export function renderRestaurantDashboardPage(root) {
  const role = store.state.user?.role;
  const prefix = getRolePrefix(role);
  const isStaff = role === 'RESTAURANT_STAFF';

  mountRestaurantWorkspace(root, {
    sectionTitle: isStaff ? 'Staff Shift Dashboard' : 'Restaurant Dashboard',
    activeRoute: `#/${prefix}/dashboard`,
    async renderBody(stage, restaurant) {
      try {
        const [resData, ordData, payData, menuData] = await Promise.all([
          reservationService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
          orderService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
          paymentService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
          menuService.listItems(restaurant.restaurant_id, { include_inactive: 'false' }),
        ]);

        const reservations = resData.reservations || [];
        const orders = ordData.orders || [];
        const payments = payData.payments || [];
        const menuItems = menuData.items || [];

        const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
        const todayReservations = reservations.filter(
          (r) =>
            new Date(r.starts_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) ===
            todayStr
        );
        const pendingRes = reservations.filter((r) => r.status === 'PENDING');
        const pendingOrders = orders.filter((o) => o.status === 'PENDING');
        const preparingOrders = orders.filter((o) => o.status === 'PREPARING');
        const readyOrders = orders.filter((o) => o.status === 'READY');
        const awaitingPay = payments.filter((p) => p.status === 'AWAITING_VERIFICATION');
        const confirmedRevenue = payments
          .filter((p) => p.status === 'VERIFIED' || p.status === 'CASH_RECEIVED')
          .reduce((sum, p) => sum + Number(p.amount_confirmed || 0), 0);
        const availableMenuCount = menuItems.filter((m) => m.is_available).length;

        stage.innerHTML = `
          ${
            restaurant.status !== 'APPROVED'
              ? `<div class="alert alert-warning mb-5">
                  <div>
                    <strong>Restaurant Application Status: ${escapeHtml(restaurant.status)}</strong>
                    <p class="text-sm mt-1">
                      ${
                        restaurant.status === 'PENDING'
                          ? 'Your restaurant is awaiting System Administrator review. Upload your business permits in Profile & Permits if not yet submitted. Unapproved restaurants do not appear in public discovery.'
                          : restaurant.rejection_reason
                          ? `Remarks: ${escapeHtml(restaurant.rejection_reason)}`
                          : 'Your restaurant is not currently visible in public discovery.'
                      }
                    </p>
                  </div>
                </div>`
              : ''
          }

          <div class="stats-grid mb-6">
            <div class="stat-card">
              <div class="stat-card-top"><span>Approval Status</span>${icons.store}</div>
              <div class="mt-1">${statusBadge(restaurant.status)}</div>
              <div class="stat-card-sub">${escapeHtml(restaurant.barangay || restaurant.city)}</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Pending Reservations</span>${icons.calendar}</div>
              <div class="stat-card-value">${pendingRes.length}</div>
              <div class="stat-card-sub">${isStaff ? `${todayReservations.length} scheduled today` : `${reservations.length} total loaded`}</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Pending Orders</span>${icons.bag}</div>
              <div class="stat-card-value">${pendingOrders.length}</div>
              <div class="stat-card-sub">${preparingOrders.length} preparing · ${readyOrders.length} ready</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Proofs Awaiting Check</span>${icons.creditCard}</div>
              <div class="stat-card-value">${awaitingPay.length}</div>
              <div class="stat-card-sub"><a href="#/${prefix}/payments">Review payment queue →</a></div>
            </div>
            ${
              !isStaff
                ? `<div class="stat-card">
                    <div class="stat-card-top"><span>Verified / Cash Total</span>${icons.chart}</div>
                    <div class="stat-card-value" style="font-size:1.5rem;">${formatCurrency(confirmedRevenue)}</div>
                    <div class="stat-card-sub">${availableMenuCount}/${menuItems.length} menu items available</div>
                  </div>`
                : ''
            }
          </div>

          <div class="two-col-layout">
            <div class="card">
              <div class="card-header">
                <h3 class="card-title">Action Needed: Pending Reservations</h3>
                <a href="#/${prefix}/reservations" class="btn btn-secondary btn-sm">Manage All</a>
              </div>
              <div class="card-body">
                ${
                  pendingRes.length === 0
                    ? emptyState('All caught up', 'No pending reservations awaiting confirmation.')
                    : `<div class="flex-col gap-3">
                        ${pendingRes
                          .slice(0, 6)
                          .map(
                            (r) => `
                          <div class="flex justify-between items-center flex-wrap gap-2" style="padding-bottom:0.75rem;border-bottom:1px solid var(--color-border);">
                            <div>
                              <div class="font-semibold">${escapeHtml(r.customer_name)} · Table ${escapeHtml(r.table_code)}</div>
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
                <h3 class="card-title">Incoming & Active Orders</h3>
                <a href="#/${prefix}/orders" class="btn btn-secondary btn-sm">Open Order Board</a>
              </div>
              <div class="card-body">
                ${
                  orders.length === 0
                    ? emptyState('No orders yet', 'Customer dine-in pre-orders and takeout orders will appear here.')
                    : `<div class="flex-col gap-3">
                        ${orders
                          .slice(0, 6)
                          .map(
                            (o) => `
                          <div class="flex justify-between items-center flex-wrap gap-2" style="padding-bottom:0.75rem;border-bottom:1px solid var(--color-border);">
                            <div>
                              <div class="font-semibold"><span class="mono">#${escapeHtml(o.order_number)}</span> · ${escapeHtml(o.customer_name)}</div>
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
        `;
      } catch (err) {
        stage.innerHTML = errorState(err.message);
      }
    },
  });
}

export function renderOwnerNewRestaurantPage(root, isFirstOnboarding = false) {
  const navItems = buildRestaurantNav('RESTAURANT_OWNER');
  renderDashboardShell(root, {
    title: isFirstOnboarding ? 'Register Your Restaurant' : 'Register Another Restaurant',
    activeRoute: '#/owner/new-restaurant',
    navItems,
    contentHtml: `
      <div class="card" style="max-width:760px;">
        <div class="card-header">
          <div>
            <h3 class="card-title">Restaurant Application & Business Permit</h3>
            <p class="text-xs text-muted mt-1">New restaurants start in PENDING status until reviewed and approved by a System Administrator.</p>
          </div>
        </div>
        <div class="card-body">
          <form id="new-rest-form" class="flex-col gap-4">
            <div class="form-group">
              <label class="form-label">Restaurant Name <span class="req">*</span></label>
              <input name="restaurant_name" class="input" required maxlength="180" placeholder="e.g. Sunset Bay Grill" />
            </div>
            <div class="form-group">
              <label class="form-label">Description</label>
              <textarea name="description" class="textarea" placeholder="Describe your cuisine, specialties, and atmosphere…"></textarea>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Contact Number</label>
                <input name="contact_number" class="input" placeholder="+63917..." />
              </div>
              <div class="form-group">
                <label class="form-label">Business Email</label>
                <input name="email" type="email" class="input" placeholder="contact@restaurant.ph" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Street / Address Line <span class="req">*</span></label>
              <input name="address_line" class="input" required placeholder="Sunset Boulevard" />
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Barangay</label>
                <input name="barangay" class="input" placeholder="e.g. Dawo" />
              </div>
              <div class="form-group">
                <label class="form-label">City <span class="req">*</span></label>
                <input name="city" class="input" required value="Dapitan City" />
              </div>
              <div class="form-group">
                <label class="form-label">Province <span class="req">*</span></label>
                <input name="province" class="input" required value="Zamboanga del Norte" />
              </div>
            </div>

            <div class="card" style="background:var(--color-surface-muted);">
              <div class="card-body flex-col gap-3">
                <h4 class="text-sm font-bold">Business Permit / Document Upload (Recommended)</h4>
                <div class="form-grid">
                  <div class="form-group">
                    <label class="form-label">Document Type</label>
                    <select name="document_type" class="select">
                      <option value="MAYORS_PERMIT">Mayor's / Business Permit</option>
                      <option value="DTI_REGISTRATION">DTI / SEC Registration</option>
                      <option value="SANITARY_PERMIT">Sanitary Permit</option>
                      <option value="BIR_COR">BIR Certificate of Registration</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Permit File (PNG, JPG, WEBP, PDF)</label>
                    <input id="new-rest-doc" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" class="input" />
                  </div>
                </div>
                <div id="new-rest-doc-preview"></div>
              </div>
            </div>

            <div id="new-rest-err"></div>
            <div class="flex justify-end gap-2">
              <button type="submit" class="btn btn-primary btn-lg" id="new-rest-submit">Submit Restaurant Application</button>
            </div>
          </form>
        </div>
      </div>
    `,
    onMountContent(el) {
      const fileInput = el.querySelector('#new-rest-doc');
      bindFilePreview(fileInput, el.querySelector('#new-rest-doc-preview'));

      el.querySelector('#new-rest-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const errBox = el.querySelector('#new-rest-err');
        const btn = el.querySelector('#new-rest-submit');
        errBox.innerHTML = '';
        btn.disabled = true;
        btn.textContent = 'Submitting Application…';

        try {
          const created = await restaurantService.create({
            restaurant_name: fd.get('restaurant_name').trim(),
            description: fd.get('description').trim() || null,
            contact_number: fd.get('contact_number').trim() || null,
            email: fd.get('email').trim() || null,
            address_line: fd.get('address_line').trim(),
            barangay: fd.get('barangay').trim() || null,
            city: fd.get('city').trim() || 'Dapitan City',
            province: fd.get('province').trim() || 'Zamboanga del Norte',
          });

          const restId = created.restaurant.restaurant_id;
          const file = fileInput.files?.[0];
          if (file) {
            await restaurantService.uploadBusinessDocument(restId, {
              document_type: fd.get('document_type'),
              file,
            });
          }

          store.setActiveRestaurant(restId);
          await authService.hydrateMe();
          showToast('Restaurant application submitted! Status: PENDING approval.', 'success');
          window.location.hash = '#/owner/dashboard';
        } catch (err) {
          errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
          btn.disabled = false;
          btn.textContent = 'Submit Restaurant Application';
        }
      });
    },
  });
}
