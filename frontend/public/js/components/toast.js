import { escapeHtml } from '../core/dom.js';

export function showToast(message, type = 'info', durationMs = 4200) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');
  toast.innerHTML = `
    <span>${escapeHtml(message)}</span>
    <button type="button" class="btn btn-ghost btn-sm" style="color:#fff;padding:2px 6px;" aria-label="Dismiss">&times;</button>
  `;

  const dismiss = () => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  };
  toast.querySelector('button')?.addEventListener('click', dismiss);

  root.appendChild(toast);
  if (durationMs > 0) {
    setTimeout(dismiss, durationMs);
  }
}
