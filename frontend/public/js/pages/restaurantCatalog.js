import { escapeHtml } from '../core/dom.js';
import { DAY_NAMES, formatCurrency, formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { menuService } from '../services/menuService.js';
import { orderService } from '../services/orderService.js';
import { restaurantService } from '../services/restaurantService.js';
import { tableService } from '../services/tableService.js';
import { emptyState, errorState, statusBadge } from '../components/badges.js';
import { closeModal, confirmDialog, openModal, openSecureDocumentModal } from '../components/modal.js';
import { bindFilePreview, hydrateSecureImages, secureImageTag } from '../components/secureMedia.js';
import { showToast } from '../components/toast.js';
import { getRolePrefix, mountRestaurantWorkspace } from './restaurantDashboard.js';

// 1. Restaurant Profile, Images & Business Permits (Owner & Manager)
export function renderRestaurantProfilePage(root) {
  const role = store.state.user?.role;
  const isOwner = role === 'RESTAURANT_OWNER';
  const prefix = getRolePrefix(role);
  mountRestaurantWorkspace(root, {
    sectionTitle: isOwner ? 'Profile, Images & Permits' : 'Profile & Photos',
    activeRoute: `#/${prefix}/profile`,
    async renderBody(stage, restaurant) {
      async function load() {
        try {
          const [detail, docsData] = await Promise.all([
            restaurantService.getDetail(restaurant.restaurant_id),
            isOwner
              ? restaurantService.listBusinessDocuments(restaurant.restaurant_id)
              : Promise.resolve({ business_documents: [] }),
          ]);
          const r = detail.restaurant;
          const images = detail.images || [];
          const docs = docsData.business_documents || [];

          stage.innerHTML = `
            <div class="two-col-layout">
              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Restaurant Profile Details</h2>
                    <p class="card-subtitle">Displayed publicly once your restaurant is approved.</p>
                  </div>
                  ${statusBadge(r.status)}
                </div>
                <div class="card-body">
                  <form id="edit-rest-form" class="flex-col gap-4">
                    <div class="form-group">
                      <label class="form-label" for="er-name">Restaurant Name <span class="req">*</span></label>
                      <input id="er-name" name="restaurant_name" class="input" required value="${escapeHtml(r.restaurant_name)}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="er-desc">Description</label>
                      <textarea id="er-desc" name="description" class="textarea">${escapeHtml(r.description || '')}</textarea>
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label" for="er-contact">Contact Number</label>
                        <input id="er-contact" name="contact_number" type="tel" class="input" value="${escapeHtml(r.contact_number || '')}" />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="er-email">Business Email</label>
                        <input id="er-email" name="email" type="email" class="input" value="${escapeHtml(r.email || '')}" />
                      </div>
                    </div>
                    <hr class="divider" />
                    <div class="form-group">
                      <label class="form-label" for="er-addr">Street / Address Line <span class="req">*</span></label>
                      <input id="er-addr" name="address_line" class="input" required value="${escapeHtml(r.address_line)}" />
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label" for="er-brgy">Barangay</label>
                        <input id="er-brgy" name="barangay" class="input" value="${escapeHtml(r.barangay || '')}" />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="er-city">City</label>
                        <input id="er-city" name="city" class="input" value="${escapeHtml(r.city)}" />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="er-prov">Province</label>
                        <input id="er-prov" name="province" class="input" value="${escapeHtml(r.province)}" />
                      </div>
                    </div>
                    <div id="edit-rest-err" aria-live="assertive"></div>
                    <div class="flex justify-end">
                      <button type="submit" class="btn btn-primary">Save Restaurant Profile</button>
                    </div>
                  </form>
                </div>
              </section>

              <div class="flex-col gap-5">
                <section class="card">
                  <div class="card-header">
                    <div>
                      <h2 class="card-title">Cover &amp; Gallery Photos (${images.length})</h2>
                      <p class="card-subtitle">High-quality images improve diner confidence.</p>
                    </div>
                  </div>
                  <div class="card-body">
                    <form id="rest-img-form" class="flex-col gap-3 mb-5">
                      <div class="form-grid">
                        <div class="form-group">
                          <label class="form-label" for="ri-type">Image Type</label>
                          <select id="ri-type" name="image_type" class="select">
                            <option value="COVER">Cover Photo</option>
                            <option value="GALLERY">Gallery Photo</option>
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label" for="ri-cap">Caption</label>
                          <input id="ri-cap" name="caption" class="input" placeholder="Optional caption" />
                        </div>
                      </div>
                      <div class="upload-box">
                        <label class="form-label" for="rest-img-file">Choose Image (PNG, JPG, WEBP)</label>
                        <input id="rest-img-file" type="file" accept="image/png,image/jpeg,image/webp" required />
                        <div id="rest-img-preview" class="flex-col gap-2"></div>
                      </div>
                      <button type="submit" class="btn btn-secondary btn-sm" style="align-self:flex-start;">${icons.upload}<span>Upload Photo</span></button>
                    </form>

                    ${
                      images.length === 0
                        ? `<p class="text-sm text-muted">No photos uploaded yet.</p>`
                        : `<div class="gallery-grid">
                            ${images
                              .map(
                                (img) => `
                              <div class="gallery-tile">
                                <div class="gallery-tile-media">${secureImageTag(img.url, img.caption || r.restaurant_name)}</div>
                                <div class="flex justify-between items-center" style="padding:0.45rem 0.55rem;">
                                  <span class="badge badge-neutral" style="font-size:0.65rem;">${escapeHtml(img.image_type)}</span>
                                  <button type="button" class="btn btn-ghost btn-sm" style="color:var(--color-danger);padding:2px 6px;min-block-size:28px;" data-del-img="${escapeHtml(img.restaurant_image_id)}" aria-label="Remove photo">&times;</button>
                                </div>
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
                    <div>
                      <h2 class="card-title">Private Business Permits${isOwner ? ` (${docs.length})` : ''}</h2>
                      <p class="card-subtitle">Restricted to the Restaurant Owner and System Administrators.</p>
                    </div>
                  </div>
                  <div class="card-body">
                    ${
                      !isOwner
                        ? `<div class="alert alert-info text-sm"><span class="alert-icon">${icons.shield}</span><div>Business permits and legal registration files are confidential and can only be viewed or uploaded by the <strong>Restaurant Owner</strong>.</div></div>`
                        : `<form id="rest-doc-form" class="flex-col gap-3 mb-5">
                      <div class="form-grid">
                        <div class="form-group">
                          <label class="form-label" for="rd-type">Document Type</label>
                          <select id="rd-type" name="document_type" class="select">
                            <option value="MAYORS_PERMIT">Mayor's Permit</option>
                            <option value="DTI_REGISTRATION">DTI / SEC Registration</option>
                            <option value="SANITARY_PERMIT">Sanitary Permit</option>
                            <option value="BIR_COR">BIR COR</option>
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label" for="rest-doc-file">File (PNG, JPG, PDF)</label>
                          <div class="upload-box" style="padding:0.55rem;">
                            <input id="rest-doc-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" required />
                          </div>
                        </div>
                      </div>
                      <button type="submit" class="btn btn-secondary btn-sm" style="align-self:flex-start;">${icons.upload}<span>Upload Business Document</span></button>
                    </form>

                    ${
                      docs.length === 0
                        ? `<p class="text-sm text-muted">No business permits uploaded yet.</p>`
                        : `<div class="list-stack">
                            ${docs
                              .map(
                                (d) => `
                              <div class="list-row">
                                <div>
                                  <div class="text-sm font-semibold flex items-center gap-2">
                                    <span>${escapeHtml(d.document_type.replace(/_/g, ' '))}</span>
                                    ${d.is_current ? '<span class="badge badge-primary">Current</span>' : ''}
                                  </div>
                                  <div class="text-xs text-muted mt-1">${escapeHtml(d.original_filename || '')} · ${formatDateTime(d.uploaded_at)}</div>
                                </div>
                                <button type="button" class="btn btn-secondary btn-sm" data-view-bdoc="${escapeHtml(d.download_url)}" data-name="${escapeHtml(d.original_filename || d.document_type)}">Preview</button>
                              </div>
                            `
                              )
                              .join('')}
                          </div>`
                    }`
                    }
                  </div>
                </section>
              </div>
            </div>
          `;

          hydrateSecureImages(stage);
          bindFilePreview(stage.querySelector('#rest-img-file'), stage.querySelector('#rest-img-preview'));

          stage.querySelector('#edit-rest-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
              await restaurantService.update(restaurant.restaurant_id, {
                restaurant_name: fd.get('restaurant_name').trim(),
                description: fd.get('description').trim() || null,
                contact_number: fd.get('contact_number').trim() || null,
                email: fd.get('email').trim() || null,
                address_line: fd.get('address_line').trim(),
                barangay: fd.get('barangay').trim() || null,
                city: fd.get('city').trim(),
                province: fd.get('province').trim(),
              });
              showToast('Restaurant profile saved.', 'success');
              load();
            } catch (err) {
              stage.querySelector('#edit-rest-err').innerHTML = errorState(err.message);
            }
          });

          stage.querySelector('#rest-img-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const file = stage.querySelector('#rest-img-file').files?.[0];
            if (!file) return;
            try {
              await restaurantService.uploadImage(restaurant.restaurant_id, {
                file,
                image_type: fd.get('image_type'),
                caption: fd.get('caption').trim(),
              });
              showToast('Photo uploaded!', 'success');
              load();
            } catch (err) {
              showToast(err.message, 'danger');
            }
          });

          stage.querySelectorAll('[data-del-img]').forEach((b) =>
            b.addEventListener('click', async () => {
              const ok = await confirmDialog({
                title: 'Remove Restaurant Photo',
                message: 'Are you sure you want to delete this photo from your public gallery?',
                confirmLabel: 'Remove Photo',
                danger: true,
              });
              if (!ok) return;
              try {
                await restaurantService.deleteImage(restaurant.restaurant_id, b.dataset.delImg);
                showToast('Photo removed.', 'info');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          stage.querySelector('#rest-doc-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const file = stage.querySelector('#rest-doc-file').files?.[0];
            if (!file) return;
            try {
              await restaurantService.uploadBusinessDocument(restaurant.restaurant_id, {
                document_type: fd.get('document_type'),
                file,
              });
              showToast('Business permit uploaded securely.', 'success');
              load();
            } catch (err) {
              showToast(err.message, 'danger');
            }
          });

          stage.querySelectorAll('[data-view-bdoc]').forEach((b) =>
            b.addEventListener('click', () =>
              openSecureDocumentModal({
                title: b.dataset.name,
                downloadUrl: b.dataset.viewBdoc,
                filename: b.dataset.name,
              })
            )
          );
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
  });
}

// 2. Operating Hours & Closures
export function renderRestaurantHoursPage(root) {
  const prefix = getRolePrefix(store.state.user?.role);
  mountRestaurantWorkspace(root, {
    sectionTitle: 'Operating Hours & Closures',
    activeRoute: `#/${prefix}/hours`,
    async renderBody(stage, restaurant) {
      async function load() {
        try {
          const [hoursData, closuresData] = await Promise.all([
            restaurantService.getOperatingHours(restaurant.restaurant_id),
            restaurantService.listClosures(restaurant.restaurant_id),
          ]);
          const byDay = new Map();
          for (const h of hoursData.operating_hours || []) {
            byDay.set(h.day_of_week, h);
          }
          const closures = closuresData.closures || [];

          stage.innerHTML = `
            <div class="two-col-layout">
              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Weekly Operating Schedule</h2>
                    <p class="card-subtitle">Controls public display and reservation availability checks.</p>
                  </div>
                </div>
                <div class="card-body">
                  <form id="hours-form" class="flex-col gap-3">
                    <div class="list-stack">
                      ${DAY_NAMES.map((dayName, idx) => {
                        const row = byDay.get(idx) || { opens_at: '09:00', closes_at: '21:00', is_closed: false };
                        return `
                          <div class="list-row">
                            <strong style="min-width:105px;" class="text-sm">${dayName}</strong>
                            <label class="flex items-center gap-2 text-sm">
                              <input type="checkbox" name="closed_${idx}" ${row.is_closed ? 'checked' : ''} />
                              <span>Closed</span>
                            </label>
                            <div class="flex items-center gap-2">
                              <label class="sr-only" for="open_${idx}">${dayName} opening time</label>
                              <input id="open_${idx}" type="time" class="input" style="width:132px;min-block-size:36px;" name="open_${idx}" value="${escapeHtml(String(row.opens_at).slice(0, 5))}" />
                              <span class="text-xs text-muted">to</span>
                              <label class="sr-only" for="close_${idx}">${dayName} closing time</label>
                              <input id="close_${idx}" type="time" class="input" style="width:132px;min-block-size:36px;" name="close_${idx}" value="${escapeHtml(String(row.closes_at).slice(0, 5))}" />
                            </div>
                          </div>
                        `;
                      }).join('')}
                    </div>
                    <div class="flex justify-end mt-3">
                      <button type="submit" class="btn btn-primary">Save Weekly Schedule</button>
                    </div>
                  </form>
                </div>
              </section>

              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Temporary Closures</h2>
                    <p class="card-subtitle">Block reservations during holidays, private events, or maintenance.</p>
                  </div>
                </div>
                <div class="card-body">
                  <form id="closure-form" class="flex-col gap-3 mb-5">
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label" for="cl-start">Starts At <span class="req">*</span></label>
                        <input id="cl-start" type="datetime-local" name="starts_at" class="input" required />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="cl-end">Ends At <span class="req">*</span></label>
                        <input id="cl-end" type="datetime-local" name="ends_at" class="input" required />
                      </div>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="cl-reason">Reason</label>
                      <input id="cl-reason" name="reason" class="input" placeholder="e.g. Private event, Maintenance, Holiday" />
                    </div>
                    <button type="submit" class="btn btn-secondary">Add Scheduled Closure</button>
                  </form>

                  <hr class="divider" />
                  <h3 class="card-title mb-3">Scheduled Closures (${closures.length})</h3>
                  ${
                    closures.length === 0
                      ? `<p class="text-sm text-muted">No temporary closures scheduled.</p>`
                      : `<div class="list-stack">
                          ${closures
                            .map(
                              (c) => `
                            <div class="list-row">
                              <div>
                                <div class="text-sm font-semibold">${formatDateTime(c.starts_at)} – ${formatDateTime(c.ends_at)}</div>
                                <div class="text-xs text-muted mt-1">${escapeHtml(c.reason || 'No reason provided')}</div>
                              </div>
                              <button type="button" class="btn btn-danger-outline btn-sm" data-del-closure="${escapeHtml(c.closure_id)}">Remove</button>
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

          stage.querySelector('#hours-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const hours = DAY_NAMES.map((_, idx) => ({
              day_of_week: idx,
              opens_at: fd.get(`open_${idx}`) || '09:00',
              closes_at: fd.get(`close_${idx}`) || '21:00',
              is_closed: fd.get(`closed_${idx}`) === 'on',
            }));
            try {
              await restaurantService.replaceOperatingHours(restaurant.restaurant_id, hours);
              showToast('Operating hours saved.', 'success');
              load();
            } catch (err) {
              showToast(err.message, 'danger');
            }
          });

          stage.querySelector('#closure-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
              await restaurantService.createClosure(restaurant.restaurant_id, {
                starts_at: new Date(fd.get('starts_at')).toISOString(),
                ends_at: new Date(fd.get('ends_at')).toISOString(),
                reason: fd.get('reason').trim() || null,
              });
              showToast('Scheduled closure added.', 'success');
              load();
            } catch (err) {
              showToast(err.message, 'danger');
            }
          });

          stage.querySelectorAll('[data-del-closure]').forEach((b) =>
            b.addEventListener('click', async () => {
              const ok = await confirmDialog({
                title: 'Remove Scheduled Closure',
                message: 'Remove this temporary closure so customers can book tables during this period?',
                confirmLabel: 'Remove Closure',
                danger: true,
              });
              if (!ok) return;
              try {
                await restaurantService.deleteClosure(restaurant.restaurant_id, b.dataset.delClosure);
                showToast('Closure removed.', 'info');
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
  });
}

// 3. Tables Management
export function renderRestaurantTablesPage(root) {
  const prefix = getRolePrefix(store.state.user?.role);
  mountRestaurantWorkspace(root, {
    sectionTitle: 'Table Management',
    activeRoute: `#/${prefix}/tables`,
    async renderBody(stage, restaurant) {
      async function load() {
        try {
          const data = await tableService.list(restaurant.restaurant_id, { include_inactive: 'true' });
          const tables = data.tables || [];

          stage.innerHTML = `
            <div class="filter-bar">
              <p class="text-sm text-secondary">Configure tables, seat capacities, and actual photos that customers choose from during reservation.</p>
              <button type="button" class="btn btn-primary" id="btn-add-table">${icons.plus}<span>Add Table</span></button>
            </div>

            ${
              tables.length === 0
                ? `<div class="card">${emptyState('No tables configured', 'Add at least one active table so customers can reserve dine-in seating.', '', icons.table)}</div>`
                : `<div class="entity-grid">
                    ${tables
                      .map(
                        (t) => `
                      <article class="card flex-col">
                        <div class="card-media" style="aspect-ratio:16/9;">
                          ${
                            t.images?.[0]?.url
                              ? secureImageTag(t.images[0].url, `Table ${t.table_code}`)
                              : `<div class="card-media-placeholder">${icons.table}<span>Table ${escapeHtml(t.table_code)}</span></div>`
                          }
                          <div class="card-media-overlay">
                            ${t.table_type ? `<span class="badge badge-neutral" style="background:rgba(255,255,255,0.92);">${escapeHtml(t.table_type)}</span>` : '<span></span>'}
                            ${statusBadge(t.is_active ? 'ACTIVE' : 'INACTIVE')}
                          </div>
                        </div>
                        <div class="card-body flex-col gap-2 flex-1">
                          <div class="flex justify-between items-center gap-2">
                            <h3 class="card-title">Table ${escapeHtml(t.table_code)}</h3>
                            <span class="badge badge-primary">Seats ${t.capacity}</span>
                          </div>
                          <p class="text-xs text-muted">${escapeHtml(t.description || 'No description provided.')}</p>
                          <div class="flex gap-2 flex-wrap mt-auto" style="padding-top:0.75rem;border-top:1px solid var(--color-border);">
                            <button type="button" class="btn btn-secondary btn-sm" data-edit-table="${escapeHtml(t.table_id)}">Edit</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-img-table="${escapeHtml(t.table_id)}" data-code="${escapeHtml(t.table_code)}">${icons.upload}<span>Photo</span></button>
                            ${
                              t.is_active
                                ? `<button type="button" class="btn btn-danger-outline btn-sm" data-deact-table="${escapeHtml(t.table_id)}" data-code="${escapeHtml(t.table_code)}">Deactivate</button>`
                                : `<button type="button" class="btn btn-primary btn-sm" data-react-table="${escapeHtml(t.table_id)}">Reactivate</button>`
                            }
                          </div>
                        </div>
                      </article>
                    `
                      )
                      .join('')}
                  </div>`
            }
          `;

          hydrateSecureImages(stage);

          function openTableModal(existing = null) {
            openModal({
              title: existing ? `Edit Table ${existing.table_code}` : 'Add Restaurant Table',
              size: 'sm',
              bodyHtml: `
                <form id="table-modal-form" class="flex-col gap-3">
                  <div class="form-grid">
                    <div class="form-group">
                      <label class="form-label" for="tm-code">Table Code <span class="req">*</span></label>
                      <input id="tm-code" name="table_code" class="input" required value="${escapeHtml(existing?.table_code || '')}" placeholder="e.g. T1, VIP-2" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="tm-cap">Seat Capacity <span class="req">*</span></label>
                      <input id="tm-cap" name="capacity" type="number" min="1" max="50" class="input tabular-nums" required value="${existing?.capacity || 4}" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="tm-type">Table Type</label>
                    <input id="tm-type" name="table_type" class="input" value="${escapeHtml(existing?.table_type || '')}" placeholder="e.g. WINDOW, OUTDOOR, VIP, INDOOR" />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="tm-desc">Description</label>
                    <textarea id="tm-desc" name="description" class="textarea">${escapeHtml(existing?.description || '')}</textarea>
                  </div>
                  <div id="tm-err" aria-live="assertive"></div>
                  <div class="flex justify-end gap-2">
                    <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                    <button type="submit" class="btn btn-primary">${existing ? 'Save Changes' : 'Create Table'}</button>
                  </div>
                </form>
              `,
              onMount(el) {
                el.querySelectorAll('[data-modal-close]').forEach((b) => b.addEventListener('click', closeModal));
                el.querySelector('#table-modal-form').addEventListener('submit', async (e) => {
                  e.preventDefault();
                  const fd = new FormData(e.target);
                  const payload = {
                    table_code: fd.get('table_code').trim(),
                    capacity: Number(fd.get('capacity')),
                    table_type: fd.get('table_type').trim() || null,
                    description: fd.get('description').trim() || null,
                  };
                  try {
                    if (existing) {
                      await tableService.update(restaurant.restaurant_id, existing.table_id, payload);
                      showToast('Table updated.', 'success');
                    } else {
                      await tableService.create(restaurant.restaurant_id, payload);
                      showToast('Table created.', 'success');
                    }
                    closeModal();
                    load();
                  } catch (err) {
                    el.querySelector('#tm-err').innerHTML = errorState(err.message);
                  }
                });
              },
            });
          }

          stage.querySelector('#btn-add-table')?.addEventListener('click', () => openTableModal(null));
          stage.querySelectorAll('[data-edit-table]').forEach((b) =>
            b.addEventListener('click', () => {
              const t = tables.find((x) => x.table_id === b.dataset.editTable);
              if (t) openTableModal(t);
            })
          );
          stage.querySelectorAll('[data-deact-table]').forEach((b) =>
            b.addEventListener('click', async () => {
              const ok = await confirmDialog({
                title: `Deactivate Table ${b.dataset.code}`,
                message: 'Deactivating this table hides it from new customer reservations while preserving historical bookings.',
                confirmLabel: 'Deactivate Table',
                danger: true,
              });
              if (!ok) return;
              try {
                await tableService.deactivate(restaurant.restaurant_id, b.dataset.deactTable);
                showToast('Table deactivated.', 'info');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );
          stage.querySelectorAll('[data-react-table]').forEach((b) =>
            b.addEventListener('click', async () => {
              try {
                await tableService.update(restaurant.restaurant_id, b.dataset.reactTable, { is_active: true });
                showToast('Table reactivated.', 'success');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );
          stage.querySelectorAll('[data-img-table]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: `Upload Photo — Table ${b.dataset.code}`,
                size: 'sm',
                bodyHtml: `
                  <form id="timg-form" class="flex-col gap-3">
                    <div class="upload-box">
                      <label class="form-label" for="timg-file">Table Photo (PNG, JPG, WEBP) <span class="req">*</span></label>
                      <input id="timg-file" type="file" accept="image/png,image/jpeg,image/webp" required />
                      <div id="timg-preview" class="flex-col gap-2"></div>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="timg-cap">Caption</label>
                      <input id="timg-cap" name="caption" class="input" placeholder="Optional caption" />
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                      <button type="submit" class="btn btn-primary">Upload Photo</button>
                    </div>
                  </form>
                `,
                onMount(el) {
                  const fi = el.querySelector('#timg-file');
                  bindFilePreview(fi, el.querySelector('#timg-preview'));
                  el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                  el.querySelector('#timg-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const file = fi.files?.[0];
                    if (!file) return;
                    try {
                      await tableService.uploadImage(restaurant.restaurant_id, b.dataset.imgTable, {
                        file,
                        caption: new FormData(e.target).get('caption').trim(),
                      });
                      showToast('Table photo uploaded!', 'success');
                      closeModal();
                      load();
                    } catch (err) {
                      showToast(err.message, 'danger');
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
  });
}

// 4. Menu Management (Owner & Manager: Full CRUD; Staff: Real-Time Availability Toggle Only)
export function renderRestaurantMenuPage(root) {
  const role = store.state.user?.role;
  const prefix = getRolePrefix(role);
  const isStaff = role === 'RESTAURANT_STAFF';
  let searchFilter = '';

  mountRestaurantWorkspace(root, {
    sectionTitle: isStaff ? 'Menu Availability' : 'Menu Management',
    activeRoute: `#/${prefix}/menu`,
    async renderBody(stage, restaurant) {
      async function load() {
        try {
          const [catData, itemData] = await Promise.all([
            menuService.listCategories(restaurant.restaurant_id, { include_inactive: isStaff ? 'false' : 'true' }),
            menuService.listItems(restaurant.restaurant_id, { include_inactive: isStaff ? 'false' : 'true' }),
          ]);
          const categories = catData.categories || [];
          const allItems = itemData.items || [];
          const catMap = new Map(categories.map((c) => [c.category_id, c.category_name]));
          const items = searchFilter
            ? allItems.filter(
                (i) =>
                  i.item_name.toLowerCase().includes(searchFilter.toLowerCase()) ||
                  (catMap.get(i.category_id) || '').toLowerCase().includes(searchFilter.toLowerCase())
              )
            : allItems;

          stage.innerHTML = `
            ${
              !isStaff
                ? `<section class="card mb-5">
                    <div class="card-header">
                      <div>
                        <h2 class="card-title">Menu Categories (${categories.length})</h2>
                        <p class="card-subtitle">Organize dishes for customer browsing.</p>
                      </div>
                      <button type="button" class="btn btn-secondary btn-sm" id="btn-add-cat">${icons.plus}<span>New Category</span></button>
                    </div>
                    <div class="card-body">
                      ${
                        categories.length === 0
                          ? `<p class="text-sm text-muted">No categories created yet.</p>`
                          : `<div class="flex gap-2 flex-wrap">
                              ${categories
                                .map(
                                  (c) => `
                                <span class="badge ${c.is_active ? 'badge-primary' : 'badge-neutral'}" style="padding:0.42rem 0.72rem;">
                                  <span>${escapeHtml(c.category_name)}</span>
                                  ${
                                    c.is_active
                                      ? `<button type="button" data-del-cat="${escapeHtml(c.category_id)}" data-cat-name="${escapeHtml(c.category_name)}" style="border:none;background:none;margin-left:4px;color:inherit;font-weight:700;padding:0 2px;" aria-label="Deactivate ${escapeHtml(c.category_name)}">&times;</button>`
                                      : '<span>(Inactive)</span>'
                                  }
                                </span>
                              `
                                )
                                .join('')}
                            </div>`
                      }
                    </div>
                  </section>`
                : `<div class="alert alert-info mb-4 text-sm"><span class="alert-icon">${icons.info}</span><div>As Restaurant Staff, you can mark menu items Available or Sold Out in real time. Pricing and item details are managed by Owners and Managers.</div></div>`
            }

            <section class="card">
              <div class="card-header">
                <div class="flex items-center gap-3 flex-wrap">
                  <h2 class="card-title">Food &amp; Drink Items (<span id="mgr-menu-count">${items.length}</span>)</h2>
                  <div class="input-group has-prefix" style="width:230px;">
                    <span class="input-prefix-icon">${icons.search}</span>
                    <label for="mgr-menu-q" class="sr-only">Filter menu items</label>
                    <input id="mgr-menu-q" type="search" class="input" style="min-block-size:36px;" placeholder="Filter dishes…" value="${escapeHtml(searchFilter)}" />
                  </div>
                </div>
                ${!isStaff ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-item">${icons.plus}<span>Add Menu Item</span></button>` : ''}
              </div>
              <div class="table-wrap" id="mgr-menu-table-wrap" tabindex="0" role="region" aria-label="Menu items"></div>
            </section>
          `;

          const tableWrap = stage.querySelector('#mgr-menu-table-wrap');
          const countBadge = stage.querySelector('#mgr-menu-count');

          function openItemModal(existing = null) {
            const activeCats = categories.filter((c) => c.is_active);
            openModal({
              title: existing ? `Edit ${existing.item_name}` : 'Add Menu Item',
              bodyHtml: `
                <form id="item-form" class="flex-col gap-3">
                  <div class="form-grid">
                    <div class="form-group">
                      <label class="form-label" for="mi-name">Item Name <span class="req">*</span></label>
                      <input id="mi-name" name="item_name" class="input" required value="${escapeHtml(existing?.item_name || '')}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="mi-price">Price (PHP) <span class="req">*</span></label>
                      <input id="mi-price" name="price" type="number" step="0.01" min="0" class="input tabular-nums" required value="${existing?.price ?? ''}" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="mi-cat">Category</label>
                    <select id="mi-cat" name="category_id" class="select">
                      <option value="">— Uncategorized —</option>
                      ${activeCats
                        .map(
                          (c) =>
                            `<option value="${escapeHtml(c.category_id)}" ${existing?.category_id === c.category_id ? 'selected' : ''}>${escapeHtml(c.category_name)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="mi-desc">Description</label>
                    <textarea id="mi-desc" name="description" class="textarea">${escapeHtml(existing?.description || '')}</textarea>
                  </div>
                  <div id="im-err" aria-live="assertive"></div>
                  <div class="flex justify-end gap-2">
                    <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                    <button type="submit" class="btn btn-primary">${existing ? 'Save Changes' : 'Create Item'}</button>
                  </div>
                </form>
              `,
              onMount(el) {
                el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                el.querySelector('#item-form').addEventListener('submit', async (e) => {
                  e.preventDefault();
                  const fd = new FormData(e.target);
                  const payload = {
                    item_name: fd.get('item_name').trim(),
                    price: Math.round(Number(fd.get('price')) * 100) / 100,
                    category_id: fd.get('category_id') || null,
                    description: fd.get('description').trim() || null,
                  };
                  try {
                    if (existing) {
                      await menuService.updateItem(restaurant.restaurant_id, existing.menu_item_id, payload);
                      showToast('Menu item updated.', 'success');
                    } else {
                      await menuService.createItem(restaurant.restaurant_id, payload);
                      showToast('Menu item created.', 'success');
                    }
                    closeModal();
                    load();
                  } catch (err) {
                    el.querySelector('#im-err').innerHTML = errorState(err.message);
                  }
                });
              },
            });
          }

          function renderItemsTable() {
            const visibleItems = searchFilter
              ? allItems.filter(
                  (i) =>
                    i.item_name.toLowerCase().includes(searchFilter.toLowerCase()) ||
                    (catMap.get(i.category_id) || '').toLowerCase().includes(searchFilter.toLowerCase())
                )
              : allItems;

            if (countBadge) countBadge.textContent = String(visibleItems.length);

            tableWrap.innerHTML =
              visibleItems.length === 0
                ? emptyState('No menu items found', 'Add food items or clear your filter to manage your catalog.', '', icons.utensils)
                : `<table class="data-table responsive-stack">
                    <thead>
                      <tr>
                        <th scope="col">Dish</th>
                        <th scope="col">Category</th>
                        <th scope="col">Price</th>
                        <th scope="col">Availability</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${visibleItems
                        .map(
                          (item) => `
                        <tr>
                          <td data-label="Dish">
                            <div class="flex items-center gap-3">
                              <div style="width:52px;height:52px;border-radius:8px;overflow:hidden;background:var(--color-bg-subtle);flex-shrink:0;display:flex;align-items:center;justify-content:center;color:var(--color-sage);">
                                ${item.images?.[0]?.url ? secureImageTag(item.images[0].url, item.item_name) : icons.utensils}
                              </div>
                              <div>
                                <div class="font-semibold text-sm">${escapeHtml(item.item_name)}</div>
                                <div class="text-xs text-muted">${escapeHtml((item.description || '').slice(0, 72))}</div>
                              </div>
                            </div>
                          </td>
                          <td data-label="Category" class="text-sm">${escapeHtml(catMap.get(item.category_id) || 'Uncategorized')}</td>
                          <td data-label="Price" class="font-bold text-primary tabular-nums">${formatCurrency(item.price)}</td>
                          <td data-label="Availability">${statusBadge(item.is_available ? 'AVAILABLE' : 'UNAVAILABLE')}</td>
                          <td data-label="Actions">
                            <div class="flex gap-2 flex-wrap">
                              <button type="button" class="btn ${item.is_available ? 'btn-secondary' : 'btn-primary'} btn-sm" data-toggle-avail="${escapeHtml(item.menu_item_id)}" data-next="${!item.is_available}">
                                ${item.is_available ? 'Mark Sold Out' : 'Mark Available'}
                              </button>
                              ${
                                !isStaff
                                  ? `<button type="button" class="btn btn-secondary btn-sm" data-edit-item="${escapeHtml(item.menu_item_id)}">Edit</button>
                                     <button type="button" class="btn btn-secondary btn-sm" data-img-item="${escapeHtml(item.menu_item_id)}" data-name="${escapeHtml(item.item_name)}">Photo</button>
                                     <button type="button" class="btn btn-danger-outline btn-sm" data-del-item="${escapeHtml(item.menu_item_id)}">Delete</button>`
                                  : ''
                              }
                            </div>
                          </td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>`;

            hydrateSecureImages(tableWrap);

            tableWrap.querySelectorAll('[data-toggle-avail]').forEach((b) =>
              b.addEventListener('click', async () => {
                b.disabled = true;
                try {
                  await menuService.updateItem(restaurant.restaurant_id, b.dataset.toggleAvail, {
                    is_available: b.dataset.next === 'true',
                  });
                  showToast('Dish availability updated.', 'success');
                  load();
                } catch (err) {
                  showToast(err.message, 'danger');
                  b.disabled = false;
                }
              })
            );

            if (!isStaff) {
              tableWrap.querySelectorAll('[data-edit-item]').forEach((b) =>
                b.addEventListener('click', () => {
                  const it = allItems.find((i) => i.menu_item_id === b.dataset.editItem);
                  if (it) openItemModal(it);
                })
              );
              tableWrap.querySelectorAll('[data-del-item]').forEach((b) =>
                b.addEventListener('click', async () => {
                  const ok = await confirmDialog({
                    title: 'Delete Menu Item',
                    message: 'Soft-delete this menu item? Historical customer order snapshots remain preserved.',
                    confirmLabel: 'Delete Item',
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    await menuService.deleteItem(restaurant.restaurant_id, b.dataset.delItem);
                    showToast('Menu item deleted.', 'info');
                    load();
                  } catch (err) {
                    showToast(err.message, 'danger');
                  }
                })
              );
              tableWrap.querySelectorAll('[data-img-item]').forEach((b) =>
                b.addEventListener('click', () => {
                  openModal({
                    title: `Upload Dish Photo — ${b.dataset.name}`,
                    size: 'sm',
                    bodyHtml: `
                      <form id="mimg-form" class="flex-col gap-3">
                        <div class="upload-box">
                          <label class="form-label" for="mimg-file">Dish Photo (PNG, JPG, WEBP) <span class="req">*</span></label>
                          <input id="mimg-file" type="file" accept="image/png,image/jpeg,image/webp" required />
                          <div id="mimg-preview" class="flex-col gap-2"></div>
                        </div>
                        <div class="flex justify-end gap-2">
                          <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                          <button type="submit" class="btn btn-primary">Upload Photo</button>
                        </div>
                      </form>
                    `,
                    onMount(el) {
                      const fi = el.querySelector('#mimg-file');
                      bindFilePreview(fi, el.querySelector('#mimg-preview'));
                      el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                      el.querySelector('#mimg-form').addEventListener('submit', async (e) => {
                        e.preventDefault();
                        const file = fi.files?.[0];
                        if (!file) return;
                        try {
                          await menuService.uploadItemImage(restaurant.restaurant_id, b.dataset.imgItem, { file });
                          showToast('Dish photo uploaded!', 'success');
                          closeModal();
                          load();
                        } catch (err) {
                          showToast(err.message, 'danger');
                        }
                      });
                    },
                  });
                })
              );
            }
          }

          renderItemsTable();

          stage.querySelector('#mgr-menu-q')?.addEventListener('input', (e) => {
            searchFilter = e.target.value;
            renderItemsTable();
          });

          if (!isStaff) {
            stage.querySelector('#btn-add-cat')?.addEventListener('click', () => {
              openModal({
                title: 'New Menu Category',
                size: 'sm',
                bodyHtml: `
                  <form id="cat-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label" for="cat-name">Category Name <span class="req">*</span></label>
                      <input id="cat-name" name="category_name" class="input" required placeholder="e.g. Seafood, Grilled, Beverages" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="cat-desc">Description</label>
                      <input id="cat-desc" name="description" class="input" />
                    </div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                      <button type="submit" class="btn btn-primary">Create Category</button>
                    </div>
                  </form>
                `,
                onMount(el) {
                  el.querySelectorAll('[data-modal-close]').forEach((x) => x.addEventListener('click', closeModal));
                  el.querySelector('#cat-form').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const fd = new FormData(e.target);
                    try {
                      await menuService.createCategory(restaurant.restaurant_id, {
                        category_name: fd.get('category_name').trim(),
                        description: fd.get('description').trim() || null,
                      });
                      showToast('Category added.', 'success');
                      closeModal();
                      load();
                    } catch (err) {
                      showToast(err.message, 'danger');
                    }
                  });
                },
              });
            });

            stage.querySelectorAll('[data-del-cat]').forEach((b) =>
              b.addEventListener('click', async () => {
                const ok = await confirmDialog({
                  title: `Deactivate "${b.dataset.catName}"`,
                  message: 'Deactivate this menu category? Existing items remain untouched.',
                  confirmLabel: 'Deactivate',
                  danger: true,
                });
                if (!ok) return;
                try {
                  await menuService.deactivateCategory(restaurant.restaurant_id, b.dataset.delCat);
                  showToast('Category deactivated.', 'info');
                  load();
                } catch (err) {
                  showToast(err.message, 'danger');
                }
              })
            );

            stage.querySelector('#btn-add-item')?.addEventListener('click', () => openItemModal(null));
          }
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
  });
}

// 5. Restaurant Online Payment Methods
export function renderRestaurantPaymentMethodsPage(root) {
  const role = store.state.user?.role;
  const isOwner = role === 'RESTAURANT_OWNER';
  const prefix = getRolePrefix(role);
  mountRestaurantWorkspace(root, {
    sectionTitle: 'Direct Online Payment Accounts',
    activeRoute: `#/${prefix}/payment-methods`,
    async renderBody(stage, restaurant) {
      async function load() {
        try {
          const data = await restaurantService.listPaymentMethods(restaurant.restaurant_id, {
            include_inactive: 'true',
          });
          const methods = data.payment_methods || [];

          stage.innerHTML = `
            <div class="alert alert-info mb-5 text-sm">
              <span class="alert-icon">${icons.info}</span>
              <div>
                <strong>Direct Settlement &amp; Owner-Only Security Policy:</strong> Customers transfer online payments directly into the accounts configured here. Only the <strong>Restaurant Owner</strong> may add, edit, or disable payout accounts and QR codes.
              </div>
            </div>

            <div class="${isOwner ? 'two-col-layout' : ''}">
              <section class="card">
                <div class="card-header"><h2 class="card-title">Configured Payment Accounts (${methods.length})</h2></div>
                <div class="card-body">
                  ${
                    methods.length === 0
                      ? emptyState('No online accounts configured', 'Add a GCash, Maya, or Bank account so customers can transfer payments directly to you.', '', icons.creditCard)
                      : `<div class="flex-col gap-3">
                          ${methods
                            .map(
                              (pm) => `
                            <article class="card card-muted">
                              <div class="card-body flex justify-between items-center flex-wrap gap-3" style="padding:1rem;">
                                <div class="flex-1" style="min-width:190px;">
                                  <div class="flex items-center gap-2 flex-wrap">
                                    <strong>${escapeHtml(pm.provider_name)}</strong>
                                    ${statusBadge(pm.is_active ? 'ACTIVE' : 'INACTIVE')}
                                  </div>
                                  <div class="text-sm text-secondary mt-1">${escapeHtml(pm.account_name || '—')} · <span class="mono">${escapeHtml(pm.account_number_masked || '—')}</span></div>
                                  ${pm.payment_instructions ? `<div class="text-xs text-muted mt-1">${escapeHtml(pm.payment_instructions)}</div>` : ''}
                                </div>
                                <div class="flex items-center gap-3">
                                  ${
                                    pm.qr_url
                                      ? `<div style="width:76px;height:76px;border:1px solid var(--color-border);border-radius:8px;overflow:hidden;background:#fff;">${secureImageTag(pm.qr_url, `${pm.provider_name} QR`)}</div>`
                                      : ''
                                  }
                                  ${
                                    isOwner
                                      ? `<button type="button" class="btn btn-secondary btn-sm" data-toggle-pm="${escapeHtml(pm.restaurant_payment_method_id)}" data-next="${!pm.is_active}">
                                          ${pm.is_active ? 'Disable' : 'Enable'}
                                        </button>`
                                      : ''
                                  }
                                </div>
                              </div>
                            </article>
                          `
                            )
                            .join('')}
                        </div>`
                  }
                </div>
              </section>

              ${
                isOwner
                  ? `<section class="card">
                <div class="card-header"><h2 class="card-title">Add Payment Account</h2></div>
                <div class="card-body">
                  <form id="pm-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label" for="pm-prov">Provider Name <span class="req">*</span></label>
                      <input id="pm-prov" name="provider_name" class="input" required placeholder="e.g. GCash, Maya, BPI, LandBank" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="pm-name">Account Name</label>
                      <input id="pm-name" name="account_name" class="input" placeholder="Registered business or owner account name" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="pm-num">Account Number (Masked or Public Transfer #)</label>
                      <input id="pm-num" name="account_number_masked" class="input mono" placeholder="e.g. 0917-XXX-9999" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="pm-inst">Transfer Instructions</label>
                      <textarea id="pm-inst" name="payment_instructions" class="textarea" placeholder="Send exact order total and upload receipt screenshot…"></textarea>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="pm-qr-file">QR Code Image (optional)</label>
                      <div class="upload-box">
                        <input id="pm-qr-file" type="file" accept="image/png,image/jpeg,image/webp" />
                        <div id="pm-qr-preview" class="flex-col gap-2"></div>
                      </div>
                    </div>
                    <button type="submit" class="btn btn-primary mt-1">Add Payment Account</button>
                  </form>
                </div>
              </section>`
                  : ''
              }
            </div>
          `;

          hydrateSecureImages(stage);
          const qrInput = stage.querySelector('#pm-qr-file');
          if (qrInput) {
            bindFilePreview(qrInput, stage.querySelector('#pm-qr-preview'));
          }

          stage.querySelectorAll('[data-toggle-pm]').forEach((b) =>
            b.addEventListener('click', async () => {
              try {
                await restaurantService.updatePaymentMethod(
                  restaurant.restaurant_id,
                  b.dataset.togglePm,
                  { is_active: b.dataset.next === 'true' }
                );
                showToast('Payment account status updated.', 'success');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          stage.querySelector('#pm-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
              await restaurantService.createPaymentMethod(
                restaurant.restaurant_id,
                {
                  provider_name: fd.get('provider_name').trim(),
                  account_name: fd.get('account_name').trim() || null,
                  account_number_masked: fd.get('account_number_masked').trim() || null,
                  payment_instructions: fd.get('payment_instructions').trim() || null,
                  is_active: true,
                },
                qrInput.files?.[0] || null
              );
              showToast('Payment account added!', 'success');
              load();
            } catch (err) {
              showToast(err.message, 'danger');
            }
          });
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
  });
}

// 6. Staff Management (Owner: Manager & Staff; Manager: Staff only)
export function renderRestaurantStaffPage(root) {
  const role = store.state.user?.role;
  const prefix = getRolePrefix(role);
  const isOwner = role === 'RESTAURANT_OWNER';

  mountRestaurantWorkspace(root, {
    sectionTitle: 'Staff & Team Members',
    activeRoute: `#/${prefix}/staff`,
    async renderBody(stage, restaurant) {
      async function load() {
        try {
          const data = await restaurantService.listStaff(restaurant.restaurant_id);
          const staff = data.staff || [];

          stage.innerHTML = `
            <div class="two-col-layout">
              <section class="card">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">Restaurant Memberships (${staff.length})</h2>
                    <p class="card-subtitle">${isOwner ? 'Owners can assign Managers and Staff.' : 'Managers can add and manage Restaurant Staff.'}</p>
                  </div>
                </div>
                <div class="table-wrap" tabindex="0" role="region" aria-label="Restaurant team members">
                  <table class="data-table responsive-stack">
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        <th scope="col">Role</th>
                        <th scope="col">Status</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${staff
                        .map((m) => {
                          const canManage =
                            m.member_role !== 'RESTAURANT_OWNER' &&
                            (isOwner || m.member_role === 'RESTAURANT_STAFF');
                          return `
                            <tr>
                              <td data-label="Member">
                                <div class="font-semibold text-sm">${escapeHtml(m.first_name)} ${escapeHtml(m.last_name)}</div>
                                <div class="text-xs text-muted">${escapeHtml(m.email || m.mobile_number || '')}</div>
                              </td>
                              <td data-label="Role"><span class="badge badge-primary">${escapeHtml(m.member_role.replace(/_/g, ' '))}</span></td>
                              <td data-label="Status">${statusBadge(m.is_active ? 'ACTIVE' : 'INACTIVE')}</td>
                              <td data-label="Actions">
                                ${
                                  canManage
                                    ? `<button type="button" class="btn ${m.is_active ? 'btn-danger-outline' : 'btn-primary'} btn-sm" data-toggle-staff="${escapeHtml(m.membership_id)}" data-next="${!m.is_active}" data-name="${escapeHtml(`${m.first_name} ${m.last_name}`)}">
                                        ${m.is_active ? 'Deactivate' : 'Activate'}
                                      </button>`
                                    : `<span class="text-xs text-muted">Protected</span>`
                                }
                              </td>
                            </tr>
                          `;
                        })
                        .join('')}
                    </tbody>
                  </table>
                </div>
              </section>

              <section class="card">
                <div class="card-header"><h2 class="card-title">Add Team Member</h2></div>
                <div class="card-body">
                  <form id="staff-add-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label" for="st-role">Assigned Role <span class="req">*</span></label>
                      <select id="st-role" name="member_role" class="select">
                        <option value="RESTAURANT_STAFF">Restaurant Staff</option>
                        ${isOwner ? `<option value="RESTAURANT_MANAGER">Restaurant Manager</option>` : ''}
                      </select>
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label" for="st-first">First Name <span class="req">*</span></label>
                        <input id="st-first" name="first_name" class="input" required />
                      </div>
                      <div class="form-group">
                        <label class="form-label" for="st-last">Last Name <span class="req">*</span></label>
                        <input id="st-last" name="last_name" class="input" required />
                      </div>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="st-email">Email Address <span class="req">*</span></label>
                      <input id="st-email" name="email" type="email" class="input" required />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="st-pw">Temporary Password <span class="req">*</span></label>
                      <input id="st-pw" name="password" type="password" class="input" required minlength="8" autocomplete="new-password" />
                      <span class="form-hint">Minimum 8 characters. Share securely with your team member.</span>
                    </div>
                    <div id="staff-err" aria-live="assertive"></div>
                    <button type="submit" class="btn btn-primary mt-1">Create &amp; Assign Member</button>
                  </form>
                </div>
              </section>
            </div>
          `;

          stage.querySelectorAll('[data-toggle-staff]').forEach((b) =>
            b.addEventListener('click', async () => {
              const next = b.dataset.next === 'true';
              const ok = await confirmDialog({
                title: `${next ? 'Activate' : 'Deactivate'} Team Member`,
                message: `Are you sure you want to ${next ? 'reactivate' : 'deactivate'} ${b.dataset.name}'s membership at this restaurant?`,
                confirmLabel: next ? 'Activate' : 'Deactivate',
                danger: !next,
              });
              if (!ok) return;
              try {
                await restaurantService.updateStaff(restaurant.restaurant_id, b.dataset.toggleStaff, {
                  is_active: next,
                });
                showToast('Staff membership updated.', 'success');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          stage.querySelector('#staff-add-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const errBox = stage.querySelector('#staff-err');
            errBox.innerHTML = '';
            try {
              await restaurantService.addStaff(restaurant.restaurant_id, {
                member_role: fd.get('member_role'),
                first_name: fd.get('first_name').trim(),
                last_name: fd.get('last_name').trim(),
                email: fd.get('email').trim(),
                password: fd.get('password'),
              });
              showToast('Team member created and assigned!', 'success');
              load();
            } catch (err) {
              errBox.innerHTML = errorState(err.message);
            }
          });
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }
      await load();
    },
  });
}

// 7. Delivery Settings & Coverage (Real Backend Policy + Live Restaurant Delivery Orders)
export function renderRestaurantDeliveryPage(root) {
  const prefix = getRolePrefix(store.state.user?.role);
  mountRestaurantWorkspace(root, {
    sectionTitle: 'Delivery Settings & Coverage',
    activeRoute: `#/${prefix}/delivery`,
    async renderBody(stage, restaurant) {
      try {
        const ordData = await orderService.listForRestaurant(restaurant.restaurant_id, {
          page: 1,
          limit: 60,
        });
        const deliveryOrders = (ordData.orders || []).filter((o) => o.fulfillment === 'DELIVERY');
        const policy = store.state.policies?.delivery || {};
        const fee = Number(policy.default_delivery_fee ?? 50);
        const cities = policy.allowed_cities || ['Dapitan City'];
        const provinces = policy.allowed_provinces || ['Zamboanga del Norte'];

        stage.innerHTML = `
          <div class="alert alert-info mb-5 text-sm">
            <span class="alert-icon">${icons.truck}</span>
            <div>
              <strong>Restaurant-Managed Delivery Model:</strong> DAPITAN DINE does not operate a centralized courier fleet. Your restaurant assigns its own riders and updates delivery progress per order in the <a href="#/${prefix}/orders" class="font-semibold">Orders &amp; Delivery Board</a>.
            </div>
          </div>

          <div class="stats-grid mb-6">
            <div class="stat-card">
              <div class="stat-card-top"><span>Delivery Availability</span><span class="stat-card-icon">${icons.truck}</span></div>
              <div class="mt-1">${statusBadge(restaurant.status === 'APPROVED' ? 'ACTIVE' : 'PENDING')}</div>
              <div class="stat-card-sub">Enabled for Takeout → Delivery orders</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Configured Delivery Fee</span><span class="stat-card-icon">${icons.creditCard}</span></div>
              <div class="stat-card-value is-currency">${formatCurrency(fee)}</div>
              <div class="stat-card-sub">Platform policy rate (<code>/api/v1/policies</code>)</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Service Coverage</span><span class="stat-card-icon">${icons.pin}</span></div>
              <div class="font-semibold text-sm mt-1">${escapeHtml(cities.join(', '))}</div>
              <div class="stat-card-sub">${escapeHtml(provinces.join(', '))}</div>
            </div>
            <div class="stat-card">
              <div class="stat-card-top"><span>Delivery Orders</span><span class="stat-card-icon is-info">${icons.bag}</span></div>
              <div class="stat-card-value">${deliveryOrders.length}</div>
              <div class="stat-card-sub"><a href="#/${prefix}/orders">Assign riders &amp; track →</a></div>
            </div>
          </div>

          <div class="two-col-equal">
            <section class="card">
              <div class="card-header"><h2 class="card-title">Active Delivery Configuration</h2></div>
              <div class="card-body flex-col gap-3 text-sm">
                <div class="list-stack">
                  <div class="list-row">
                    <span class="text-secondary">Fulfillment Model</span>
                    <strong>Restaurant-Managed Riders</strong>
                  </div>
                  <div class="list-row">
                    <span class="text-secondary">Default Delivery Fee</span>
                    <strong class="tabular-nums text-primary">${formatCurrency(fee)}</strong>
                  </div>
                  <div class="list-row">
                    <span class="text-secondary">Permitted Delivery Cities</span>
                    <strong>${escapeHtml(cities.join(', '))}</strong>
                  </div>
                  <div class="list-row">
                    <span class="text-secondary">Permitted Provinces</span>
                    <strong>${escapeHtml(provinces.join(', '))}</strong>
                  </div>
                  <div class="list-row">
                    <span class="text-secondary">Restaurant Origin Address</span>
                    <span class="text-right">${escapeHtml([restaurant.address_line, restaurant.barangay, restaurant.city].filter(Boolean).join(', '))}</span>
                  </div>
                </div>
                <div class="alert alert-warning text-xs mt-2">
                  <span class="alert-icon">${icons.info}</span>
                  <div>Delivery fee and allowed service municipalities are currently governed centrally by backend platform policies (<code>/api/v1/policies</code>). Per-restaurant custom delivery fee overrides are not exposed by the current backend API.</div>
                </div>
              </div>
            </section>

            <section class="card">
              <div class="card-header">
                <h2 class="card-title">Recent Delivery Orders</h2>
                <a href="#/${prefix}/orders" class="btn btn-primary btn-sm">Manage Riders</a>
              </div>
              <div class="card-body">
                ${
                  deliveryOrders.length === 0
                    ? emptyState('No delivery orders yet', 'Takeout orders with DELIVERY fulfillment will appear here for rider assignment.', '', icons.truck)
                    : `<div class="list-stack">
                        ${deliveryOrders
                          .slice(0, 6)
                          .map(
                            (o) => `
                          <div class="list-row">
                            <div>
                              <div class="font-semibold text-sm"><span class="mono">#${escapeHtml(o.order_number)}</span> · ${escapeHtml(o.customer_name)}</div>
                              <div class="text-xs text-muted">${formatDateTime(o.created_at)} · ${formatCurrency(o.total_amount)}</div>
                            </div>
                            ${statusBadge(o.status)}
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
      } catch (err) {
        stage.innerHTML = errorState(err.message);
      }
    },
  });
}
