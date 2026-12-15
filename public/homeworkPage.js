import {
  createHomework,
  deleteHomework,
  escapeHtml,
  fetchHomework,
  fetchSchedule,
  formatDeadlineDate,
  getBaseSchoolMonday,
  getDeadlineMeta,
  getKindBadgeHtml,
  getOffsetIsoDate,
  getOptionalBadgeHtml,
  getTodayIsoDate,
  groupHomeworkByWeekAndDay,
  renderSkeletonHomeworkItems,
  showToast,
  updateHomework,
  updateNavActiveCount,
} from './shared.js';
import { authState, fetchMe, renderAuthWidget } from './authUI.js';
import { t } from './i18n.js';

const baseSchoolMonday = getBaseSchoolMonday();

const state = {
  subjects: [],
  homework: [],
  statusFilter: 'all',
  kindFilter: '',
  subjectFilter: '',
  searchQuery: '',
};

const createForm = document.getElementById('create-hw-form');
const subjectSelect = document.getElementById('hw-subject');
const titleInput = document.getElementById('hw-title');
const deadlineInput = document.getElementById('hw-deadline');
const timeInput = document.getElementById('hw-time');
const kindSelect = document.getElementById('hw-kind');
const prioritySelect = document.getElementById('hw-priority');
const optionalCheckbox = document.getElementById('hw-optional');
const notesInput = document.getElementById('hw-notes');
const createErrorEl = document.getElementById('create-error');

const filterKindSelect = document.getElementById('filter-kind');
const filterSubjectSelect = document.getElementById('filter-subject');
const filterSearchInput = document.getElementById('filter-search');
const statusPillsEl = document.getElementById('status-pills');
const hwListEl = document.getElementById('hw-list');

const statActiveEl = document.getElementById('stat-active');
const statUrgentEl = document.getElementById('stat-urgent');
const statCompletedEl = document.getElementById('stat-completed');

const editModalEl = document.getElementById('edit-hw-modal');
const editForm = document.getElementById('edit-hw-form');
const editIdInput = document.getElementById('edit-id');
const editSubjectSelect = document.getElementById('edit-subject');
const editTitleInput = document.getElementById('edit-title');
const editDeadlineInput = document.getElementById('edit-deadline');
const editTimeInput = document.getElementById('edit-time');
const editKindSelect = document.getElementById('edit-kind');
const editPrioritySelect = document.getElementById('edit-priority');
const editOptionalCheckbox = document.getElementById('edit-optional');
const editNotesInput = document.getElementById('edit-notes');
const editErrorEl = document.getElementById('edit-error');

function populateSubjects() {
  const optionsHtml = state.subjects
    .map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`)
    .join('');

  subjectSelect.innerHTML = optionsHtml;
  editSubjectSelect.innerHTML = optionsHtml;
  const prevFilter = filterSubjectSelect.value;
  filterSubjectSelect.innerHTML = `<option value="">${escapeHtml(t('hw.allSubjects'))}</option>${optionsHtml}`;
  filterSubjectSelect.value = prevFilter;
}

function renderStats() {
  const active = state.homework.filter((item) => !item.completed);
  const completed = state.homework.filter((item) => item.completed);
  const urgent = active.filter(
    (item) => getDeadlineMeta(item.deadline, item.deadlineTime, item.completed).isUrgent
  );

  statActiveEl.textContent = String(active.length);
  statUrgentEl.textContent = String(urgent.length);
  statCompletedEl.textContent = String(completed.length);
  updateNavActiveCount(state.homework);
}

function getFilteredHomework() {
  const q = state.searchQuery.trim().toLowerCase();
  return state.homework.filter((item) => {
    if (state.statusFilter === 'active' && item.completed) return false;
    if (state.statusFilter === 'completed' && !item.completed) return false;
    if (state.kindFilter && (item.kind || 'hw') !== state.kindFilter) return false;
    if (state.subjectFilter && item.subject !== state.subjectFilter) return false;
    if (q) {
      const hay = `${item.subject} ${item.title} ${item.notes}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function sortHomework(items) {
  return [...items].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const dateCmp = a.deadline.localeCompare(b.deadline);
    if (dateCmp !== 0) return dateCmp;
    return (a.deadlineTime || '').localeCompare(b.deadlineTime || '');
  });
}

