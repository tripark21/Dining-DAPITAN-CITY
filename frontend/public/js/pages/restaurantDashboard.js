import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime, ROLE_LABELS } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { authService } from '../services/authService.js';
import { menuService } from '../services/menuService.js';
import { orderService } from '../services/orderService.js';
import { paymentService } from '../services/paymentService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import {
  emptyState,
  errorState,
  horizontalBarChart,
  loadingState,
  statusBadge,
} from '../components/badges.js';
import { renderDashboardShell } from '../components/dashboardShell.js';
import { bindFilePreview } from '../components/secureMedia.js';
import { showToast } from '../components/toast.js';

export function getRolePrefix(role) {
  if (role === 'RESTAURANT_OWNER') return 'owner';
  if (role === 'RESTAURANT_MANAGER') return 'manager';
  return 'staff';
}

export function buildRestaurantNavGroups(role) {
  const prefix = getRolePrefix(role);

  if (role === 'RESTAURANT_STAFF') {
    return [
      {
        title: 'Shift Operations',
        items: [
          { href: `#/${prefix}/dashboard`, label: 'Shift Desk', icon: icons.home },
          { href: `#/${prefix}/reservations`, label: 'Reservations', icon: icons.calendar },
          { href: `#/${prefix}/orders`, label: 'Order Queue', icon: icons.bag },
          { href: `#/${prefix}/payments`, label: 'Payments & Cash', icon: icons.creditCard },
          { href: `#/${prefix}/menu`, label: 'Menu Availability', icon: icons.utensils },
        ],
      },
    ];
  }

  const groups = [
    {
      title: 'Daily Operations',
      items: [
        { href: `#/${prefix}/dashboard`, label: role === 'RESTAURANT_MANAGER' ? 'Operations Hub' : 'Owner Dashboard', icon: icons.home },
        { href: `#/${prefix}/reservations`, label: 'Reservations', icon: icons.calendar },
        { href: `#/${prefix}/orders`, label: 'Orders & Delivery', icon: icons.bag },
        { href: `#/${prefix}/payments`, label: 'Payments & Proofs', icon: icons.creditCard },
      ],
    },
    {
      title: 'Venue & Catalog',
      items: [
        { href: `#/${prefix}/tables`, label: 'Tables', icon: icons.table },
        { href: `#/${prefix}/menu`, label: 'Menu Management', icon: icons.utensils },
        { href: `#/${prefix}/hours`, label: 'Hours & Closures', icon: icons.clock },
        { href: `#/${prefix}/delivery`, label: 'Delivery Settings', icon: icons.truck },
      ],
    },
    {
      title: 'Business & Team',
      items: [
        {
          href: `#/${prefix}/profile`,
          label: role === 'RESTAURANT_OWNER' ? 'Profile & Permits' : 'Profile & Photos',
          icon: icons.store,
        },
        ...(role === 'RESTAURANT_OWNER'
          ? [{ href: `#/${prefix}/payment-methods`, label: 'Payment Accounts', icon: icons.file }]
          : []),
        { href: `#/${prefix}/staff`, label: 'Staff Members', icon: icons.users },
        { href: `#/${prefix}/reports`, label: 'Reports', icon: icons.chart },
      ],
    },
  ];

  if (role === 'RESTAURANT_OWNER') {
    groups[2].items.push({
      href: '#/owner/new-restaurant',
      label: 'Add Restaurant',
      icon: icons.plus,
    });
  }

  return groups;
}

export function buildRestaurantNav(role) {
  return buildRestaurantNavGroups(role).flatMap((g) => g.items);
}

