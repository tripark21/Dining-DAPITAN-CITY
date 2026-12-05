import { fetchAuthorizedBlob } from '../core/apiClient.js';
import { escapeHtml } from '../core/dom.js';

export function secureImageTag(apiPath, alt = '', extraClass = '') {
  if (!apiPath) return '';
  return `<img data-secure-src="${escapeHtml(apiPath)}" alt="${escapeHtml(alt)}" class="${escapeHtml(extraClass)}" loading="lazy" decoding="async" />`;
}

export function hydrateSecureImages(root = document) {
  const imgs = root.querySelectorAll('img[data-secure-src]');
  imgs.forEach(async (img) => {
    const src = img.getAttribute('data-secure-src');
    if (!src || img.dataset.loaded === '1') return;
    img.dataset.loaded = '1';
    try {
      const { objectUrl } = await fetchAuthorizedBlob(src, { cache: true });
      img.src = objectUrl;
    } catch {
      img.style.display = 'none';
    }
  });
}

export function bindFilePreview(fileInput, previewEl) {
  if (!fileInput || !previewEl) return;
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) {
      previewEl.innerHTML = '';
      return;
    }
    const sizeKb = (file.size / 1024).toFixed(1);
    if (file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      previewEl.innerHTML = `
        <img src="${url}" alt="Selected file preview" class="upload-preview" />
        <span class="text-xs text-muted">${escapeHtml(file.name)} (${sizeKb} KB)</span>
      `;
    } else {
      previewEl.innerHTML = `
        <span class="badge badge-info">Selected file: ${escapeHtml(file.name)} (${sizeKb} KB)</span>
      `;
    }
  });
}
