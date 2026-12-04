import { escapeHtml } from '../core/dom.js';
import { getDefaultHomeForRole, ROLE_LABELS } from '../core/format.js';
import { store } from '../core/store.js';
import { authService } from '../services/authService.js';
import { notificationService } from '../services/notificationService.js';
import { renderPublicShell } from '../components/navbar.js';
import { statusBadge } from '../components/badges.js';
import { showToast } from '../components/toast.js';

export function renderLoginPage(root) {
  renderPublicShell(
    root,
    '#/login',
    `
    <div class="auth-wrapper">
      <div class="auth-card">
        <div class="mb-6">
          <h1 style="font-size:1.75rem;color:var(--color-primary);">Welcome back</h1>
          <p class="text-sm text-secondary mt-1">Sign in to DAPITAN DINE with your email or mobile number.</p>
        </div>

        <form id="login-form" class="flex-col gap-4">
          <div class="form-group">
            <label class="form-label" for="login-id">Email or Mobile Number <span class="req">*</span></label>
            <input id="login-id" type="text" class="input" required autocomplete="username" placeholder="you@example.com or +639..." />
          </div>

          <div class="form-group">
            <label class="form-label" for="login-pw">Password <span class="req">*</span></label>
            <input id="login-pw" type="password" class="input" required autocomplete="current-password" placeholder="Enter your password" />
          </div>

          <div id="login-error"></div>

          <button type="submit" class="btn btn-primary btn-lg w-full" id="login-submit">Sign In</button>
        </form>

        <div class="mt-6 text-sm text-secondary" style="border-top:1px solid var(--color-border);padding-top:1rem;">
          <p>New to Dapitan Dine? <a href="#/register" class="font-semibold">Create a Customer account</a></p>
          <p class="mt-1">Own a restaurant in Dapitan City? <a href="#/register-owner" class="font-semibold">Register as a Restaurant Owner</a></p>
        </div>
      </div>
    </div>
    `,
    (el) => {
      el.querySelector('#login-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = el.querySelector('#login-error');
        const btn = el.querySelector('#login-submit');
        errBox.innerHTML = '';
        btn.disabled = true;
        btn.textContent = 'Signing in…';

        try {
          const data = await authService.login({
            identifier: el.querySelector('#login-id').value.trim(),
            password: el.querySelector('#login-pw').value,
          });
          await notificationService.refreshUnreadCount();
          showToast(`Welcome back, ${data.user.first_name}!`, 'success');
          window.location.hash = getDefaultHomeForRole(data.user.role);
        } catch (err) {
          errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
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
    <div class="auth-wrapper">
      <div class="auth-card" style="max-width:580px;">
        <div class="mb-6">
          <span class="badge badge-primary mb-2">${isOwner ? 'Restaurant Partner' : 'Customer Account'}</span>
          <h1 style="font-size:1.75rem;color:var(--color-primary);">
            ${isOwner ? 'Partner Your Restaurant' : 'Create Your Customer Account'}
          </h1>
          <p class="text-sm text-secondary mt-1">
            ${
              isOwner
                ? 'Register as a restaurant owner to submit your business profile, permits, tables, and menu.'
                : 'Sign up to discover restaurants in Dapitan City, reserve tables, and place orders.'
            }
          </p>
        </div>

        <form id="register-form" class="flex-col gap-4">
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="reg-first">First Name <span class="req">*</span></label>
              <input id="reg-first" type="text" class="input" required maxlength="100" />
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-last">Last Name <span class="req">*</span></label>
              <input id="reg-last" type="text" class="input" required maxlength="100" />
            </div>
          </div>

          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="reg-email">Email Address</label>
              <input id="reg-email" type="email" class="input" placeholder="name@example.com" />
              <span class="form-hint">Provide email, mobile number, or both.</span>
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-mobile">Mobile Number</label>
              <input id="reg-mobile" type="tel" class="input" placeholder="+639171234567" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="reg-pw">Password <span class="req">*</span></label>
            <input id="reg-pw" type="password" class="input" required minlength="8" placeholder="Minimum 8 characters" />
          </div>

          ${
            !isOwner
              ? `
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="reg-barangay">Barangay</label>
                <input id="reg-barangay" type="text" class="input" placeholder="e.g. Dawo, Talisay, Taguilon" />
              </div>
              <div class="form-group">
                <label class="form-label" for="reg-birth">Birth Date</label>
                <input id="reg-birth" type="date" class="input" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-addr">Street / Address Line</label>
              <input id="reg-addr" type="text" class="input" placeholder="Dapitan City, Zamboanga del Norte" />
            </div>
          `
              : ''
          }

          <div id="reg-error"></div>

          <button type="submit" class="btn btn-primary btn-lg w-full" id="reg-submit">
            ${isOwner ? 'Create Restaurant Owner Account' : 'Create Customer Account'}
          </button>
        </form>

        <div class="mt-6 text-sm text-secondary" style="border-top:1px solid var(--color-border);padding-top:1rem;">
          Already have an account? <a href="#/login" class="font-semibold">Sign in</a>
          ${
            isOwner
              ? ` · <a href="#/register" class="font-semibold">Register as a Customer instead</a>`
              : ` · <a href="#/register-owner" class="font-semibold">Register as a Restaurant Owner</a>`
          }
        </div>
      </div>
    </div>
    `,
    (el) => {
      el.querySelector('#register-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = el.querySelector('#reg-error');
        const btn = el.querySelector('#reg-submit');
        errBox.innerHTML = '';

        const email = el.querySelector('#reg-email').value.trim() || null;
        const mobile_number = el.querySelector('#reg-mobile').value.trim() || null;
        if (!email && !mobile_number) {
          errBox.innerHTML = `<div class="alert alert-danger">Please provide at least an email address or a mobile number.</div>`;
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
          errBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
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
    <div class="flex justify-between items-center flex-wrap gap-3 mb-6">
      <div>
        <h1 style="font-size:1.9rem;color:var(--color-primary);">Account Profile</h1>
        <p class="text-sm text-secondary mt-1">Manage your personal details and security settings.</p>
      </div>
      <div class="flex items-center gap-2">
        <span class="badge badge-primary">${escapeHtml(ROLE_LABELS[user.role] || user.role)}</span>
        ${isCustomer ? statusBadge(latestVerification?.status || 'UNVERIFIED') : ''}
      </div>
    </div>

    <div class="two-col-layout">
      <div class="card">
        <div class="card-header"><h3 class="card-title">Personal Information</h3></div>
        <div class="card-body">
          <form id="profile-form" class="flex-col gap-4">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="pf-first">First Name <span class="req">*</span></label>
                <input id="pf-first" class="input" required value="${escapeHtml(user.first_name)}" />
              </div>
              <div class="form-group">
                <label class="form-label" for="pf-last">Last Name <span class="req">*</span></label>
                <input id="pf-last" class="input" required value="${escapeHtml(user.last_name)}" />
              </div>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="pf-email">Email Address</label>
                <input id="pf-email" type="email" class="input" value="${escapeHtml(user.email || '')}" />
              </div>
              <div class="form-group">
                <label class="form-label" for="pf-mobile">Mobile Number</label>
                <input id="pf-mobile" type="tel" class="input" value="${escapeHtml(user.mobile_number || '')}" />
              </div>
            </div>
            ${
              isCustomer
                ? `
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label" for="pf-birth">Birth Date</label>
                  <input id="pf-birth" type="date" class="input" value="${escapeHtml(customerProfile?.birth_date?.slice(0, 10) || '')}" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="pf-barangay">Barangay</label>
                  <input id="pf-barangay" class="input" value="${escapeHtml(customerProfile?.barangay || '')}" />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label" for="pf-addr">Address Line</label>
                <input id="pf-addr" class="input" value="${escapeHtml(customerProfile?.address_line || '')}" />
              </div>
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label" for="pf-city">City</label>
                  <input id="pf-city" class="input" value="${escapeHtml(customerProfile?.city || 'Dapitan City')}" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="pf-prov">Province</label>
                  <input id="pf-prov" class="input" value="${escapeHtml(customerProfile?.province || 'Zamboanga del Norte')}" />
                </div>
              </div>
            `
                : ''
            }
            <div id="pf-msg"></div>
            <div class="flex justify-end">
              <button type="submit" class="btn btn-primary" id="pf-save">Save Changes</button>
            </div>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Change Password</h3></div>
        <div class="card-body">
          <form id="pw-form" class="flex-col gap-4">
            <div class="form-group">
              <label class="form-label" for="pw-cur">Current Password <span class="req">*</span></label>
              <input id="pw-cur" type="password" class="input" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="pw-new">New Password <span class="req">*</span></label>
              <input id="pw-new" type="password" class="input" required minlength="8" />
            </div>
            <div id="pw-msg"></div>
            <button type="submit" class="btn btn-secondary" id="pw-save">Update Password</button>
          </form>
        </div>
      </div>
    </div>
    `,
    (el) => {
      el.querySelector('#profile-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = el.querySelector('#pf-msg');
        const btn = el.querySelector('#pf-save');
        msg.innerHTML = '';
        btn.disabled = true;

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
          showToast('Profile updated.', 'success');
          msg.innerHTML = `<div class="alert alert-success">Profile changes saved.</div>`;
        } catch (err) {
          msg.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
        } finally {
          btn.disabled = false;
        }
      });

      el.querySelector('#pw-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = el.querySelector('#pw-msg');
        const btn = el.querySelector('#pw-save');
        msg.innerHTML = '';
        btn.disabled = true;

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
    <div class="card" style="max-width:560px;margin:3rem auto;">
      <div class="card-body state-box">
        <span class="badge badge-danger">403 Forbidden</span>
        <h2>Access Restricted</h2>
        <p class="text-sm text-secondary">
          Your current account does not have permission to view this section.
          ${requiredRoles.length ? `Required role: ${escapeHtml(requiredRoles.join(', '))}.` : ''}
        </p>
        <div class="flex gap-2 mt-3">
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