export async function mountRestaurantWorkspace(root, { sectionTitle, activeRoute, renderBody }) {
  const role = store.state.user?.role;
  const prefix = getRolePrefix(role);
  const navGroups = buildRestaurantNavGroups(role);
  const isStaff = role === 'RESTAURANT_STAFF';

  renderDashboardShell(root, {
    title: sectionTitle,
    activeRoute,
    navGroups,
    isStaff,
    breadcrumbs: [
      { label: ROLE_LABELS[role] || 'Restaurant', href: `#/${prefix}/dashboard` },
      { label: sectionTitle },
    ],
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
        navGroups,
        isStaff,
        contentHtml: `<div class="card">${emptyState(
          'No Active Restaurant Assignment',
          'Your account is not currently assigned to an active restaurant. Please contact your restaurant owner or manager.',
          '',
          icons.store
        )}</div>`,
      });
      return;
    }

    const activeRestaurant =
      myRestaurants.find((r) => r.restaurant_id === store.state.activeRestaurantId) ||
      myRestaurants[0];
    store.setActiveRestaurant(activeRestaurant.restaurant_id);

    renderDashboardShell(root, {
      title: sectionTitle,
      subtitle: `${activeRestaurant.restaurant_name} · ${activeRestaurant.status}`,
      activeRoute,
      navGroups,
      isStaff,
      breadcrumbs: [
        { label: activeRestaurant.restaurant_name, href: `#/${prefix}/dashboard` },
        { label: sectionTitle },
      ],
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
      navGroups,
      isStaff,
      contentHtml: errorState(err.message),
    });
  }
}

