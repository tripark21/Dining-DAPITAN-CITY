import { getDefaultHomeForRole } from './core/format.js';
import { store } from './core/store.js';
import { authService } from './services/authService.js';
import { notificationService } from './services/notificationService.js';
import { closeAllModals } from './components/modal.js';
import { closeDrawer } from './components/notificationsPanel.js';
import {
  renderAdminAuditLogsPage,
  renderAdminDashboardPage,
  renderAdminInterventionsPage,
  renderAdminNotificationsPage,
  renderAdminRestaurantsPage,
  renderAdminUsersPage,
  renderAdminVerificationsPage,
} from './pages/adminPages.js';
import {
  renderLoginPage,
  renderProfilePage,
  renderRegisterPage,
  renderUnauthorizedPage,
} from './pages/authPages.js';
import {
  renderCustomerDashboard,
  renderDiscoveryPage,
  renderLandingHomePage,
} from './pages/customerHome.js';
import { renderRestaurantDetailPage } from './pages/customerRestaurant.js';
import { renderCustomerTransactionsPage } from './pages/customerTransactions.js';
import { renderCustomerVerificationPage } from './pages/customerVerification.js';
import {
  renderRestaurantDeliveryPage,
  renderRestaurantHoursPage,
  renderRestaurantMenuPage,
  renderRestaurantPaymentMethodsPage,
  renderRestaurantProfilePage,
  renderRestaurantStaffPage,
  renderRestaurantTablesPage,
} from './pages/restaurantCatalog.js';
import {
  renderOwnerNewRestaurantPage,
  renderRestaurantDashboardPage,
} from './pages/restaurantDashboard.js';
import {
  renderRestaurantOrdersPage,
  renderRestaurantPaymentsPage,
  renderRestaurantReportsPage,
  renderRestaurantReservationsPage,
} from './pages/restaurantOperations.js';

const appRoot = document.getElementById('app');

function requireAuth(allowedRoles = null) {
  const user = store.state.user;
  if (!user) {
    window.location.hash = '#/login';
    return false;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    renderUnauthorizedPage(appRoot, allowedRoles);
    return false;
  }
  return true;
}

