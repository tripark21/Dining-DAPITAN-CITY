import { escapeHtml } from '../core/dom.js';
import { getDefaultHomeForRole, ROLE_LABELS } from '../core/format.js';
import { icons } from '../core/icons.js';
import { store } from '../core/store.js';
import { authService } from '../services/authService.js';
import { notificationService } from '../services/notificationService.js';
import { renderPublicShell } from '../components/navbar.js';
import { statusBadge } from '../components/badges.js';
import { showToast } from '../components/toast.js';

function bindPasswordToggles(root) {
  root.querySelectorAll('[data-pw-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = root.querySelector(`#${btn.dataset.pwToggle}`);
      if (!target) return;
      const showing = target.type === 'text';
      target.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', String(!showing));
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      btn.innerHTML = showing ? icons.eye : icons.eyeOff;
    });
  });
}

export function renderLoginPage(root) {
  renderPublicShell(
    root,
    '#/login',
    `
    <div class="auth-split">
      <aside class="auth-showcase" aria-label="About DAPITAN DINE">
        <div>
          <div class="hero-location">${icons.pin}<span>Dapitan City, Zamboanga del Norte</span></div>
          <h2>Dining reservations and local food ordering, built for trust.</h2>
          <p class="mt-3 text-sm" style="color:rgba(255,255,255,0.84);line-height:1.65;">
            Sign in to access your customer reservations and orders, manage your restaurant operations, or oversee platform governance.
          </p>
        </div>

        <div class="flex-col gap-3">
          <div class="hero-trust-item">
            <span class="hero-trust-icon">${icons.table}</span>
            <div>
              <strong>Real Table Selection</strong>
              <span>Pick your exact available table — never blindly auto-assigned.</span>
            </div>
          </div>
          <div class="hero-trust-item">
            <span class="hero-trust-icon">${icons.shield}</span>
            <div>
              <strong>Verified Diners &amp; Partners</strong>
              <span>Identity checks and permit approvals protect every transaction.</span>
            </div>
          </div>
          <div class="hero-trust-item">
            <span class="hero-trust-icon">${icons.creditCard}</span>
            <div>
              <strong>Direct Restaurant Payments</strong>
              <span>Pay cash or transfer straight to the restaurant with receipt verification.</span>
            </div>
          </div>
        </div>
      </aside>

      <div class="auth-card">
        <div class="mb-6">
          <h1 class="editorial-heading" style="font-size:1.85rem;color:var(--color-primary);">Welcome back</h1>
          <p class="text-sm text-secondary mt-1">Sign in to DAPITAN DINE with your email address or mobile number.</p>
        </div>

        <form id="login-form" class="flex-col gap-4" novalidate>
          <div class="form-group">
            <label class="form-label" for="login-id">Email or Mobile Number <span class="req">*</span></label>
            <input
              id="login-id"
              name="identifier"
              type="text"
              class="input"
              required
              autocomplete="username"
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              enterkeyhint="next"
              placeholder="you@example.com or +639..."
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="login-pw">Password <span class="req">*</span></label>
            <div class="input-group has-suffix">
              <input
                id="login-pw"
                name="password"
                type="password"
                class="input"
                required
                autocomplete="current-password"
                enterkeyhint="done"
                placeholder="Enter your password"
              />
              <button
                type="button"
                class="input-suffix-btn"
                data-pw-toggle="login-pw"
                aria-pressed="false"
                aria-label="Show password"
              >${icons.eye}</button>
            </div>
          </div>

          <div id="login-error" aria-live="assertive"></div>

          <button type="submit" class="btn btn-primary btn-lg w-full" id="login-submit">Sign In</button>
        </form>

        <hr class="divider" />

        <div class="flex-col gap-2 text-sm text-secondary">
          <p>New to Dapitan Dine? <a href="#/register" class="font-semibold">Create a Customer account</a></p>
          <p>Own a restaurant in Dapitan City? <a href="#/register-owner" class="font-semibold">Register as a Restaurant Owner</a></p>
        </div>
      </div>
    </div>
    `,
    (el) => {
      bindPasswordToggles(el);
      const form = el.querySelector('#login-form');
      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const idInput = el.querySelector('#login-id');
        const pwInput = el.querySelector('#login-pw');
        const errBox = el.querySelector('#login-error');
        const btn = el.querySelector('#login-submit');
        errBox.innerHTML = '';

        if (!idInput.value.trim()) {
          errBox.innerHTML = `<div class="alert alert-danger" role="alert">Please enter your email address or mobile number.</div>`;
          idInput.focus();
          return;
        }
        if (!pwInput.value) {
          errBox.innerHTML = `<div class="alert alert-danger" role="alert">Please enter your password.</div>`;
          pwInput.focus();
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Signing in…';

        try {
          const data = await authService.login({
            identifier: idInput.value.trim(),
            password: pwInput.value,
          });
          await notificationService.refreshUnreadCount();
          showToast(`Welcome back, ${data.user.first_name}!`, 'success');
          window.location.hash = getDefaultHomeForRole(data.user.role);
        } catch (err) {
          errBox.innerHTML = `<div class="alert alert-danger" role="alert">${escapeHtml(err.message)}</div>`;
          btn.disabled = false;
          btn.textContent = 'Sign In';
        }
      });
    }
  );
}

