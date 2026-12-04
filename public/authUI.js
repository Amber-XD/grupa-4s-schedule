import {
  escapeHtml,
  showToast,
  apiRequest,
  updateNavActiveCount,
} from './shared.js';

/**
 * Global auth state shared between pages.
 * After calling initAuth(), currentUser is populated and the UI is patched.
 */
export const authState = {
  currentUser: null,
  permissions: { canEdit: false, canDelete: false, canManageUsers: false },
};

export async function fetchMe() {
  const data = await apiRequest('/api/auth/me');
  authState.currentUser = data.user;
  authState.permissions = data.permissions || {
    canEdit: false,
    canDelete: false,
    canManageUsers: false,
  };
  return data;
}

export async function loginUser(username, password) {
  const data = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  authState.currentUser = data.user;
  await fetchMe();
  return data.user;
}

export async function registerUser(username, password) {
  const data = await apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  authState.currentUser = data.user;
  await fetchMe();
  return data.user;
}

export async function logoutUser() {
  await apiRequest('/api/auth/logout', { method: 'POST' });
  authState.currentUser = null;
  authState.permissions = { canEdit: false, canDelete: false, canManageUsers: false };
}

const ROLE_LABELS = {
  admin: 'Адмін',
  editor: 'Редактор',
  viewer: 'Спостерігач',
};

export function getRoleLabel(role) {
  return ROLE_LABELS[role] || role;
}

function getRoleBadgeClass(role) {
  if (role === 'admin') return 'badge-overdue';
  if (role === 'editor') return 'badge-soon';
  return 'badge-upcoming';
}

/**
 * Injects the auth widget into topbar (login/register button or user menu).
 * Call once per page after DOMContentLoaded + fetchMe().
 */
export function renderAuthWidget(onAuthChange) {
  const container = document.getElementById('auth-widget');
  if (!container) return;

  const user = authState.currentUser;

  if (!user) {
    container.innerHTML = `
      <button id="open-login-btn" type="button" class="btn btn-primary btn-sm">
        Увійти
      </button>
    `;
    document.getElementById('open-login-btn')?.addEventListener('click', () => {
      openAuthModal(onAuthChange);
    });
  } else {
    container.innerHTML = `
      <div class="auth-user-pill">
        <span class="auth-avatar">${escapeHtml(user.username[0].toUpperCase())}</span>
        <span class="auth-username">${escapeHtml(user.username)}</span>
        <span class="badge ${getRoleBadgeClass(user.role)}">${escapeHtml(getRoleLabel(user.role))}</span>
        ${user.role === 'admin' ? '<a href="/admin" class="btn btn-ghost btn-sm" title="Керування користувачами">👥</a>' : ''}
        <button id="logout-btn" type="button" class="btn btn-ghost btn-sm" title="Вийти">Вийти</button>
      </div>
    `;
    document.getElementById('logout-btn')?.addEventListener('click', async () => {
      await logoutUser();
      showToast('Ви вийшли з акаунту');
      renderAuthWidget(onAuthChange);
      onAuthChange?.();
    });
  }
}

function openAuthModal(onAuthChange) {
  let existing = document.getElementById('auth-modal-backdrop');
  if (existing) {
    existing.querySelector('#login-error').hidden = true;
    existing.querySelector('#reg-error').hidden = true;
    existing.querySelector('#login-password').value = '';
    existing.querySelector('#reg-password').value = '';
    existing.hidden = false;
    existing.querySelector('#login-username').focus();
    return;
  }

  const backdrop = document.createElement('div');
  backdrop.id = 'auth-modal-backdrop';
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="card modal-dialog auth-modal" role="dialog" aria-modal="true">
      <div class="modal-header">
        <h3 id="auth-modal-title">Вхід в акаунт</h3>
        <button id="close-auth-btn" type="button" class="btn btn-ghost btn-sm" aria-label="Закрити">✕</button>
      </div>

      <div class="auth-tabs">
        <button type="button" class="pill-btn active" data-auth-tab="login">Увійти</button>
        <button type="button" class="pill-btn" data-auth-tab="register">Зареєструватись</button>
      </div>

      <form id="auth-login-form" class="auth-form-panel">
        <div class="form-group">
          <label for="login-username">Логін</label>
          <input id="login-username" name="username" type="text" autocomplete="username" required />
        </div>
        <div class="form-group">
          <label for="login-password">Пароль</label>
          <input id="login-password" name="password" type="password" autocomplete="current-password" required />
        </div>
        <p id="login-error" class="form-error" hidden></p>
        <button type="submit" class="btn btn-primary" style="width:100%">Увійти</button>
      </form>

      <form id="auth-register-form" class="auth-form-panel" hidden>
        <div class="form-group">
          <label for="reg-username">Логін (3–24 символи)</label>
          <input id="reg-username" name="username" type="text" autocomplete="username" required />
        </div>
        <div class="form-group">
          <label for="reg-password">Пароль (мін. 6 символів)</label>
          <input id="reg-password" name="password" type="password" autocomplete="new-password" required />
        </div>
        <p id="reg-error" class="form-error" hidden></p>
        <button type="submit" class="btn btn-primary" style="width:100%">Зареєструватись</button>
        <p class="auth-hint">Після реєстрації ваш акаунт отримає роль «Спостерігач».<br/>Попросіть адміна надати вам роль «Редактор» для додавання ДЗ.</p>
      </form>
    </div>
  `;
  document.body.appendChild(backdrop);

  const closeModal = () => { backdrop.hidden = true; };
  backdrop.querySelector('#close-auth-btn').addEventListener('click', closeModal);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (!backdrop.hidden && e.key === 'Escape') closeModal();
  });

  const loginForm = backdrop.querySelector('#auth-login-form');
  const registerForm = backdrop.querySelector('#auth-register-form');
  const title = backdrop.querySelector('#auth-modal-title');

  backdrop.querySelector('.auth-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-auth-tab]');
    if (!btn) return;
    const tab = btn.dataset.authTab;
    for (const b of backdrop.querySelectorAll('.auth-tabs .pill-btn')) {
      b.classList.toggle('active', b === btn);
    }
    loginForm.hidden = tab !== 'login';
    registerForm.hidden = tab !== 'register';
    title.textContent = tab === 'login' ? 'Вхід в акаунт' : 'Реєстрація';
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = backdrop.querySelector('#login-error');
    errEl.hidden = true;
    try {
      await loginUser(
        backdrop.querySelector('#login-username').value,
        backdrop.querySelector('#login-password').value
      );
      closeModal();
      showToast(`Ласкаво просимо, ${authState.currentUser.username}!`);
      renderAuthWidget(onAuthChange);
      onAuthChange?.();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = backdrop.querySelector('#reg-error');
    errEl.hidden = true;
    try {
      await registerUser(
        backdrop.querySelector('#reg-username').value,
        backdrop.querySelector('#reg-password').value
      );
      closeModal();
      showToast(`Акаунт створено! Ви увійшли як ${authState.currentUser.username}.`);
      renderAuthWidget(onAuthChange);
      onAuthChange?.();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });
}
