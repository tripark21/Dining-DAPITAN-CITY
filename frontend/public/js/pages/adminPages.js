import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { adminService } from '../services/adminService.js';
import { notificationService } from '../services/notificationService.js';
import { orderService } from '../services/orderService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { reviewService } from '../services/reviewService.js';
import {
  emptyState,
  errorState,
  horizontalBarChart,
  loadingState,
  paginationBar,
  skeletonRows,
  statusBadge,
} from '../components/badges.js';
import { renderDashboardShell } from '../components/dashboardShell.js';
import { closeModal, confirmDialog, openModal, openSecureDocumentModal } from '../components/modal.js';
import { getNotificationActionLink } from '../components/notificationsPanel.js';
import { showToast } from '../components/toast.js';

const ADMIN_NAV_GROUPS = [
  {
    title: 'Monitoring',
    items: [
      { href: '#/admin/dashboard', label: 'Platform Overview', icon: icons.home },
      { href: '#/admin/notifications', label: 'Notifications', icon: icons.bell },
    ],
  },
  {
    title: 'Approvals & Trust',
    items: [
      { href: '#/admin/verifications', label: 'Customer Verifications', icon: icons.shield },
      { href: '#/admin/restaurants', label: 'Restaurant Approvals', icon: icons.store },
      { href: '#/admin/users', label: 'User Accounts', icon: icons.users },
    ],
  },
  {
    title: 'Governance & Audit',
    items: [
      { href: '#/admin/interventions', label: 'Emergency & Moderation', icon: icons.alert },
      { href: '#/admin/audit-logs', label: 'Audit Logs', icon: icons.file },
    ],
  },
];

function mountAdmin(root, title, activeRoute, onMount, subtitle = '') {
  renderDashboardShell(root, {
    title,
    subtitle,
    activeRoute,
    navGroups: ADMIN_NAV_GROUPS,
    isAdmin: true,
    breadcrumbs: [
      { label: 'System Administration', href: '#/admin/dashboard' },
      { label: title },
    ],
    contentHtml: `<div id="admin-stage">${loadingState('Loading administration data…')}</div>`,
    onMountContent(el) {
      onMount(el.querySelector('#admin-stage'));
    },
  });
}

