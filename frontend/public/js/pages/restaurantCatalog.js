import { escapeHtml } from '../core/dom.js';
import { DAY_NAMES, formatCurrency, formatDateTime, formatTimeShort } from '../core/format.js';
import { store } from '../core/store.js';
import { menuService } from '../services/menuService.js';
import { restaurantService } from '../services/restaurantService.js';
import { tableService } from '../services/tableService.js';
import { emptyState, errorState, loadingState, statusBadge } from '../components/badges.js';
import { closeModal, confirmDialog, openModal, openSecureDocumentModal } from '../components/modal.js';
import { bindFilePreview, hydrateSecureImages, secureImageTag } from '../components/secureMedia.js';
import { showToast } from '../components/toast.js';
import { getRolePrefix, mountRestaurantWorkspace } from './restaurantDashboard.js';

// 1. Restaurant Profile, Images & Business Permits (Owner & Manager)
export function renderRestaurantProfilePage(root) {
  const prefix = getRolePrefix(store.state.user?.role);
  mountRestaurantWorkspace(root, {
    sectionTitle: 'Profile, Images & Permits',
    activeRoute: `#/${prefix}/profile`,
    async renderBody(stage, restaurant) {
      async function load() {
        try {
          const [detail, docsData] = await Promise.all([
            restaurantService.getDetail(restaurant.restaurant_id),
            restaurantService.listBusinessDocuments(restaurant.restaurant_id),
          ]);
          const r = detail.restaurant;
          const images = detail.images || [];
          const docs = docsData.business_documents || [];

          stage.innerHTML = `
            <div class="two-col-layout">
              <div class="card">
                <div class="card-header">
                  <h3 class="card-title">Restaurant Profile</h3>
                  ${statusBadge(r.status)}
                </div>
                <div class="card-body">
                  <form id="edit-rest-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Restaurant Name <span class="req">*</span></label>
                      <input name="restaurant_name" class="input" required value="${escapeHtml(r.restaurant_name)}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Description</label>
                      <textarea name="description" class="textarea">${escapeHtml(r.description || '')}</textarea>
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label">Contact Number</label>
                        <input name="contact_number" class="input" value="${escapeHtml(r.contact_number || '')}" />
                      </div>
                      <div class="form-group">
                        <label class="form-label">Email</label>
                        <input name="email" type="email" class="input" value="${escapeHtml(r.email || '')}" />
                      </div>
                    </div>
                    <div class="form-group">
                      <label class="form-label">Address Line <span class="req">*</span></label>
                      <input name="address_line" class="input" required value="${escapeHtml(r.address_line)}" />
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label">Barangay</label>
                        <input name="barangay" class="input" value="${escapeHtml(r.barangay || '')}" />
                      </div>
                      <div class="form-group">
                        <label class="form-label">City</label>
                        <input name="city" class="input" value="${escapeHtml(r.city)}" />
                      </div>
                      <div class="form-group">
                        <label class="form-label">Province</label>
                        <input name="province" class="input" value="${escapeHtml(r.province)}" />
                      </div>
                    </div>
                    <div id="edit-rest-err"></div>
                    <div class="flex justify-end">
                      <button type="submit" class="btn btn-primary">Save Profile</button>
                    </div>
                  </form>
                </div>
              </div>

              <div class="flex-col gap-4">
                <div class="card">
                  <div class="card-header"><h3 class="card-title">Restaurant Photos (Cover & Gallery)</h3></div>
                  <div class="card-body">
                    <form id="rest-img-form" class="flex-col gap-3 mb-4">
                      <div class="form-grid">
                        <div class="form-group">
                          <label class="form-label">Image Type</label>
                          <select name="image_type" class="select">
                            <option value="COVER">Cover Photo</option>
                            <option value="GALLERY">Gallery Photo</option>
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label">Caption</label>
                          <input name="caption" class="input" placeholder="Optional caption" />
                        </div>
                      </div>
                      <input id="rest-img-file" type="file" accept="image/png,image/jpeg,image/webp" class="input" required />
                      <div id="rest-img-preview"></div>
                      <button type="submit" class="btn btn-secondary btn-sm">Upload Photo</button>
                    </form>

                    ${
                      images.length === 0
                        ? `<p class="text-sm text-muted">No photos uploaded yet.</p>`
                        : `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:0.75rem;">
                            ${images
                              .map(
                                (img) => `
                              <div class="card">
                                <div style="aspect-ratio:4/3;overflow:hidden;">${secureImageTag(img.url, img.caption || r.restaurant_name)}</div>
                                <div class="flex justify-between items-center" style="padding:0.4rem 0.5rem;">
                                  <span class="badge badge-neutral" style="font-size:0.65rem;">${escapeHtml(img.image_type)}</span>
                                  <button type="button" class="btn btn-ghost btn-sm" style="color:var(--color-danger);padding:2px 5px;" data-del-img="${escapeHtml(img.restaurant_image_id)}">&times;</button>
                                </div>
                              </div>
                            `
                              )
                              .join('')}
                          </div>`
                    }
                  </div>
                </div>

                <div class="card">
                  <div class="card-header"><h3 class="card-title">Private Business Permits & Documents</h3></div>
                  <div class="card-body">
                    <form id="rest-doc-form" class="flex-col gap-3 mb-4">
                      <div class="form-grid">
                        <div class="form-group">
                          <label class="form-label">Document Type</label>
                          <select name="document_type" class="select">
                            <option value="MAYORS_PERMIT">Mayor's Permit</option>
                            <option value="DTI_REGISTRATION">DTI / SEC Registration</option>
                            <option value="SANITARY_PERMIT">Sanitary Permit</option>
                            <option value="BIR_COR">BIR COR</option>
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label">File (PNG, JPG, PDF)</label>
                          <input id="rest-doc-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" class="input" required />
                        </div>
                      </div>
                      <button type="submit" class="btn btn-secondary btn-sm">Upload Business Document</button>
                    </form>

                    ${
                      docs.length === 0
                        ? `<p class="text-sm text-muted">No business permits uploaded yet.</p>`
                        : docs
                            .map(
                              (d) => `
                          <div class="flex justify-between items-center gap-2 mb-2" style="padding-bottom:0.5rem;border-bottom:1px solid var(--color-border);">
                            <div>
                              <div class="text-sm font-semibold">${escapeHtml(d.document_type)} ${d.is_current ? '<span class="badge badge-primary">Current</span>' : ''}</div>
                              <div class="text-xs text-muted">${escapeHtml(d.original_filename || '')} · ${formatDateTime(d.uploaded_at)}</div>
                            </div>
                            <button type="button" class="btn btn-secondary btn-sm" data-view-bdoc="${escapeHtml(d.download_url)}" data-name="${escapeHtml(d.original_filename || d.document_type)}">Preview</button>
                          </div>
                        `
                            )
                            .join('')
                    }
                  </div>
                </div>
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
              showToast('Image uploaded!', 'success');
              load();
            } catch (err) {
              showToast(err.message, 'danger');
            }
          });

          stage.querySelectorAll('[data-del-img]').forEach((b) =>
            b.addEventListener('click', async () => {
              try {
                await restaurantService.deleteImage(restaurant.restaurant_id, b.dataset.delImg);
                showToast('Image removed.', 'info');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          stage.querySelector('#rest-doc-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const file = stage.querySelector('#rest-doc-file').files?.[0];
            if (!file) return;
            try {
              await restaurantService.uploadBusinessDocument(restaurant.restaurant_id, {
                document_type: fd.get('document_type'),
                file,
              });
              showToast('Business document uploaded securely.', 'success');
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
              <div class="card">
                <div class="card-header"><h3 class="card-title">Weekly Operating Hours</h3></div>
                <div class="card-body">
                  <form id="hours-form" class="flex-col gap-3">
                    ${DAY_NAMES.map((dayName, idx) => {
                      const row = byDay.get(idx) || { opens_at: '09:00', closes_at: '21:00', is_closed: false };
                      return `
                        <div class="flex items-center justify-between flex-wrap gap-2" style="padding-bottom:0.65rem;border-bottom:1px solid var(--color-border);">
                          <strong style="width:105px;">${dayName}</strong>
                          <label class="flex items-center gap-1 text-sm">
                            <input type="checkbox" name="closed_${idx}" ${row.is_closed ? 'checked' : ''} /> Closed
                          </label>
                          <div class="flex items-center gap-2">
                            <input type="time" class="input" style="width:130px;" name="open_${idx}" value="${escapeHtml(String(row.opens_at).slice(0, 5))}" />
                            <span>to</span>
                            <input type="time" class="input" style="width:130px;" name="close_${idx}" value="${escapeHtml(String(row.closes_at).slice(0, 5))}" />
                          </div>
                        </div>
                      `;
                    }).join('')}
                    <div class="flex justify-end mt-2">
                      <button type="submit" class="btn btn-primary">Save Weekly Schedule</button>
                    </div>
                  </form>
                </div>
              </div>

              <div class="card">
                <div class="card-header"><h3 class="card-title">Temporary Closures</h3></div>
                <div class="card-body">
                  <form id="closure-form" class="flex-col gap-3 mb-5">
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label">Starts At <span class="req">*</span></label>
                        <input type="datetime-local" name="starts_at" class="input" required />
                      </div>
                      <div class="form-group">
                        <label class="form-label">Ends At <span class="req">*</span></label>
                        <input type="datetime-local" name="ends_at" class="input" required />
                      </div>
                    </div>
                    <div class="form-group">
                      <label class="form-label">Reason</label>
                      <input name="reason" class="input" placeholder="e.g. Private event, Maintenance, Holiday" />
                    </div>
                    <button type="submit" class="btn btn-secondary">Add Scheduled Closure</button>
                  </form>

                  <h4 class="card-title mb-2">Scheduled Closures</h4>
                  ${
                    closures.length === 0
                      ? `<p class="text-sm text-muted">No closures scheduled.</p>`
                      : closures
                          .map(
                            (c) => `
                        <div class="flex justify-between items-center gap-2 mb-2" style="padding-bottom:0.5rem;border-bottom:1px solid var(--color-border);">
                          <div>
                            <div class="text-sm font-semibold">${formatDateTime(c.starts_at)} – ${formatDateTime(c.ends_at)}</div>
                            <div class="text-xs text-muted">${escapeHtml(c.reason || 'No reason provided')}</div>
                          </div>
                          <button type="button" class="btn btn-danger-outline btn-sm" data-del-closure="${escapeHtml(c.closure_id)}">Remove</button>
                        </div>
                      `
                          )
                          .join('')
                  }
                </div>
              </div>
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
              showToast('Operating hours updated!', 'success');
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
            <div class="flex justify-between items-center flex-wrap gap-3 mb-4">
              <p class="text-sm text-secondary">Configure tables, guest capacities, and actual table photos that customers see when reserving.</p>
              <button type="button" class="btn btn-primary" id="btn-add-table">+ Add Table</button>
            </div>

            ${
              tables.length === 0
                ? emptyState('No tables configured', 'Add at least one active table so customers can make dine-in reservations.')
                : `<div class="entity-grid">
                    ${tables
                      .map(
                        (t) => `
                      <div class="card">
                        <div class="card-media" style="aspect-ratio:16/9;">
                          ${
                            t.images?.[0]?.url
                              ? secureImageTag(t.images[0].url, `Table ${t.table_code}`)
                              : `<div class="card-media-placeholder">Table ${escapeHtml(t.table_code)}</div>`
                          }
                        </div>
                        <div class="card-body flex-col gap-2">
                          <div class="flex justify-between items-center">
                            <h3 class="card-title">Table ${escapeHtml(t.table_code)}</h3>
                            ${statusBadge(t.is_active ? 'ACTIVE' : 'INACTIVE')}
                          </div>
                          <div class="text-sm text-secondary">Capacity: <strong>${t.capacity} guests</strong> ${t.table_type ? `· ${escapeHtml(t.table_type)}` : ''}</div>
                          <p class="text-xs text-muted">${escapeHtml(t.description || 'No description.')}</p>
                          <div class="flex gap-2 flex-wrap mt-2">
                            <button type="button" class="btn btn-secondary btn-sm" data-edit-table="${escapeHtml(t.table_id)}">Edit</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-img-table="${escapeHtml(t.table_id)}" data-code="${escapeHtml(t.table_code)}">Upload Photo</button>
                            ${
                              t.is_active
                                ? `<button type="button" class="btn btn-danger-outline btn-sm" data-deact-table="${escapeHtml(t.table_id)}">Deactivate</button>`
                                : `<button type="button" class="btn btn-primary btn-sm" data-react-table="${escapeHtml(t.table_id)}">Reactivate</button>`
                            }
                          </div>
                        </div>
                      </div>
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
                      <label class="form-label">Table Code <span class="req">*</span></label>
                      <input name="table_code" class="input" required value="${escapeHtml(existing?.table_code || '')}" placeholder="e.g. T1, VIP-2" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Seat Capacity <span class="req">*</span></label>
                      <input name="capacity" type="number" min="1" max="50" class="input" required value="${existing?.capacity || 4}" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Table Type</label>
                    <input name="table_type" class="input" value="${escapeHtml(existing?.table_type || '')}" placeholder="e.g. WINDOW, OUTDOOR, VIP, INDOOR" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Description</label>
                    <textarea name="description" class="textarea">${escapeHtml(existing?.description || '')}</textarea>
                  </div>
                  <div id="tm-err"></div>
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
              await tableService.deactivate(restaurant.restaurant_id, b.dataset.deactTable);
              showToast('Table deactivated.', 'info');
              load();
            })
          );
          stage.querySelectorAll('[data-react-table]').forEach((b) =>
            b.addEventListener('click', async () => {
              await tableService.update(restaurant.restaurant_id, b.dataset.reactTable, { is_active: true });
              showToast('Table reactivated.', 'success');
              load();
            })
          );
          stage.querySelectorAll('[data-img-table]').forEach((b) =>
            b.addEventListener('click', () => {
              openModal({
                title: `Upload Photo — Table ${b.dataset.code}`,
                size: 'sm',
                bodyHtml: `
                  <form id="timg-form" class="flex-col gap-3">
                    <input id="timg-file" type="file" accept="image/png,image/jpeg,image/webp" class="input" required />
                    <input name="caption" class="input" placeholder="Optional caption" />
                    <div id="timg-preview"></div>
                    <div class="flex justify-end gap-2">
                      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
                      <button type="submit" class="btn btn-primary">Upload</button>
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

// 4. Menu Management (Owner & Manager: Full CRUD; Staff: Availability Toggle Only)
export function renderRestaurantMenuPage(root) {
  const role = store.state.user?.role;
  const prefix = getRolePrefix(role);
  const isStaff = role === 'RESTAURANT_STAFF';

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
          const items = itemData.items || [];
          const catMap = new Map(categories.map((c) => [c.category_id, c.category_name]));

          stage.innerHTML = `
            ${
              !isStaff
                ? `<div class="card mb-5">
                    <div class="card-header">
                      <h3 class="card-title">Menu Categories (${categories.length})</h3>
                      <button type="button" class="btn btn-secondary btn-sm" id="btn-add-cat">+ New Category</button>
                    </div>
                    <div class="card-body">
                      ${
                        categories.length === 0
                          ? `<p class="text-sm text-muted">No categories yet.</p>`
                          : `<div class="flex gap-2 flex-wrap">
                              ${categories
                                .map(
                                  (c) => `
                                <span class="badge ${c.is_active ? 'badge-primary' : 'badge-neutral'}" style="padding:0.45rem 0.75rem;">
                                  ${escapeHtml(c.category_name)}
                                  ${c.is_active ? `<button type="button" data-del-cat="${escapeHtml(c.category_id)}" style="border:none;background:none;margin-left:6px;color:inherit;font-weight:700;" title="Deactivate">&times;</button>` : ' (Inactive)'}
                                </span>
                              `
                                )
                                .join('')}
                            </div>`
                      }
                    </div>
                  </div>`
                : `<div class="alert alert-info mb-4 text-sm">As Restaurant Staff, you can mark menu items Available or Sold Out in real time. Pricing and menu details are managed by Owners and Managers.</div>`
            }

            <div class="card">
              <div class="card-header">
                <h3 class="card-title">Food & Drink Items (${items.length})</h3>
                ${!isStaff ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-item">+ Add Menu Item</button>` : ''}
              </div>
              <div class="table-wrap">
                ${
                  items.length === 0
                    ? emptyState('No menu items yet', 'Add food items so customers can browse and place orders.')
                    : `<table class="data-table">
                        <thead>
                          <tr>
                            <th>Dish</th>
                            <th>Category</th>
                            <th>Price</th>
                            <th>Availability</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${items
                            .map(
                              (item) => `
                            <tr>
                              <td>
                                <div class="flex items-center gap-3">
                                  <div style="width:52px;height:52px;border-radius:8px;overflow:hidden;background:var(--color-bg-subtle);flex-shrink:0;">
                                    ${item.images?.[0]?.url ? secureImageTag(item.images[0].url, item.item_name) : ''}
                                  </div>
                                  <div>
                                    <div class="font-semibold">${escapeHtml(item.item_name)}</div>
                                    <div class="text-xs text-muted">${escapeHtml((item.description || '').slice(0, 75))}</div>
                                  </div>
                                </div>
                              </td>
                              <td>${escapeHtml(catMap.get(item.category_id) || 'Uncategorized')}</td>
                              <td class="font-bold text-primary">${formatCurrency(item.price)}</td>
                              <td>${statusBadge(item.is_available ? 'AVAILABLE' : 'UNAVAILABLE')}</td>
                              <td>
                                <div class="flex gap-2 flex-wrap">
                                  <button type="button" class="btn btn-secondary btn-sm" data-toggle-avail="${escapeHtml(item.menu_item_id)}" data-next="${!item.is_available}">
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
                      </table>`
                }
              </div>
            </div>
          `;

          hydrateSecureImages(stage);

          stage.querySelectorAll('[data-toggle-avail]').forEach((b) =>
            b.addEventListener('click', async () => {
              try {
                await menuService.updateItem(restaurant.restaurant_id, b.dataset.toggleAvail, {
                  is_available: b.dataset.next === 'true',
                });
                showToast('Item availability updated.', 'success');
                load();
              } catch (err) {
                showToast(err.message, 'danger');
              }
            })
          );

          if (!isStaff) {
            stage.querySelector('#btn-add-cat')?.addEventListener('click', () => {
              openModal({
                title: 'New Menu Category',
                size: 'sm',
                bodyHtml: `
                  <form id="cat-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Category Name <span class="req">*</span></label>
                      <input name="category_name" class="input" required placeholder="e.g. Seafood, Drinks, Desserts" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Description</label>
                      <input name="description" class="input" />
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
                await menuService.deactivateCategory(restaurant.restaurant_id, b.dataset.delCat);
                showToast('Category deactivated.', 'info');
                load();
              })
            );

            function openItemModal(existing = null) {
              const activeCats = categories.filter((c) => c.is_active);
              openModal({
                title: existing ? `Edit ${existing.item_name}` : 'Add Menu Item',
                bodyHtml: `
                  <form id="item-form" class="flex-col gap-3">
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label">Item Name <span class="req">*</span></label>
                        <input name="item_name" class="input" required value="${escapeHtml(existing?.item_name || '')}" />
                      </div>
                      <div class="form-group">
                        <label class="form-label">Price (PHP) <span class="req">*</span></label>
                        <input name="price" type="number" step="0.01" min="0" class="input" required value="${existing?.price ?? ''}" />
                      </div>
                    </div>
                    <div class="form-group">
                      <label class="form-label">Category</label>
                      <select name="category_id" class="select">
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
                      <label class="form-label">Description</label>
                      <textarea name="description" class="textarea">${escapeHtml(existing?.description || '')}</textarea>
                    </div>
                    <div class="form-group">
                      <label class="form-label">Ingredients</label>
                      <input name="ingredients" class="input" value="${escapeHtml(existing?.ingredients || '')}" />
                    </div>
                    <div id="im-err"></div>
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
                      ingredients: fd.get('ingredients').trim() || null,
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

            stage.querySelector('#btn-add-item')?.addEventListener('click', () => openItemModal(null));
            stage.querySelectorAll('[data-edit-item]').forEach((b) =>
              b.addEventListener('click', () => {
                const it = items.find((i) => i.menu_item_id === b.dataset.editItem);
                if (it) openItemModal(it);
              })
            );
            stage.querySelectorAll('[data-del-item]').forEach((b) =>
              b.addEventListener('click', async () => {
                const ok = await confirmDialog({
                  title: 'Delete Menu Item',
                  message: 'Soft-delete this menu item? Historical order snapshots will remain intact.',
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (!ok) return;
                await menuService.deleteItem(restaurant.restaurant_id, b.dataset.delItem);
                showToast('Menu item deleted.', 'info');
                load();
              })
            );
            stage.querySelectorAll('[data-img-item]').forEach((b) =>
              b.addEventListener('click', () => {
                openModal({
                  title: `Upload Dish Photo — ${b.dataset.name}`,
                  size: 'sm',
                  bodyHtml: `
                    <form id="mimg-form" class="flex-col gap-3">
                      <input id="mimg-file" type="file" accept="image/png,image/jpeg,image/webp" class="input" required />
                      <div id="mimg-preview"></div>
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
  const prefix = getRolePrefix(store.state.user?.role);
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
            <div class="two-col-layout">
              <div class="card">
                <div class="card-header"><h3 class="card-title">Configured Payment Accounts</h3></div>
                <div class="card-body">
                  ${
                    methods.length === 0
                      ? emptyState('No online payment accounts', 'Add a GCash, Maya, or Bank account so customers can transfer payments directly to you.')
                      : methods
                          .map(
                            (pm) => `
                        <div class="card mb-3">
                          <div class="card-body flex justify-between items-center flex-wrap gap-3">
                            <div>
                              <div class="flex items-center gap-2">
                                <strong>${escapeHtml(pm.provider_name)}</strong>
                                ${statusBadge(pm.is_active ? 'ACTIVE' : 'INACTIVE')}
                              </div>
                              <div class="text-sm text-secondary">${escapeHtml(pm.account_name || '—')} · <span class="mono">${escapeHtml(pm.account_number_masked || '—')}</span></div>
                              ${pm.payment_instructions ? `<div class="text-xs text-muted mt-1">${escapeHtml(pm.payment_instructions)}</div>` : ''}
                            </div>
                            <div class="flex items-center gap-2">
                              ${
                                pm.qr_url
                                  ? `<div style="width:72px;height:72px;border:1px solid var(--color-border);border-radius:6px;overflow:hidden;">${secureImageTag(pm.qr_url, 'QR')}</div>`
                                  : ''
                              }
                              <button type="button" class="btn btn-secondary btn-sm" data-toggle-pm="${escapeHtml(pm.restaurant_payment_method_id)}" data-next="${!pm.is_active}">
                                ${pm.is_active ? 'Disable' : 'Enable'}
                              </button>
                            </div>
                          </div>
                        </div>
                      `
                          )
                          .join('')
                  }
                </div>
              </div>

              <div class="card">
                <div class="card-header"><h3 class="card-title">Add Payment Account</h3></div>
                <div class="card-body">
                  <form id="pm-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Provider Name <span class="req">*</span></label>
                      <input name="provider_name" class="input" required placeholder="e.g. GCash, Maya, BPI, LandBank" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Account Name</label>
                      <input name="account_name" class="input" placeholder="Business or owner account name" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Account Number (Masked or Public Transfer #)</label>
                      <input name="account_number_masked" class="input" placeholder="e.g. 0917-XXX-9999" />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Transfer Instructions</label>
                      <textarea name="payment_instructions" class="textarea" placeholder="Send exact order total and upload receipt…"></textarea>
                    </div>
                    <div class="form-group">
                      <label class="form-label">QR Code Image (optional)</label>
                      <input id="pm-qr-file" type="file" accept="image/png,image/jpeg,image/webp" class="input" />
                      <div id="pm-qr-preview"></div>
                    </div>
                    <button type="submit" class="btn btn-primary">Add Payment Account</button>
                  </form>
                </div>
              </div>
            </div>
          `;

          hydrateSecureImages(stage);
          const qrInput = stage.querySelector('#pm-qr-file');
          bindFilePreview(qrInput, stage.querySelector('#pm-qr-preview'));

          stage.querySelectorAll('[data-toggle-pm]').forEach((b) =>
            b.addEventListener('click', async () => {
              await restaurantService.updatePaymentMethod(
                restaurant.restaurant_id,
                b.dataset.togglePm,
                { is_active: b.dataset.next === 'true' }
              );
              showToast('Payment account status updated.', 'success');
              load();
            })
          );

          stage.querySelector('#pm-form').addEventListener('submit', async (e) => {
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
              <div class="card">
                <div class="card-header"><h3 class="card-title">Restaurant Memberships (${staff.length})</h3></div>
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Member</th>
                        <th>Role</th>
                        <th>Status</th>
                        <th>Actions</th>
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
                              <td>
                                <div class="font-semibold">${escapeHtml(m.first_name)} ${escapeHtml(m.last_name)}</div>
                                <div class="text-xs text-muted">${escapeHtml(m.email || m.mobile_number || '')}</div>
                              </td>
                              <td><span class="badge badge-primary">${escapeHtml(m.member_role.replace(/_/g, ' '))}</span></td>
                              <td>${statusBadge(m.is_active ? 'ACTIVE' : 'INACTIVE')}</td>
                              <td>
                                ${
                                  canManage
                                    ? `<button type="button" class="btn btn-secondary btn-sm" data-toggle-staff="${escapeHtml(m.membership_id)}" data-next="${!m.is_active}">
                                        ${m.is_active ? 'Deactivate' : 'Activate'}
                                      </button>`
                                    : `<span class="text-xs text-muted">—</span>`
                                }
                              </td>
                            </tr>
                          `;
                        })
                        .join('')}
                    </tbody>
                  </table>
                </div>
              </div>

              <div class="card">
                <div class="card-header"><h3 class="card-title">Add New Team Member</h3></div>
                <div class="card-body">
                  <form id="staff-add-form" class="flex-col gap-3">
                    <div class="form-group">
                      <label class="form-label">Role <span class="req">*</span></label>
                      <select name="member_role" class="select">
                        <option value="RESTAURANT_STAFF">Restaurant Staff</option>
                        ${isOwner ? `<option value="RESTAURANT_MANAGER">Restaurant Manager</option>` : ''}
                      </select>
                    </div>
                    <div class="form-grid">
                      <div class="form-group">
                        <label class="form-label">First Name <span class="req">*</span></label>
                        <input name="first_name" class="input" required />
                      </div>
                      <div class="form-group">
                        <label class="form-label">Last Name <span class="req">*</span></label>
                        <input name="last_name" class="input" required />
                      </div>
                    </div>
                    <div class="form-group">
                      <label class="form-label">Email <span class="req">*</span></label>
                      <input name="email" type="email" class="input" required />
                    </div>
                    <div class="form-group">
                      <label class="form-label">Temporary Password <span class="req">*</span></label>
                      <input name="password" type="password" class="input" required minlength="8" />
                    </div>
                    <div id="staff-err"></div>
                    <button type="submit" class="btn btn-primary">Create & Assign Member</button>
                  </form>
                </div>
              </div>
            </div>
          `;

          stage.querySelectorAll('[data-toggle-staff]').forEach((b) =>
            b.addEventListener('click', async () => {
              try {
                await restaurantService.updateStaff(restaurant.restaurant_id, b.dataset.toggleStaff, {
                  is_active: b.dataset.next === 'true',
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
