import { escapeHtml } from '../core/dom.js';
import { formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { notificationService } from '../services/notificationService.js';
import { emptyState, errorState, loadingState } from './badges.js';
import { showToast } from './toast.js';

export function closeDrawer() {
  const root = document.getElementById('drawer-root');
  if (root) root.innerHTML = '';
}

export async function openNotificationsDrawer() {
  const root = document.getElementById('drawer-root');
  if (!root) return;

  root.innerHTML = `
    <div class="drawer-backdrop" data-drawer-backdrop>
      <div class="drawer-panel" role="dialog" aria-label="Notifications">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            ${icons.bell}
            <h3 class="card-title">Notifications</h3>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" class="btn btn-ghost btn-sm" data-mark-all>Mark all read</button>
            <button type="button" class="btn btn-ghost btn-icon" data-drawer-close aria-label="Close">${icons.close}</button>
          </div>
        </div>
        <div class="modal-body" data-notif-body>${loadingState('Loading notifications…')}</div>
      </div>
    </div>
  `;

  const backdrop = root.querySelector('[data-drawer-backdrop]');
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDrawer();
  });
  root.querySelector('[data-drawer-close]')?.addEventListener('click', closeDrawer);

  const bodyEl = root.querySelector('[data-notif-body]');

  async function loadList() {
    try {
      const data = await notificationService.list({ page: 1, limit: 30 });
      const items = data.notifications || [];
      if (items.length === 0) {
        bodyEl.innerHTML = emptyState('No notifications yet', 'Activity updates for bookings, orders, and verifications will appear here.');
        return;
      }

      bodyEl.innerHTML = `
        <div class="flex-col gap-3">
          ${items
            .map(
              (n) => `
            <div class="card" style="${n.is_read ? 'opacity:0.75;' : 'border-color:var(--color-primary-border);background:var(--color-primary-soft);'}">
              <div class="card-body" style="padding:0.9rem;">
                <div class="flex justify-between items-center gap-2">
                  <strong class="text-sm">${escapeHtml(n.title)}</strong>
                  ${!n.is_read ? `<button type="button" class="btn btn-secondary btn-sm" data-read-id="${escapeHtml(n.notification_id)}">Mark read</button>` : '<span class="text-xs text-muted">Read</span>'}
                </div>
                <p class="text-sm text-secondary mt-1">${escapeHtml(n.message)}</p>
                <div class="text-xs text-muted mt-2">${escapeHtml(formatDateTime(n.created_at))}</div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `;

      bodyEl.querySelectorAll('[data-read-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await notificationService.markRead(btn.dataset.readId);
            await loadList();
          } catch (err) {
            showToast(err.message, 'danger');
          }
        });
      });
    } catch (err) {
      bodyEl.innerHTML = errorState(err.message);
    }
  }

  root.querySelector('[data-mark-all]')?.addEventListener('click', async () => {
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