// 1. Admin Dashboard & Platform Monitoring
export function renderAdminDashboardPage(root) {
  mountAdmin(
    root,
    'Platform Overview & Monitoring',
    '#/admin/dashboard',
    async (stage) => {
      try {
        const [
          allUsers,
          custUsers,
          ownerUsers,
          allRest,
          approvedRest,
          pendingRest,
          rejectedRest,
          pendingVer,
          recentAudits,
        ] = await Promise.all([
          adminService.listUsers({ page: 1, limit: 1 }),
          adminService.listUsers({ role: 'CUSTOMER', page: 1, limit: 1 }),
          adminService.listUsers({ role: 'RESTAURANT_OWNER', page: 1, limit: 1 }),
          adminService.listRestaurants({ page: 1, limit: 1 }),
          adminService.listRestaurants({ status: 'APPROVED', page: 1, limit: 1 }),
          adminService.listRestaurants({ status: 'PENDING', page: 1, limit: 5 }),
          adminService.listRestaurants({ status: 'REJECTED', page: 1, limit: 1 }),
          adminService.listVerifications({ status: 'PENDING', page: 1, limit: 5 }),
          adminService.listAuditLogs({ page: 1, limit: 8 }),
        ]);

        const totalUsers = allUsers.pagination?.total ?? 0;
        const totalCustomers = custUsers.pagination?.total ?? 0;
        const totalOwners = ownerUsers.pagination?.total ?? 0;
        const totalRestaurants = allRest.pagination?.total ?? 0;
        const totalApproved = approvedRest.pagination?.total ?? 0;
        const totalPendingRest = pendingRest.pagination?.total ?? 0;
        const totalRejectedRest = rejectedRest.pagination?.total ?? 0;
        const totalPendingVer = pendingVer.pagination?.total ?? 0;

        stage.innerHTML = `
          <div class="stats-grid mb-6">
            <div class="stat-card">
              <div class="stat-card-top"><span>Total Users</span><span class="stat-card-icon is-admin">${icons.users}</span></div>
              <div class="stat-card-value">${totalUsers}</div>
              <div class="stat-card-sub">${totalCustomers} customers · ${totalOwners} owners</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Registered Restaurants</span><span class="stat-card-icon is-admin">${icons.store}</span></div>
              <div class="stat-card-value">${totalRestaurants}</div>
              <div class="stat-card-sub">${totalApproved} approved · ${totalRejectedRest} rejected</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Pending Restaurant Apps</span><span class="stat-card-icon is-warning">${icons.clock}</span></div>
              <div class="stat-card-value" style="color:var(--color-accent);">${totalPendingRest}</div>
              <div class="stat-card-sub"><a href="#/admin/restaurants">Review applications →</a></div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Pending ID Verifications</span><span class="stat-card-icon is-warning">${icons.shield}</span></div>
              <div class="stat-card-value" style="color:var(--color-accent);">${totalPendingVer}</div>
              <div class="stat-card-sub"><a href="#/admin/verifications">Review identity queue →</a></div>
            </div>
          </div>

          <div class="alert alert-info mb-6 flex justify-between items-center flex-wrap gap-3">
            <div class="flex items-start gap-2 text-sm flex-1" style="min-width:260px;">
              <span class="alert-icon">${icons.info}</span>
              <div>
                <strong>Platform Monitoring Scope:</strong> Aggregate reservation/order/payment totals across all restaurants are not exposed as a separate backend endpoint. Track live transaction mutations in <a href="#/admin/audit-logs" class="font-semibold">Audit Logs</a>, or inspect individual UUIDs under <a href="#/admin/interventions" class="font-semibold">Emergency &amp; Moderation</a>.
              </div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm shrink-0" id="btn-expire-pending">
              ${icons.clock}<span>Expire Stale Pending Reservations</span>
            </button>
          </div>

          <div class="two-col-equal mb-6">
            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Restaurant Approval Mix</h2>
                <a href="#/admin/restaurants" class="btn btn-ghost btn-sm">Manage All</a>
              </div>
              <div class="card-body">
                ${horizontalBarChart({
                  caption: 'Live restaurant counts by governance status.',
                  rows: [
                    { label: 'Approved & Public', value: totalApproved, tone: 'success' },
                    { label: 'Pending Review', value: totalPendingRest, tone: 'warning' },
                    { label: 'Rejected', value: totalRejectedRest, tone: 'danger' },
                  ],
                })}
              </div>
            </section>

            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Pending Restaurant Applications</h2>
                <a href="#/admin/restaurants" class="btn btn-secondary btn-sm">Open Queue</a>
              </div>
              <div class="card-body">
                ${
                  (pendingRest.restaurants || []).length === 0
                    ? emptyState('No pending restaurants', 'All submitted restaurant applications have been reviewed.', '', icons.checkCircle)
                    : `<div class="list-stack">
                        ${(pendingRest.restaurants || [])
                          .map(
                            (r) => `
                          <div class="list-row">
                            <div>
                              <div class="font-semibold text-sm">${escapeHtml(r.restaurant_name)}</div>
                              <div class="text-xs text-muted">${escapeHtml(r.owner_name || '')} · ${formatDateTime(r.created_at)}</div>
                            </div>
                            ${statusBadge(r.status)}
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </section>
          </div>

          <div class="two-col-equal">
            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Pending Customer Verifications</h2>
                <a href="#/admin/verifications" class="btn btn-secondary btn-sm">Open Queue</a>
              </div>
              <div class="card-body">
                ${
                  (pendingVer.verifications || []).length === 0
                    ? emptyState('Verification queue clear', 'No pending customer identity verifications.', '', icons.shield)
                    : `<div class="list-stack">
                        ${(pendingVer.verifications || [])
                          .map(
                            (v) => `
                          <div class="list-row">
                            <div>
                              <div class="font-semibold text-sm">${escapeHtml(v.first_name)} ${escapeHtml(v.last_name)}</div>
                              <div class="text-xs text-muted">${escapeHtml((v.document_type || 'ID').replace(/_/g, ' '))} · ${formatDateTime(v.created_at)}</div>
                            </div>
                            ${statusBadge(v.status)}
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </section>

            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Recent Platform Activity (Audit Log)</h2>
                <a href="#/admin/audit-logs" class="btn btn-secondary btn-sm">Full Log</a>
              </div>
              <div class="card-body">
                ${
                  (recentAudits.audit_logs || []).length === 0
                    ? emptyState('No audit logs yet', 'Database changes to users, restaurants, reservations, orders, and payments are captured automatically.', '', icons.file)
                    : `<div class="list-stack">
                        ${(recentAudits.audit_logs || [])
                          .map(
                            (a) => `
                          <div class="list-row text-sm">
                            <div class="flex items-center gap-2 flex-wrap">
                              <span class="badge badge-admin">${escapeHtml(a.operation)}</span>
                              <strong>${escapeHtml(a.table_name)}</strong>
                              <span class="mono text-xs text-muted">${escapeHtml((a.record_id || '').slice(0, 8))}</span>
                            </div>
                            <span class="text-xs text-muted">${formatDateTime(a.changed_at)}</span>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </section>
          </div>
        `;

        stage.querySelector('#btn-expire-pending')?.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: 'Expire Stale Pending Reservations',
            message:
              'Automatically cancel all unconfirmed PENDING reservations older than the configured platform expiry policy window?',
            confirmLabel: 'Run Expiry Now',
            danger: true,
          });
          if (!ok) return;
          try {
            const res = await adminService.expirePendingReservations();
            showToast(
              `Expired ${res.expired_count} stale pending reservation(s) (policy: ${res.policy_expiry_minutes} min).`,
              'success'
            );
          } catch (err) {
            showToast(err.message, 'danger');
          }
        });
      } catch (err) {
        stage.innerHTML = errorState(err.message);
      }
    },
    'Dapitan City Multi-Restaurant Governance Console'
  );
}

// 2. Customer Verification Management
export function renderAdminVerificationsPage(root) {
  let statusFilter = 'PENDING';
  mountAdmin(
    root,
    'Customer Identity Verifications',
    '#/admin/verifications',
    async (stage) => {
      async function load() {
        stage.innerHTML = skeletonRows(6);
        try {
          const data = await adminService.listVerifications({
            status: statusFilter || undefined,
            page: 1,
            limit: 50,
          });
          const list = data.verifications || [];

          stage.innerHTML = `
            <div class="alert alert-info mb-4 text-sm">
              <span class="alert-icon">${icons.shield}</span>
              <div><strong>Protected Identity Review:</strong> Identity documents are served via private authenticated streams exclusively to System Administrators. Always verify document legibility before approving.</div>
            </div>

            <div class="filter-bar">
              <div class="filter-pills" role="group" aria-label="Filter customer verifications">
                ${['PENDING', 'APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED', '']
                  .map(
                    (st) =>
                      `<button type="button" class="filter-pill ${statusFilter === st ? 'active' : ''}" data-vf="${st}">${st ? st.replace(/_/g, ' ') : 'All'}</button>`
                  )
                  .join('')}
              </div>
              <span class="text-sm text-muted tabular-nums">${data.pagination?.total ?? list.length} record${(data.pagination?.total ?? list.length) === 1 ? '' : 's'}</span>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="Customer identity verifications">
                ${
                  list.length === 0
                    ? emptyState('No verification records', 'No customer identity verifications match this filter.', '', icons.shield)
                    : `<table class="data-table responsive-stack">
                        <thead>
                          <tr>
                            <th scope="col">Applicant</th>
                            <th scope="col">Document</th>
                            <th scope="col">Submitted</th>
                            <th scope="col">Status &amp; Remarks</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${list
                            .map(
                              (v) => `
                            <tr>
                              <td data-label="Applicant">
                                <div class="font-semibold text-sm">${escapeHtml(v.first_name)} ${escapeHtml(v.last_name)}</div>
                                <div class="text-xs text-muted">${escapeHtml(v.email || v.mobile_number || '')}</div>
                              </td>
                              <td data-label="Document">
                                <div class="text-sm font-semibold">${escapeHtml((v.document_type || '—').replace(/_/g, ' '))}</div>
                                <div class="text-xs text-muted">${escapeHtml(v.original_filename || '')}</div>
                              </td>
                              <td data-label="Submitted" class="text-xs text-muted">${formatDateTime(v.created_at)}</td>
                              <td data-label="Status">
                                <div>${statusBadge(v.status)}</div>
                                ${v.review_remarks ? `<div class="text-xs text-muted mt-1">${escapeHtml(v.review_remarks)}</div>` : ''}
                              </td>
                              <td data-label="Actions">
                                <div class="flex gap-2 flex-wrap">
                                  ${
                                    v.document_download_url
                                      ? `<button type="button" class="btn btn-secondary btn-sm" data-v-doc="${escapeHtml(v.document_download_url)}" data-name="${escapeHtml(v.original_filename || 'id-document')}">Preview ID</button>`
                                      : ''
                                  }
                                  ${
                                    v.status === 'PENDING'
                                      ? `<button type="button" class="btn btn-primary btn-sm" data-v-rev="${escapeHtml(v.verification_record_id)}" data-cust="${escapeHtml(`${v.first_name} ${v.last_name}`)}" data-doc-url="${escapeHtml(v.document_download_url || '')}" data-doc-name="${escapeHtml(v.original_filename || 'id-document')}">Review</button>`
                                      : ''
                                  }
                                </div>
                              </td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>`
                }
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-vf]').forEach((b) =>
            b.addEventListener('click', () => {
              statusFilter = b.dataset.vf;
              load();
            })
          );
          stage.querySelectorAll('[data-v-doc]').forEach((b) =>
            b.addEventListener('click', () =>
              openSecureDocumentModal({
                title: `Private Identity Document — ${b.dataset.name}`,
                downloadUrl: b.dataset.vDoc,
                filename: b.dataset.name,
              })
            )
          );
          stage.querySelectorAll('[data-v-rev]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: `Review Verification — ${b.dataset.cust}`,
                size: 'sm',
                lightDismiss: false,
                bodyHtml: `
                  <form id="vrev-form" class="flex-col gap-4">
                    ${
                      b.dataset.docUrl
                        ? `<button type="button" class="btn btn-secondary btn-sm" id="vrev-preview-btn">Preview Submitted ID Document</button>`
                        : ''
                    }
                    <div class="form-group">
                      <label class="form-label" for="vrev-status">Decision <span class="req">*</span></label>
                      <select id="vrev-status" name="status" class="select">
                        <option value="APPROVED">APPROVE Customer Identity</option>
                        <option value="RESUBMISSION_REQUIRED">REQUEST RESUBMISSION</option>
                        <option value="REJECTED">REJECT Verification</option>
                      </select>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="vrev-rem">Review Remarks (required ≥ 5 chars for Reject / Resubmission)</label>
                      <textarea id="vrev-rem" name="review_remarks" class="textarea" placeholder="Verified government ID / or reason for rejection…"></textarea>
                    </div>
                    <div id="vrev-err" aria-live="assertive"></div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                      <button type="submit" class="btn btn-primary">Submit Decision</button>
                    </div>
                  </form>
                `,
                onMount(el) {
                  el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                  el.querySelector('#vrev-preview-btn')?.addEventListener('click', () => {
                    openSecureDocumentModal({
                      title: `Private ID — ${b.dataset.cust}`,
                      downloadUrl: b.dataset.docUrl,
                      filename: b.dataset.docName,
                    });
                  });
                  el.querySelector('#vrev-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const fd = new FormData(e.target);
                    try {
                      await adminService.reviewVerification(b.dataset.vRev, {
                        status: fd.get('status'),
                        review_remarks: fd.get('review_remarks').trim() || null,
                      });
                      showToast(`Verification marked ${fd.get('status')}.`, 'success');
                      closeModal();
                      load();
                    } catch (err) {
                      el.querySelector('#vrev-err').innerHTML = errorState(err.message);
                    }
                  });
                },
              });
            })
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
    'Review private customer identity submissions'
  );
}

