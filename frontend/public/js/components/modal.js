import { fetchAuthorizedBlob } from '../core/apiClient.js';
import { escapeHtml } from '../core/dom.js';
import { icons } from '../core/icons.js';

let currentEscHandler = null;

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  if (currentEscHandler) {
    document.removeEventListener('keydown', currentEscHandler);
    currentEscHandler = null;
  }
}

export function openModal({ title, bodyHtml, footerHtml = '', size = '', onMount = null }) {
  closeModal();
  const root = document.getElementById('modal-root');
  if (!root) return null;

  const sizeClass = size === 'lg' ? 'modal-lg' : size === 'sm' ? 'modal-sm' : '';
  root.innerHTML = `
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-dialog ${sizeClass}">
        <div class="modal-header">
          <h3 class="card-title">${escapeHtml(title)}</h3>
          <button type="button" class="btn btn-ghost btn-icon" data-modal-close aria-label="Close modal">${icons.close}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
      </div>
    </div>
  `;

  const backdrop = root.querySelector('.modal-backdrop');
  const dialog = root.querySelector('.modal-dialog');

  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  root.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });

  currentEscHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', currentEscHandler);

  if (typeof onMount === 'function') {
    onMount(dialog);
  }
  return dialog;
}

export function confirmDialog({
  title = 'Confirm Action',
  message,
  confirmLabel = 'Confirm',
  danger = false,
}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(val);
    };

    const dialog = openModal({
      title,
      size: 'sm',
      bodyHtml: `<p class="text-secondary">${escapeHtml(message)}</p>`,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-confirm-no>Cancel</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm-yes>${escapeHtml(confirmLabel)}</button>
      `,
      onMount(el) {
        el.querySelector('[data-confirm-no]')?.addEventListener('click', () => finish(false));
        el.querySelector('[data-confirm-yes]')?.addEventListener('click', () => finish(true));
      },
    });

    if (!dialog) resolve(false);
  });
}

export async function openSecureDocumentModal({ title, downloadUrl, filename = 'document' }) {
  const dialog = openModal({
    title: title || 'Secure Document Preview',
    size: 'lg',
    bodyHtml: `
      <div class="state-box" data-doc-stage>
        <div class="spinner"></div>
        <p>Fetching private document securely…</p>
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
  });

  const stage = dialog?.querySelector('[data-doc-stage]');
  if (!stage) return;

  try {
    const { objectUrl, contentType } = await fetchAuthorizedBlob(downloadUrl, { cache: false });
    if (contentType.includes('pdf')) {
      stage.className = 'flex-col gap-3';
      stage.innerHTML = `
        <iframe src="${objectUrl}" title="${escapeHtml(title)}" style="width:100%;height:62vh;border:1px solid var(--color-border);border-radius:8px;"></iframe>
        <div class="flex justify-end">
          <a href="${objectUrl}" download="${escapeHtml(filename)}" class="btn btn-primary btn-sm">Download PDF</a>
        </div>
      `;
    } else {
      stage.className = 'flex-col gap-3 items-center';
      stage.innerHTML = `
        <img src="${objectUrl}" alt="${escapeHtml(title)}" style="max-height:62vh;border-radius:8px;border:1px solid var(--color-border);" />
        <div class="flex justify-end w-full">
          <a href="${objectUrl}" download="${escapeHtml(filename)}" class="btn btn-primary btn-sm">Download File</a>
        </div>
      `;
    }
  } catch (err) {
    stage.innerHTML = `<div class="alert alert-danger w-full">${escapeHtml(err.message || 'Unable to preview document.')}</div>`;
  }
}