function renderHomeworkCard(item) {
  const meta = getDeadlineMeta(item.deadline, item.deadlineTime, item.completed);
  const canEdit = authState.permissions.canEdit;
  const canDelete = authState.permissions.canDelete;
  return `
    <article class="hw-item ${item.completed ? 'completed' : ''} ${item.optional ? 'is-optional' : ''}">
      <div class="hw-item-left">
        ${canEdit ? `
          <input
            type="checkbox"
            class="hw-toggle-checkbox"
            data-id="${item.id}"
            ${item.completed ? 'checked' : ''}
            aria-label="Позначити як виконане"
          />
        ` : ''}
        <div>
          <div class="hw-item-badges">
            <span class="hw-subject-tag">${escapeHtml(item.subject)}</span>
            ${getKindBadgeHtml(item.kind)}
            ${getOptionalBadgeHtml(item.optional)}
            <span class="badge ${meta.badgeClass}">${escapeHtml(meta.label)}</span>
            ${item.priority === 'high' ? `<span class="badge badge-high">${escapeHtml(t('common.priorityHighBadge'))}</span>` : ''}
          </div>
          <div class="hw-item-title">${escapeHtml(item.title)}</div>
          ${item.notes ? `<p class="hw-item-notes">${escapeHtml(item.notes)}</p>` : ''}
          <div class="hw-item-deadline">
            ${escapeHtml(t('hw.deadlinePrefix'))} ${escapeHtml(formatDeadlineDate(item.deadline, item.deadlineTime))}
            ${item.createdBy ? ` · ${escapeHtml(t('hw.addedBy', { user: item.createdBy }))}` : ''}
          </div>
        </div>
      </div>

      <div class="hw-item-actions">
        ${canEdit ? `<button type="button" class="btn btn-ghost btn-sm edit-hw-btn" data-id="${item.id}">${escapeHtml(t('common.edit'))}</button>` : ''}
        ${canDelete ? `<button type="button" class="btn btn-danger-ghost btn-sm delete-hw-btn" data-id="${item.id}">${escapeHtml(t('common.delete'))}</button>` : ''}
      </div>
    </article>
  `;
}

function renderGroupedItems(items) {
  const weekGroups = groupHomeworkByWeekAndDay(items, baseSchoolMonday);
  return weekGroups
    .map((weekGroup) => {
      const daysHtml = weekGroup.days
        .map(
          (dayGroup) => `
            <div class="day-group">
              <div class="day-group-header">
                <span>${escapeHtml(dayGroup.dayLabel)}</span>
              </div>
              <div class="hw-items">
                ${dayGroup.items.map(renderHomeworkCard).join('')}
              </div>
            </div>
          `
        )
        .join('');

      return `
        <section class="week-group">
          <div class="week-group-title">${escapeHtml(weekGroup.weekLabel)}</div>
          ${daysHtml}
        </section>
      `;
    })
    .join('');
}

function renderList() {
  const filtered = sortHomework(getFilteredHomework());

  if (filtered.length === 0) {
    hwListEl.innerHTML = `
      <div class="empty-state">
        ${escapeHtml(t('hw.emptyFiltered'))}
      </div>
    `;
    return;
  }

  const todayIso = getTodayIsoDate();
  const upcomingActive = filtered.filter((item) => !item.completed && item.deadline >= todayIso);
  const pastActive = filtered.filter((item) => !item.completed && item.deadline < todayIso);
  const completedFiltered = filtered.filter((item) => item.completed);

  const sections = [];
  if (upcomingActive.length > 0) {
    sections.push(renderGroupedItems(upcomingActive));
  }
  if (pastActive.length > 0) {
    sections.push(renderGroupedItems(pastActive));
  }
  if (completedFiltered.length > 0) {
    sections.push(`
      <section class="week-group">
        <div class="week-group-title">${escapeHtml(t('hw.completedGroup', { n: completedFiltered.length }))}</div>
        <div class="hw-items">
          ${completedFiltered.map(renderHomeworkCard).join('')}
        </div>
      </section>
    `);
  }

  hwListEl.innerHTML = sections.join('');
}

function renderAll() {
  renderStats();
  renderList();
}

function openEditModal(item) {
  editIdInput.value = String(item.id);
  editSubjectSelect.value = item.subject;
  editTitleInput.value = item.title;
  editDeadlineInput.value = item.deadline;
  editTimeInput.value = item.deadlineTime || '';
  if (editKindSelect) editKindSelect.value = item.kind || 'hw';
  editPrioritySelect.value = item.priority || 'normal';
  if (editOptionalCheckbox) editOptionalCheckbox.checked = Boolean(item.optional);
  editNotesInput.value = item.notes || '';
  editErrorEl.hidden = true;
  editModalEl.hidden = false;
  editTitleInput.focus();
}

function closeEditModal() {
  editModalEl.hidden = true;
}

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  createErrorEl.hidden = true;

  try {
    const created = await createHomework({
      subject: subjectSelect.value,
      title: titleInput.value,
      deadline: deadlineInput.value,
      deadlineTime: timeInput.value,
      kind: kindSelect ? kindSelect.value : 'hw',
      priority: prioritySelect.value,
      optional: optionalCheckbox ? optionalCheckbox.checked : false,
      notes: notesInput.value,
    });
    state.homework.push(created);
    titleInput.value = '';
    timeInput.value = '';
    if (kindSelect) kindSelect.value = 'hw';
    prioritySelect.value = 'normal';
    if (optionalCheckbox) optionalCheckbox.checked = false;
    notesInput.value = '';
    renderAll();
    showToast(t('toast.hwAdded'));
  } catch (err) {
    createErrorEl.textContent = err.message;
    createErrorEl.hidden = false;
  }
});

