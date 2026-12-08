import { escapeHtml } from '../core/dom.js';
import { icons } from '../core/icons.js';

function getToastIcon(type) {
  if (type === 'success') return icons.checkCircle;
  if (type === 'danger') return icons.xCircle;
  if (type === 'warning') return icons.alert;
  return icons.info;
}

export function showToast(message, type = 'info', durationMs = 4500) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', type === 'danger' ? 'alert' : 'status');
  toast.innerHTML = `
    <div class="flex items-center gap-2 flex-1">
      <span class="shrink-0">${getToastIcon(type)}</span>
      <span>${escapeHtml(message)}</span>
    </div>
    <button type="button" class="btn btn-ghost btn-sm" style="color:#fff;padding:4px 6px;min-block-size:28px;" aria-label="Dismiss notification">${icons.close}</button>
  `;

  const dismiss = () => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
    if (root.children.length === 0 && typeof root.hidePopover === 'function') {
      try {
        if (root.matches(':popover-open')) root.hidePopover();
      } catch {
        // ignore
      }
    }
  };
  toast.querySelector('button')?.addEventListener('click', dismiss);

  root.appendChild(toast);
  if (typeof root.showPopover === 'function') {
    try {
      if (root.matches(':popover-open')) root.hidePopover();
      root.showPopover();
    } catch {
      // Fallback to fixed z-index positioning
    }
  }
  if (durationMs > 0) {
    setTimeout(dismiss, durationMs);
  }
}
