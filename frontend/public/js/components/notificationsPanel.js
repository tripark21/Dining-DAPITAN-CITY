import { escapeHtml } from '../core/dom.js';
import { formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { notificationService } from '../services/notificationService.js';
import { emptyState, errorState, loadingState } from './badges.js';
import { showToast } from './toast.js';

export function getNotificationActionLink(n, role = store.state.user?.role) {
  const entity = String(n?.related_entity_type || '').toLowerCase();
  const type = String(n?.notification_type || '').toUpperCase();

  if (role === 'SYSTEM_ADMIN') {
    if (entity === 'verification_records' || type.includes('VERIFICATION')) {
      return { href: '#/admin/verifications', label: 'Review Verifications' };
    }
    if (entity === 'restaurants' || type.includes('RESTAURANT') || type.includes('BUSINESS_DOCUMENT')) {
      return { href: '#/admin/restaurants', label: 'Review Restaurants' };
    }
    return null;
  }

  if (role === 'CUSTOMER') {
    if (entity === 'verification_records' || type.includes('VERIFICATION')) {
      return { href: '#/customer/verification', label: 'View Verification' };
    }
    if (entity === 'reservations' || type.includes('RESERVATION')) {
      return { href: '#/customer/reservations', label: 'View Reservations' };
    }
    if (entity === 'orders' || entity === 'payments' || type.includes('ORDER') || type.includes('PAYMENT')) {
      return { href: '#/customer/orders', label: 'View Orders' };
    }
    return null;
  }

  const prefix =
    role === 'RESTAURANT_OWNER'
      ? 'owner'
      : role === 'RESTAURANT_MANAGER'
      ? 'manager'
      : role === 'RESTAURANT_STAFF'
      ? 'staff'
      : null;
  if (!prefix) return null;

  if (entity === 'reservations' || type.includes('RESERVATION')) {
    return { href: `#/${prefix}/reservations`, label: 'Open Reservations' };
  }
  if (entity === 'orders' || type.includes('ORDER')) {
    return { href: `#/${prefix}/orders`, label: 'Open Orders' };
  }
  if (entity === 'payments' || type.includes('PAYMENT')) {
    return { href: `#/${prefix}/payments`, label: 'Open Payments' };
  }
  if (entity === 'restaurants' || type.includes('RESTAURANT')) {
    return { href: `#/${prefix}/dashboard`, label: 'Open Dashboard' };
  }
  return null;
}

let activeDrawerDialog = null;

function bindDrawerLightDismiss(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  let pressedOutside = false;
  const isOutside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) dialog.close();
    pressedOutside = false;
  });
}

export function closeDrawer() {
  if (activeDrawerDialog && activeDrawerDialog.open) {
    activeDrawerDialog.close();
  }
  activeDrawerDialog = null;
  const root = document.getElementById('drawer-root');
  if (root) root.innerHTML = '';
}