export function renderRegisterPage(root, defaultRole = 'CUSTOMER') {
  const isOwner = defaultRole === 'RESTAURANT_OWNER';
  renderPublicShell(
    root,
    isOwner ? '#/register-owner' : '#/register',
    `
    <div class="auth-split">
      <aside class="auth-showcase" aria-label="Account registration overview">
        <div>
          <div class="hero-location">${isOwner ? icons.store : icons.utensils}<span>${isOwner ? 'Restaurant Partner Onboarding' : 'Diner Registration'}</span></div>
          <h2>${isOwner ? 'Bring your Dapitan restaurant online with full control.' : 'Reserve tables and order from approved Dapitan restaurants.'}</h2>
          <p class="mt-3 text-sm" style="color:rgba(255,255,255,0.84);line-height:1.65;">
            ${
              isOwner
                ? 'Submit your restaurant profile and business permits, manage tables, schedules, menus, staff accounts, and direct payment accounts in one workspace.'
                : 'Browse approved local restaurants immediately. Complete a quick one-time identity verification to unlock table bookings and food orders.'
            }
          </p>
        </div>

        <div class="flex-col gap-3 text-sm" style="color:rgba(255,255,255,0.82);">
          <div class="flex items-center gap-2">${icons.checkCircle}<span>Protected private document storage</span></div>
          <div class="flex items-center gap-2">${icons.checkCircle}<span>Real-time reservation &amp; order updates</span></div>
          <div class="flex items-center gap-2">${icons.checkCircle}<span>Transparent platform policies</span></div>
        </div>
      </aside>

      <div class="auth-card">
        <div class="flex items-center justify-between flex-wrap gap-2 mb-5">
          <div class="filter-pills" role="navigation" aria-label="Choose account type">
            <a href="#/register" class="filter-pill ${!isOwner ? 'active' : ''}">Customer</a>
            <a href="#/register-owner" class="filter-pill ${isOwner ? 'active' : ''}">Restaurant Owner</a>
          </div>
          <span class="text-xs text-muted">Step 1 of 2</span>
        </div>

        <div class="mb-5">
          <h1 class="editorial-heading" style="font-size:1.72rem;color:var(--color-primary);">
            ${isOwner ? 'Partner Your Restaurant' : 'Create Customer Account'}
          </h1>
          <p class="text-sm text-secondary mt-1">
            ${
              isOwner
                ? 'Create your owner account to submit your restaurant application and business permits.'
                : 'Fill in your details below. Provide an email address, mobile number, or both.'
            }
          </p>
        </div>

        <form id="register-form" class="flex-col gap-4">
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="reg-first">First Name <span class="req">*</span></label>
              <input id="reg-first" name="first_name" type="text" class="input" required maxlength="100" autocomplete="given-name" />
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-last">Last Name <span class="req">*</span></label>
              <input id="reg-last" name="last_name" type="text" class="input" required maxlength="100" autocomplete="family-name" />
            </div>
          </div>

          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="reg-email">Email Address</label>
              <input
                id="reg-email"
                name="email"
                type="email"
                class="input"
                autocomplete="email"
                autocorrect="off"
                autocapitalize="none"
                placeholder="name@example.com"
              />
              <span class="form-hint">Email, mobile number, or both required.</span>
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-mobile">Mobile Number</label>
              <input id="reg-mobile" name="mobile_number" type="tel" class="input" autocomplete="tel" placeholder="+639171234567" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="reg-pw">Password <span class="req">*</span></label>
            <div class="input-group has-suffix">
              <input
                id="reg-pw"
                name="password"
                type="password"
                class="input"
                required
                minlength="8"
                autocomplete="new-password"
                aria-describedby="reg-pw-hint"
                placeholder="Minimum 8 characters"
              />
              <button
                type="button"
                class="input-suffix-btn"
                data-pw-toggle="reg-pw"
                aria-pressed="false"
                aria-label="Show password"
              >${icons.eye}</button>
            </div>
            <span id="reg-pw-hint" class="form-hint">Use at least 8 characters.</span>
          </div>

          ${
            !isOwner
              ? `
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="reg-barangay">Barangay</label>
                <input id="reg-barangay" name="barangay" type="text" class="input" placeholder="e.g. Dawo, Talisay, Taguilon" />
              </div>
              <div class="form-group">
                <label class="form-label" for="reg-birth">Birth Date</label>
                <input id="reg-birth" name="birth_date" type="date" class="input" autocomplete="bday" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-addr">Street / Address Line</label>
              <input id="reg-addr" name="address_line" type="text" class="input" autocomplete="street-address" placeholder="Dapitan City, Zamboanga del Norte" />
            </div>
          `
              : ''
          }

          <div id="reg-error" aria-live="assertive"></div>

          <button type="submit" class="btn btn-primary btn-lg w-full" id="reg-submit">
            ${isOwner ? 'Create Restaurant Owner Account' : 'Create Customer Account'}
          </button>
        </form>

        <hr class="divider" />
        <p class="text-sm text-secondary">
          Already have an account? <a href="#/login" class="font-semibold">Sign in</a>
        </p>
      </div>
    </div>
    `,
    (el) => {
      bindPasswordToggles(el);
      el.querySelector('#register-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = el.querySelector('#reg-error');
        const btn = el.querySelector('#reg-submit');
        errBox.innerHTML = '';

        const email = el.querySelector('#reg-email').value.trim() || null;
        const mobile_number = el.querySelector('#reg-mobile').value.trim() || null;
        if (!email && !mobile_number) {
          errBox.innerHTML = `<div class="alert alert-danger" role="alert">Please provide at least an email address or a mobile number.</div>`;
          el.querySelector('#reg-email').focus();
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Creating account…';

        try {
          const payload = {
            role: defaultRole,
            email,
            mobile_number,
            password: el.querySelector('#reg-pw').value,
            first_name: el.querySelector('#reg-first').value.trim(),
            last_name: el.querySelector('#reg-last').value.trim(),
          };
          if (!isOwner) {
            const barangay = el.querySelector('#reg-barangay')?.value.trim();
            const birth_date = el.querySelector('#reg-birth')?.value.trim();
            const address_line = el.querySelector('#reg-addr')?.value.trim();
            if (barangay) payload.barangay = barangay;
            if (birth_date) payload.birth_date = birth_date;
            if (address_line) payload.address_line = address_line;
          }

          await authService.register(payload);
          showToast('Account created successfully!', 'success');
          window.location.hash = isOwner ? '#/owner/dashboard' : '#/customer/verification';
        } catch (err) {
          errBox.innerHTML = `<div class="alert alert-danger" role="alert">${escapeHtml(err.message)}</div>`;
          btn.disabled = false;
          btn.textContent = isOwner ? 'Create Restaurant Owner Account' : 'Create Customer Account';
        }
      });
    }
  );
}

