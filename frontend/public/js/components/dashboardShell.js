import { escapeHtml } from '../core/dom.js';
import { ROLE_LABELS } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { authService } from '../services/authService.js';
import { openNotificationsDrawer } from './notificationsPanel.js';
import { showToast } from './toast.js';

export function renderDashboardShell(container, { title, activeRoute, navItems, isAdmin = false, contentHtml, restaurantSwitcher = null, onMountContent = null }) {
  const { user, unreadNotifications } = store.state;
  const roleLabel = ROLE_LABELS[user?.role] || user?.role || '';

  container.innerHTML = `
    <div class="dashboard-shell ${isAdmin ? 'admin-theme' : ''}" data-dash-shell>
      <div class="sidebar-backdrop" data-close-sidebar></div>
      <aside class="sidebar" aria-label="Dashboard navigation">
        <div class="sidebar-header">
          <a href="#/restaurants" class="sidebar-brand" style="text-decoration:none;">
            <span class="brand-mark" style="background:rgba(255,255,255,0.18);">D</span>
            <span>DAPITAN DINE</span>
          </a>
          <button type="button" class="btn btn-ghost btn-icon mobile-menu-btn" style="color:#fff;" data-close-sidebar aria-label="Close menu">${icons.close}</button>
        </div>

        <div class="sidebar-role-tag">${escapeHtml(roleLabel)}</div>

        ${
          restaurantSwitcher
            ? `<div style="padding:0.9rem 1rem 0;">
                <label class="text-xs" style="color:rgba(255,255,255,0.72);display:block;margin-bottom:0.35rem;">Active Restaurant</label>
                <select class="select" data-restaurant-switcher style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.25);font-size:0.84rem;">
                  ${restaurantSwitcher.options
                    .map(
                      (r) =>
                        `<option value="${escapeHtml(r.restaurant_id)}" style="color:#1f2421;" ${r.restaurant_id === restaurantSwitcher.activeId ? 'selected' : ''}>${escapeHtml(r.restaurant_name)} (${escapeHtml(r.status)})</option>`
                    )
                    .join('')}
                </select>
              </div>`
            : ''
        }

        <nav class="sidebar-nav">
          ${navItems
            .map(
              (item) => `
            <a href="${item.href}" class="sidebar-link ${activeRoute === item.href ? 'active' : ''}">
              <span>${item.icon || ''}</span>
              <span>${escapeHtml(item.label)}</span>
            </a>
          `
            )
            .join('')}
        </nav>

        <div class="sidebar-footer flex-col gap-2">
          <a href="#/restaurants" class="sidebar-link">${icons.store}<span>Public Directory</span></a>
          <a href="#/profile" class="sidebar-link ${activeRoute === '#/profile' ? 'active' : ''}">${icons.user}<span>My Account</span></a>
          <button type="button" class="sidebar-link" data-dash-logout>${icons.logout}<span>Sign Out</span></button>
        </div>
      </aside>

      <div class="dashboard-main">
        <header class="dashboard-topbar">
          <div class="flex items-center gap-3">
            <button type="button" class="btn btn-secondary btn-icon mobile-menu-btn" data-open-sidebar aria-label="Open menu">${icons.menu}</button>
            <div>
              <h2 style="font-size:1.15rem;font-weight:700;">${escapeHtml(title)}</h2>
            </div>
          </div>

          <div class="flex items-center gap-3">
            <button type="button" class="btn btn-ghost btn-icon icon-badge-btn" data-dash-notifs aria-label="Notifications">
              ${icons.bell}
              ${unreadNotifications > 0 ? `<span class="count-dot">${unreadNotifications}</span>` : ''}
            </button>
            <div class="text-sm text-secondary">
              <strong>${escapeHtml(user?.first_name || '')} ${escapeHtml(user?.last_name || '')}</strong>
            </div>
          </div>
        </header>

        <main class="dashboard-content" data-dash-content>${contentHtml}</main>
      </div>
    </div>
  `;

  const shell = container.querySelector('[data-dash-shell]');
  container.querySelector('[data-open-sidebar]')?.addEventListener('click', () => {
    shell?.classList.add('sidebar-open');
  });
  container.querySelectorAll('[data-close-sidebar]').forEach((el) => {
    el.addEventListener('click', () => shell?.classList.remove('sidebar-open'));
  });
  container.querySelector('[data-dash-notifs]')?.addEventListener('click', () => openNotificationsDrawer());
  container.querySelector('[data-dash-logout]')?.addEventListener('click', () => {
    authService.logout();
    showToast('Signed out.', 'info');
    window.location.hash = '#/login';
  });

  if (restaurantSwitcher?.onChange) {
    container.querySelector('[data-restaurant-switcher]')?.addEventListener('change', (e) => {
      restaurantSwitcher.onChange(e.target.value);
    });
  }

  if (typeof onMountContent === 'function') {
    onMountContent(container.querySelector('[data-dash-content]'));
  }
}
