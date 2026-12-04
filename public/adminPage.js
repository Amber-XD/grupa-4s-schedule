import { escapeHtml, apiRequest, showToast, renderSkeletonHomeworkItems } from './shared.js';
import { authState, fetchMe, getRoleLabel, renderAuthWidget } from './authUI.js';

const usersContainer = document.getElementById('users-container');

function showSkeleton() {
  usersContainer.innerHTML = `
    <div class="skeleton skeleton-title" style="width: 30%; margin-bottom: 16px;"></div>
    ${renderSkeletonHomeworkItems(5)}
  `;
}

function renderUsers(users) {
  if (!authState.permissions.canManageUsers) {
    usersContainer.innerHTML = `
      <div class="empty-state animate-fade-slide-up">
        <p>Ця сторінка доступна лише адміністратору.</p>
        <a href="/" class="btn btn-primary" style="margin-top:10px">На головну</a>
      </div>
    `;
    return;
  }

  usersContainer.innerHTML = `
    <h2 style="margin:0 0 14px" class="animate-fade-slide-up">Користувачі (${users.length})</h2>
    <div class="hw-items">
      ${users
        .map(
          (u, index) => `
            <div class="hw-item animate-fade-slide-up stagger-${(index % 8) + 1}" data-user-id="${u.id}">
              <div class="hw-item-left">
                <div>
                  <div class="hw-item-badges">
                    <span class="hw-subject-tag">${escapeHtml(getRoleLabel(u.role))}</span>
                  </div>
                  <div class="hw-item-title">${escapeHtml(u.username)}</div>
                  <div class="hw-item-deadline">Зареєстровано: ${escapeHtml(u.createdAt || '—')}</div>
                </div>
              </div>
              <div class="hw-item-actions">
                ${
                  u.role !== 'admin'
                    ? `
                      <select class="role-select" data-user-id="${u.id}" style="font-size:0.85rem; padding:8px 10px; border-radius:8px; border:1px solid var(--border-strong); min-height: 40px;">
                        <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>Спостерігач</option>
                        <option value="editor" ${u.role === 'editor' ? 'selected' : ''}>Редактор</option>
                      </select>
                      <button type="button" class="btn btn-danger-ghost btn-sm delete-user-btn" data-user-id="${u.id}" style="min-height: 40px;">
                        Видалити
                      </button>
                    `
                    : '<span style="font-size:0.85rem; color:var(--text-muted);">Головний адмін</span>'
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
  try {
    const data = await apiRequest('/api/users');
    renderUsers(data.users);
  } catch (err) {
    usersContainer.innerHTML = `<div class="empty-state animate-fade-slide-up">${escapeHtml(err.message)}</div>`;
    showToast(err.message, 'error');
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
    showToast(`Роль змінено на «${getRoleLabel(newRole)}»`, 'success');
    await loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

usersContainer.addEventListener('click', async (e) => {
  const deleteBtn = e.target.closest('.delete-user-btn');
  if (!deleteBtn) return;
  const userId = Number(deleteBtn.dataset.userId);
  if (!confirm('Ви точно хочете видалити цього користувача?')) return;
  try {
    await apiRequest(`/api/users/${userId}`, { method: 'DELETE' });
    showToast('Користувача видалено', 'success');
    await loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

async function init() {
  showSkeleton();
  await fetchMe();
  renderAuthWidget(() => {
    loadUsers();
  });
  await loadUsers();
}

init();