export function renderProfilePage(root) {
  const { user, customerProfile, latestVerification } = store.state;
  if (!user) {
    window.location.hash = '#/login';
    return;
  }

  const isCustomer = user.role === 'CUSTOMER';

  renderPublicShell(
    root,
    '#/profile',
    `
    <div class="page-header">
      <div>
        <nav aria-label="Breadcrumb" class="mb-2">
          <ol class="breadcrumbs">
            <li><a href="#/">Home</a></li>
            <li aria-current="page">Profile &amp; Account Settings</li>
          </ol>
        </nav>
        <h1 class="editorial-heading page-title">Account Profile</h1>
        <p class="page-lead">Manage your personal details, contact information, and account security.</p>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <span class="badge badge-primary">${escapeHtml(ROLE_LABELS[user.role] || user.role)}</span>
        ${isCustomer ? statusBadge(latestVerification?.status || 'UNVERIFIED') : ''}
        <a href="${getDefaultHomeForRole(user.role)}" class="btn btn-secondary btn-sm">Back to Dashboard</a>
      </div>
    </div>

    <div class="two-col-layout">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Personal Information</h2>
            <p class="card-subtitle">Used on reservations, orders, and restaurant communication.</p>
          </div>
        </div>
        <div class="card-body">
          <form id="profile-form" class="flex-col gap-4">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="pf-first">First Name <span class="req">*</span></label>
                <input id="pf-first" name="first_name" class="input" required autocomplete="given-name" value="${escapeHtml(user.first_name)}" />
              </div>
              <div class="form-group">
                <label class="form-label" for="pf-last">Last Name <span class="req">*</span></label>
                <input id="pf-last" name="last_name" class="input" required autocomplete="family-name" value="${escapeHtml(user.last_name)}" />
              </div>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="pf-email">Email Address</label>
                <input id="pf-email" name="email" type="email" class="input" autocomplete="email" value="${escapeHtml(user.email || '')}" />
              </div>
              <div class="form-group">
                <label class="form-label" for="pf-mobile">Mobile Number</label>
                <input id="pf-mobile" name="mobile_number" type="tel" class="input" autocomplete="tel" value="${escapeHtml(user.mobile_number || '')}" />
              </div>
            </div>
            ${
              isCustomer
                ? `
              <hr class="divider" />
              <div class="form-section-title">Address &amp; Personal Details</div>
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label" for="pf-birth">Birth Date</label>
                  <input id="pf-birth" name="birth_date" type="date" class="input" autocomplete="bday" value="${escapeHtml(customerProfile?.birth_date?.slice(0, 10) || '')}" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="pf-barangay">Barangay</label>
                  <input id="pf-barangay" name="barangay" class="input" value="${escapeHtml(customerProfile?.barangay || '')}" />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label" for="pf-addr">Street / Address Line</label>
                <input id="pf-addr" name="address_line" class="input" autocomplete="street-address" value="${escapeHtml(customerProfile?.address_line || '')}" />
              </div>
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label" for="pf-city">City</label>
                  <input id="pf-city" name="city" class="input" value="${escapeHtml(customerProfile?.city || 'Dapitan City')}" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="pf-prov">Province</label>
                  <input id="pf-prov" name="province" class="input" value="${escapeHtml(customerProfile?.province || 'Zamboanga del Norte')}" />
                </div>
              </div>
            `
                : ''
            }
            <div id="pf-msg" aria-live="polite"></div>
            <div class="flex justify-end">
              <button type="submit" class="btn btn-primary" id="pf-save">Save Changes</button>
            </div>
          </form>
        </div>
      </div>

      <div class="flex-col gap-5">
        ${
          isCustomer
            ? `
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Identity Verification</h2>
              ${statusBadge(latestVerification?.status || 'NOT_SUBMITTED')}
            </div>
            <div class="card-body flex-col gap-3">
              <p class="text-sm text-secondary">
                ${
                  latestVerification?.status === 'APPROVED'
                    ? 'Your identity is approved. You have full access to table reservations and food ordering.'
                    : 'Private identity documents are stored securely and reviewed only by System Administrators.'
                }
              </p>
              <div class="flex gap-2 flex-wrap">
                <a href="#/customer/verification" class="btn btn-secondary btn-sm">${icons.shield}<span>Manage Verification</span></a>
                <a href="#/customer/addresses" class="btn btn-secondary btn-sm">${icons.pin}<span>Delivery Addresses</span></a>
              </div>
            </div>
          </div>
        `
            : ''
        }

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Password &amp; Security</h2>
              <p class="card-subtitle">Update your account password anytime.</p>
            </div>
          </div>
          <div class="card-body">
            <form id="pw-form" class="flex-col gap-4">
              <div class="form-group">
                <label class="form-label" for="pw-cur">Current Password <span class="req">*</span></label>
                <div class="input-group has-suffix">
                  <input id="pw-cur" name="current_password" type="password" class="input" required autocomplete="current-password" />
                  <button type="button" class="input-suffix-btn" data-pw-toggle="pw-cur" aria-pressed="false" aria-label="Show current password">${icons.eye}</button>
                </div>
              </div>
              <div class="form-group">
                <label class="form-label" for="pw-new">New Password <span class="req">*</span></label>
                <div class="input-group has-suffix">
                  <input id="pw-new" name="new_password" type="password" class="input" required minlength="8" autocomplete="new-password" />
                  <button type="button" class="input-suffix-btn" data-pw-toggle="pw-new" aria-pressed="false" aria-label="Show new password">${icons.eye}</button>
                </div>
                <span class="form-hint">Minimum 8 characters.</span>
              </div>
              <div id="pw-msg" aria-live="polite"></div>
              <button type="submit" class="btn btn-secondary" id="pw-save">Update Password</button>
            </form>
          </div>
        </div>
      </div>
    </div>
    `,
    (el) => {
      bindPasswordToggles(el);

      el.querySelector('#profile-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = el.querySelector('#pf-msg');
        const btn = el.querySelector('#pf-save');
        msg.innerHTML = '';
        btn.disabled = true;
        btn.textContent = 'Saving…';

        try {
          const payload = {
            first_name: el.querySelector('#pf-first').value.trim(),
            last_name: el.querySelector('#pf-last').value.trim(),
            email: el.querySelector('#pf-email').value.trim() || null,
            mobile_number: el.querySelector('#pf-mobile').value.trim() || null,
          };
          if (isCustomer) {
            const birth = el.querySelector('#pf-birth').value.trim();
            if (birth) payload.birth_date = birth;
            payload.barangay = el.querySelector('#pf-barangay').value.trim() || null;
            payload.address_line = el.querySelector('#pf-addr').value.trim() || null;
            payload.city = el.querySelector('#pf-city').value.trim() || 'Dapitan City';
            payload.province = el.querySelector('#pf-prov').value.trim() || 'Zamboanga del Norte';
          }
          await authService.updateMe(payload);
          showToast('Profile updated successfully.', 'success');
          msg.innerHTML = `<div class="alert alert-success">Profile changes saved.</div>`;
        } catch (err) {
          msg.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Save Changes';
        }
      });

      el.querySelector('#pw-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = el.querySelector('#pw-msg');
        const btn = el.querySelector('#pw-save');
        msg.innerHTML = '';
        btn.disabled = true;
        btn.textContent = 'Updating…';

        try {
          await authService.changePassword(
            el.querySelector('#pw-cur').value,
            el.querySelector('#pw-new').value
          );
          el.querySelector('#pw-form').reset();
          showToast('Password updated successfully.', 'success');
          msg.innerHTML = `<div class="alert alert-success">Password changed.</div>`;
        } catch (err) {
          msg.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Update Password';
        }
      });
    }
  );
}

export function renderUnauthorizedPage(root, requiredRoles = []) {
  const { user } = store.state;
  renderPublicShell(
    root,
    '#/unauthorized',
    `
    <div class="card" style="max-width:560px;margin:2.5rem auto;">
      <div class="card-body state-box">
        <span class="badge badge-danger">403 Access Restricted</span>
        <h1 style="font-size:1.45rem;">Permission Required</h1>
        <p class="text-sm text-secondary" style="max-width:44ch;">
          Your current account does not have permission to view this section.
          ${
            requiredRoles.length
              ? `Allowed role${requiredRoles.length === 1 ? '' : 's'}: ${escapeHtml(
                  requiredRoles.map((r) => ROLE_LABELS[r] || r).join(', ')
                )}.`
              : ''
          }
        </p>
        <div class="flex gap-2 flex-wrap justify-center mt-2">
          <a href="${user ? getDefaultHomeForRole(user.role) : '#/login'}" class="btn btn-primary">
            ${user ? 'Go to My Dashboard' : 'Sign In'}
          </a>
          <a href="#/restaurants" class="btn btn-secondary">Browse Restaurants</a>
        </div>
      </div>
    </div>
    `
  );
}
