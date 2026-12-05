import { escapeHtml } from '../core/dom.js';
import { getStatusBadgeClass, getStatusCategory } from '../core/format.js';
import { icons } from '../core/icons.js';

function getStatusIndicatorIcon(category) {
  switch (category) {
    case 'success':
      return `<span class="badge-icon">${icons.check}</span>`;
    case 'danger':
      return `<span class="badge-icon">${icons.xCircle}</span>`;
    case 'warning':
      return `<span class="badge-icon">${icons.clock}</span>`;
    case 'info':
      return `<span class="badge-icon">${icons.info}</span>`;
    default:
      return `<span class="badge-dot" aria-hidden="true"></span>`;
  }
}

export function statusBadge(status) {
  const raw = String(status || 'UNKNOWN');
  const label = raw.replace(/_/g, ' ');
  const category = getStatusCategory(raw);
  return `<span class="badge ${getStatusBadgeClass(raw)}">${getStatusIndicatorIcon(category)}<span>${escapeHtml(label)}</span></span>`;
}

export function ratingBadge(average, count, { onDark = false } = {}) {
  const avg = Number(average || 0);
  const cnt = Number(count || 0);
  const cls = onDark ? 'rating-pill on-dark' : 'rating-pill';
  if (cnt === 0) {
    return `
      <span class="${cls}" aria-label="No customer reviews yet">
        <span class="star-gold">${icons.star}</span>
        <span>New</span>
      </span>
    `;
  }
  return `
    <span class="${cls}" aria-label="Rated ${avg.toFixed(1)} out of 5 from ${cnt} review${cnt === 1 ? '' : 's'}">
      <span class="star-gold">${icons.star}</span>
      <span class="tabular-nums">${avg.toFixed(1)}</span>
      <span class="text-xs" style="opacity:0.78;">(${cnt})</span>
    </span>
  `;
}

export function loadingState(message = 'Loading…') {
  return `
    <div class="state-box" role="status" aria-live="polite">
      <div class="spinner" aria-hidden="true"></div>
      <p class="text-sm text-secondary">${escapeHtml(message)}</p>
    </div>
  `;
}

