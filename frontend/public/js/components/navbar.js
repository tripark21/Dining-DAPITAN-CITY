import { escapeHtml } from '../core/dom.js';
import { getDefaultHomeForRole, ROLE_LABELS } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { authService } from '../services/authService.js';
import { openCartDrawer } from './cartDrawer.js';
import { openNotificationsDrawer } from './notificationsPanel.js';
import { showToast } from './toast.js';

export function renderPublicShell(container, activeHash, contentHtml, onMountContent) {
  const { user, latestVerification, unreadNotifications } = store.state;
  const cartCount = store.getCartCount();
  const isCustomer = user?.role === 'CUSTOMER';

  const navLinks = isCustomer
    ? [
        { href: '#/restaurants', label: 'Discover' },
        { href: '#/customer/dashboard', label: 'Dashboard' },
        { href: '#/customer/transactions', label: 'My Activity' },
        { href: '#/customer/verification', label: 'Verification' },
        { href: '#/profile', label: 'Profile' },
      ]
    : user
    ? [
        { href: '#/restaurants', label: 'Discover' },
        { href: getDefaultHomeForRole(user.role), label: `${ROLE_LABELS[user.role]} Portal` },
        { href: '#/profile', label: 'Profile' },
      ]
    : [
        { href: '#/restaurants', label: 'Discover Restaurants' },
        { href: '#/register-owner', label: 'Partner Your Restaurant' },
      ];

  container.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a href="#/restaurants" class="brand-link">
          <span class="brand-mark">D</span>
          <span>DAPITAN DINE</span>
        </a>

        <nav class="topbar-nav" aria-label="Main navigation">
          ${navLinks
            .map(
              (link) =>
                `<a href="${link.href}" class="nav-pill ${activeHash.startsWith(link.href) ? 'active' : ''}">${escapeHtml(link.label)}</a>`
            )
            .join('')}
        </nav>

        <div class="topbar-actions">
          ${
            !user || isCustomer
              ? `<button type="button" class="btn btn-secondary btn-sm icon-badge-btn" data-open-cart aria-label="Open cart">
                  ${icons.bag}
                  <span>Cart</span>
                  ${cartCount > 0 ? `<span class="count-dot">${cartCount}</span>` : ''}
                </button>`
              : ''
          }
          ${
            user
              ? `<button type="button" class="btn btn-ghost btn-icon icon-badge-btn" data-open-notifs aria-label="Notifications">
                  ${icons.bell}
                  ${unreadNotifications > 0 ? `<span class="count-dot">${unreadNotifications}</span>` : ''}
                </button>
                <div class="flex items-center gap-2">
                  <a href="#/profile" class="btn btn-ghost btn-sm">
                    ${icons.user}
                    <span>${escapeHtml(user.first_name)}</span>
                  </a>
                  <button type="button" class="btn btn-secondary btn-sm" data-logout-btn>Sign out</button>
                </div>`
              : `<a href="#/login" class="btn btn-ghost btn-sm">Sign in</a>
                 <a href="#/register" class="btn btn-primary btn-sm">Sign up</a>`
          }
        </div>
      </div>
    </header>

    ${
      isCustomer && latestVerification?.status !== 'APPROVED'
        ? `<div style="background:var(--color-warning-bg);border-bottom:1px solid #f5d29a;">
            <div class="page-container" style="padding-top:0.65rem;padding-bottom:0.65rem;display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;">
              <span class="text-sm" style="color:#7c3807;">
                <strong>Identity Verification (${escapeHtml(latestVerification?.status || 'NOT SUBMITTED')}):</strong>
                You may browse restaurants freely, but verified identity approval is required before booking tables or placing orders.
              </span>
              <a href="#/customer/verification" class="btn btn-accent btn-sm">Manage Verification</a>
            </div>
          </div>`
        : ''
    }

    <main class="page-container" data-page-content>${contentHtml}</main>
  `;

  container.querySelector('[data-open-cart]')?.addEventListener('click', () => openCartDrawer());
  container.querySelector('[data-open-notifs]')?.addEventListener('click', () => openNotificationsDrawer());
  container.querySelector('[data-logout-btn]')?.addEventListener('click', () => {
    authService.logout();
    showToast('Signed out successfully.', 'info');
    window.location.hash = '#/login';
  });

  if (typeof onMountContent === 'function') {
    onMountContent(container.querySelector('[data-page-content]'));
  }
}