export function renderRestaurantDashboardPage(root) {
  const role = store.state.user?.role;
  const prefix = getRolePrefix(role);
  const isOwner = role === 'RESTAURANT_OWNER';
  const isManager = role === 'RESTAURANT_MANAGER';
  const isStaff = role === 'RESTAURANT_STAFF';

  const sectionTitle = isStaff
    ? 'Staff Shift Desk'
    : isManager
    ? 'Manager Operations Hub'
    : 'Owner Dashboard';

  mountRestaurantWorkspace(root, {
    sectionTitle,
    activeRoute: `#/${prefix}/dashboard`,
    async renderBody(stage, restaurant) {
      try {
        const [resData, ordData, payData, menuData, hoursData] = await Promise.all([
          reservationService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
          orderService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
          paymentService.listForRestaurant(restaurant.restaurant_id, { page: 1, limit: 100 }),
          menuService.listItems(restaurant.restaurant_id, { include_inactive: 'false' }),
          restaurantService.getOperatingHours(restaurant.restaurant_id).catch(() => ({ operating_hours: [] })),
        ]);

        const reservations = resData.reservations || [];
        const orders = ordData.orders || [];
        const payments = payData.payments || [];
        const menuItems = menuData.items || [];
        const operatingHours = hoursData?.operating_hours || [];

        const nowMs = Date.now();
        const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
        const todayReservations = reservations.filter(
          (r) =>
            new Date(r.starts_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) ===
            todayStr
        );
        const upcomingConfirmed = reservations.filter(
          (r) => r.status === 'CONFIRMED' && new Date(r.starts_at).getTime() >= nowMs
        );
        const pendingRes = reservations.filter((r) => r.status === 'PENDING');
        const pendingOrders = orders.filter((o) => o.status === 'PENDING');
        const activeOrders = orders.filter((o) =>
          ['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'].includes(o.status)
        );
        const awaitingPay = payments.filter((p) => p.status === 'AWAITING_VERIFICATION');
        const unpaidCash = payments.filter((p) => p.method_type === 'CASH' && p.status === 'UNPAID');
        const confirmedRevenue = payments
          .filter((p) => p.status === 'VERIFIED' || p.status === 'CASH_RECEIVED')
          .reduce((sum, p) => sum + Number(p.amount_confirmed || 0), 0);
        const availableMenuCount = menuItems.filter((m) => m.is_available).length;

        const hoursSetupAlert =
          restaurant.status === 'APPROVED' && operatingHours.length === 0 && !isStaff
            ? `<div class="alert alert-warning mb-5">
                <span class="alert-icon">${icons.clock}</span>
                <div>
                  <strong>Action Required: Set Your Weekly Operating Hours</strong>
                  <p class="text-sm mt-1">Customers cannot place orders or table reservations until your operating schedule is configured. <a href="#/${prefix}/hours" class="font-semibold">Configure Hours &amp; Closures →</a></p>
                </div>
              </div>`
            : '';

        const approvalAlert =
          restaurant.status !== 'APPROVED'
            ? `<div class="alert ${restaurant.status === 'SUSPENDED' || restaurant.status === 'REJECTED' ? 'alert-danger' : 'alert-warning'} mb-5">
                <span class="alert-icon">${icons.alert}</span>
                <div class="flex-1">
                  <strong>Restaurant Status: ${escapeHtml(restaurant.status)}</strong>
                  <p class="text-sm mt-1">
                    ${
                      restaurant.status === 'PENDING'
                        ? 'Your restaurant is awaiting System Administrator approval. Upload your business permits under Profile & Permits if not yet submitted. Unapproved venues are hidden from public discovery.'
                        : restaurant.status === 'SUSPENDED'
                        ? `Operations are paused while suspended${restaurant.rejection_reason ? ` (${escapeHtml(restaurant.rejection_reason)})` : ''}. Contact System Administration for reactivation.`
                        : restaurant.rejection_reason
                        ? `Admin Remarks: ${escapeHtml(restaurant.rejection_reason)}`
                        : 'This restaurant is currently not visible in public discovery.'
                    }
                  </p>
                  ${
                    restaurant.status === 'REJECTED' && isOwner
                      ? `<div class="mt-3"><button type="button" class="btn btn-primary btn-sm" id="btn-resubmit-rest">Resubmit Application for Review</button></div>`
                      : ''
                  }
                </div>
              </div>`
            : hoursSetupAlert;

        // ---- ROLE 1: STAFF STREAMLINED SHIFT INTERFACE ----
        if (isStaff) {
          stage.innerHTML = `
            ${approvalAlert}
            <div class="alert alert-info mb-5 text-sm">
              <span class="alert-icon">${icons.info}</span>
              <div><strong>Shift Focus:</strong> Confirm or check in table reservations, move active orders through kitchen &amp; fulfillment, verify payment proofs, record cash received, and update dish availability.</div>
            </div>

            <div class="stats-grid mb-6">
              <div class="stat-card">
                <div class="stat-card-top"><span>Today's Reservations</span><span class="stat-card-icon">${icons.calendar}</span></div>
                <div class="stat-card-value">${todayReservations.length}</div>
                <div class="stat-card-sub">${pendingRes.length} pending confirmation</div>
              </div>
              <div class="stat-card">
                <div class="stat-card-top"><span>Active Order Queue</span><span class="stat-card-icon is-info">${icons.bag}</span></div>
                <div class="stat-card-value">${pendingOrders.length + activeOrders.length}</div>
                <div class="stat-card-sub">${pendingOrders.length} new · ${activeOrders.length} in kitchen/dispatch</div>
              </div>
              <div class="stat-card">
                <div class="stat-card-top"><span>Proofs to Verify</span><span class="stat-card-icon is-warning">${icons.creditCard}</span></div>
                <div class="stat-card-value">${awaitingPay.length}</div>
                <div class="stat-card-sub">${unpaidCash.length} cash order${unpaidCash.length === 1 ? '' : 's'} unpaid</div>
              </div>
              <div class="stat-card">
                <div class="stat-card-top"><span>Available Dishes</span><span class="stat-card-icon">${icons.utensils}</span></div>
                <div class="stat-card-value">${availableMenuCount}/${menuItems.length}</div>
                <div class="stat-card-sub"><a href="#/staff/menu">Toggle availability →</a></div>
              </div>
            </div>

            <div class="two-col-equal">
              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Today's &amp; Pending Check-Ins</h2>
                    <p class="card-subtitle">Confirm pending bookings or mark seated guests complete.</p>
                  </div>
                  <a href="#/staff/reservations" class="btn btn-primary btn-sm">Open Queue</a>
                </div>
                <div class="card-body">
                  ${
                    todayReservations.length + pendingRes.length === 0
                      ? emptyState('No reservations waiting', 'Today’s check-ins and pending table bookings will appear here.', '', icons.calendar)
                      : `<div class="list-stack">
                          ${[...pendingRes, ...todayReservations.filter((r) => r.status !== 'PENDING')]
                            .slice(0, 6)
                            .map(
                              (r) => `
                            <div class="list-row">
                              <div>
                                <div class="font-semibold text-sm">${escapeHtml(r.customer_name)} · Table ${escapeHtml(r.table_code)}</div>
                                <div class="text-xs text-muted">${formatDateTime(r.starts_at)} · ${r.guest_count} guest${r.guest_count === 1 ? '' : 's'}</div>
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
                    <h2 class="card-title">Active Order Queue</h2>
                    <p class="card-subtitle">Pending, preparing, ready, and out-for-delivery orders.</p>
                  </div>
                  <a href="#/staff/orders" class="btn btn-primary btn-sm">Order Board</a>
                </div>
                <div class="card-body">
                  ${
                    pendingOrders.length + activeOrders.length === 0
                      ? emptyState('No active orders', 'Incoming orders for your shift will show up here.', '', icons.bag)
                      : `<div class="list-stack">
                          ${[...pendingOrders, ...activeOrders]
                            .slice(0, 6)
                            .map(
                              (o) => `
                            <div class="list-row">
                              <div>
                                <div class="font-semibold text-sm"><span class="mono">#${escapeHtml(o.order_number)}</span> · ${escapeHtml(o.customer_name)}</div>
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
              </section>
            </div>
          `;
          return;
        }

        // ---- ROLE 2: MANAGER OPERATIONS COMMAND CENTER ----
        if (isManager) {
          stage.innerHTML = `
            ${approvalAlert}
            <div class="stats-grid mb-6">
              <div class="stat-card">
                <div class="stat-card-top"><span>Pending Reservations</span><span class="stat-card-icon is-warning">${icons.clock}</span></div>
                <div class="stat-card-value">${pendingRes.length}</div>
                <div class="stat-card-sub"><a href="#/manager/reservations">Review queue →</a></div>
              </div>
              <div class="stat-card">
                <div class="stat-card-top"><span>Today's &amp; Upcoming</span><span class="stat-card-icon">${icons.calendar}</span></div>
                <div class="stat-card-value">${todayReservations.length}</div>
                <div class="stat-card-sub">${upcomingConfirmed.length} upcoming confirmed</div>
              </div>
              <div class="stat-card">
                <div class="stat-card-top"><span>Pending / Active Orders</span><span class="stat-card-icon is-info">${icons.bag}</span></div>
                <div class="stat-card-value">${pendingOrders.length + activeOrders.length}</div>
                <div class="stat-card-sub">${pendingOrders.length} pending · ${activeOrders.length} active</div>
              </div>
              <div class="stat-card">
                <div class="stat-card-top"><span>Proofs Awaiting Check</span><span class="stat-card-icon is-warning">${icons.creditCard}</span></div>
                <div class="stat-card-value">${awaitingPay.length}</div>
                <div class="stat-card-sub"><a href="#/manager/payments">Verify receipts →</a></div>
              </div>
            </div>

            <div class="two-col-equal mb-6">
              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Needs Action: Pending Reservations</h2>
                    <p class="card-subtitle">Confirm or reject incoming table requests promptly.</p>
                  </div>
                  <a href="#/manager/reservations" class="btn btn-secondary btn-sm">Manage All</a>
                </div>
                <div class="card-body">
                  ${
                    pendingRes.length === 0
                      ? emptyState('All reservations handled', 'No pending bookings awaiting manager confirmation.', '', icons.checkCircle)
                      : `<div class="list-stack">
                          ${pendingRes
                            .slice(0, 6)
                            .map(
                              (r) => `
                            <div class="list-row">
                              <div>
                                <div class="font-semibold text-sm">${escapeHtml(r.customer_name)} · Table ${escapeHtml(r.table_code)}</div>
                                <div class="text-xs text-muted">${formatDateTime(r.starts_at)} · ${r.guest_count} guests</div>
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
                    <h2 class="card-title">Live Order Operations</h2>
                    <p class="card-subtitle">Monitor kitchen preparation and restaurant-managed deliveries.</p>
                  </div>
                  <a href="#/manager/orders" class="btn btn-secondary btn-sm">Open Board</a>
                </div>
                <div class="card-body">
                  ${
                    orders.length === 0
                      ? emptyState('No orders yet', 'Incoming food orders will appear here in real time.', '', icons.bag)
                      : `<div class="list-stack">
                          ${orders
                            .slice(0, 6)
                            .map(
                              (o) => `
                            <div class="list-row">
                              <div>
                                <div class="font-semibold text-sm"><span class="mono">#${escapeHtml(o.order_number)}</span> · ${escapeHtml(o.customer_name)}</div>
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
              </section>
            </div>

            <section class="card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">Payment Proofs Awaiting Verification (${awaitingPay.length})</h2>
                  <p class="card-subtitle">Direct customer transfers requiring exact full-amount check.</p>
                </div>
                <a href="#/manager/payments" class="btn btn-primary btn-sm">Open Payment Queue</a>
              </div>
              <div class="card-body">
                ${
                  awaitingPay.length === 0
                    ? `<p class="text-sm text-muted">No online payment proofs currently waiting for verification.</p>`
                    : `<div class="list-stack">
                        ${awaitingPay
                          .slice(0, 5)
                          .map(
                            (p) => `
                          <div class="list-row">
                            <div>
                              <strong class="mono text-sm">Order #${escapeHtml(p.order_number)}</strong>
                              <span class="text-xs text-muted" style="margin-left:0.5rem;">Ref: ${escapeHtml(p.reference_number || 'Pending')}</span>
                            </div>
                            <div class="flex items-center gap-3">
                              <strong class="tabular-nums text-primary">${formatCurrency(p.amount_expected)}</strong>
                              ${statusBadge(p.status)}
                            </div>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </section>
          `;
          return;
        }

        // ---- ROLE 3: OWNER EXECUTIVE RESTAURANT DASHBOARD ----
        const resByStatus = reservations.reduce((acc, r) => {
          acc[r.status] = (acc[r.status] || 0) + 1;
          return acc;
        }, {});
        const ordByStatus = orders.reduce((acc, o) => {
          acc[o.status] = (acc[o.status] || 0) + 1;
          return acc;
        }, {});

        stage.innerHTML = `
          ${approvalAlert}

          <div class="stats-grid mb-6">
            <div class="stat-card">
              <div class="stat-card-top"><span>Approval Status</span><span class="stat-card-icon">${icons.store}</span></div>
              <div class="mt-1">${statusBadge(restaurant.status)}</div>
              <div class="stat-card-sub"><a href="#/owner/profile">Profile &amp; permits →</a></div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Reservations</span><span class="stat-card-icon">${icons.calendar}</span></div>
              <div class="stat-card-value">${resData.pagination?.total ?? reservations.length}</div>
              <div class="stat-card-sub">${pendingRes.length} pending · <a href="#/owner/reservations">Review queue →</a></div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Food Orders</span><span class="stat-card-icon is-info">${icons.bag}</span></div>
              <div class="stat-card-value">${ordData.pagination?.total ?? orders.length}</div>
              <div class="stat-card-sub">${pendingOrders.length} pending · <a href="#/owner/orders">Manage orders →</a></div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Verified &amp; Cash Total</span><span class="stat-card-icon">${icons.chart}</span></div>
              <div class="stat-card-value is-currency">${formatCurrency(confirmedRevenue)}</div>
              <div class="stat-card-sub">${awaitingPay.length} awaiting · <a href="#/owner/payments">Review proofs →</a></div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Active Menu Items</span><span class="stat-card-icon">${icons.utensils}</span></div>
              <div class="stat-card-value">${availableMenuCount}/${menuItems.length}</div>
              <div class="stat-card-sub"><a href="#/owner/menu">Manage menu →</a></div>
            </div>
          </div>

          <div class="two-col-equal mb-6">
            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Reservation Breakdown</h2>
                <a href="#/owner/reservations" class="btn btn-ghost btn-sm">View All</a>
              </div>
              <div class="card-body">
                ${horizontalBarChart({
                  caption: 'Live count of reservations by current status (up to 100 latest records).',
                  rows: Object.entries(resByStatus).map(([k, v]) => ({
                    label: k.replace(/_/g, ' '),
                    value: v,
                    tone: k === 'CONFIRMED' || k === 'COMPLETED' ? 'success' : k === 'PENDING' ? 'warning' : 'danger',
                  })),
                })}
              </div>
            </section>

            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Order Pipeline Breakdown</h2>
                <a href="#/owner/reports" class="btn btn-ghost btn-sm">Full Reports</a>
              </div>
              <div class="card-body">
                ${horizontalBarChart({
                  caption: 'Live count of food orders by current status (up to 100 latest records).',
                  rows: Object.entries(ordByStatus).map(([k, v]) => ({
                    label: k.replace(/_/g, ' '),
                    value: v,
                    tone:
                      k === 'COMPLETED' || k === 'CONFIRMED'
                        ? 'success'
                        : k === 'READY' || k === 'OUT_FOR_DELIVERY'
                        ? 'info'
                        : k === 'PENDING' || k === 'PREPARING'
                        ? 'warning'
                        : 'danger',
                  })),
                })}
              </div>
            </section>
          </div>

          <div class="two-col-equal">
            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Pending Reservations</h2>
                <a href="#/owner/reservations" class="btn btn-secondary btn-sm">Manage Queue</a>
              </div>
              <div class="card-body">
                ${
                  pendingRes.length === 0
                    ? emptyState('Queue clear', 'No pending reservations awaiting confirmation.', '', icons.calendar)
                    : `<div class="list-stack">
                        ${pendingRes
                          .slice(0, 6)
                          .map(
                            (r) => `
                          <div class="list-row">
                            <div>
                              <div class="font-semibold text-sm">${escapeHtml(r.customer_name)} · Table ${escapeHtml(r.table_code)}</div>
                              <div class="text-xs text-muted">${formatDateTime(r.starts_at)} · ${r.guest_count} guests</div>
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
                <h2 class="card-title">Recent Orders</h2>
                <a href="#/owner/orders" class="btn btn-secondary btn-sm">Order Board</a>
              </div>
              <div class="card-body">
                ${
                  orders.length === 0
                    ? emptyState('No orders yet', 'Customer dine-in pre-orders and takeout orders will appear here.', '', icons.bag)
                    : `<div class="list-stack">
                        ${orders
                          .slice(0, 6)
                          .map(
                            (o) => `
                          <div class="list-row">
                            <div>
                              <div class="font-semibold text-sm"><span class="mono">#${escapeHtml(o.order_number)}</span> · ${escapeHtml(o.customer_name)}</div>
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
            </section>
          </div>
        `;

        stage.querySelector('#btn-resubmit-rest')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Resubmitting…';
          try {
            await restaurantService.resubmit(restaurant.restaurant_id);
            showToast('Restaurant application resubmitted for administrator review!', 'success');
            renderRestaurantDashboardPage(root);
          } catch (err) {
            showToast(err.message, 'danger');
            btn.disabled = false;
            btn.textContent = 'Resubmit Application for Review';
          }
        });
      } catch (err) {
        stage.innerHTML = errorState(err.message);
      }
    },
  });
}

export function renderOwnerNewRestaurantPage(root, isFirstOnboarding = false) {
  const navGroups = buildRestaurantNavGroups('RESTAURANT_OWNER');
  renderDashboardShell(root, {
    title: isFirstOnboarding ? 'Register Your Restaurant' : 'Register Another Restaurant',
    activeRoute: '#/owner/new-restaurant',
    navGroups,
    breadcrumbs: [
      { label: 'Restaurant Owner', href: '#/owner/dashboard' },
      { label: 'Register Restaurant' },
    ],
    contentHtml: `
      <div class="card" style="max-width:780px;">
        <div class="card-header">
          <div>
            <h2 class="card-title">Restaurant Application &amp; Business Permit</h2>
            <p class="card-subtitle">Submitted applications start in PENDING status until reviewed and approved by a System Administrator.</p>
          </div>
        </div>
        <div class="card-body">
          <form id="new-rest-form" class="flex-col gap-5">
            <div class="form-section">
              <div class="form-section-title">1. Business Profile</div>
              <div class="form-group">
                <label class="form-label" for="nr-name">Restaurant Name <span class="req">*</span></label>
                <input id="nr-name" name="restaurant_name" class="input" required maxlength="180" placeholder="e.g. Sunset Bay Grill" />
              </div>
              <div class="form-group">
                <label class="form-label" for="nr-desc">Description</label>
                <textarea id="nr-desc" name="description" class="textarea" placeholder="Describe your cuisine, specialties, and dining ambiance…"></textarea>
              </div>
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label" for="nr-contact">Contact Number</label>
                  <input id="nr-contact" name="contact_number" type="tel" class="input" placeholder="+63917..." />
                </div>
                <div class="form-group">
                  <label class="form-label" for="nr-email">Business Email</label>
                  <input id="nr-email" name="email" type="email" class="input" placeholder="contact@restaurant.ph" />
                </div>
              </div>
            </div>

            <div class="form-section">
              <div class="form-section-title">2. Location in Dapitan City</div>
              <div class="form-group">
                <label class="form-label" for="nr-addr">Street / Address Line <span class="req">*</span></label>
                <input id="nr-addr" name="address_line" class="input" required placeholder="Sunset Boulevard" />
              </div>
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label" for="nr-brgy">Barangay</label>
                  <input id="nr-brgy" name="barangay" class="input" placeholder="e.g. Dawo" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="nr-city">City <span class="req">*</span></label>
                  <input id="nr-city" name="city" class="input" required value="Dapitan City" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="nr-prov">Province <span class="req">*</span></label>
                  <input id="nr-prov" name="province" class="input" required value="Zamboanga del Norte" />
                </div>
              </div>
            </div>

            <div class="form-section">
              <div class="form-section-title">3. Business Permit / Registration Document (Recommended)</div>
              <div class="card card-muted">
                <div class="card-body flex-col gap-3">
                  <div class="form-grid">
                    <div class="form-group">
                      <label class="form-label" for="nr-doc-type">Document Type</label>
                      <select id="nr-doc-type" name="document_type" class="select">
                        <option value="MAYORS_PERMIT">Mayor's / Business Permit</option>
                        <option value="DTI_REGISTRATION">DTI / SEC Registration</option>
                        <option value="SANITARY_PERMIT">Sanitary Permit</option>
                        <option value="BIR_COR">BIR Certificate of Registration</option>
                      </select>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="new-rest-doc">Permit File (PNG, JPG, WEBP, PDF)</label>
                      <div class="upload-box" style="padding:0.65rem;">
                        <input id="new-rest-doc" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" />
                      </div>
                    </div>
                  </div>
                  <div id="new-rest-doc-preview" class="flex-col gap-2"></div>
                </div>
              </div>
            </div>

            <div id="new-rest-err" aria-live="assertive"></div>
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
          let permitUploadFailed = null;
          if (file) {
            try {
              await restaurantService.uploadBusinessDocument(restId, {
                document_type: fd.get('document_type'),
                file,
              });
            } catch (uploadErr) {
              permitUploadFailed = uploadErr;
            }
          }

          store.setActiveRestaurant(restId);
          await authService.hydrateMe();
          if (permitUploadFailed) {
            showToast(
              `Restaurant submitted, but permit upload failed (${permitUploadFailed.message}). Please upload your permit under Profile & Permits.`,
              'warning'
            );
            window.location.hash = '#/owner/profile';
          } else {
            showToast('Restaurant application submitted! Status: PENDING approval.', 'success');
            if (window.location.hash === '#/owner/dashboard') {
              renderRestaurantDashboardPage(root);
            } else {
              window.location.hash = '#/owner/dashboard';
            }
          }
        } catch (err) {
          errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
          btn.disabled = false;
          btn.textContent = 'Submit Restaurant Application';
        }
      });
    },
  });
}
