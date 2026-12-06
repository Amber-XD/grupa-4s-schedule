import { escapeHtml, apiRequest, showToast } from './shared.js';
import { authState, fetchMe, getRoleLabel, renderAuthWidget } from './authUI.js';
import { t } from './i18n.js';

const usersContainer = document.getElementById('users-container');
let lastUsers = [];

function renderUsers(users) {
  if (!authState.permissions.canManageUsers) {
    usersContainer.innerHTML = `
      <div class="empty-state">
        <p>${escapeHtml(t('admin.onlyAdmin'))}</p>
        <a href="/" class="btn btn-primary" style="margin-top:10px">${escapeHtml(t('admin.toHome'))}</a>
      </div>
    `;
    return;
  }

  usersContainer.innerHTML = `
    <h2 style="margin:0 0 14px">${escapeHtml(t('admin.usersCount', { n: users.length }))}</h2>
    <div class="hw-items">
      ${users
        .map(
          (u) => `
            <div class="hw-item" data-user-id="${u.id}">
              <div class="hw-item-left">
                <div>
                  <div class="hw-item-badges">
                    <span class="hw-subject-tag">${escapeHtml(getRoleLabel(u.role))}</span>
                  </div>
                  <div class="hw-item-title">${escapeHtml(u.username)}</div>
                  <div class="hw-item-deadline">${escapeHtml(t('admin.registeredAt', { date: u.createdAt || '—' }))}</div>
                </div>
              </div>
              <div class="hw-item-actions">
                ${
                  u.role !== 'admin'
                    ? `
                      <select class="role-select" data-user-id="${u.id}" style="font-size:0.85rem; padding:4px 8px; border-radius:8px; border:1px solid var(--border-strong);">
                        <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>${escapeHtml(t('auth.roleViewer'))}</option>
                        <option value="editor" ${u.role === 'editor' ? 'selected' : ''}>${escapeHtml(t('auth.roleEditor'))}</option>
                      </select>
                      <button type="button" class="btn btn-danger-ghost btn-sm delete-user-btn" data-user-id="${u.id}">
                        ${escapeHtml(t('common.delete'))}
                      </button>
                    `
                    : `<span style="font-size:0.85rem; color:var(--text-muted);">${escapeHtml(t('admin.mainAdmin'))}</span>`
                }
              </div>
            </div>
          `
        )
        .join('')}
    </div>
  `;
}

async function loadUsers() {
  if (!authState.permissions.canManageUsers) {
    lastUsers = [];
    renderUsers([]);
    return;
  }
  try {
    const data = await apiRequest('/api/users');
    lastUsers = data.users;
    renderUsers(lastUsers);
  } catch (err) {
    usersContainer.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

usersContainer.addEventListener('change', async (e) => {
  const select = e.target.closest('.role-select');
  if (!select) return;
  const userId = Number(select.dataset.userId);
  const newRole = select.value;
  try {
    await apiRequest(`/api/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role: newRole }),
    });
    showToast(t('toast.roleChanged', { role: getRoleLabel(newRole) }));
    await loadUsers();
  } catch (err) {
    showToast(err.message);
  }
});

usersContainer.addEventListener('click', async (e) => {
  const deleteBtn = e.target.closest('.delete-user-btn');
  if (!deleteBtn) return;
  const userId = Number(deleteBtn.dataset.userId);
  if (!confirm(t('admin.confirmDeleteUser'))) return;
  try {
    await apiRequest(`/api/users/${userId}`, { method: 'DELETE' });
    showToast(t('toast.userDeleted'));
    await loadUsers();
  } catch (err) {
    showToast(err.message);
  }
});

window.addEventListener('g4s:langchange', () => {
  renderUsers(lastUsers);
});

async function init() {
  await fetchMe();
  renderAuthWidget(() => {
    loadUsers();
  });
  await loadUsers();
}

init();
