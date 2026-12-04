import { escapeHtml } from '../core/dom.js';
import { getStatusBadgeClass } from '../core/format.js';
import { icons } from '../core/icons.js';

export function statusBadge(status) {
  const label = String(status || 'UNKNOWN').replace(/_/g, ' ');
  return `<span class="badge ${getStatusBadgeClass(status)}">${escapeHtml(label)}</span>`;
}

export function ratingBadge(average, count) {
  const avg = Number(average || 0);
  const cnt = Number(count || 0);
  return `
    <span class="rating-pill" aria-label="Rating ${avg.toFixed(1)} out of 5 from ${cnt} reviews">
      <span class="star-gold">${icons.star}</span>
      <span>${avg.toFixed(1)}</span>
      <span class="text-muted text-xs">(${cnt})</span>
    </span>
  `;
}

export function loadingState(message = 'Loading…') {
  return `
    <div class="state-box">
      <div class="spinner" aria-hidden="true"></div>
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}

export function emptyState(title, message, actionHtml = '') {
  return `
    <div class="state-box">
      <h4>${escapeHtml(title)}</h4>
      <p class="text-sm text-muted" style="max-width:46ch;">${escapeHtml(message)}</p>
      ${actionHtml ? `<div class="mt-2">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function errorState(message) {
  return `
    <div class="alert alert-danger">
      <span>${icons.alert}</span>
      <div>${escapeHtml(message)}</div>
    </div>
  `;
}
