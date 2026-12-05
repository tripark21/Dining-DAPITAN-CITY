import { escapeHtml } from '../core/dom.js';
import { getUserInitials, ROLE_LABELS } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { authService } from '../services/authService.js';
import { openNotificationsDrawer } from './notificationsPanel.js';
import { showToast } from './toast.js';

const SIDEBAR_PREF_KEY = 'dd_sidebar_collapsed';
let dashShellAbort = null;

function isSidebarCollapsed() {
  try {
    return globalThis.localStorage?.getItem(SIDEBAR_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

function setSidebarCollapsed(val) {
  try {
    globalThis.localStorage?.setItem(SIDEBAR_PREF_KEY, val ? '1' : '0');
  } catch {
    // ignore
  }
}

function normalizeNavGroups(navItems = [], navGroups = null) {
  if (Array.isArray(navGroups) && navGroups.length > 0) {
    return navGroups;
  }
  return [{ title: 'Navigation', items: navItems }];
}

export function renderDashboardShell(
  container,
  {
    title,
    subtitle = '',
    breadcrumbs = [],
    activeRoute,
    navItems = [],
    navGroups = null,
    isAdmin = false,
    isStaff = false,
    contentHtml,
    restaurantSwitcher = null,
    onMountContent = null,
  }
) {
  if (dashShellAbort) {
    dashShellAbort.abort();
  }
  dashShellAbort = new AbortController();
  const { signal } = dashShellAbort;

  const { user, unreadNotifications } = store.state;
  const roleLabel = ROLE_LABELS[user?.role] || user?.role || '';
  const initials = getUserInitials(user);
  const collapsed = isSidebarCollapsed();
  const groups = normalizeNavGroups(navItems, navGroups);
  const themeClass = isAdmin ? 'admin-theme' : isStaff ? 'staff-theme' : '';

  const crumbs =
    breadcrumbs.length > 0
      ? breadcrumbs
      : [
          { label: isAdmin ? 'System Admin' : 'Restaurant Portal' },
          { label: title },
        ];

  container.innerHTML = `
    <div class="dashboard-shell ${themeClass} ${collapsed ? 'sidebar-collapsed' : ''}" data-dash-shell>
      <div class="sidebar-backdrop" data-close-sidebar></div>

      <aside class="sidebar" aria-label="${escapeHtml(roleLabel)} navigation">
        <div class="sidebar-header">
          <a href="#/" class="sidebar-brand">
            <span class="brand-mark" style="background:rgba(255,255,255,0.16);" aria-hidden="true">D</span>
            <span class="sidebar-brand-text truncate">DAPITAN DINE</span>
          </a>
          <button
            type="button"
            class="sidebar-collapse-btn"
            data-toggle-collapse
            aria-label="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}"
            title="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}"
          >${icons.panelLeft}</button>
          <button
            type="button"
            class="btn btn-ghost btn-icon mobile-menu-btn"
            style="color:#fff;"
            data-close-sidebar
            aria-label="Close navigation menu"
          >${icons.close}</button>
        </div>

        <div class="sidebar-role-tag">
          <span>${isAdmin ? icons.shield : icons.store}</span>
          <span class="truncate">${escapeHtml(roleLabel)}</span>
        </div>

        ${
          restaurantSwitcher
            ? `<div class="sidebar-switcher">
                <label for="dash-rest-switch">Active Restaurant</label>
                <select id="dash-rest-switch" class="select" data-restaurant-switcher>
                  ${restaurantSwitcher.options
                    .map(
                      (r) =>
                        `<option value="${escapeHtml(r.restaurant_id)}" ${
                          r.restaurant_id === restaurantSwitcher.activeId ? 'selected' : ''
                        }>${escapeHtml(r.restaurant_name)} (${escapeHtml(r.status)})</option>`
                    )
                    .join('')}
                </select>
              </div>`
            : ''
        }

        <nav class="sidebar-nav" aria-label="Workspace sections">
          ${groups
            .map(
              (group) => `
            <div>
              <div class="sidebar-group-title">${escapeHtml(group.title)}</div>
              <ul class="sidebar-group-list">
                ${group.items
                  .map((item) => {
                    const isActive = activeRoute === item.href;
                    return `
                      <li>
                        <a
                          href="${item.href}"
                          class="sidebar-link ${isActive ? 'active' : ''}"
                          ${isActive ? 'aria-current="page"' : ''}
                          title="${escapeHtml(item.label)}"
                        >
                          <span class="shrink-0">${item.icon || ''}</span>
                          <span class="sidebar-link-label truncate">${escapeHtml(item.label)}</span>
                        </a>
                      </li>
                    `;
                  })
                  .join('')}
              </ul>
            </div>
          `
            )
            .join('')}
        </nav>

        <div class="sidebar-footer">
          <a href="#/restaurants" class="sidebar-link" title="Public Directory">
            <span class="shrink-0">${icons.store}</span>
            <span class="sidebar-link-label">Public Directory</span>
          </a>
          <a href="#/profile" class="sidebar-link ${activeRoute === '#/profile' ? 'active' : ''}" title="My Account">
            <span class="shrink-0">${icons.user}</span>
            <span class="sidebar-link-label">My Account</span>
          </a>
          <button type="button" class="sidebar-link" data-dash-logout title="Sign Out">
            <span class="shrink-0">${icons.logout}</span>
            <span class="sidebar-link-label">Sign Out</span>
          </button>
        </div>
      </aside>

      <div class="dashboard-main">
        <header class="dashboard-topbar">
          <div class="flex items-center gap-3 min-w-0" style="min-width:0;">
            <button
              type="button"
              class="btn btn-secondary btn-icon mobile-menu-btn"
              data-open-sidebar
              aria-label="Open navigation menu"
              aria-expanded="false"
            >${icons.menu}</button>

            <div style="min-width:0;">
              <nav aria-label="Breadcrumb">
                <ol class="breadcrumbs">
                  ${crumbs
                    .map((c, i) => {
                      const isLast = i === crumbs.length - 1;
                      if (isLast) {
                        return `<li aria-current="page">${escapeHtml(c.label)}</li>`;
                      }
                      return c.href
                        ? `<li><a href="${c.href}">${escapeHtml(c.label)}</a></li>`
                        : `<li><span>${escapeHtml(c.label)}</span></li>`;
                    })
                    .join('')}
                </ol>
              </nav>
              <h1 class="dashboard-topbar-title truncate">${escapeHtml(title)}</h1>
              ${subtitle ? `<p class="text-xs text-muted truncate">${escapeHtml(subtitle)}</p>` : ''}
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              class="btn btn-ghost btn-icon icon-badge-btn"
              data-dash-notifs
              aria-label="Open notifications"
            >
              ${icons.bell}
              ${unreadNotifications > 0 ? `<span class="count-dot">${unreadNotifications}</span>` : ''}
            </button>

            <div class="account-menu-wrap">
              <button
                type="button"
                class="account-trigger"
                data-dash-account-toggle
                aria-expanded="false"
                aria-controls="dash-account-dropdown"
              >
                <span class="avatar-circle" aria-hidden="true">${escapeHtml(initials)}</span>
                <span class="truncate" style="max-width:130px;">${escapeHtml(user?.first_name || '')}</span>
                ${icons.chevronDown}
              </button>
              <div id="dash-account-dropdown" class="account-dropdown" data-dash-account-dropdown hidden>
                <div class="account-dropdown-head">
                  <div class="font-semibold text-sm truncate">${escapeHtml(user?.first_name || '')} ${escapeHtml(user?.last_name || '')}</div>
                  <div class="text-xs text-muted">${escapeHtml(roleLabel)}</div>
                </div>
                <a href="#/profile" class="account-dropdown-item">${icons.user}<span>Account Settings</span></a>
                <a href="#/restaurants" class="account-dropdown-item">${icons.store}<span>View Public Site</span></a>
                <button type="button" class="account-dropdown-item is-danger" data-dash-logout>${icons.logout}<span>Sign Out</span></button>
              </div>
            </div>
          </div>
        </header>

        <main id="main-content" class="dashboard-content" tabindex="-1" data-dash-content>${contentHtml}</main>
      </div>
    </div>
  `;

  const shell = container.querySelector('[data-dash-shell]');
  const openSidebarBtn = container.querySelector('[data-open-sidebar]');

  const closeMobileSidebar = () => {
    shell?.classList.remove('sidebar-open');
    openSidebarBtn?.setAttribute('aria-expanded', 'false');
  };

  openSidebarBtn?.addEventListener('click', () => {
    shell?.classList.add('sidebar-open');
    openSidebarBtn.setAttribute('aria-expanded', 'true');
  });

  container.querySelectorAll('[data-close-sidebar]').forEach((el) => {
    el.addEventListener('click', closeMobileSidebar);
  });

  container.querySelector('[data-toggle-collapse]')?.addEventListener('click', (e) => {
    const isNowCollapsed = shell?.classList.toggle('sidebar-collapsed');
    setSidebarCollapsed(Boolean(isNowCollapsed));
    const label = isNowCollapsed ? 'Expand sidebar' : 'Collapse sidebar';
    e.currentTarget.setAttribute('aria-label', label);
    e.currentTarget.setAttribute('title', label);
  });

  // Account menu toggle
  const accBtn = container.querySelector('[data-dash-account-toggle]');
  const accMenu = container.querySelector('[data-dash-account-dropdown]');
  if (accBtn && accMenu) {
    const closeAcc = () => {
      accMenu.setAttribute('hidden', '');
      accBtn.setAttribute('aria-expanded', 'false');
    };
    accBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (accMenu.hasAttribute('hidden')) {
        accMenu.removeAttribute('hidden');
        accBtn.setAttribute('aria-expanded', 'true');
      } else {
        closeAcc();
      }
    });
    document.addEventListener(
      'click',
      (e) => {
        if (!accMenu.contains(e.target) && !accBtn.contains(e.target)) closeAcc();
      },
      { passive: true, signal }
    );
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') {
          if (!accMenu.hasAttribute('hidden')) closeAcc();
          if (shell?.classList.contains('sidebar-open')) closeMobileSidebar();
        }
      },
      { signal }
    );
  }

  container.querySelector('[data-dash-notifs]')?.addEventListener('click', () => openNotificationsDrawer());
  container.querySelectorAll('[data-dash-logout]').forEach((btn) =>
    btn.addEventListener('click', () => {
      authService.logout();
      showToast('Signed out successfully.', 'info');
      window.location.hash = '#/login';
    })
  );

  if (restaurantSwitcher?.onChange) {
    container.querySelector('[data-restaurant-switcher]')?.addEventListener('change', (e) => {
      restaurantSwitcher.onChange(e.target.value);
    });
  }

  if (typeof onMountContent === 'function') {
    onMountContent(container.querySelector('[data-dash-content]'));
  }
}
