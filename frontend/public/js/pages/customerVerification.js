import { escapeHtml } from '../core/dom.js';
import { formatDateTime } from '../core/format.js';
import { icons } from '../core/icons.js';
import { authService } from '../services/authService.js';
import { verificationService } from '../services/verificationService.js';
import { emptyState, errorState, loadingState, statusBadge } from '../components/badges.js';
import { openSecureDocumentModal } from '../components/modal.js';
import { renderPublicShell } from '../components/navbar.js';
import { bindFilePreview } from '../components/secureMedia.js';
import { showToast } from '../components/toast.js';

export function renderCustomerVerificationPage(root) {
  renderPublicShell(
    root,
    '#/customer/verification',
    `
    <div class="page-header">
      <div>
        <nav aria-label="Breadcrumb" class="mb-2">
          <ol class="breadcrumbs">
            <li><a href="#/">Home</a></li>
            <li><a href="#/customer/dashboard">Dashboard</a></li>
            <li aria-current="page">Identity Verification</li>
          </ol>
        </nav>
        <h1 class="editorial-heading page-title">Customer Identity Verification</h1>
        <p class="page-lead">One-time identity verification protects local Dapitan restaurants from fraudulent reservations and orders. Your documents remain strictly private.</p>
      </div>
    </div>
    <div id="ver-stage">${loadingState('Loading verification status…')}</div>
    `,
    async (el) => {
      const stage = el.querySelector('#ver-stage');

      async function load() {
        try {
          const data = await verificationService.getMyVerifications();
          const latest = data.latest_verification;
          const history = data.verification_history || [];
          const docs = data.identity_documents || [];
          const canSubmit = !latest || latest.status === 'REJECTED' || latest.status === 'RESUBMISSION_REQUIRED';

          stage.innerHTML = `
            <div class="two-col-layout">
              <div class="flex-col gap-5">
                <section class="card">
                  <div class="card-header">
                    <h2 class="card-title">Verification Status</h2>
                    ${statusBadge(latest?.status || 'NOT_SUBMITTED')}
                  </div>
                  <div class="card-body">
                    ${
                      latest?.status === 'APPROVED'
                        ? `<div class="alert alert-success"><span class="alert-icon">${icons.checkCircle}</span><div>Your identity is approved. You have full access to table reservations and food ordering across Dapitan City.</div></div>`
                        : latest?.status === 'PENDING'
                        ? `<div class="alert alert-info"><span class="alert-icon">${icons.clock}</span><div>Your identity document has been received and is awaiting review by a System Administrator.</div></div>`
                        : latest?.status === 'REJECTED' || latest?.status === 'RESUBMISSION_REQUIRED'
                        ? `<div class="alert alert-danger">
                            <span class="alert-icon">${icons.alert}</span>
                            <div>
                              <strong>Action Required (${escapeHtml(latest.status.replace(/_/g, ' '))}):</strong>
                              <p class="mt-1">${escapeHtml(latest.review_remarks || 'Please submit a clearer copy of a valid government ID.')}</p>
                            </div>
                          </div>`
                        : `<div class="alert alert-warning"><span class="alert-icon">${icons.shield}</span><div>You have not submitted an identity document yet. Upload a valid government ID below to unlock reservations and ordering.</div></div>`
                    }
                  </div>
                </section>

                ${
                  canSubmit
                    ? `<section class="card">
                        <div class="card-header">
                          <div>
                            <h2 class="card-title">${latest ? 'Resubmit Identity Document' : 'Submit Identity Document'}</h2>
                            <p class="card-subtitle">Stored in protected private storage — never publicly accessible.</p>
                          </div>
                        </div>
                        <div class="card-body">
                          <form id="ver-upload-form" class="flex-col gap-4">
                            <div class="form-grid">
                              <div class="form-group">
                                <label class="form-label" for="ver-type">Document Type <span class="req">*</span></label>
                                <select id="ver-type" class="select" required>
                                  <option value="PHILSYS_ID">Philippine National ID (PhilSys)</option>
                                  <option value="DRIVERS_LICENSE">Driver's License</option>
                                  <option value="PASSPORT">Philippine Passport</option>
                                  <option value="UMID">UMID / SSS / GSIS ID</option>
                                  <option value="POSTAL_ID">Postal ID</option>
                                  <option value="SCHOOL_ID">Valid Student ID</option>
                                </select>
                              </div>
                              <div class="form-group">
                                <label class="form-label" for="ver-num">ID Number (optional)</label>
                                <input id="ver-num" type="text" class="input" placeholder="Stored securely hashed" autocomplete="off" />
                              </div>
                            </div>

                            <div class="form-group">
                              <label class="form-label" for="ver-file">ID Photo or PDF (Max 10 MB) <span class="req">*</span></label>
                              <div class="upload-box">
                                <input id="ver-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" required />
                                <div id="ver-preview" class="flex-col gap-2"></div>
                              </div>
                              <span class="form-hint">Accessible only to you and authorized System Administrators. Restaurants never see your ID.</span>
                            </div>

                            <div id="ver-err" aria-live="assertive"></div>
                            <button type="submit" class="btn btn-primary" id="ver-submit">${icons.upload}<span>Submit for Verification</span></button>
                          </form>
                        </div>
                      </section>`
                    : ''
                }
              </div>

              <div class="flex-col gap-5">
                <section class="card">
                  <div class="card-header"><h2 class="card-title">Submitted Private Documents</h2></div>
                  <div class="card-body">
                    ${
                      docs.length === 0
                        ? emptyState('No documents uploaded', 'Uploaded identity documents appear here with private preview controls.', '', icons.file)
                        : `<div class="list-stack">
                            ${docs
                              .map(
                                (d) => `
                              <div class="list-row">
                                <div>
                                  <div class="font-semibold text-sm flex items-center gap-2">
                                    <span>${escapeHtml(d.document_type.replace(/_/g, ' '))}</span>
                                    ${d.is_current ? '<span class="badge badge-primary">Current</span>' : ''}
                                  </div>
                                  <div class="text-xs text-muted mt-1">${escapeHtml(d.original_filename || 'Document')} · ${formatDateTime(d.uploaded_at)}</div>
                                </div>
                                <button type="button" class="btn btn-secondary btn-sm" data-view-doc="${escapeHtml(d.download_url)}" data-doc-name="${escapeHtml(d.original_filename || d.document_type)}">Preview</button>
                              </div>
                            `
                              )
                              .join('')}
                          </div>`
                    }
                  </div>
                </section>

                <section class="card">
                  <div class="card-header"><h2 class="card-title">Verification Review History</h2></div>
                  <div class="card-body">
                    ${
                      history.length === 0
                        ? `<p class="text-sm text-muted">No review decisions recorded yet.</p>`
                        : `<div class="list-stack">
                            ${history
                              .map(
                                (h) => `
                              <div class="list-row" style="align-items:flex-start;">
                                <div class="flex-1">
                                  <div class="flex justify-between items-center gap-2">
                                    ${statusBadge(h.status)}
                                    <span class="text-xs text-muted">${formatDateTime(h.reviewed_at || h.created_at)}</span>
                                  </div>
                                  ${h.review_remarks ? `<p class="text-sm text-secondary mt-2">${escapeHtml(h.review_remarks)}</p>` : ''}
                                </div>
                              </div>
                            `
                              )
                              .join('')}
                          </div>`
                    }
                  </div>
                </section>
              </div>
            </div>
          `;

          const fileInput = stage.querySelector('#ver-file');
          bindFilePreview(fileInput, stage.querySelector('#ver-preview'));

          stage.querySelectorAll('[data-view-doc]').forEach((btn) => {
            btn.addEventListener('click', () => {
              openSecureDocumentModal({
                title: btn.dataset.docName,
                downloadUrl: btn.dataset.viewDoc,
                filename: btn.dataset.docName,
              });
            });
          });

          stage.querySelector('#ver-upload-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const errBox = stage.querySelector('#ver-err');
            const btn = stage.querySelector('#ver-submit');
            errBox.innerHTML = '';
            const file = fileInput.files?.[0];
            if (!file) {
              errBox.innerHTML = `<div class="alert alert-danger">Please select an ID image or PDF file.</div>`;
              return;
            }
            btn.disabled = true;
            btn.textContent = 'Uploading…';
            try {
              await verificationService.uploadDocument({
                document_type: stage.querySelector('#ver-type').value,
                document_number: stage.querySelector('#ver-num').value,
                file,
              });
              await authService.hydrateMe();
              showToast('Identity document submitted for administrator review!', 'success');
              await load();
            } catch (err) {
              errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
              btn.disabled = false;
              btn.innerHTML = `${icons.upload}<span>Submit for Verification</span>`;
            }
          });
        } catch (err) {
          stage.innerHTML = errorState(err.message);
        }
      }

      await load();
    }
  );
}
