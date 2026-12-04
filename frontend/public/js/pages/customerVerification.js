import { escapeHtml } from '../core/dom.js';
import { formatDateTime } from '../core/format.js';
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
    <div class="mb-6">
      <h1 style="font-size:1.9rem;color:var(--color-primary);">Customer Identity Verification</h1>
      <p class="text-sm text-secondary mt-1">To protect restaurants from fake bookings and orders, DAPITAN DINE requires one-time identity verification before booking tables or ordering food.</p>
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
              <div class="flex-col gap-4">
                <div class="card">
                  <div class="card-header">
                    <h3 class="card-title">Current Verification Status</h3>
                    ${statusBadge(latest?.status || 'NOT_SUBMITTED')}
                  </div>
                  <div class="card-body">
                    ${
                      latest?.status === 'APPROVED'
                        ? `<div class="alert alert-success">Your identity is verified! You now have full access to table reservations and food ordering across Dapitan City.</div>`
                        : latest?.status === 'PENDING'
                        ? `<div class="alert alert-info">Your submitted identity document is currently under review by a System Administrator.</div>`
                        : latest?.status === 'REJECTED' || latest?.status === 'RESUBMISSION_REQUIRED'
                        ? `<div class="alert alert-danger">
                            <div>
                              <strong>Action Required (${escapeHtml(latest.status.replace(/_/g, ' '))}):</strong>
                              <p class="mt-1">${escapeHtml(latest.review_remarks || 'Please upload a clearer valid government ID.')}</p>
                            </div>
                          </div>`
                        : `<div class="alert alert-warning">You have not submitted an identity document yet. Upload a valid government ID below to unlock reservations and ordering.</div>`
                    }
                  </div>
                </div>

                ${
                  canSubmit
                    ? `<div class="card">
                        <div class="card-header"><h3 class="card-title">${latest ? 'Resubmit Identity Document' : 'Submit Identity Document'}</h3></div>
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
                                <label class="form-label" for="ver-num">ID Number (optional — stored hashed)</label>
                                <input id="ver-num" type="text" class="input" placeholder="e.g. PSN-1234-5678-9012" />
                              </div>
                            </div>
                            <div class="form-group">
                              <label class="form-label" for="ver-file">ID Photo or PDF (Max 10 MB) <span class="req">*</span></label>
                              <div class="upload-box">
                                <input id="ver-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" required />
                                <div id="ver-preview" class="flex-col gap-2"></div>
                              </div>
                              <span class="form-hint">Stored in private protected storage; accessible only to you and authorized System Administrators.</span>
                            </div>
                            <div id="ver-err"></div>
                            <button type="submit" class="btn btn-primary" id="ver-submit">Submit for Verification</button>
                          </form>
                        </div>
                      </div>`
                    : ''
                }
              </div>

              <div class="flex-col gap-4">
                <div class="card">
                  <div class="card-header"><h3 class="card-title">Submitted Documents</h3></div>
                  <div class="card-body">
                    ${
                      docs.length === 0
                        ? emptyState('No documents uploaded', 'Your uploaded identity documents will be listed here.')
                        : `<div class="flex-col gap-3">
                            ${docs
                              .map(
                                (d) => `
                              <div class="flex justify-between items-center flex-wrap gap-2" style="padding-bottom:0.75rem;border-bottom:1px solid var(--color-border);">
                                <div>
                                  <div class="font-semibold text-sm">${escapeHtml(d.document_type)} ${d.is_current ? '<span class="badge badge-primary">Current</span>' : ''}</div>
                                  <div class="text-xs text-muted">${escapeHtml(d.original_filename || 'Document')} · ${formatDateTime(d.uploaded_at)}</div>
                                </div>
                                <button type="button" class="btn btn-secondary btn-sm" data-view-doc="${escapeHtml(d.download_url)}" data-doc-name="${escapeHtml(d.original_filename || d.document_type)}">Preview</button>
                              </div>
                            `
                              )
                              .join('')}
                          </div>`
                    }
                  </div>
                </div>

                <div class="card">
                  <div class="card-header"><h3 class="card-title">Verification Review History</h3></div>
                  <div class="card-body">
                    ${
                      history.length === 0
                        ? `<p class="text-sm text-muted">No review records yet.</p>`
                        : `<div class="flex-col gap-3">
                            ${history
                              .map(
                                (h) => `
                              <div style="padding-bottom:0.75rem;border-bottom:1px solid var(--color-border);">
                                <div class="flex justify-between items-center">
                                  ${statusBadge(h.status)}
                                  <span class="text-xs text-muted">${formatDateTime(h.reviewed_at || h.created_at)}</span>
                                </div>
                                ${h.review_remarks ? `<p class="text-sm text-secondary mt-1">${escapeHtml(h.review_remarks)}</p>` : ''}
                              </div>
                            `
                              )
                              .join('')}
                          </div>`
                    }
                  </div>
                </div>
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
              errBox.innerHTML = `<div class="alert alert-danger">Please choose a document file.</div>`;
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
              btn.textContent = 'Submit for Verification';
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
