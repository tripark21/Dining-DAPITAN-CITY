import { fetchAuthorizedBlob } from '../core/apiClient.js';
import { escapeHtml } from '../core/dom.js';
import { icons } from '../core/icons.js';

const dialogStack = [];
let modalSeq = 0;

function bindLightDismissFallback(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  let pressedOutside = false;
  const isOutside = (e) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) {
      dialog.close('cancel');
    }
    pressedOutside = false;
  });
}

function detachDialog(dialog) {
  const idx = dialogStack.indexOf(dialog);
  if (idx !== -1) {
    dialogStack.splice(idx, 1);
  }
  if (dialog.parentNode) {
    dialog.parentNode.removeChild(dialog);
  }
}

export function closeModal() {
  const top = dialogStack[dialogStack.length - 1];
  if (!top) return;
  if (top.open) {
    top.close('cancel');
  } else if (!top.hasAttribute('open')) {
    detachDialog(top);
  }
}

export function closeAllModals() {
  const copy = [...dialogStack];
  dialogStack.length = 0;
  for (const dialog of copy) {
    try {
      if (dialog.open) dialog.close('cancel');
    } catch {
      // ignore
    }
    if (dialog.parentNode) {
      dialog.parentNode.removeChild(dialog);
    }
  }
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export function openModal({
  title,
  bodyHtml,
  footerHtml = '',
  size = '',
  lightDismiss = true,
  stack = false,
  onMount = null,
  onClose = null,
}) {
  if (!stack) {
    closeAllModals();
  }
  const root = document.getElementById('modal-root');
  if (!root) return null;

  modalSeq += 1;
  const titleId = `dd-modal-title-${modalSeq}`;
  const sizeClass = size === 'lg' ? 'modal-lg' : size === 'sm' ? 'modal-sm' : '';

  const dialog = document.createElement('dialog');
  dialog.className = `dd-dialog ${sizeClass}`.trim();
  dialog.setAttribute('closedby', lightDismiss ? 'any' : 'closerequest');
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.innerHTML = `
    <div class="modal-header">
      <h1 id="${titleId}" class="modal-title">${escapeHtml(title)}</h1>
      <button type="button" class="btn btn-ghost btn-icon btn-sm" data-modal-close aria-label="Close dialog">${icons.close}</button>
    </div>
    <div class="modal-body">${bodyHtml}</div>
    ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
  `;

  root.appendChild(dialog);
  dialogStack.push(dialog);

  if (lightDismiss) {
    bindLightDismissFallback(dialog);
  }

  dialog.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (dialog.open) dialog.close('cancel');
      else detachDialog(dialog);
    });
  });

  dialog.addEventListener('close', () => {
    const rv = dialog.returnValue;
    dialog.returnValue = '';
    detachDialog(dialog);
    if (typeof onClose === 'function') {
      onClose(rv);
    }
  });

  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }

  if (typeof onMount === 'function') {
    onMount(dialog);
  }
  return dialog;
}

export function confirmDialog({
  title = 'Confirm Action',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
}) {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const dialog = openModal({
      title,
      size: 'sm',
      lightDismiss: false,
      stack: true,
      bodyHtml: `<p class="text-sm text-secondary" style="line-height:1.6;">${escapeHtml(message)}</p>`,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-confirm-no ${danger ? 'autofocus' : ''}>${escapeHtml(cancelLabel)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm-yes ${danger ? '' : 'autofocus'}>${escapeHtml(confirmLabel)}</button>
      `,
      onMount(el) {
        el.querySelector('[data-confirm-no]')?.addEventListener('click', () => {
          settle(false);
          if (el.open) el.close('cancel');
        });
        el.querySelector('[data-confirm-yes]')?.addEventListener('click', () => {
          settle(true);
          if (el.open) el.close('confirm');
        });
      },
      onClose() {
        settle(false);
      },
    });

    if (!dialog) settle(false);
  });
}

export async function openSecureDocumentModal({ title, downloadUrl, filename = 'document' }) {
  const dialog = openModal({
    title: title || 'Protected Document Preview',
    size: 'lg',
    stack: true,
    bodyHtml: `
      <div class="state-box" data-doc-stage>
        <div class="spinner" aria-hidden="true"></div>
        <p class="text-sm text-secondary">Fetching private document securely…</p>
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
        <iframe src="${objectUrl}" title="${escapeHtml(title || filename)}" style="width:100%;height:62vh;border:1px solid var(--color-border);border-radius:10px;background:#fff;"></iframe>
        <div class="flex justify-between items-center flex-wrap gap-2">
          <span class="text-xs text-muted">Private protected file — served through authenticated session.</span>
          <a href="${objectUrl}" download="${escapeHtml(filename)}" class="btn btn-primary btn-sm">${icons.download}<span>Download PDF</span></a>
        </div>
      `;
    } else {
      stage.className = 'flex-col gap-3 items-center';
      stage.innerHTML = `
        <div style="background:var(--color-surface-muted);border:1px solid var(--color-border);border-radius:10px;padding:0.75rem;width:100%;display:flex;justify-content:center;">
          <img src="${objectUrl}" alt="${escapeHtml(title || filename)}" style="max-height:60vh;border-radius:6px;object-fit:contain;" />
        </div>
        <div class="flex justify-between items-center flex-wrap gap-2 w-full">
          <span class="text-xs text-muted">Private protected file — served through authenticated session.</span>
          <a href="${objectUrl}" download="${escapeHtml(filename)}" class="btn btn-primary btn-sm">${icons.download}<span>Download File</span></a>
        </div>
      `;
    }
  } catch (err) {
    stage.innerHTML = `<div class="alert alert-danger w-full"><span class="alert-icon">${icons.alert}</span><div>${escapeHtml(err.message || 'Unable to preview document.')}</div></div>`;
  }
}