export function skeletonGrid(count = 6) {
  return `
    <div class="skeleton-grid" aria-busy="true" aria-label="Loading content">
      ${Array.from({ length: count })
        .map(
          () => `
        <div class="skeleton-card">
          <div class="skeleton skeleton-media"></div>
          <div class="skeleton skeleton-line med"></div>
          <div class="skeleton skeleton-line short"></div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

export function skeletonRows(count = 5) {
  return `
    <div class="card" aria-busy="true" aria-label="Loading records">
      <div class="card-body flex-col gap-3">
        ${Array.from({ length: count })
          .map(
            () => `
          <div class="flex justify-between items-center gap-4">
            <div class="skeleton" style="height:16px;width:36%;"></div>
            <div class="skeleton" style="height:16px;width:24%;"></div>
            <div class="skeleton" style="height:22px;width:16%;border-radius:999px;"></div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function emptyState(title, message, actionHtml = '', iconHtml = null) {
  return `
    <div class="state-box">
      <div class="state-icon">${iconHtml || icons.info}</div>
      <h4 class="card-title">${escapeHtml(title)}</h4>
      <p class="text-sm text-muted" style="max-width:48ch;">${escapeHtml(message)}</p>
      ${actionHtml ? `<div class="mt-2">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function errorState(message) {
  return `
    <div class="alert alert-danger" role="alert">
      <span class="alert-icon">${icons.alert}</span>
      <div>${escapeHtml(message)}</div>
    </div>
  `;
}

/**
 * Visual order progress stepper strictly reflecting actual backend order statuses.
 * Never fabricates transitions.
 */
export function orderProgressStepper(status, fulfillment = 'PICKUP') {
  const s = String(status || '').toUpperCase();
  if (s === 'REJECTED' || s === 'CANCELLED') {
    return `
      <div class="alert alert-danger text-sm" role="status">
        <span class="alert-icon">${icons.xCircle}</span>
        <div>
          <strong>Order ${escapeHtml(s)}</strong> — This order is no longer active.
        </div>
      </div>
    `;
  }

  const steps =
    fulfillment === 'DELIVERY'
      ? [
          { key: 'PENDING', label: 'Submitted' },
          { key: 'CONFIRMED', label: 'Confirmed' },
          { key: 'PREPARING', label: 'Preparing' },
          { key: 'READY', label: 'Ready' },
          { key: 'OUT_FOR_DELIVERY', label: 'On Delivery' },
          { key: 'COMPLETED', label: 'Completed' },
        ]
      : [
          { key: 'PENDING', label: 'Submitted' },
          { key: 'CONFIRMED', label: 'Confirmed' },
          { key: 'PREPARING', label: 'Preparing' },
          { key: 'READY', label: fulfillment === 'DINE_IN' ? 'Ready to Serve' : 'Ready for Pickup' },
          { key: 'COMPLETED', label: 'Completed' },
        ];

  const activeIdx = steps.findIndex((st) => st.key === s);

  return `
    <nav aria-label="Order progress">
      <ol class="progress-stepper">
        ${steps
          .map((st, idx) => {
            const isDone = activeIdx > idx || (activeIdx === steps.length - 1 && idx === activeIdx);
            const isCurrent = activeIdx === idx && idx < steps.length - 1;
            const cls = isDone ? 'is-done' : isCurrent ? 'is-current' : '';
            return `
              <li class="progress-step ${cls}" ${isCurrent ? 'aria-current="step"' : ''}>
                <span class="progress-dot" aria-hidden="true">${isDone ? icons.check : idx + 1}</span>
                <span class="progress-label">${escapeHtml(st.label)}</span>
              </li>
            `;
          })
          .join('')}
      </ol>
    </nav>
  `;
}

/**
 * Accessible horizontal bar chart rendered strictly from real backend counts/totals.
 */
export function horizontalBarChart({ caption, rows = [] }) {
  const validRows = rows.filter((r) => Number(r.value) > 0);
  if (validRows.length === 0) {
    return `<p class="text-sm text-muted">No recorded data available yet for this breakdown.</p>`;
  }
  const maxVal = Math.max(...validRows.map((r) => Number(r.value)), 1);
  return `
    <figure class="chart-figure">
      <div class="chart-bar-list">
        ${validRows
          .map((r) => {
            const pct = Math.max(4, Math.round((Number(r.value) / maxVal) * 100));
            const tone = r.tone ? `is-${r.tone}` : '';
            return `
              <div class="chart-bar-row">
                <div class="chart-bar-meta">
                  <span class="font-medium text-secondary">${escapeHtml(r.label)}</span>
                  <strong class="tabular-nums">${escapeHtml(r.displayValue ?? String(r.value))}</strong>
                </div>
                <div class="chart-bar-track" role="presentation">
                  <div class="chart-bar-fill ${tone}" style="width:${pct}%"></div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
      ${caption ? `<figcaption class="text-xs text-muted">${escapeHtml(caption)}</figcaption>` : ''}
    </figure>
  `;
}

export function paginationBar({ page, totalPages, total, itemLabel = 'items', idPrefix = 'pg' }) {
  if (!totalPages || totalPages <= 1) return '';
  return `
    <div class="pagination-bar" role="navigation" aria-label="Pagination">
      <span class="text-sm text-muted tabular-nums">
        Page <strong>${page}</strong> of <strong>${totalPages}</strong>${total !== undefined ? ` (${total} ${escapeHtml(itemLabel)})` : ''}
      </span>
      <div class="flex gap-2">
        <button type="button" class="btn btn-secondary btn-sm" id="${idPrefix}-prev" ${page <= 1 ? 'disabled' : ''}>
          ${icons.chevronLeft}<span>Previous</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" id="${idPrefix}-next" ${page >= totalPages ? 'disabled' : ''}>
          <span>Next</span>${icons.chevronRight}
        </button>
      </div>
    </div>
  `;
}