// 3. Restaurant Approval & Management
export function renderAdminRestaurantsPage(root) {
  let statusFilter = '';
  let searchQ = '';

  mountAdmin(
    root,
    'Restaurant Approvals & Governance',
    '#/admin/restaurants',
    async (stage) => {
      async function load() {
        stage.innerHTML = skeletonRows(6);
        try {
          const data = await adminService.listRestaurants({
            status: statusFilter || undefined,
            q: searchQ || undefined,
            page: 1,
            limit: 50,
          });
          const list = data.restaurants || [];

          stage.innerHTML = `
            <div class="filter-bar">
              <div class="filter-pills" role="group" aria-label="Filter restaurants by status">
                ${['', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE']
                  .map(
                    (st) =>
                      `<button type="button" class="filter-pill ${statusFilter === st ? 'active' : ''}" data-arf="${st}">${st || 'All'}</button>`
                  )
                  .join('')}
              </div>
              <search>
                <form id="ar-search-form" class="flex gap-2">
                  <label for="ar-q" class="sr-only">Search restaurants</label>
                  <input id="ar-q" type="search" class="input" style="width:220px;min-block-size:36px;" placeholder="Search restaurant…" value="${escapeHtml(searchQ)}" />
                  <button type="submit" class="btn btn-secondary btn-sm">Search</button>
                </form>
              </search>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="Registered restaurants">
                ${
                  list.length === 0
                    ? emptyState('No restaurants found', 'No restaurant registrations match this filter.', '', icons.store)
                    : `<table class="data-table responsive-stack">
                        <thead>
                          <tr>
                            <th scope="col">Restaurant</th>
                            <th scope="col">Owner</th>
                            <th scope="col">Location</th>
                            <th scope="col">Status</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${list
                            .map(
                              (r) => `
                            <tr>
                              <td data-label="Restaurant">
                                <div class="font-semibold text-sm">${escapeHtml(r.restaurant_name)}</div>
                                <div class="text-xs text-muted">${formatDateTime(r.created_at)}</div>
                              </td>
                              <td data-label="Owner">
                                <div class="text-sm">${escapeHtml(r.owner_name || '—')}</div>
                                <div class="text-xs text-muted">${escapeHtml(r.owner_email || '')}</div>
                              </td>
                              <td data-label="Location" class="text-sm">${escapeHtml([r.address_line, r.barangay, r.city].filter(Boolean).join(', '))}</td>
                              <td data-label="Status">
                                <div>${statusBadge(r.status)}</div>
                                ${r.rejection_reason ? `<div class="text-xs text-muted mt-1">${escapeHtml(r.rejection_reason)}</div>` : ''}
                              </td>
                              <td data-label="Actions">
                                <div class="flex gap-2 flex-wrap">
                                  <button type="button" class="btn btn-secondary btn-sm" data-ar-docs="${escapeHtml(r.restaurant_id)}" data-name="${escapeHtml(r.restaurant_name)}">Business Permits</button>
                                  <button type="button" class="btn btn-primary btn-sm" data-ar-decide="${escapeHtml(r.restaurant_id)}" data-name="${escapeHtml(r.restaurant_name)}">Decision</button>
                                </div>
                              </td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>`
                }
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-arf]').forEach((b) =>
            b.addEventListener('click', () => {
              statusFilter = b.dataset.arf;
              load();
            })
          );
          stage.querySelector('#ar-search-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            searchQ = stage.querySelector('#ar-q').value.trim();
            load();
          });

          stage.querySelectorAll('[data-ar-docs]').forEach((b) =>
            b.addEventListener('click', async () => {
              const dialog = openModal({
                title: `Business Permits — ${b.dataset.name}`,
                bodyHtml: loadingState('Loading private business documents…'),
              });
              try {
                const dData = await restaurantService.listBusinessDocuments(b.dataset.arDocs);
                const docs = dData.business_documents || [];
                dialog.querySelector('.modal-body').innerHTML =
                  docs.length === 0
                    ? emptyState('No business permits uploaded', 'The restaurant owner has not uploaded permits yet.', '', icons.file)
                    : `<div class="list-stack">
                        ${docs
                          .map(
                            (d) => `
                          <div class="list-row">
                            <div>
                              <div class="font-semibold text-sm">${escapeHtml(d.document_type.replace(/_/g, ' '))}</div>
                              <div class="text-xs text-muted mt-1">${escapeHtml(d.original_filename || '')} · ${formatDateTime(d.uploaded_at)}</div>
                            </div>
                            <button type="button" class="btn btn-primary btn-sm" data-open-pdoc="${escapeHtml(d.download_url)}" data-fn="${escapeHtml(d.original_filename || d.document_type)}">Preview Permit</button>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`;
                dialog.querySelectorAll('[data-open-pdoc]').forEach((pb) =>
                  pb.addEventListener('click', () =>
                    openSecureDocumentModal({
                      title: pb.dataset.fn,
                      downloadUrl: pb.dataset.openPdoc,
                      filename: pb.dataset.fn,
                    })
                  )
                );
              } catch (err) {
                dialog.querySelector('.modal-body').innerHTML = errorState(err.message);
              }
            })
          );

          stage.querySelectorAll('[data-ar-decide]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: `Governance Decision — ${b.dataset.name}`,
                size: 'sm',
                lightDismiss: false,
                bodyHtml: `
                  <form id="ard-form" class="flex-col gap-4">
                    <div class="form-group">
                      <label class="form-label" for="ard-dec">Decision <span class="req">*</span></label>
                      <select id="ard-dec" name="decision" class="select">
                        <option value="APPROVED">APPROVED (Publish in Public Directory)</option>
                        <option value="REJECTED">REJECTED</option>
                        <option value="SUSPENDED">SUSPENDED</option>
                        <option value="REACTIVATED">REACTIVATED</option>
                      </select>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="ard-rem">Remarks (required ≥ 5 chars for Reject / Suspend)</label>
                      <textarea id="ard-rem" name="remarks" class="textarea" placeholder="Documented decision remarks…"></textarea>
                    </div>
                    <div id="ard-err" aria-live="assertive"></div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                      <button type="submit" class="btn btn-primary">Record Decision</button>
                    </div>
                  </form>
                `,
                onMount(el) {
                  el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                  el.querySelector('#ard-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const fd = new FormData(e.target);
                    try {
                      await adminService.decideRestaurant(b.dataset.arDecide, {
                        decision: fd.get('decision'),
                        remarks: fd.get('remarks').trim() || null,
                      });
                      showToast(`Restaurant marked ${fd.get('decision')}.`, 'success');
                      closeModal();
                      load();
                    } catch (err) {
                      el.querySelector('#ard-err').innerHTML = errorState(err.message);
                    }
                  });
                },
              });
            })
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
    'Inspect business permits and govern restaurant availability'
  );
}

// 4. User Account Management
export function renderAdminUsersPage(root) {
  let roleFilter = '';
  let searchQ = '';

  mountAdmin(
    root,
    'User Account Management',
    '#/admin/users',
    async (stage) => {
      async function load() {
        stage.innerHTML = skeletonRows(6);
        try {
          const data = await adminService.listUsers({
            role: roleFilter || undefined,
            q: searchQ || undefined,
            page: 1,
            limit: 60,
          });
          const users = data.users || [];
          const myId = store.state.user?.user_id;

          stage.innerHTML = `
            <div class="filter-bar">
              <div class="filter-pills" role="group" aria-label="Filter users by role">
                ${['', 'CUSTOMER', 'RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF', 'SYSTEM_ADMIN']
                  .map(
                    (r) =>
                      `<button type="button" class="filter-pill ${roleFilter === r ? 'active' : ''}" data-urf="${r}">${r ? r.replace(/_/g, ' ') : 'All Roles'}</button>`
                  )
                  .join('')}
              </div>
              <search>
                <form id="u-search-form" class="flex gap-2">
                  <label for="u-q" class="sr-only">Search user accounts</label>
                  <input id="u-q" type="search" class="input" style="width:220px;min-block-size:36px;" placeholder="Name, email, mobile…" value="${escapeHtml(searchQ)}" />
                  <button type="submit" class="btn btn-secondary btn-sm">Search</button>
                </form>
              </search>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="Platform user accounts">
                ${
                  users.length === 0
                    ? emptyState('No matching accounts', 'Try clearing your role filter or search query.', '', icons.users)
                    : `<table class="data-table responsive-stack">
                        <thead>
                          <tr>
                            <th scope="col">User</th>
                            <th scope="col">Role</th>
                            <th scope="col">Status</th>
                            <th scope="col">Last Login</th>
                            <th scope="col">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${users
                            .map(
                              (u) => `
                            <tr>
                              <td data-label="User">
                                <div class="font-semibold text-sm">${escapeHtml(u.first_name)} ${escapeHtml(u.last_name)}</div>
                                <div class="text-xs text-muted">${escapeHtml(u.email || '')} ${u.mobile_number ? `· ${escapeHtml(u.mobile_number)}` : ''}</div>
                              </td>
                              <td data-label="Role"><span class="badge badge-admin">${escapeHtml(u.role.replace(/_/g, ' '))}</span></td>
                              <td data-label="Status">${statusBadge(u.is_active ? 'ACTIVE' : 'INACTIVE')}</td>
                              <td data-label="Last Login" class="text-xs text-muted">${formatDateTime(u.last_login_at)}</td>
                              <td data-label="Actions">
                                ${
                                  u.user_id === myId
                                    ? `<span class="text-xs text-muted">Current Session</span>`
                                    : `<button type="button" class="btn ${u.is_active ? 'btn-danger-outline' : 'btn-primary'} btn-sm" data-u-toggle="${escapeHtml(u.user_id)}" data-next="${!u.is_active}" data-name="${escapeHtml(`${u.first_name} ${u.last_name}`)}">
                                        ${u.is_active ? 'Deactivate' : 'Activate'}
                                      </button>`
                                }
                              </td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>`
                }
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-urf]').forEach((b) =>
            b.addEventListener('click', () => {
              roleFilter = b.dataset.urf;
              load();
            })
          );
          stage.querySelector('#u-search-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            searchQ = stage.querySelector('#u-q').value.trim();
            load();
          });
          stage.querySelectorAll('[data-u-toggle]').forEach((b) =>
            b.addEventListener('click', async () => {
              const next = b.dataset.next === 'true';
              const ok = await confirmDialog({
                title: `${next ? 'Activate' : 'Deactivate'} User Account`,
                message: `Are you sure you want to ${next ? 'activate' : 'deactivate'} ${b.dataset.name}? ${
                  !next ? 'Deactivated users are immediately blocked from signing in or using API sessions.' : ''
                }`,
                confirmLabel: next ? 'Activate Account' : 'Deactivate Account',
                danger: !next,
              });
              if (!ok) return;
              try {
                await adminService.updateUserStatus(b.dataset.uToggle, next);
                showToast(`Account ${next ? 'activated' : 'deactivated'}.`, 'success');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
    'Directory and status control across all 5 account roles'
  );
}

// 5. Emergency Administrative Cancellation & Review Moderation
export function renderAdminInterventionsPage(root) {
  mountAdmin(
    root,
    'Emergency Cancellation & Moderation',
    '#/admin/interventions',
    async (stage) => {
      const pubRest = await restaurantService.listPublic({ page: 1, limit: 50 }).catch(() => ({ restaurants: [] }));
      const restaurants = pubRest.restaurants || [];
      let verifiedLookup = null;

      stage.innerHTML = `
        <div class="two-col-equal">
          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Emergency Administrative Cancellation</h2>
                <p class="card-subtitle">Restricted exclusively to System Administrators.</p>
              </div>
              <span class="badge badge-danger">High-Impact Action</span>
            </div>
            <div class="card-body flex-col gap-4">
              <div class="alert alert-danger text-sm">
                <span class="alert-icon">${icons.alert}</span>
                <div>
                  <strong>Consequences of Emergency Cancellation:</strong>
                  <ul style="margin:0.35rem 0 0 1.1rem;line-height:1.55;">
                    <li>Invokes <code>sp_admin_emergency_cancel</code> for confirmed reservations or accepted orders (<code>CONFIRMED</code>, <code>PREPARING</code>, <code>READY</code>, <code>OUT_FOR_DELIVERY</code>).</li>
                    <li>Permanently transitions the transaction to <code>CANCELLED</code>.</li>
                    <li>Notifies both the affected customer and restaurant immediately.</li>
                    <li>Records your administrator ID and mandatory reason in the immutable audit log.</li>
                  </ul>
                </div>
              </div>

              <form id="em-lookup-form" class="flex-col gap-3">
                <div class="form-grid">
                  <div class="form-group">
                    <label class="form-label" for="em-target">Target Record Type <span class="req">*</span></label>
                    <select id="em-target" class="select">
                      <option value="RESERVATION">Confirmed Reservation</option>
                      <option value="ORDER">Accepted Order</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="em-id">Transaction UUID <span class="req">*</span></label>
                    <input id="em-id" class="input mono" required placeholder="Paste reservation_id or order_id UUID" />
                  </div>
                </div>
                <button type="submit" class="btn btn-secondary btn-sm" style="align-self:flex-start;">
                  ${icons.search}<span>Step 1: Inspect Affected Transaction</span>
                </button>
              </form>

              <div id="em-preview" aria-live="polite"></div>

              <form id="em-exec-form" class="flex-col gap-3">
                <div class="form-group">
                  <label class="form-label" for="em-reason">Mandatory Emergency Reason (min 5 characters) <span class="req">*</span></label>
                  <textarea id="em-reason" class="textarea" required minlength="5" placeholder="Document verified emergency cause (e.g. severe typhoon advisory, power outage, venue safety incident)…"></textarea>
                </div>
                <div id="em-err" aria-live="assertive"></div>
                <button type="submit" class="btn btn-danger">Step 2: Execute Emergency Cancellation</button>
              </form>

              <div id="em-result" aria-live="polite"></div>
            </div>
          </section>

          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Review Moderation</h2>
                <p class="card-subtitle">Hide abusive reviews or restore moderated entries with audit trail.</p>
              </div>
            </div>
            <div class="card-body flex-col gap-4">
              <div class="form-group">
                <label class="form-label" for="mod-rest-sel">Browse Visible Restaurant Reviews</label>
                <div class="flex gap-2">
                  <select id="mod-rest-sel" class="select">
                    <option value="">— Select Approved Restaurant —</option>
                    ${restaurants
                      .map((r) => `<option value="${escapeHtml(r.restaurant_id)}">${escapeHtml(r.restaurant_name)}</option>`)
                      .join('')}
                  </select>
                  <button type="button" class="btn btn-secondary btn-sm shrink-0" id="mod-load-rev">Load</button>
                </div>
              </div>
              <div id="mod-rev-list"></div>

              <hr class="divider" />

              <form id="mod-direct-form" class="flex-col gap-3">
                <h3 class="text-sm font-bold">Moderate Review by UUID</h3>
                <div class="form-grid">
                  <div class="form-group">
                    <label class="form-label" for="mod-type">Review Type</label>
                    <select name="review_type" id="mod-type" class="select">
                      <option value="RESTAURANT">RESTAURANT</option>
                      <option value="FOOD">FOOD</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="mod-status">New Visibility Status</label>
                    <select id="mod-status" name="status" class="select">
                      <option value="HIDDEN">HIDDEN</option>
                      <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                      <option value="VISIBLE">VISIBLE</option>
                    </select>
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label" for="mod-rev-id">Review UUID <span class="req">*</span></label>
                  <input name="review_id" id="mod-rev-id" class="input mono" required placeholder="restaurant_review_id or food_review_id" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="mod-reason">Moderation Reason (min 5 characters) <span class="req">*</span></label>
                  <textarea id="mod-reason" name="reason" class="textarea" required minlength="5" placeholder="Document policy basis for moderation…"></textarea>
                </div>
                <div id="mod-err" aria-live="assertive"></div>
                <button type="submit" class="btn btn-primary">Apply Moderation Decision</button>
              </form>
            </div>
          </section>
        </div>
      `;

      stage.querySelector('#em-lookup-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const target = stage.querySelector('#em-target').value;
        const id = stage.querySelector('#em-id').value.trim();
        const preview = stage.querySelector('#em-preview');
        preview.innerHTML = loadingState('Inspecting live transaction record…');
        verifiedLookup = null;
        try {
          if (target === 'RESERVATION') {
            const d = await reservationService.getDetail(id);
            const r = d.reservation;
            verifiedLookup = { target, id, summary: `Reservation at ${r.restaurant_name} (Table ${r.table_code}) for ${r.customer_name}` };
            preview.innerHTML = `
              <div class="card card-muted">
                <div class="card-body text-sm flex-col gap-1" style="padding:1rem;">
                  <div class="flex justify-between items-center gap-2">
                    <strong>${escapeHtml(r.restaurant_name)} — Table ${escapeHtml(r.table_code)}</strong>
                    ${statusBadge(r.status)}
                  </div>
                  <div>Customer: <strong>${escapeHtml(r.customer_name)}</strong> · ${r.guest_count} guest(s)</div>
                  <div class="text-xs text-muted">${formatDateTime(r.starts_at)} – ${formatDateTime(r.ends_at)}</div>
                </div>
              </div>
            `;
          } else {
            const d = await orderService.getDetail(id);
            const o = d.order;
            verifiedLookup = { target, id, summary: `Order #${o.order_number} at ${o.restaurant_name} for ${o.customer_name}` };
            preview.innerHTML = `
              <div class="card card-muted">
                <div class="card-body text-sm flex-col gap-1" style="padding:1rem;">
                  <div class="flex justify-between items-center gap-2">
                    <strong>Order #${escapeHtml(o.order_number)} — ${escapeHtml(o.restaurant_name)}</strong>
                    ${statusBadge(o.status)}
                  </div>
                  <div>Customer: <strong>${escapeHtml(o.customer_name)}</strong> · Total: <strong class="tabular-nums">${formatCurrency(o.total_amount)}</strong></div>
                  <div class="text-xs text-muted">${escapeHtml(o.order_type)} (${escapeHtml(o.fulfillment)}) · Created ${formatDateTime(o.created_at)}</div>
                </div>
              </div>
            `;
          }
        } catch (err) {
          preview.innerHTML = errorState(err.message);
        }
      });

      stage.querySelector('#em-exec-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const target = stage.querySelector('#em-target').value;
        const record_id = stage.querySelector('#em-id').value.trim();
        const reason = stage.querySelector('#em-reason').value.trim();
        const errBox = stage.querySelector('#em-err');
        const resBox = stage.querySelector('#em-result');
        errBox.innerHTML = '';
        resBox.innerHTML = '';

        if (!record_id) {
          errBox.innerHTML = errorState('Please enter the target transaction UUID and inspect it first.');
          return;
        }

        const label = verifiedLookup?.id === record_id ? verifiedLookup.summary : `${target} (${record_id})`;
        const ok = await confirmDialog({
          title: 'Confirm Emergency Administrative Cancellation',
          message: `Permanently cancel ${label}? Both customer and restaurant will be notified and this reason will be audited: "${reason}"`,
          confirmLabel: 'Confirm Emergency Cancel',
          danger: true,
        });
        if (!ok) return;

        try {
          const res = await adminService.emergencyCancel({ target, record_id, reason });
          showToast(`${target} cancelled via administrative emergency intervention.`, 'success');
          resBox.innerHTML = `
            <div class="alert alert-success text-sm flex-col gap-2">
              <div><strong>Backend Confirmation:</strong> Status is now <strong>${escapeHtml(res.record?.status || 'CANCELLED')}</strong>.</div>
              <pre class="audit-pre w-full">${escapeHtml(JSON.stringify(res, null, 2))}</pre>
            </div>
          `;
          stage.querySelector('#em-reason').value = '';
        } catch (err) {
          errBox.innerHTML = errorState(err.message);
        }
      });

      stage.querySelector('#mod-load-rev')?.addEventListener('click', async () => {
        const restId = stage.querySelector('#mod-rest-sel').value;
        const box = stage.querySelector('#mod-rev-list');
        if (!restId) return;
        box.innerHTML = loadingState('Loading visible reviews…');
        try {
          const data = await reviewService.listRestaurantReviews(restId, { page: 1, limit: 15 });
          const revs = data.reviews || [];
          if (revs.length === 0) {
            box.innerHTML = `<p class="text-sm text-muted">No visible reviews for this restaurant.</p>`;
            return;
          }
          box.innerHTML = `<div class="list-stack">
            ${revs
              .map(
                (rv) => `
              <div class="list-row text-xs">
                <div>
                  <strong>${escapeHtml(rv.customer_name)}</strong> (${rv.rating}/5): ${escapeHtml((rv.review_text || 'No comment').slice(0, 80))}
                </div>
                <button type="button" class="btn btn-secondary btn-sm" data-pick-rev="${escapeHtml(rv.restaurant_review_id)}">Select</button>
              </div>
            `
              )
              .join('')}
          </div>`;
          box.querySelectorAll('[data-pick-rev]').forEach((b) =>
            b.addEventListener('click', () => {
              stage.querySelector('#mod-type').value = 'RESTAURANT';
              stage.querySelector('#mod-rev-id').value = b.dataset.pickRev;
            })
          );
        } catch (err) {
          box.innerHTML = errorState(err.message);
        }
      });

      stage.querySelector('#mod-direct-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const errBox = stage.querySelector('#mod-err');
        errBox.innerHTML = '';
        try {
          await adminService.moderateReview(fd.get('review_type'), fd.get('review_id').trim(), {
            status: fd.get('status'),
            reason: fd.get('reason').trim(),
          });
          showToast('Review moderation decision recorded.', 'success');
          e.target.reset();
        } catch (err) {
          errBox.innerHTML = errorState(err.message);
        }
      });
    },
    'Safeguarded interventions with permanent audit logging'
  );
}

