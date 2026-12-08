import { escapeHtml } from '../core/dom.js';
import { getDefaultHomeForRole, getUserInitials, ROLE_LABELS } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { authService } from '../services/authService.js';
import { openCartDrawer } from './cartDrawer.js';
import { openNotificationsDrawer } from './notificationsPanel.js';
import { showToast } from './toast.js';

let publicShellAbort = null;

function isNavActive(activeHash, href) {
  if (href === '#/') {
    return activeHash === '#/' || activeHash === '#' || activeHash === '';
  }
  return activeHash === href || activeHash.startsWith(`${href}/`);
}

export function renderPublicShell(container, activeHash, contentHtml, onMountContent) {
  if (publicShellAbort) {
    publicShellAbort.abort();
  }
  publicShellAbort = new AbortController();
  const { signal } = publicShellAbort;

  const { user, latestVerification, unreadNotifications, policies } = store.state;
  const cartCount = store.getCartCount();
  const isCustomer = user?.role === 'CUSTOMER';
  const initials = getUserInitials(user);
  const allowedCities = policies?.delivery?.allowed_cities?.join(', ') || 'Dapitan City';

  const navLinks = isCustomer
    ? [
        { href: '#/', label: 'Home' },
        { href: '#/restaurants', label: 'Restaurants' },
        { href: '#/customer/reservations', label: 'Reservations' },
        { href: '#/customer/orders', label: 'Orders' },
        { href: '#/customer/verification', label: 'Verification' },
        { href: '#/customer/dashboard', label: 'Dashboard' },
      ]
    : user
    ? [
        { href: '#/', label: 'Home' },
        { href: '#/restaurants', label: 'Restaurants' },
        { href: getDefaultHomeForRole(user.role), label: `${ROLE_LABELS[user.role]} Portal` },
      ]
    : [
        { href: '#/', label: 'Home' },
        { href: '#/restaurants', label: 'Restaurants' },
        { href: '#/register-owner', label: 'Partner Your Restaurant' },
      ];

  container.innerHTML = `
    <div class="public-shell">
      <header class="topbar">
        <div class="topbar-inner">
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="btn btn-ghost btn-icon mobile-nav-toggle"
              data-mobile-nav-toggle
              aria-expanded="false"
              aria-controls="public-mobile-nav"
              aria-label="Open navigation menu"
            >${icons.menu}</button>

            <a href="#/" class="brand-link" aria-label="DAPITAN DINE Home">
              <span class="brand-mark" aria-hidden="true">D</span>
              <span>
                <span>DAPITAN DINE</span>
                <span class="brand-tagline">Dapitan City</span>
              </span>
            </a>
          </div>

          <nav aria-label="Primary navigation">
            <ul class="topbar-nav">
              ${navLinks
                .map((link) => {
                  const active = isNavActive(activeHash, link.href);
                  return `
                    <li>
                      <a href="${link.href}" class="nav-pill ${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>
                        ${escapeHtml(link.label)}
                      </a>
                    </li>
                  `;
                })
                .join('')}
            </ul>
          </nav>

          <div class="topbar-actions">
            ${
              !user || isCustomer
                ? `<button type="button" class="btn btn-secondary btn-sm icon-badge-btn topbar-cart-btn" data-open-cart aria-label="Open shopping cart">
                    ${icons.bag}
                    <span class="topbar-cart-label">Cart</span>
                    ${cartCount > 0 ? `<span class="count-dot">${cartCount}</span>` : ''}
                  </button>`
                : ''
            }
            ${
              user
                ? `<button type="button" class="btn btn-ghost btn-icon icon-badge-btn" data-open-notifs aria-label="Open notifications">
                    ${icons.bell}
                    ${unreadNotifications > 0 ? `<span class="count-dot">${unreadNotifications}</span>` : ''}
                  </button>

                  <div class="account-menu-wrap" data-account-menu>
                    <button
                      type="button"
                      class="account-trigger"
                      data-account-toggle
                      aria-expanded="false"
                      aria-controls="public-account-dropdown"
                    >
                      <span class="avatar-circle" aria-hidden="true">${escapeHtml(initials)}</span>
                      <span class="account-trigger-name truncate" style="max-width:110px;">${escapeHtml(user.first_name)}</span>
                      ${icons.chevronDown}
                    </button>
                    <div id="public-account-dropdown" class="account-dropdown" data-account-dropdown hidden>
                      <div class="account-dropdown-head">
                        <div class="font-semibold text-sm truncate">${escapeHtml(user.first_name)} ${escapeHtml(user.last_name)}</div>
                        <div class="text-xs text-muted">${escapeHtml(ROLE_LABELS[user.role] || user.role)}</div>
                      </div>
                      ${
                        isCustomer
                          ? `<a href="#/customer/dashboard" class="account-dropdown-item">${icons.home}<span>Customer Dashboard</span></a>
                             <a href="#/customer/reservations" class="account-dropdown-item">${icons.calendar}<span>My Reservations</span></a>
                             <a href="#/customer/orders" class="account-dropdown-item">${icons.bag}<span>My Orders</span></a>
                             <a href="#/customer/payments" class="account-dropdown-item">${icons.creditCard}<span>Payments &amp; Proofs</span></a>
                             <a href="#/customer/addresses" class="account-dropdown-item">${icons.pin}<span>Delivery Addresses</span></a>
                             <a href="#/customer/verification" class="account-dropdown-item">${icons.shield}<span>Identity Verification</span></a>`
                          : `<a href="${getDefaultHomeForRole(user.role)}" class="account-dropdown-item">${icons.home}<span>Open ${escapeHtml(ROLE_LABELS[user.role])} Portal</span></a>`
                      }
                      <a href="#/profile" class="account-dropdown-item">${icons.user}<span>Profile &amp; Settings</span></a>
                      <button type="button" class="account-dropdown-item is-danger" data-logout-btn>${icons.logout}<span>Sign Out</span></button>
                    </div>
                  </div>`
                : `<a href="#/login" class="btn btn-ghost btn-sm topbar-signin-btn">Sign in</a>
                   <a href="#/register" class="btn btn-primary btn-sm topbar-signup-btn">Sign up</a>`
            }
          </div>
        </div>

        <nav id="public-mobile-nav" class="mobile-nav-panel" aria-label="Mobile navigation" hidden>
          <ul class="mobile-nav-list">
            ${navLinks
              .map((link) => {
                const active = isNavActive(activeHash, link.href);
                return `
                  <li>
                    <a href="${link.href}" class="${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>
                      ${escapeHtml(link.label)}
                    </a>
                  </li>
                `;
              })
              .join('')}
            ${
              isCustomer
                ? `<li><a href="#/customer/payments" class="${activeHash === '#/customer/payments' ? 'active' : ''}">Payments &amp; Proofs</a></li>
                   <li><a href="#/customer/addresses" class="${activeHash === '#/customer/addresses' ? 'active' : ''}">Delivery Addresses</a></li>`
                : ''
            }
            ${
              user
                ? `<li><a href="#/profile" class="${activeHash === '#/profile' ? 'active' : ''}">Profile &amp; Settings</a></li>
                   <li><button type="button" class="text-danger" data-logout-btn>Sign Out</button></li>`
                : `<li><a href="#/login">Sign In</a></li>
                   <li><a href="#/register">Create Customer Account</a></li>`
            }
          </ul>
        </nav>
      </header>

      ${
        isCustomer && latestVerification?.status !== 'APPROVED'
          ? `<div class="verification-strip" role="region" aria-label="Identity verification status">
              <div class="verification-strip-inner">
                <div class="flex items-center gap-2 text-sm" style="color:#743606;">
                  <span class="shrink-0">${icons.shield}</span>
                  <span>
                    <strong>Identity Verification (${escapeHtml((latestVerification?.status || 'NOT SUBMITTED').replace(/_/g, ' '))}):</strong>
                    Browse menus freely — verified identity approval is required before booking tables or placing orders.
                  </span>
                </div>
                <a href="#/customer/verification" class="btn btn-accent btn-sm">Manage Verification</a>
              </div>
            </div>`
          : ''
      }

      <main id="main-content" class="page-container" tabindex="-1" data-page-content>${contentHtml}</main>

      <footer class="site-footer">
        <div class="site-footer-inner">
          <div>
            <div class="flex items-center gap-2 mb-3">
              <span class="brand-mark" style="background:rgba(255,255,255,0.16);" aria-hidden="true">D</span>
              <span class="font-display font-bold" style="color:#fff;font-size:1.2rem;">DAPITAN DINE</span>
            </div>
            <p class="text-sm" style="max-width:34ch;line-height:1.6;">
              Multi-restaurant table reservation and food ordering platform connecting diners with approved local restaurants across Dapitan City, Zamboanga del Norte.
            </p>
          </div>

          <div>
            <h3>Explore</h3>
            <ul>
              <li><a href="#/">Home</a></li>
              <li><a href="#/restaurants">Approved Restaurants</a></li>
              <li><a href="#/register">Customer Sign Up</a></li>
              <li><a href="#/register-owner">Partner Your Restaurant</a></li>
            </ul>
          </div>

          <div>
            <h3>Platform Policies</h3>
            <ul>
              <li>Manual table selection — no auto-assignment</li>
              <li>Cancel PENDING bookings &amp; orders only</li>
              <li>Direct cash or verified online transfer</li>
              <li>Delivery coverage: ${escapeHtml(allowedCities)}</li>
            </ul>
          </div>

          <div>
            <h3>Trust &amp; Payments</h3>
            <p class="text-xs" style="line-height:1.6;color:rgba(255,255,255,0.74);">
              DAPITAN DINE does not process or hold customer funds. Online payments are transferred directly to participating restaurants and verified via uploaded proof. Private identity documents are stored in protected private storage.
            </p>
          </div>
        </div>
        <div class="site-footer-bottom">
          <span>DAPITAN DINE · Dapitan City, Zamboanga del Norte, Philippines</span>
          <span>5-Role Commercial Hospitality Platform</span>
        </div>
      </footer>
    </div>
  `;

  // Mobile nav toggle
  const mobileBtn = container.querySelector('[data-mobile-nav-toggle]');
  const mobilePanel = container.querySelector('#public-mobile-nav');
  mobileBtn?.addEventListener('click', () => {
    const isHidden = mobilePanel.hasAttribute('hidden');
    if (isHidden) {
      mobilePanel.removeAttribute('hidden');
      mobileBtn.setAttribute('aria-expanded', 'true');
      mobileBtn.setAttribute('aria-label', 'Close navigation menu');
    } else {
      mobilePanel.setAttribute('hidden', '');
      mobileBtn.setAttribute('aria-expanded', 'false');
      mobileBtn.setAttribute('aria-label', 'Open navigation menu');
    }
  });

  // Account dropdown menu
  const accToggle = container.querySelector('[data-account-toggle]');
  const accDrop = container.querySelector('[data-account-dropdown]');
  if (accToggle && accDrop) {
    const closeAcc = () => {
      accDrop.setAttribute('hidden', '');
      accToggle.setAttribute('aria-expanded', 'false');
    };
    accToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = accDrop.hasAttribute('hidden');
      if (open) {
        accDrop.removeAttribute('hidden');
        accToggle.setAttribute('aria-expanded', 'true');
      } else {
        closeAcc();
      }
    });
    document.addEventListener(
      'click',
      (e) => {
        if (!accDrop.contains(e.target) && !accToggle.contains(e.target)) {
          closeAcc();
        }
      },
      { passive: true, signal }
    );
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && !accDrop.hasAttribute('hidden')) {
          closeAcc();
          accToggle.focus();
        }
      },
      { signal }
    );
  }

  container.querySelector('[data-open-cart]')?.addEventListener('click', () => openCartDrawer());
  container.querySelector('[data-open-notifs]')?.addEventListener('click', () => openNotificationsDrawer());
  container.querySelectorAll('[data-logout-btn]').forEach((btn) =>
    btn.addEventListener('click', () => {
      authService.logout();
      showToast('Signed out successfully.', 'info');
      window.location.hash = '#/login';
    })
  );

  if (typeof onMountContent === 'function') {
    onMountContent(container.querySelector('[data-page-content]'));
  }
}