function route() {
  closeAllModals();
  closeDrawer();

  if (store.state.user) {
    notificationService.refreshUnreadCount();
  }

  const rawHash = window.location.hash || '#/';
  const hash = rawHash.split('?')[0];

  // Public landing & restaurant discovery
  if (hash === '' || hash === '#' || hash === '#/') {
    window.scrollTo({ top: 0, behavior: 'auto' });
    return renderLandingHomePage(appRoot);
  }
  if (hash === '#/restaurants') {
    window.scrollTo({ top: 0, behavior: 'auto' });
    return renderDiscoveryPage(appRoot);
  }
  if (hash === '#/login') {
    if (store.state.user) {
      window.location.hash = getDefaultHomeForRole(store.state.user.role);
      return;
    }
    return renderLoginPage(appRoot);
  }
  if (hash === '#/register') {
    return renderRegisterPage(appRoot, 'CUSTOMER');
  }
  if (hash === '#/register-owner') {
    return renderRegisterPage(appRoot, 'RESTAURANT_OWNER');
  }
  if (hash === '#/unauthorized') {
    return renderUnauthorizedPage(appRoot);
  }

  // Dedicated restaurant page: #/restaurants/:id
  const restMatch = hash.match(/^#\/restaurants\/([0-9a-fA-F-]{36})$/);
  if (restMatch) {
    window.scrollTo({ top: 0, behavior: 'auto' });
    return renderRestaurantDetailPage(appRoot, restMatch[1]);
  }

  // Shared authenticated profile
  if (hash === '#/profile') {
    if (!requireAuth()) return;
    return renderProfilePage(appRoot);
  }

  // Customer routes
  if (hash === '#/customer/dashboard') {
    if (!requireAuth(['CUSTOMER'])) return;
    return renderCustomerDashboard(appRoot);
  }
  if (hash === '#/customer/verification') {
    if (!requireAuth(['CUSTOMER'])) return;
    return renderCustomerVerificationPage(appRoot);
  }
  if (hash === '#/customer/transactions' || hash === '#/customer/reservations') {
    if (!requireAuth(['CUSTOMER'])) return;
    return renderCustomerTransactionsPage(appRoot, 'reservations');
  }
  if (hash === '#/customer/orders') {
    if (!requireAuth(['CUSTOMER'])) return;
    return renderCustomerTransactionsPage(appRoot, 'orders');
  }
  if (hash === '#/customer/payments') {
    if (!requireAuth(['CUSTOMER'])) return;
    return renderCustomerTransactionsPage(appRoot, 'payments');
  }
  if (hash === '#/customer/addresses') {
    if (!requireAuth(['CUSTOMER'])) return;
    return renderCustomerTransactionsPage(appRoot, 'addresses');
  }

  // Owner-only restaurant onboarding
  if (hash === '#/owner/new-restaurant') {
    if (!requireAuth(['RESTAURANT_OWNER'])) return;
    return renderOwnerNewRestaurantPage(appRoot, false);
  }

  // Restaurant Owner, Manager, Staff routes
  const restPortalMatch = hash.match(/^#\/(owner|manager|staff)\/([a-z-]+)$/);
  if (restPortalMatch) {
    const [, roleSeg, section] = restPortalMatch;
    const roleMap = {
      owner: ['RESTAURANT_OWNER'],
      manager: ['RESTAURANT_MANAGER'],
      staff: ['RESTAURANT_STAFF'],
    };
    if (!requireAuth(roleMap[roleSeg])) return;

    const ownerManagerOnly = [
      'tables',
      'hours',
      'profile',
      'payment-methods',
      'staff',
      'delivery',
      'reports',
    ];
    if (roleSeg === 'staff' && ownerManagerOnly.includes(section)) {
      return renderUnauthorizedPage(appRoot, ['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']);
    }

    switch (section) {
      case 'dashboard':
        return renderRestaurantDashboardPage(appRoot);
      case 'reservations':
        return renderRestaurantReservationsPage(appRoot);
      case 'orders':
        return renderRestaurantOrdersPage(appRoot);
      case 'payments':
        return renderRestaurantPaymentsPage(appRoot);
      case 'menu':
        return renderRestaurantMenuPage(appRoot);
      case 'tables':
        return renderRestaurantTablesPage(appRoot);
      case 'hours':
        return renderRestaurantHoursPage(appRoot);
      case 'delivery':
        return renderRestaurantDeliveryPage(appRoot);
      case 'profile':
        return renderRestaurantProfilePage(appRoot);
      case 'payment-methods':
        return renderRestaurantPaymentMethodsPage(appRoot);
      case 'staff':
        return renderRestaurantStaffPage(appRoot);
      case 'reports':
        return renderRestaurantReportsPage(appRoot);
      default:
        return renderRestaurantDashboardPage(appRoot);
    }
  }

  // System Admin routes
  if (hash.startsWith('#/admin/')) {
    if (!requireAuth(['SYSTEM_ADMIN'])) return;
    switch (hash) {
      case '#/admin/dashboard':
        return renderAdminDashboardPage(appRoot);
      case '#/admin/verifications':
        return renderAdminVerificationsPage(appRoot);
      case '#/admin/restaurants':
        return renderAdminRestaurantsPage(appRoot);
      case '#/admin/users':
        return renderAdminUsersPage(appRoot);
      case '#/admin/interventions':
        return renderAdminInterventionsPage(appRoot);
      case '#/admin/audit-logs':
        return renderAdminAuditLogsPage(appRoot);
      case '#/admin/notifications':
        return renderAdminNotificationsPage(appRoot);
      default:
        return renderAdminDashboardPage(appRoot);
    }
  }

  // Fallback to landing homepage
  window.location.hash = '#/';
}

// Keep navbar cart & notification badges synchronized live without disrupting open forms
store.subscribe(() => {
  const cartBtn = document.querySelector('[data-open-cart]');
  if (cartBtn) {
    const count = store.getCartCount();
    let dot = cartBtn.querySelector('.count-dot');
    if (count > 0) {
      if (!dot) {
        dot = document.createElement('span');
        dot.className = 'count-dot';
        cartBtn.appendChild(dot);
      }
      dot.textContent = String(count);
    } else if (dot) {
      dot.remove();
    }
  }

  document.querySelectorAll('[data-open-notifs], [data-dash-notifs]').forEach((btn) => {
    const unread = store.state.unreadNotifications;
    let dot = btn.querySelector('.count-dot');
    if (unread > 0) {
      if (!dot) {
        dot = document.createElement('span');
        dot.className = 'count-dot';
        btn.appendChild(dot);
      }
      dot.textContent = String(unread);
    } else if (dot) {
      dot.remove();
    }
  });
});

async function bootstrap() {
  await Promise.allSettled([authService.loadPolicies(), authService.hydrateMe()]);
  if (store.state.user) {
    await notificationService.refreshUnreadCount();
  }
  setInterval(() => {
    if (store.state.user && document.visibilityState === 'visible') {
      notificationService.refreshUnreadCount();
    }
  }, 30000);
  window.addEventListener('hashchange', route);
  route();
}

bootstrap();