// 6. Readable Audit Logs Viewer
export function renderAdminAuditLogsPage(root) {
  let tableFilter = '';
  let opFilter = '';
  let page = 1;

  mountAdmin(
    root,
    'Platform Audit Logs',
    '#/admin/audit-logs',
    async (stage) => {
      async function load() {
        stage.innerHTML = skeletonRows(8);
        try {
          const data = await adminService.listAuditLogs({
            table_name: tableFilter || undefined,
            operation: opFilter || undefined,
            page,
            limit: 25,
          });
          const logs = data.audit_logs || [];
          const total = data.pagination?.total ?? logs.length;
          const totalPages = Math.max(1, Math.ceil(total / 25));

          stage.innerHTML = `
            <div class="filter-bar">
              <div class="flex gap-2 flex-wrap items-center">
                <label class="sr-only" for="al-table">Filter by audited table</label>
                <select id="al-table" class="select" style="width:auto;min-block-size:38px;">
                  <option value="">All Audited Entities</option>
                  ${['users', 'restaurants', 'reservations', 'orders', 'payments']
                    .map((t) => `<option value="${t}" ${tableFilter === t ? 'selected' : ''}>${t}</option>`)
                    .join('')}
                </select>
                <label class="sr-only" for="al-op">Filter by operation</label>
                <select id="al-op" class="select" style="width:auto;min-block-size:38px;">
                  <option value="">All Actions</option>
                  ${['INSERT', 'UPDATE', 'DELETE']
                    .map((o) => `<option value="${o}" ${opFilter === o ? 'selected' : ''}>${o}</option>`)
                    .join('')}
                </select>
              </div>
              <span class="text-sm text-muted tabular-nums">${total} audited event${total === 1 ? '' : 's'}</span>
            </div>

            <div class="card">
              <div class="table-wrap" tabindex="0" role="region" aria-label="Platform audit logs">
                ${
                  logs.length === 0
                    ? emptyState('No audit events found', 'Try clearing your entity or action filters.', '', icons.file)
                    : `<table class="data-table responsive-stack">
                        <thead>
                          <tr>
                            <th scope="col">Timestamp</th>
                            <th scope="col">Action</th>
                            <th scope="col">Affected Entity</th>
                            <th scope="col">Record Reference</th>
                            <th scope="col">Actor</th>
                            <th scope="col">Details</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${logs
                            .map((l) => {
                              const opClass =
                                l.operation === 'INSERT'
                                  ? 'badge-success'
                                  : l.operation === 'DELETE'
                                  ? 'badge-danger'
                                  : 'badge-info';
                              return `
                                <tr>
                                  <td data-label="Timestamp" class="text-xs text-muted">${formatDateTime(l.changed_at)}</td>
                                  <td data-label="Action"><span class="badge ${opClass}">${escapeHtml(l.operation)}</span></td>
                                  <td data-label="Entity" class="font-semibold text-sm">${escapeHtml(l.table_name)}</td>
                                  <td data-label="Record" class="mono text-xs">${escapeHtml((l.record_id || '').slice(0, 14))}…</td>
                                  <td data-label="Actor" class="mono text-xs">${escapeHtml(l.changed_by ? `${l.changed_by.slice(0, 14)}…` : 'system / public')}</td>
                                  <td data-label="Actions">
                                    <button type="button" class="btn btn-secondary btn-sm" data-audit-json="${l.audit_log_id}">Inspect Diff</button>
                                  </td>
                                </tr>
                              `;
                            })
                            .join('')}
                        </tbody>
                      </table>`
                }
              </div>
            </div>

            ${paginationBar({ page, totalPages, total, itemLabel: 'events', idPrefix: 'al' })}
          `;

          stage.querySelector('#al-table').addEventListener('change', (e) => {
            tableFilter = e.target.value;
            page = 1;
            load();
          });
          stage.querySelector('#al-op').addEventListener('change', (e) => {
            opFilter = e.target.value;
            page = 1;
            load();
          });
          stage.querySelector('#al-prev')?.addEventListener('click', () => {
            page -= 1;
            load();
          });
          stage.querySelector('#al-next')?.addEventListener('click', () => {
            page += 1;
            load();
          });
          stage.querySelectorAll('[data-audit-json]').forEach((b) =>
            b.addEventListener('click', () => {
              const log = logs.find((x) => String(x.audit_log_id) === b.dataset.auditJson);
              if (!log) return;
              openModal({
                title: `Audit #${log.audit_log_id} — ${log.operation} on ${log.table_name}`,
                size: 'lg',
                bodyHtml: `
                  <div class="flex-col gap-4">
                    <div class="flex justify-between flex-wrap gap-2 text-xs text-muted">
                      <span>Record: <code class="mono">${escapeHtml(log.record_id || '—')}</code></span>
                      <span>Actor: <code class="mono">${escapeHtml(log.changed_by || 'system / public')}</code></span>
                      <span>Time: <strong>${formatDateTime(log.changed_at)}</strong></span>
                    </div>
                    <div class="two-col-equal">
                      <div>
                        <h2 class="text-sm font-bold mb-2">Previous State</h2>
                        <pre class="audit-pre">${escapeHtml(JSON.stringify(log.old_data, null, 2))}</pre>
                      </div>
                      <div>
                        <h2 class="text-sm font-bold mb-2">New State</h2>
                        <pre class="audit-pre">${escapeHtml(JSON.stringify(log.new_data, null, 2))}</pre>
                      </div>
                    </div>
                    <p class="text-xs text-muted">Sensitive credentials (such as password hashes) are redacted automatically by database audit triggers.</p>
                  </div>
                `,
              });
            })
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
    'Immutable database audit trail with sensitive-field redaction'
  );
}

// 7. System Admin Notifications Page
export function renderAdminNotificationsPage(root) {
  let unreadOnly = false;
  mountAdmin(
    root,
    'Administrative Notifications',
    '#/admin/notifications',
    async (stage) => {
      async function load() {
        stage.innerHTML = skeletonRows(5);
        try {
          const data = await notificationService.list({
            page: 1,
            limit: 50,
            ...(unreadOnly ? { unread_only: 'true' } : {}),
          });
          const items = data.notifications || [];

          stage.innerHTML = `
            <div class="filter-bar">
              <div class="filter-pills" role="group" aria-label="Filter notifications">
                <button type="button" class="filter-pill ${!unreadOnly ? 'active' : ''}" data-anf="all">All Notifications</button>
                <button type="button" class="filter-pill ${unreadOnly ? 'active' : ''}" data-anf="unread">Unread Only</button>
              </div>
              <div class="flex gap-2">
                <button type="button" class="btn btn-secondary btn-sm" id="an-refresh">Refresh</button>
                <button type="button" class="btn btn-secondary btn-sm" id="an-mark-all">Mark All as Read</button>
              </div>
            </div>

            <div class="card">
              <div class="card-body">
                ${
                  items.length === 0
                    ? emptyState('No notifications yet', 'New customer identity verification submissions, restaurant applications, and permit uploads will appear here automatically.', '', icons.bell)
                    : `<div class="list-stack">
                        ${items
                          .map((n) => {
                            const act = getNotificationActionLink(n, 'SYSTEM_ADMIN');
                            return `
                              <div class="list-row" style="align-items:flex-start;">
                                <div class="flex-1">
                                  <div class="flex items-center gap-2 flex-wrap">
                                    <strong class="text-sm">${escapeHtml(n.title)}</strong>
                                    ${!n.is_read ? '<span class="badge badge-info">Unread</span>' : ''}
                                  </div>
                                  <p class="text-sm text-secondary mt-1">${escapeHtml(n.message)}</p>
                                  <div class="flex items-center gap-3 flex-wrap mt-1">
                                    <span class="text-xs text-muted">${formatDateTime(n.created_at)}</span>
                                    ${act ? `<a href="${act.href}" class="text-xs font-semibold">${escapeHtml(act.label)} →</a>` : ''}
                                  </div>
                                </div>
                                ${
                                  !n.is_read
                                    ? `<button type="button" class="btn btn-secondary btn-sm shrink-0" data-an-read="${escapeHtml(n.notification_id)}">Mark Read</button>`
                                    : '<span class="text-xs text-muted">Read</span>'
                                }
                              </div>
                            `;
                          })
                          .join('')}
                      </div>`
                }
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-anf]').forEach((b) =>
            b.addEventListener('click', () => {
              unreadOnly = b.dataset.anf === 'unread';
              load();
            })
          );
          stage.querySelector('#an-refresh')?.addEventListener('click', () => load());
          stage.querySelector('#an-mark-all')?.addEventListener('click', async () => {
            try {
              await notificationService.markAllRead();
              showToast('All notifications marked as read.', 'success');
              load();
            } catch (err) {
              showToast(err.message, 'danger');
            }
          });
          stage.querySelectorAll('[data-an-read]').forEach((b) =>
            b.addEventListener('click', async () => {
              try {
                await notificationService.markRead(b.dataset.anRead);
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
    'Platform alerts and review notifications'
  );
}
