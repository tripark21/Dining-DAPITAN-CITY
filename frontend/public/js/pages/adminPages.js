import { escapeHtml } from '../core/dom.js';
import { formatCurrency, formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { adminService } from '../services/adminService.js';
import { orderService } from '../services/orderService.js';
import { reservationService } from '../services/reservationService.js';
import { restaurantService } from '../services/restaurantService.js';
import { reviewService } from '../services/reviewService.js';
import { emptyState, errorState, loadingState, statusBadge } from '../components/badges.js';
import { renderDashboardShell } from '../components/dashboardShell.js';
import { closeModal, confirmDialog, openModal, openSecureDocumentModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

const ADMIN_NAV = [
  { href: '#/admin/dashboard', label: 'Platform Overview', icon: icons.home },
  { href: '#/admin/verifications', label: 'Customer Verifications', icon: icons.shield },
  { href: '#/admin/restaurants', label: 'Restaurant Approvals', icon: icons.store },
  { href: '#/admin/users', label: 'User Accounts', icon: icons.users },
  { href: '#/admin/interventions', label: 'Emergency & Moderation', icon: icons.alert },
  { href: '#/admin/audit-logs', label: 'Audit Logs', icon: icons.file },
];

function mountAdmin(root, title, activeRoute, onMount) {
  renderDashboardShell(root, {
    title,
    activeRoute,
    navItems: ADMIN_NAV,
    isAdmin: true,
    contentHtml: `<div id="admin-stage">${loadingState('Loading administration data…')}</div>`,
    onMountContent(el) {
      onMount(el.querySelector('#admin-stage'));
    },
  });
}

// 1. Admin Dashboard
export function renderAdminDashboardPage(root) {
  mountAdmin(root, 'System Administration Dashboard', '#/admin/dashboard', async (stage) => {
    try {
      const [
        custUsers,
        ownerUsers,
        approvedRest,
        pendingRest,
        rejectedRest,
        pendingVer,
        recentAudits,
      ] = await Promise.all([
        adminService.listUsers({ role: 'CUSTOMER', page: 1, limit: 1 }),
        adminService.listUsers({ role: 'RESTAURANT_OWNER', page: 1, limit: 1 }),
        adminService.listRestaurants({ status: 'APPROVED', page: 1, limit: 1 }),
        adminService.listRestaurants({ status: 'PENDING', page: 1, limit: 5 }),
        adminService.listRestaurants({ status: 'REJECTED', page: 1, limit: 1 }),
        adminService.listVerifications({ status: 'PENDING', page: 1, limit: 5 }),
        adminService.listAuditLogs({ page: 1, limit: 10 }),
      ]);

      stage.innerHTML = `
        <div class="stats-grid mb-6">
          <div class="stat-card">
            <div class="stat-card-top"><span>Registered Customers</span>${icons.users}</div>
            <div class="stat-card-value">${custUsers.pagination?.total ?? 0}</div>
            <div class="stat-card-sub"><a href="#/admin/users">Manage users →</a></div>
          </div>
          <div class="stat-card">
            <div class="stat-card-top"><span>Restaurant Owners</span>${icons.store}</div>
            <div class="stat-card-value">${ownerUsers.pagination?.total ?? 0}</div>
            <div class="stat-card-sub">${approvedRest.pagination?.total ?? 0} approved · ${rejectedRest.pagination?.total ?? 0} rejected</div>
          </div>
          <div class="stat-card">
            <div class="stat-card-top"><span>Pending Restaurants</span>${icons.clock}</div>
            <div class="stat-card-value" style="color:var(--color-accent);">${pendingRest.pagination?.total ?? 0}</div>
            <div class="stat-card-sub"><a href="#/admin/restaurants">Review applications →</a></div>
          </div>
          <div class="stat-card">
            <div class="stat-card-top"><span>Pending Verifications</span>${icons.shield}</div>
            <div class="stat-card-value" style="color:var(--color-accent);">${pendingVer.pagination?.total ?? 0}</div>
            <div class="stat-card-sub"><a href="#/admin/verifications">Review ID queue →</a></div>
          </div>
        </div>

        <div class="alert alert-info mb-6 flex justify-between items-center flex-wrap gap-3">
          <div class="text-sm">
            <strong>Platform Maintenance & Monitoring Note:</strong>
            Reservation/order/payment totals across all restaurants are not exposed as a platform-wide aggregate endpoint in the current backend (see Integration Audit). You can monitor live transaction mutations in <a href="#/admin/audit-logs" class="font-semibold">Audit Logs</a> or inspect specific UUIDs under <a href="#/admin/interventions" class="font-semibold">Emergency & Moderation</a>.
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-expire-pending">Expire Stale Pending Reservations</button>
        </div>

        <div class="two-col-layout">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Pending Customer Verifications</h3>
              <a href="#/admin/verifications" class="btn btn-secondary btn-sm">Open Queue</a>
            </div>
            <div class="card-body">
              ${
                (pendingVer.verifications || []).length === 0
                  ? emptyState('Queue clear', 'No pending customer identity verifications.')
                  : (pendingVer.verifications || [])
                      .map(
                        (v) => `
                      <div class="flex justify-between items-center gap-2 mb-3" style="padding-bottom:0.65rem;border-bottom:1px solid var(--color-border);">
                        <div>
                          <div class="font-semibold text-sm">${escapeHtml(v.first_name)} ${escapeHtml(v.last_name)}</div>
                          <div class="text-xs text-muted">${escapeHtml(v.document_type || 'ID')} · ${formatDateTime(v.created_at)}</div>
                        </div>
                        ${statusBadge(v.status)}
                      </div>
                    `
                      )
                      .join('')
              }
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Recent Platform Activity (Audit Log)</h3>
              <a href="#/admin/audit-logs" class="btn btn-secondary btn-sm">Full Log</a>
            </div>
            <div class="card-body">
              ${
                (recentAudits.audit_logs || []).length === 0
                  ? emptyState('No audit logs yet', 'Database changes to users, restaurants, reservations, orders, and payments are logged automatically.')
                  : (recentAudits.audit_logs || [])
                      .map(
                        (a) => `
                      <div class="flex justify-between items-center gap-2 mb-2 text-sm" style="padding-bottom:0.5rem;border-bottom:1px solid var(--color-border);">
                        <div>
                          <span class="badge badge-neutral">${escapeHtml(a.operation)}</span>
                          <strong style="margin-left:0.35rem;">${escapeHtml(a.table_name)}</strong>
                          <span class="mono text-xs text-muted">${escapeHtml((a.record_id || '').slice(0, 8))}</span>
                        </div>
                        <span class="text-xs text-muted">${formatDateTime(a.changed_at)}</span>
                      </div>
                    `
                      )
                      .join('')
              }
            </div>
          </div>
        </div>
      `;

      stage.querySelector('#btn-expire-pending')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Expire Stale Pending Reservations',
          message:
            'Cancel all unconfirmed PENDING reservations older than the configured platform expiry policy window?',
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
  });
}

// 2. Customer Verification Management
export function renderAdminVerificationsPage(root) {
  let statusFilter = 'PENDING';
  mountAdmin(root, 'Customer Identity Verifications', '#/admin/verifications', async (stage) => {
    async function load() {
      stage.innerHTML = loadingState('Loading verification records…');
      try {
        const data = await adminService.listVerifications({
          status: statusFilter || undefined,
          page: 1,
          limit: 50,
        });
        const list = data.verifications || [];

        stage.innerHTML = `
          <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
            <div class="flex gap-2 flex-wrap">
              ${['PENDING', 'APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED', '']
                .map(
                  (st) =>
                    `<button type="button" class="btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-secondary'}" data-vf="${st}">${st ? st.replace(/_/g, ' ') : 'All'}</button>`
                )
                .join('')}
            </div>
            <span class="text-sm text-muted">${data.pagination?.total ?? list.length} record(s)</span>
          </div>

          <div class="card">
            <div class="table-wrap">
              ${
                list.length === 0
                  ? emptyState('No verification records', 'No customer identity verifications match this filter.')
                  : `<table class="data-table">
                      <thead>
                        <tr>
                          <th>Customer</th>
                          <th>Document</th>
                          <th>Submitted</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${list
                          .map(
                            (v) => `
                          <tr>
                            <td>
                              <div class="font-semibold">${escapeHtml(v.first_name)} ${escapeHtml(v.last_name)}</div>
                              <div class="text-xs text-muted">${escapeHtml(v.email || v.mobile_number || '')}</div>
                            </td>
                            <td>
                              <div class="text-sm font-semibold">${escapeHtml(v.document_type || '—')}</div>
                              <div class="text-xs text-muted">${escapeHtml(v.original_filename || '')}</div>
                            </td>
                            <td class="text-xs text-muted">${formatDateTime(v.created_at)}</td>
                            <td>
                              ${statusBadge(v.status)}
                              ${v.review_remarks ? `<div class="text-xs text-muted mt-1">${escapeHtml(v.review_remarks)}</div>` : ''}
                            </td>
                            <td>
                              <div class="flex gap-2 flex-wrap">
                                ${
                                  v.document_download_url
                                    ? `<button type="button" class="btn btn-secondary btn-sm" data-v-doc="${escapeHtml(v.document_download_url)}" data-name="${escapeHtml(v.original_filename || 'id-document')}">Preview ID</button>`
                                    : ''
                                }
                                ${
                                  v.status === 'PENDING'
                                    ? `<button type="button" class="btn btn-primary btn-sm" data-v-rev="${escapeHtml(v.verification_record_id)}" data-cust="${escapeHtml(`${v.first_name} ${v.last_name}`)}">Review</button>`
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
              bodyHtml: `
                <form id="vrev-form" class="flex-col gap-3">
                  <div class="form-group">
                    <label class="form-label">Decision <span class="req">*</span></label>
                    <select name="status" class="select">
                      <option value="APPROVED">APPROVE Customer Identity</option>
                      <option value="RESUBMISSION_REQUIRED">REQUEST RESUBMISSION</option>
                      <option value="REJECTED">REJECT Verification</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Remarks (required >=5 chars for Reject / Resubmission)</label>
                    <textarea name="review_remarks" class="textarea" placeholder="Clear government ID / or reason for rejection…"></textarea>
                  </div>
                  <div id="vrev-err"></div>
                  <div class="flex justify-end gap-2">
                    <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                    <button type="submit" class="btn btn-primary">Submit Decision</button>
                  </div>
                </form>
              `,
              onMount(el) {
                el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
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
  });
}

// 3. Restaurant Approval Management
export function renderAdminRestaurantsPage(root) {
  let statusFilter = '';
  let searchQ = '';

  mountAdmin(root, 'Restaurant Approvals & Governance', '#/admin/restaurants', async (stage) => {
    async function load() {
      stage.innerHTML = loadingState('Loading restaurant applications…');
      try {
        const data = await adminService.listRestaurants({
          status: statusFilter || undefined,
          q: searchQ || undefined,
          page: 1,
          limit: 50,
        });
        const list = data.restaurants || [];

        stage.innerHTML = `
          <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
            <div class="flex gap-2 flex-wrap">
              ${['', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE']
                .map(
                  (st) =>
                    `<button type="button" class="btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-secondary'}" data-arf="${st}">${st || 'All'}</button>`
                )
                .join('')}
            </div>
            <form id="ar-search-form" class="flex gap-2">
              <input id="ar-q" class="input" style="width:220px;" placeholder="Search restaurant…" value="${escapeHtml(searchQ)}" />
              <button type="submit" class="btn btn-secondary btn-sm">Search</button>
            </form>
          </div>

          <div class="card">
            <div class="table-wrap">
              ${
                list.length === 0
                  ? emptyState('No restaurants found', 'No restaurant registrations match this filter.')
                  : `<table class="data-table">
                      <thead>
                        <tr>
                          <th>Restaurant</th>
                          <th>Owner</th>
                          <th>Location</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${list
                          .map(
                            (r) => `
                          <tr>
                            <td>
                              <div class="font-semibold">${escapeHtml(r.restaurant_name)}</div>
                              <div class="text-xs text-muted">${formatDateTime(r.created_at)}</div>
                            </td>
                            <td>
                              <div class="text-sm">${escapeHtml(r.owner_name)}</div>
                              <div class="text-xs text-muted">${escapeHtml(r.owner_email || '')}</div>
                            </td>
                            <td class="text-sm">${escapeHtml([r.address_line, r.barangay, r.city].filter(Boolean).join(', '))}</td>
                            <td>
                              ${statusBadge(r.status)}
                              ${r.rejection_reason ? `<div class="text-xs text-muted mt-1">${escapeHtml(r.rejection_reason)}</div>` : ''}
                            </td>
                            <td>
                              <div class="flex gap-2 flex-wrap">
                                <button type="button" class="btn btn-secondary btn-sm" data-ar-docs="${escapeHtml(r.restaurant_id)}" data-name="${escapeHtml(r.restaurant_name)}">Permits</button>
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
                  ? emptyState('No business permits uploaded', 'The restaurant owner has not uploaded permits yet.')
                  : docs
                      .map(
                        (d) => `
                    <div class="flex justify-between items-center gap-2 mb-3" style="padding-bottom:0.6rem;border-bottom:1px solid var(--color-border);">
                      <div>
                        <div class="font-semibold text-sm">${escapeHtml(d.document_type)}</div>
                        <div class="text-xs text-muted">${escapeHtml(d.original_filename || '')} · ${formatDateTime(d.uploaded_at)}</div>
                      </div>
                      <button type="button" class="btn btn-primary btn-sm" data-open-pdoc="${escapeHtml(d.download_url)}" data-fn="${escapeHtml(d.original_filename || d.document_type)}">Preview Permit</button>
                    </div>
                  `
                      )
                      .join('');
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
              bodyHtml: `
                <form id="ard-form" class="flex-col gap-3">
                  <div class="form-group">
                    <label class="form-label">Decision <span class="req">*</span></label>
                    <select name="decision" class="select">
                      <option value="APPROVED">APPROVED (Make Public)</option>
                      <option value="REJECTED">REJECTED</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                      <option value="REACTIVATED">REACTIVATED</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Remarks (required >=5 chars for Reject / Suspend)</label>
                    <textarea name="remarks" class="textarea" placeholder="Documented decision remarks…"></textarea>
                  </div>
                  <div id="ard-err"></div>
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
  });
}

// 4. User Account Management
export function renderAdminUsersPage(root) {
  let roleFilter = '';
  let searchQ = '';

  mountAdmin(root, 'User Account Management', '#/admin/users', async (stage) => {
    async function load() {
      stage.innerHTML = loadingState('Loading user accounts…');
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
          <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
            <div class="flex gap-2 flex-wrap">
              ${['', 'CUSTOMER', 'RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF', 'SYSTEM_ADMIN']
                .map(
                  (r) =>
                    `<button type="button" class="btn btn-sm ${roleFilter === r ? 'btn-primary' : 'btn-secondary'}" data-urf="${r}">${r ? r.replace(/_/g, ' ') : 'All Roles'}</button>`
                )
                .join('')}
            </div>
            <form id="u-search-form" class="flex gap-2">
              <input id="u-q" class="input" style="width:220px;" placeholder="Name, email, mobile…" value="${escapeHtml(searchQ)}" />
              <button type="submit" class="btn btn-secondary btn-sm">Search</button>
            </form>
          </div>

          <div class="card">
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Last Login</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${users
                    .map(
                      (u) => `
                    <tr>
                      <td>
                        <div class="font-semibold">${escapeHtml(u.first_name)} ${escapeHtml(u.last_name)}</div>
                        <div class="text-xs text-muted">${escapeHtml(u.email || '')} ${u.mobile_number ? `· ${escapeHtml(u.mobile_number)}` : ''}</div>
                      </td>
                      <td><span class="badge badge-primary">${escapeHtml(u.role.replace(/_/g, ' '))}</span></td>
                      <td>${statusBadge(u.is_active ? 'ACTIVE' : 'INACTIVE')}</td>
                      <td class="text-xs text-muted">${formatDateTime(u.last_login_at)}</td>
                      <td>
                        ${
                          u.user_id === myId
                            ? `<span class="text-xs text-muted">Current Admin</span>`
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
              </table>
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
              title: `${next ? 'Activate' : 'Deactivate'} Account`,
              message: `Are you sure you want to ${next ? 'activate' : 'deactivate'} ${b.dataset.name}?`,
              confirmLabel: next ? 'Activate' : 'Deactivate',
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
  });
}

// 5. Emergency Administrative Cancellation & Review Moderation
export function renderAdminInterventionsPage(root) {
  mountAdmin(root, 'Emergency Interventions & Review Moderation', '#/admin/interventions', async (stage) => {
    const pubRest = await restaurantService.listPublic({ page: 1, limit: 50 }).catch(() => ({ restaurants: [] }));
    const restaurants = pubRest.restaurants || [];

    stage.innerHTML = `
      <div class="two-col-layout">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Emergency Administrative Cancellation</h3>
            <span class="badge badge-danger">Exceptional Action</span>
          </div>
          <div class="card-body flex-col gap-4">
            <div class="alert alert-danger text-sm">
              <span><strong>Warning:</strong> This invokes <code>sp_admin_emergency_cancel</code> for confirmed reservations or accepted orders (CONFIRMED, PREPARING, READY, OUT_FOR_DELIVERY). Both customer and restaurant are notified and the reason is permanently recorded in the audit log.</span>
            </div>

            <form id="em-lookup-form" class="flex-col gap-3">
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label">Target Type <span class="req">*</span></label>
                  <select id="em-target" class="select">
                    <option value="RESERVATION">Confirmed Reservation</option>
                    <option value="ORDER">Accepted Order</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Record UUID <span class="req">*</span></label>
                  <input id="em-id" class="input mono" required placeholder="Paste reservation_id or order_id UUID" />
                </div>
              </div>
              <button type="submit" class="btn btn-secondary btn-sm">1. Lookup & Verify Transaction Details</button>
            </form>

            <div id="em-preview"></div>

            <form id="em-exec-form" class="flex-col gap-3">
              <div class="form-group">
                <label class="form-label">Mandatory Emergency Reason (min 5 chars) <span class="req">*</span></label>
                <textarea id="em-reason" class="textarea" required minlength="5" placeholder="Document the emergency reason (e.g. severe weather advisory, restaurant safety closure)…"></textarea>
              </div>
              <div id="em-err"></div>
              <button type="submit" class="btn btn-danger">2. Execute Emergency Cancellation</button>
            </form>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">Review Moderation</h3></div>
          <div class="card-body flex-col gap-4">
            <div class="form-group">
              <label class="form-label">Browse Restaurant Reviews</label>
              <div class="flex gap-2">
                <select id="mod-rest-sel" class="select">
                  <option value="">— Select Approved Restaurant —</option>
                  ${restaurants
                    .map((r) => `<option value="${escapeHtml(r.restaurant_id)}">${escapeHtml(r.restaurant_name)}</option>`)
                    .join('')}
                </select>
                <button type="button" class="btn btn-secondary btn-sm" id="mod-load-rev">Load</button>
              </div>
            </div>
            <div id="mod-rev-list"></div>

            <hr style="border:none;border-top:1px solid var(--color-border);" />

            <form id="mod-direct-form" class="flex-col gap-3">
              <h4 class="text-sm font-bold">Moderate Review by UUID</h4>
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label">Review Type</label>
                  <select name="review_type" id="mod-type" class="select">
                    <option value="RESTAURANT">RESTAURANT</option>
                    <option value="FOOD">FOOD</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">New Status</label>
                  <select name="status" class="select">
                    <option value="HIDDEN">HIDDEN</option>
                    <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                    <option value="VISIBLE">VISIBLE</option>
                  </select>
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Review UUID <span class="req">*</span></label>
                <input name="review_id" id="mod-rev-id" class="input mono" required placeholder="restaurant_review_id or food_review_id" />
              </div>
              <div class="form-group">
                <label class="form-label">Moderation Reason (min 5 chars) <span class="req">*</span></label>
                <textarea name="reason" class="textarea" required minlength="5"></textarea>
              </div>
              <div id="mod-err"></div>
              <button type="submit" class="btn btn-primary">Apply Moderation Decision</button>
            </form>
          </div>
        </div>
      </div>
    `;

    stage.querySelector('#em-lookup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const target = stage.querySelector('#em-target').value;
      const id = stage.querySelector('#em-id').value.trim();
      const preview = stage.querySelector('#em-preview');
      preview.innerHTML = loadingState('Looking up record…');
      try {
        if (target === 'RESERVATION') {
          const d = await reservationService.getDetail(id);
          const r = d.reservation;
          preview.innerHTML = `
            <div class="card" style="background:var(--color-surface-muted);">
              <div class="card-body text-sm">
                <div class="flex justify-between"><strong>${escapeHtml(r.restaurant_name)} — Table ${escapeHtml(r.table_code)}</strong>${statusBadge(r.status)}</div>
                <div>Customer: ${escapeHtml(r.customer_name)} · Guests: ${r.guest_count}</div>
                <div class="text-xs text-muted">${formatDateTime(r.starts_at)} – ${formatDateTime(r.ends_at)}</div>
              </div>
            </div>
          `;
        } else {
          const d = await orderService.getDetail(id);
          const o = d.order;
          preview.innerHTML = `
            <div class="card" style="background:var(--color-surface-muted);">
              <div class="card-body text-sm">
                <div class="flex justify-between"><strong>Order #${escapeHtml(o.order_number)} — ${escapeHtml(o.restaurant_name)}</strong>${statusBadge(o.status)}</div>
                <div>Customer: ${escapeHtml(o.customer_name)} · Total: ${formatCurrency(o.total_amount)}</div>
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
      errBox.innerHTML = '';

      const ok = await confirmDialog({
        title: 'Confirm Emergency Administrative Cancellation',
        message: `Permanently cancel ${target} (${record_id}) with reason: "${reason}"?`,
        confirmLabel: 'Confirm Emergency Cancel',
        danger: true,
      });
      if (!ok) return;

      try {
        const res = await adminService.emergencyCancel({ target, record_id, reason });
        showToast(`${target} cancelled via administrative emergency intervention.`, 'success');
        stage.querySelector('#em-preview').innerHTML = `<div class="alert alert-success">Cancelled cleanly. Current status: <strong>${escapeHtml(res.record?.status)}</strong>.</div>`;
        stage.querySelector('#em-reason').value = '';
      } catch (err) {
        errBox.innerHTML = errorState(err.message);
      }
    });

    stage.querySelector('#mod-load-rev')?.addEventListener('click', async () => {
      const restId = stage.querySelector('#mod-rest-sel').value;
      const box = stage.querySelector('#mod-rev-list');
      if (!restId) return;
      box.innerHTML = loadingState('Loading reviews…');
      try {
        const data = await reviewService.listRestaurantReviews(restId, { page: 1, limit: 15 });
        const revs = data.reviews || [];
        if (revs.length === 0) {
          box.innerHTML = `<p class="text-sm text-muted">No visible reviews for this restaurant.</p>`;
          return;
        }
        box.innerHTML = revs
          .map(
            (rv) => `
          <div class="flex justify-between items-center gap-2 mb-2 text-xs" style="padding-bottom:0.4rem;border-bottom:1px solid var(--color-border);">
            <div>
              <strong>${escapeHtml(rv.customer_name)}</strong> (${rv.rating}/5): ${escapeHtml((rv.review_text || '').slice(0, 70))}
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-pick-rev="${escapeHtml(rv.restaurant_review_id)}">Select</button>
          </div>
        `
          )
          .join('');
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
  });
}

// 6. Audit Logs Viewer
export function renderAdminAuditLogsPage(root) {
  let tableFilter = '';
  let opFilter = '';
  let page = 1;

  mountAdmin(root, 'Platform Audit Logs', '#/admin/audit-logs', async (stage) => {
    async function load() {
      stage.innerHTML = loadingState('Loading audit logs…');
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
          <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
            <div class="flex gap-2 flex-wrap">
              <select id="al-table" class="select" style="width:auto;">
                <option value="">All Audited Tables</option>
                ${['users', 'restaurants', 'reservations', 'orders', 'payments']
                  .map((t) => `<option value="${t}" ${tableFilter === t ? 'selected' : ''}>${t}</option>`)
                  .join('')}
              </select>
              <select id="al-op" class="select" style="width:auto;">
                <option value="">All Operations</option>
                ${['INSERT', 'UPDATE', 'DELETE']
                  .map((o) => `<option value="${o}" ${opFilter === o ? 'selected' : ''}>${o}</option>`)
                  .join('')}
              </select>
            </div>
            <span class="text-sm text-muted">${total} audit event(s)</span>
          </div>

          <div class="card">
            <div class="table-wrap">
              ${
                logs.length === 0
                  ? emptyState('No audit events found', 'Try clearing your filters.')
                  : `<table class="data-table">
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>Table</th>
                          <th>Op</th>
                          <th>Record ID</th>
                          <th>Actor (app.user_id)</th>
                          <th>Payload</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${logs
                          .map(
                            (l) => `
                          <tr>
                            <td class="text-xs text-muted">${formatDateTime(l.changed_at)}</td>
                            <td class="font-semibold">${escapeHtml(l.table_name)}</td>
                            <td><span class="badge badge-neutral">${escapeHtml(l.operation)}</span></td>
                            <td class="mono text-xs">${escapeHtml((l.record_id || '').slice(0, 14))}…</td>
                            <td class="mono text-xs">${escapeHtml(l.changed_by ? `${l.changed_by.slice(0, 14)}…` : 'system / public')}</td>
                            <td>
                              <button type="button" class="btn btn-secondary btn-sm" data-audit-json="${l.audit_log_id}">Inspect JSON</button>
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

          <div class="pagination-bar">
            <span class="text-sm text-muted">Page ${page} of ${totalPages}</span>
            <div class="flex gap-2">
              <button type="button" class="btn btn-secondary btn-sm" id="al-prev" ${page <= 1 ? 'disabled' : ''}>Previous</button>
              <button type="button" class="btn btn-secondary btn-sm" id="al-next" ${page >= totalPages ? 'disabled' : ''}>Next</button>
            </div>
          </div>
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
                <div class="form-grid">
                  <div>
                    <h4 class="text-sm font-bold mb-2">Old Data</h4>
                    <pre class="mono" style="background:var(--color-surface-muted);padding:0.75rem;border-radius:8px;overflow:auto;max-height:55vh;font-size:0.75rem;">${escapeHtml(JSON.stringify(log.old_data, null, 2))}</pre>
                  </div>
                  <div>
                    <h4 class="text-sm font-bold mb-2">New Data</h4>
                    <pre class="mono" style="background:var(--color-surface-muted);padding:0.75rem;border-radius:8px;overflow:auto;max-height:55vh;font-size:0.75rem;">${escapeHtml(JSON.stringify(log.new_data, null, 2))}</pre>
                  </div>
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
  });
}