export function openDrawerDialog({ title, subtitle = '', iconHtml = '', headerActionsHtml = '', bodyHtml, footerHtml = '' }) {
  closeDrawer();
  const root = document.getElementById('drawer-root');
  if (!root) return null;

  root.innerHTML = `
    <dialog class="dd-drawer" closedby="any" aria-labelledby="dd-drawer-title">
      <div class="modal-header">
        <div class="flex items-center gap-2">
          ${iconHtml ? `<span class="text-primary">${iconHtml}</span>` : ''}
          <div>
            <h1 id="dd-drawer-title" class="modal-title">${escapeHtml(title)}</h1>
            ${subtitle ? `<p class="text-xs text-muted">${escapeHtml(subtitle)}</p>` : ''}
          </div>
        </div>
        <div class="flex items-center gap-1">
          ${headerActionsHtml}
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-drawer-close aria-label="Close panel">${icons.close}</button>
        </div>
      </div>
      <div class="modal-body" data-drawer-body>${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer" data-drawer-footer>${footerHtml}</div>` : ''}
    </dialog>
  `;

  const dialog = root.querySelector('dialog.dd-drawer');
  if (!dialog) return null;
  activeDrawerDialog = dialog;

  bindDrawerLightDismiss(dialog);
  dialog.querySelector('[data-drawer-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (activeDrawerDialog === dialog) activeDrawerDialog = null;
    if (root.contains(dialog)) root.innerHTML = '';
  });

  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  return dialog;
}

export async function openNotificationsDrawer() {
  let showUnreadOnly = false;

  const dialog = openDrawerDialog({
    title: 'Notifications',
    iconHtml: icons.bell,
    headerActionsHtml: `<button type="button" class="btn btn-ghost btn-sm" data-mark-all>Mark all read</button>`,
    bodyHtml: `
      <div class="filter-pills mb-4" role="group" aria-label="Filter notifications">
        <button type="button" class="filter-pill active" data-nf="all">All</button>
        <button type="button" class="filter-pill" data-nf="unread">Unread Only</button>
      </div>
      <div data-notif-list>${loadingState('Loading notifications…')}</div>
    `,
  });

  if (!dialog) return;
  const listEl = dialog.querySelector('[data-notif-list]');

  async function loadList() {
    try {
      const data = await notificationService.list({
        page: 1,
        limit: 40,
        ...(showUnreadOnly ? { unread_only: 'true' } : {}),
      });
      const items = data.notifications || [];
      if (items.length === 0) {
        listEl.innerHTML = emptyState(
          showUnreadOnly ? 'No unread notifications' : 'No notifications yet',
          showUnreadOnly
            ? 'You are all caught up on alerts and status updates.'
            : 'Updates about reservations, food orders, verifications, and approvals will appear here.',
          '',
          icons.bell
        );
        return;
      }

      listEl.innerHTML = `
        <div class="flex-col gap-3">
          ${items
            .map((n) => {
              const act = getNotificationActionLink(n);
              return `
                <article class="card" style="${
                  n.is_read
                    ? 'opacity:0.82;'
                    : 'border-color:var(--color-primary-border);background:var(--color-primary-soft);'
                }">
                  <div class="card-body" style="padding:0.9rem 1rem;">
                    <div class="flex justify-between items-start gap-2">
                      <strong class="text-sm">${escapeHtml(n.title)}</strong>
                      ${
                        !n.is_read
                          ? `<button type="button" class="btn btn-secondary btn-sm shrink-0" data-read-id="${escapeHtml(n.notification_id)}">Mark read</button>`
                          : '<span class="text-xs text-muted shrink-0">Read</span>'
                      }
                    </div>
                    <p class="text-sm text-secondary mt-1">${escapeHtml(n.message)}</p>
                    <div class="flex justify-between items-center gap-2 flex-wrap mt-2">
                      <span class="text-xs text-muted">${escapeHtml(formatDateTime(n.created_at))}</span>
                      ${
                        act
                          ? `<a href="${act.href}" class="text-xs font-semibold" data-notif-nav="${escapeHtml(n.notification_id)}" data-unread="${!n.is_read}">${escapeHtml(act.label)} →</a>`
                          : ''
                      }
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `;

      listEl.querySelectorAll('[data-notif-nav]').forEach((link) => {
        link.addEventListener('click', () => {
          if (link.dataset.unread === 'true') {
            notificationService.markRead(link.dataset.notifNav).catch(() => {});
          }
          closeDrawer();
        });
      });

      listEl.querySelectorAll('[data-read-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await notificationService.markRead(btn.dataset.readId);
            await loadList();
          } catch (err) {
            showToast(err.message, 'danger');
            btn.disabled = false;
          }
        });
      });
    } catch (err) {
      listEl.innerHTML = errorState(err.message);
    }
  }

  dialog.querySelectorAll('[data-nf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      showUnreadOnly = btn.dataset.nf === 'unread';
      dialog.querySelectorAll('[data-nf]').forEach((b) => b.classList.toggle('active', b === btn));
      loadList();
    });
  });

  dialog.querySelector('[data-mark-all]')?.addEventListener('click', async () => {
    try {
      await notificationService.markAllRead();
      showToast('All notifications marked as read.', 'success');
      await loadList();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  await loadList();
}