statusPillsEl.addEventListener('click', (event) => {
  const pill = event.target.closest('.pill-btn');
  if (!pill) return;
  state.statusFilter = pill.dataset.status;
  for (const btn of statusPillsEl.querySelectorAll('.pill-btn')) {
    btn.classList.toggle('active', btn === pill);
  }
  renderList();
});

if (filterKindSelect) {
  filterKindSelect.addEventListener('change', () => {
    state.kindFilter = filterKindSelect.value;
    renderList();
  });
}

filterSubjectSelect.addEventListener('change', () => {
  state.subjectFilter = filterSubjectSelect.value;
  renderList();
});

filterSearchInput.addEventListener('input', () => {
  state.searchQuery = filterSearchInput.value;
  renderList();
});

hwListEl.addEventListener('change', async (event) => {
  const checkbox = event.target.closest('.hw-toggle-checkbox');
  if (!checkbox) return;
  const id = Number(checkbox.dataset.id);
  try {
    const updated = await updateHomework(id, { completed: checkbox.checked });
    state.homework = state.homework.map((item) => (item.id === id ? updated : item));
    renderAll();
    showToast(checkbox.checked ? t('toast.markedDone') : t('toast.markedActive'));
  } catch (err) {
    showToast(err.message);
  }
});

hwListEl.addEventListener('click', async (event) => {
  const editBtn = event.target.closest('.edit-hw-btn');
  if (editBtn) {
    const id = Number(editBtn.dataset.id);
    const item = state.homework.find((h) => h.id === id);
    if (item) openEditModal(item);
    return;
  }

  const deleteBtn = event.target.closest('.delete-hw-btn');
  if (deleteBtn) {
    const id = Number(deleteBtn.dataset.id);
    try {
      await deleteHomework(id);
      state.homework = state.homework.filter((item) => item.id !== id);
      renderAll();
      showToast(t('toast.hwDeleted'));
    } catch (err) {
      showToast(err.message);
    }
  }
});

document.getElementById('close-edit-btn').addEventListener('click', closeEditModal);
document.getElementById('cancel-edit-btn').addEventListener('click', closeEditModal);
editModalEl.addEventListener('click', (event) => {
  if (event.target === editModalEl) closeEditModal();
});
document.addEventListener('keydown', (event) => {
  if (!editModalEl.hidden && event.key === 'Escape') {
    closeEditModal();
  }
});

editForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  editErrorEl.hidden = true;
  const id = Number(editIdInput.value);

  try {
    const updated = await updateHomework(id, {
      subject: editSubjectSelect.value,
      title: editTitleInput.value,
      deadline: editDeadlineInput.value,
      deadlineTime: editTimeInput.value,
      kind: editKindSelect ? editKindSelect.value : 'hw',
      priority: editPrioritySelect.value,
      optional: editOptionalCheckbox ? editOptionalCheckbox.checked : false,
      notes: editNotesInput.value,
    });
    state.homework = state.homework.map((item) => (item.id === id ? updated : item));
    closeEditModal();
    renderAll();
    showToast(t('toast.hwUpdated'));
  } catch (err) {
    editErrorEl.textContent = err.message;
    editErrorEl.hidden = false;
  }
});

function syncHomeworkLayoutPermissions() {
  const layoutEl = document.querySelector('.homework-layout');
  const formCard = document.querySelector('.form-card');
  const canEdit = authState.permissions.canEdit;
  if (formCard) {
    formCard.hidden = !canEdit;
  }
  if (layoutEl) {
    layoutEl.classList.toggle('readonly', !canEdit);
  }
}

async function init() {
  deadlineInput.value = getOffsetIsoDate(1);
  hwListEl.innerHTML = renderSkeletonHomeworkItems(5);
  
  try {
    const [scheduleData, homeworkItems] = await Promise.all([
      fetchSchedule(),
      fetchHomework(),
      fetchMe(),
    ]);
    state.subjects = scheduleData.subjects;
    state.homework = homeworkItems;
    populateSubjects();

    renderAuthWidget(() => {
      syncHomeworkLayoutPermissions();
      renderAll();
    });

    syncHomeworkLayoutPermissions();
    renderAll();
  } catch (err) {
    hwListEl.innerHTML = `<div class="empty-state">Не вдалося завантажити дані: ${escapeHtml(err.message)}</div>`;
  }
}

window.addEventListener('g4s:langchange', () => {
  populateSubjects();
  renderAll();
});

init();
