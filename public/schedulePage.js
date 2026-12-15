import {
  createHomework,
  deleteScheduleOverride,
  escapeHtml,
  fetchHomework,
  fetchSchedule,
  formatDayHeading,
  formatDeadlineDate,
  formatShortNumericDate,
  getBaseSchoolMonday,
  getDeadlineMeta,
  getKindBadgeHtml,
  getMondayForDate,
  getOffsetIsoDate,
  getOptionalBadgeHtml,
  getTodayIsoDate,
  getWeekInfo,
  groupHomeworkByWeekAndDay,
  parseLocalDate,
  renderSkeletonHomeworkItems,
  renderSkeletonSchedule,
  saveScheduleOverride,
  showToast,
  updateHomework,
  updateNavActiveCount,
} from './shared.js';
import { authState, fetchMe, renderAuthWidget } from './authUI.js';
import { getDayLabel, t } from './i18n.js';

const baseSchoolMonday = getBaseSchoolMonday();

const state = {
  days: [],
  subjects: [],
  calendar: [],
  overrides: [],
  homework: [],
  weekOffset: 0,
  selectedDay: 'monday',
  todayIso: getTodayIsoDate(),
};

const weekLabelEl = document.getElementById('week-label');
const prevWeekBtn = document.getElementById('prev-week-btn');
const nextWeekBtn = document.getElementById('next-week-btn');
const resetWeekBtn = document.getElementById('reset-week-btn');

const dayTabsEl = document.getElementById('day-tabs');
const scheduleContainerEl = document.getElementById('schedule-container');
const calendarSectionEl = document.getElementById('calendar-section');
const deadlinesContainerEl = document.getElementById('deadlines-container');
const todayHintEl = document.getElementById('today-hint');
const prevDayBtn = document.getElementById('prev-day-btn');
const nextDayBtn = document.getElementById('next-day-btn');

const modalEl = document.getElementById('quick-hw-modal');
const modalForm = document.getElementById('quick-hw-form');
const modalSubjectEl = document.getElementById('modal-subject');
const modalTitleEl = document.getElementById('modal-title');
const modalDeadlineEl = document.getElementById('modal-deadline');
const modalTimeEl = document.getElementById('modal-time');
const modalKindEl = document.getElementById('modal-kind');
const modalPriorityEl = document.getElementById('modal-priority');
const modalOptionalEl = document.getElementById('modal-optional');
const modalNotesEl = document.getElementById('modal-notes');
const modalErrorEl = document.getElementById('modal-error');

const lessonModalEl = document.getElementById('lesson-override-modal');
const lessonForm = document.getElementById('lesson-override-form');
const lessonDateInput = document.getElementById('lesson-date');
const lessonStartTimeInput = document.getElementById('lesson-start-time');
const lessonContextEl = document.getElementById('lesson-context');
const lessonTypeEl = document.getElementById('lesson-type');
const lessonCustomSubjectEl = document.getElementById('lesson-custom-subject');
const lessonCustomRoomEl = document.getElementById('lesson-custom-room');
const lessonNoteEl = document.getElementById('lesson-note');
const lessonErrorEl = document.getElementById('lesson-error');
const resetLessonBtn = document.getElementById('reset-lesson-btn');

function updateTodayHint() {
  if (!state.days.length) return;
  const jsDay = new Date().getDay(); // 0=Sun, 1=Mon..5=Fri, 6=Sat
  const matched = state.days.find((d) => d.dayIndex === jsDay);
  if (matched) {
    const label = getDayLabel(matched.key, matched.ukName, matched.shortUk);
    todayHintEl.textContent = t('schedule.todayHint', {
      uk: label.name,
      pl: matched.plName,
    });
    return;
  }
  const week = getWeekInfo(0, baseSchoolMonday);
  todayHintEl.textContent = t('schedule.weekendHint', { range: week.rangeLabel });
}

function resolveDefaultDay(days) {
  const jsDay = new Date().getDay();
  const matched = days.find((d) => d.dayIndex === jsDay);
  return matched ? matched.key : days[0]?.key || 'monday';
}

function getActiveHomeworkMapByDate() {
  const map = new Map();
  for (const item of state.homework) {
    if (item.completed) continue;
    if (!map.has(item.deadline)) {
      map.set(item.deadline, []);
    }
    map.get(item.deadline).push(item);
  }
  return map;
}

function renderWeekBar(weekInfo) {
  const prefix =
    state.weekOffset === 0 ? t('schedule.weekPrefix') : t('schedule.selectedWeekPrefix');
  weekLabelEl.textContent = `${prefix}: ${weekInfo.rangeLabel}`;
  resetWeekBtn.hidden = state.weekOffset === 0;
}

function getLessonOverride(isoDate, startTime) {
  return state.overrides.find((ov) => ov.date === isoDate && ov.startTime === startTime) || null;
}

function getHolidayForDate(isoDate) {
  const dayOv = getLessonOverride(isoDate, '*');
  if (dayOv) {
    if (dayOv.lessonType === 'regular') return null;
    if (dayOv.lessonType === 'cancelled') {
      return {
        category: 'cancelled',
        plLabel: dayOv.note || 'Zajęcia odwołane',
        startDate: isoDate,
        endDate: isoDate,
        isOverride: true,
      };
    }
  }
  return state.calendar.find((item) => isoDate >= item.startDate && isoDate <= item.endDate) || null;
}

function getLessonTypeBadgeHtml(lessonType) {
  if (!lessonType || lessonType === 'regular') return '';
  const map = {
    colloquium: { cls: 'badge-kind-colloquium', key: 'lesson.typeColloquium' },
    test: { cls: 'badge-kind-test', key: 'lesson.typeTest' },
    exam: { cls: 'badge-kind-exam', key: 'lesson.typeExam' },
    cancelled: { cls: 'badge-overdue', key: 'lesson.typeCancelled' },
  };
  const cfg = map[lessonType];
  if (!cfg) return '';
  return `<span class="badge ${cfg.cls}">${escapeHtml(t(cfg.key))}</span>`;
}

function formatCalendarRange(item) {
  if (item.startDate === item.endDate) {
    return formatDeadlineDate(item.startDate);
  }
  return `${formatDeadlineDate(item.startDate)} – ${formatDeadlineDate(item.endDate)}`;
}

function renderDayTabs(weekInfo, hwByDate) {
  const tabsHtml = state.days
    .map((day) => {
      const dayDate = weekInfo.datesByDayIndex[day.dayIndex];
      const isActive = state.selectedDay === day.key;
      const isToday = dayDate === state.todayIso;
      const dayHwCount = (hwByDate.get(dayDate) || []).length;
      const holiday = getHolidayForDate(dayDate);
      const label = getDayLabel(day.key, day.ukName, day.shortUk);

      return `
        <button
          type="button"
          class="day-tab ${isActive ? 'active' : ''}"
          data-day="${escapeHtml(day.key)}"
        >
          ${isToday ? '<span class="today-dot"></span>' : ''}
          <span>${escapeHtml(label.short)} · ${escapeHtml(label.name)}</span>
          <span class="day-tab-date">${escapeHtml(formatShortNumericDate(dayDate))}</span>
          ${holiday ? '<span class="day-tab-holiday" title="Немає занять">🏖️</span>' : ''}
          ${dayHwCount > 0 ? `<span class="day-tab-hw-badge">${dayHwCount}</span>` : ''}
        </button>
      `;
    })
    .join('');

  const allTabHtml = `
    <button
      type="button"
      class="day-tab ${state.selectedDay === 'all' ? 'active' : ''}"
      data-day="all"
    >
      ${escapeHtml(t('schedule.allWeek'))}
    </button>
  `;

  dayTabsEl.innerHTML = tabsHtml + allTabHtml;
  const activeTab = dayTabsEl.querySelector('.day-tab.active');
  if (activeTab && typeof activeTab.scrollIntoView === 'function') {
    activeTab.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
}

function renderInlineHomeworkItems(items) {
  const canEdit = authState.permissions.canEdit;
  return items
    .map((hw) => {
      const meta = getDeadlineMeta(hw.deadline, hw.deadlineTime, hw.completed);
      return `
        <div class="inline-hw-item ${hw.optional ? 'is-optional' : ''}">
          <label class="inline-hw-left">
            ${
              canEdit
                ? `<input
                    type="checkbox"
                    class="hw-toggle-checkbox"
                    data-id="${hw.id}"
                    ${hw.completed ? 'checked' : ''}
                  />`
                : ''
            }
            ${getKindBadgeHtml(hw.kind)}
            ${getOptionalBadgeHtml(hw.optional)}
            <span class="inline-hw-title">${escapeHtml(hw.title)}</span>
          </label>
          <span class="badge ${meta.badgeClass}">
            ${escapeHtml(meta.label)}
          </span>
        </div>
      `;
    })
    .join('');
}

function renderSchedule(weekInfo, hwByDate) {
  const visibleDays =
    state.selectedDay === 'all'
      ? state.days
      : state.days.filter((d) => d.key === state.selectedDay);

  const canEdit = authState.permissions.canEdit;

  scheduleContainerEl.innerHTML = visibleDays
    .map((day) => {
      const dayDate = weekInfo.datesByDayIndex[day.dayIndex];
      const dayHomework = hwByDate.get(dayDate) || [];
      const holiday = getHolidayForDate(dayDate);
      const daySubjects = new Set(
        day.entries.filter((e) => e.type === 'class').map((e) => e.subject)
      );
      const classCount = holiday ? 0 : daySubjects.size;

      const rowsHtml = day.entries
        .map((entry) => {
          if (entry.type === 'break') {
            return `
              <div class="break-row">
                <span>${escapeHtml(entry.label)}</span>
                <span>${escapeHtml(t('schedule.breakLabel'))}</span>
              </div>
            `;
          }

          const ov = getLessonOverride(dayDate, entry.startTime);
          const effectiveSubject = ov?.customSubject || entry.subject;
          const effectiveRoom = ov?.customRoom || entry.room;
          const effectiveType = ov?.lessonType || 'regular';
          const rowStateClass =
            effectiveType === 'cancelled'
              ? 'is-cancelled'
              : effectiveType !== 'regular'
                ? 'is-special'
                : '';

          const subjectHomework = dayHomework.filter((hw) => hw.subject === entry.subject);
          const inlineHwHtml =
            subjectHomework.length > 0
              ? `<div class="inline-hw-list">${renderInlineHomeworkItems(subjectHomework)}</div>`
              : '';

          return `
            <div class="schedule-row ${rowStateClass}">
              <div class="schedule-row-main ${canEdit ? '' : 'readonly-row'}">
                <div class="time-cell">${escapeHtml(entry.startTime)}–${escapeHtml(entry.endTime)}</div>
                <div class="subject-cell">
                  <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span class="subject-name">${escapeHtml(effectiveSubject)}</span>
                    ${getLessonTypeBadgeHtml(effectiveType)}
                  </div>
                  ${ov?.note ? `<div class="lesson-note">${escapeHtml(ov.note)}</div>` : ''}
                </div>
                <div class="room-cell">${escapeHtml(effectiveRoom)}</div>
                <div class="instructor-cell">
                  <span>${escapeHtml(entry.instructor)}</span>
                </div>
                ${
                  canEdit
                    ? `<div class="action-cell">
                        <button
                          type="button"
                          class="btn btn-ghost btn-sm edit-lesson-btn"
                          data-date="${escapeHtml(dayDate)}"
                          data-start-time="${escapeHtml(entry.startTime)}"
                          data-end-time="${escapeHtml(entry.endTime)}"
                          data-subject="${escapeHtml(entry.subject)}"
                          data-room="${escapeHtml(entry.room)}"
                          title="${escapeHtml(t('lesson.editBtn'))}"
                        >
                          ✏️
                        </button>
                        <button
                          type="button"
                          class="btn btn-sm quick-subject-hw-btn"
                          data-subject="${escapeHtml(entry.subject)}"
                          data-date="${escapeHtml(dayDate)}"
                          title="${escapeHtml(t('common.addHw'))} (${escapeHtml(formatShortNumericDate(dayDate))})"
                        >
                          ${escapeHtml(t('common.addHw'))}
                        </button>
                      </div>`
                    : ''
                }
              </div>
              ${inlineHwHtml}
            </div>
          `;
        })
        .join('');

      const offScheduleHomework = holiday
        ? dayHomework
        : dayHomework.filter((hw) => !daySubjects.has(hw.subject));
      const extraDayHwHtml =
        offScheduleHomework.length > 0
          ? `
            <div class="day-extra-hw">
              <div class="day-extra-hw-title">${escapeHtml(t('schedule.otherHwDay'))}</div>
              <div class="deadline-list">
                ${offScheduleHomework
                  .map((hw) => {
                    const meta = getDeadlineMeta(hw.deadline, hw.deadlineTime, hw.completed);
                    return `
                      <div class="inline-hw-item ${hw.optional ? 'is-optional' : ''}">
                        <label class="inline-hw-left">
                          ${
                            canEdit
                              ? `<input
                                  type="checkbox"
                                  class="hw-toggle-checkbox"
                                  data-id="${hw.id}"
                                  ${hw.completed ? 'checked' : ''}
                                />`
                              : ''
                          }
                          <span class="hw-subject-tag">${escapeHtml(hw.subject)}</span>
                          ${getKindBadgeHtml(hw.kind)}
                          ${getOptionalBadgeHtml(hw.optional)}
                          <span class="inline-hw-title">${escapeHtml(hw.title)}</span>
                        </label>
                        <span class="badge ${meta.badgeClass}">${escapeHtml(meta.label)}</span>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          `
          : '';

      const label = getDayLabel(day.key, day.ukName, day.shortUk);
      const bodyHtml = holiday
        ? `
          <div class="holiday-banner">
            <div>
              <div class="holiday-banner-title">🏖️ ${escapeHtml(t(`calendar.${holiday.category}`))}</div>
              <div class="holiday-banner-sub">${escapeHtml(holiday.plLabel)} · ${escapeHtml(formatCalendarRange(holiday))}</div>
            </div>
            <span class="badge badge-soon">${escapeHtml(t('calendar.noClasses'))}</span>
          </div>
        `
        : `
          <div class="schedule-table-head ${canEdit ? '' : 'readonly-row'}">
            <div>${escapeHtml(t('schedule.colTime'))}</div>
            <div>${escapeHtml(t('schedule.colSubject'))}</div>
            <div>${escapeHtml(t('schedule.colRoom'))}</div>
            <div>${escapeHtml(t('schedule.colInstructor'))}</div>
            ${canEdit ? `<div style="text-align: right;">${escapeHtml(t('schedule.colHw'))}</div>` : ''}
          </div>
          <div>${rowsHtml}</div>
        `;

      const dayToggleBtnHtml = canEdit
        ? `<button
            type="button"
            class="btn btn-sm day-toggle-btn"
            data-date="${escapeHtml(dayDate)}"
            data-action="${holiday ? 'restore' : 'cancel'}"
          >
            ${escapeHtml(holiday ? t('lesson.restoreDay') : t('lesson.cancelDay'))}
          </button>`
        : '';

      return `
        <article class="card day-section">
          <div class="day-section-header">
            <h2>${escapeHtml(label.name)} · ${escapeHtml(day.plName)}</h2>
            <div class="day-header-actions">
              <span>${escapeHtml(formatDeadlineDate(dayDate))} · ${holiday ? escapeHtml(t('calendar.noClasses')) : escapeHtml(t('schedule.classesCount', { n: classCount }))}</span>
              ${dayToggleBtnHtml}
            </div>
          </div>
          ${bodyHtml}
          ${extraDayHwHtml}
        </article>
      `;
    })
    .join('');
}

function renderDeadlinesSidebar() {
  const todayIso = getTodayIsoDate();
  const activeItems = state.homework.filter(
    (item) => !item.completed && item.deadline >= todayIso
  );
  const pastCount = state.homework.filter(
    (item) => !item.completed && item.deadline < todayIso
  ).length;
  updateNavActiveCount(state.homework);

  if (activeItems.length === 0) {
    deadlinesContainerEl.innerHTML = `
      <div class="empty-state">
        ${escapeHtml(t('schedule.emptyDeadlines'))}
        ${authState.permissions.canEdit ? `<br />${escapeHtml(t('schedule.emptyDeadlinesHint'))}` : ''}
      </div>
      ${
        pastCount > 0
          ? `<div style="margin-top:10px; text-align:right;">
               <a href="/homework" class="btn btn-ghost btn-sm">${escapeHtml(t('schedule.pastHwLink', { n: pastCount }))}</a>
             </div>`
          : ''
      }
    `;
    return;
  }

  const weekGroups = groupHomeworkByWeekAndDay(activeItems, baseSchoolMonday);

  deadlinesContainerEl.innerHTML =
    weekGroups
      .map((weekGroup) => {
        const daysHtml = weekGroup.days
          .map((dayGroup) => {
            const parsed = parseLocalDate(dayGroup.dateIso);
            const jsDay = parsed.getDay();
            const isWeekday = jsDay >= 1 && jsDay <= 5;
            const jumpBtnHtml = isWeekday
              ? `<button type="button" class="btn btn-ghost btn-sm day-jump-btn" data-date="${escapeHtml(dayGroup.dateIso)}">${escapeHtml(t('schedule.toDay'))}</button>`
              : '';

            const canEdit = authState.permissions.canEdit;
            const itemsHtml = dayGroup.items
              .map((item) => {
                const meta = getDeadlineMeta(item.deadline, item.deadlineTime, item.completed);
                return `
                  <div class="deadline-card ${item.optional ? 'is-optional' : ''}">
                    <div class="deadline-card-top">
                      <label class="deadline-check">
                        ${
                          canEdit
                            ? `<input
                                type="checkbox"
                                class="hw-toggle-checkbox"
                                data-id="${item.id}"
                                ${item.completed ? 'checked' : ''}
                              />`
                            : ''
                        }
                        <div>
                          <div class="deadline-subject">
                            ${escapeHtml(item.subject)}
                            ${getKindBadgeHtml(item.kind)}
                            ${getOptionalBadgeHtml(item.optional)}
                          </div>
                          <div class="deadline-title">${escapeHtml(item.title)}</div>
                        </div>
                      </label>
                      <span class="badge ${meta.badgeClass}">${escapeHtml(meta.label)}</span>
                    </div>
                    ${item.notes ? `<p class="deadline-notes">${escapeHtml(item.notes)}</p>` : ''}
                    ${
                      item.priority === 'high' || item.deadlineTime
                        ? `<div class="deadline-meta">
                             <span>${item.deadlineTime ? escapeHtml(t('schedule.timeLabel', { time: item.deadlineTime })) : ''}</span>
                             ${item.priority === 'high' ? `<span class="badge badge-high">${escapeHtml(t('schedule.important'))}</span>` : ''}
                           </div>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('');

            return `
              <div class="day-group">
                <div class="day-group-header">
                  <span>${escapeHtml(dayGroup.dayLabel)}</span>
                  ${jumpBtnHtml}
                </div>
                <div class="deadline-list">${itemsHtml}</div>
              </div>
            `;
          })
          .join('');

        return `
          <section class="week-group">
            <div class="week-group-title">${escapeHtml(weekGroup.weekLabel)}</div>
            ${daysHtml}
          </section>
        `;
      })
      .join('') +
    (pastCount > 0
      ? `<div style="margin-top:8px; text-align:right;">
           <a href="/homework" class="btn btn-ghost btn-sm">${escapeHtml(t('schedule.pastHwLink', { n: pastCount }))}</a>
         </div>`
      : '');
}

function renderCalendarSection() {
  if (!calendarSectionEl || !state.calendar.length) return;
  calendarSectionEl.hidden = false;
  calendarSectionEl.innerHTML = `
    <div class="panel-header">
      <h2>${escapeHtml(t('calendar.title'))}</h2>
    </div>
    <div class="calendar-grid">
      ${state.calendar
        .map(
          (item) => `
            <div class="calendar-item">
              <div class="calendar-item-dates">${escapeHtml(formatCalendarRange(item))}</div>
              <div class="calendar-item-label">${escapeHtml(t(`calendar.${item.category}`))}</div>
              <div class="calendar-item-sem">${escapeHtml(t(`calendar.sem${item.semester}`))} · ${escapeHtml(item.plLabel)}</div>
            </div>
          `
        )
        .join('')}
    </div>
  `;
}

function renderAll() {
  const weekInfo = getWeekInfo(state.weekOffset, baseSchoolMonday);
  const hwByDate = getActiveHomeworkMapByDate();

  const addBtn = document.getElementById('open-add-hw-btn');
  if (addBtn) {
    addBtn.hidden = !authState.permissions.canEdit;
  }

  updateTodayHint();
  renderWeekBar(weekInfo);
  renderDayTabs(weekInfo, hwByDate);
  renderSchedule(weekInfo, hwByDate);
  renderCalendarSection();
  renderDeadlinesSidebar();
}

function jumpToDate(isoDate) {
  const targetDate = parseLocalDate(isoDate);
  const targetMonday = getMondayForDate(targetDate);
  const diffWeeks = Math.round(
    (targetMonday.getTime() - baseSchoolMonday.getTime()) / (1000 * 60 * 60 * 24 * 7)
  );
  const matchedDay = state.days.find((d) => d.dayIndex === targetDate.getDay());
  if (!matchedDay) return;

  state.weekOffset = diffWeeks;
  state.selectedDay = matchedDay.key;
  renderAll();
}

function stepDay(direction) {
  const keys = state.days.map((d) => d.key);
  if (keys.length === 0) return;

  if (state.selectedDay === 'all') {
    state.selectedDay = direction > 0 ? keys[0] : keys[keys.length - 1];
  } else {
    const idx = keys.indexOf(state.selectedDay);
    const nextIdx = idx + direction;
    if (nextIdx < 0) {
      state.weekOffset -= 1;
      state.selectedDay = keys[keys.length - 1];
    } else if (nextIdx >= keys.length) {
      state.weekOffset += 1;
      state.selectedDay = keys[0];
    } else {
      state.selectedDay = keys[nextIdx];
    }
  }
  renderAll();
}

function getSelectedDayDate() {
  const weekInfo = getWeekInfo(state.weekOffset, baseSchoolMonday);
  const day = state.days.find((d) => d.key === state.selectedDay);
  if (day) {
    return weekInfo.datesByDayIndex[day.dayIndex];
  }
  return getOffsetIsoDate(1);
}

function openQuickModal(preselectedSubject = '', preselectedDate = '') {
  if (!authState.permissions.canEdit) {
    showToast(t('toast.needEditorAdd'));
    return;
  }

  modalSubjectEl.innerHTML = state.subjects
    .map((subj) => `<option value="${escapeHtml(subj)}">${escapeHtml(subj)}</option>`)
    .join('');

  if (preselectedSubject && state.subjects.includes(preselectedSubject)) {
    modalSubjectEl.value = preselectedSubject;
  }

  modalTitleEl.value = '';
  modalDeadlineEl.value = preselectedDate || getSelectedDayDate();
  modalTimeEl.value = '';
  if (modalKindEl) modalKindEl.value = 'hw';
  modalPriorityEl.value = 'normal';
  if (modalOptionalEl) modalOptionalEl.checked = false;
  modalNotesEl.value = '';
  modalErrorEl.hidden = true;
  modalEl.hidden = false;
  modalTitleEl.focus();
}

function closeQuickModal() {
  modalEl.hidden = true;
}

async function handleToggleHomework(id, completed) {
  if (!authState.permissions.canEdit) {
    showToast(t('toast.needEditorStatus'));
    renderAll();
    return;
  }
  try {
    const updated = await updateHomework(id, { completed });
    state.homework = state.homework.map((item) => (item.id === id ? updated : item));
    renderAll();
    showToast(completed ? t('toast.markedDone') : t('toast.markedActive'));
  } catch (err) {
    showToast(err.message);
  }
}

prevWeekBtn.addEventListener('click', () => {
  state.weekOffset -= 1;
  renderAll();
});

nextWeekBtn.addEventListener('click', () => {
  state.weekOffset += 1;
  renderAll();
});

resetWeekBtn.addEventListener('click', () => {
  state.weekOffset = 0;
  state.selectedDay = resolveDefaultDay(state.days);
  renderAll();
});

dayTabsEl.addEventListener('click', (event) => {
  const btn = event.target.closest('.day-tab');
  if (!btn) return;
  state.selectedDay = btn.dataset.day;
  renderAll();
});

prevDayBtn.addEventListener('click', () => stepDay(-1));
nextDayBtn.addEventListener('click', () => stepDay(1));

function openLessonModal({ date, startTime, endTime, subject, room }) {
  if (!authState.permissions.canEdit) return;
  const ov = getLessonOverride(date, startTime);
  lessonDateInput.value = date;
  lessonStartTimeInput.value = startTime;
  lessonContextEl.textContent = `${subject} · ${formatDeadlineDate(date)} (${startTime}–${endTime})`;
  lessonTypeEl.value = ov?.lessonType || 'regular';
  lessonCustomSubjectEl.value = ov?.customSubject || '';
  lessonCustomSubjectEl.placeholder = subject;
  lessonCustomRoomEl.value = ov?.customRoom || '';
  lessonCustomRoomEl.placeholder = room;
  lessonNoteEl.value = ov?.note || '';
  lessonErrorEl.hidden = true;
  resetLessonBtn.hidden = !ov;
  lessonModalEl.hidden = false;
  lessonTypeEl.focus();
}

function closeLessonModal() {
  lessonModalEl.hidden = true;
}

function upsertOverrideInState(date, startTime, item) {
  state.overrides = state.overrides.filter(
    (ov) => !(ov.date === date && ov.startTime === startTime)
  );
  if (item) {
    state.overrides.push(item);
  }
}

document.addEventListener('keydown', (event) => {
  if (!lessonModalEl.hidden) {
    if (event.key === 'Escape') closeLessonModal();
    return;
  }
  if (!modalEl.hidden) {
    if (event.key === 'Escape') closeQuickModal();
    return;
  }
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (event.key === 'ArrowLeft') stepDay(-1);
  if (event.key === 'ArrowRight') stepDay(1);
});

scheduleContainerEl.addEventListener('click', async (event) => {
  const addBtn = event.target.closest('.quick-subject-hw-btn');
  if (addBtn) {
    openQuickModal(addBtn.dataset.subject || '', addBtn.dataset.date || '');
    return;
  }

  const editLessonBtn = event.target.closest('.edit-lesson-btn');
  if (editLessonBtn) {
    openLessonModal({
      date: editLessonBtn.dataset.date,
      startTime: editLessonBtn.dataset.startTime,
      endTime: editLessonBtn.dataset.endTime,
      subject: editLessonBtn.dataset.subject,
      room: editLessonBtn.dataset.room,
    });
    return;
  }

  const dayToggleBtn = event.target.closest('.day-toggle-btn');
  if (dayToggleBtn) {
    const date = dayToggleBtn.dataset.date;
    const action = dayToggleBtn.dataset.action;
    try {
      const result = await saveScheduleOverride({
        date,
        startTime: '*',
        lessonType: action === 'cancel' ? 'cancelled' : 'regular',
      });
      upsertOverrideInState(date, '*', result.item);
      renderAll();
      showToast(t('lesson.saved'));
    } catch (err) {
      showToast(err.message);
    }
  }
});

document.getElementById('close-lesson-modal-btn').addEventListener('click', closeLessonModal);
document.getElementById('cancel-lesson-modal-btn').addEventListener('click', closeLessonModal);
lessonModalEl.addEventListener('click', (event) => {
  if (event.target === lessonModalEl) closeLessonModal();
});

lessonForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  lessonErrorEl.hidden = true;
  const date = lessonDateInput.value;
  const startTime = lessonStartTimeInput.value;

  try {
    const result = await saveScheduleOverride({
      date,
      startTime,
      lessonType: lessonTypeEl.value,
      customSubject: lessonCustomSubjectEl.value,
      customRoom: lessonCustomRoomEl.value,
      note: lessonNoteEl.value,
    });
    upsertOverrideInState(date, startTime, result.item);
    closeLessonModal();
    renderAll();
    showToast(t('lesson.saved'));
  } catch (err) {
    lessonErrorEl.textContent = err.message;
    lessonErrorEl.hidden = false;
  }
});

resetLessonBtn.addEventListener('click', async () => {
  const date = lessonDateInput.value;
  const startTime = lessonStartTimeInput.value;
  try {
    await deleteScheduleOverride(date, startTime);
    upsertOverrideInState(date, startTime, null);
    closeLessonModal();
    renderAll();
    showToast(t('lesson.resetDone'));
  } catch (err) {
    lessonErrorEl.textContent = err.message;
    lessonErrorEl.hidden = false;
  }
});

deadlinesContainerEl.addEventListener('click', (event) => {
  const jumpBtn = event.target.closest('.day-jump-btn');
  if (jumpBtn && jumpBtn.dataset.date) {
    jumpToDate(jumpBtn.dataset.date);
  }
});

document.addEventListener('change', (event) => {
  const checkbox = event.target.closest('.hw-toggle-checkbox');
  if (!checkbox) return;
  const id = Number(checkbox.dataset.id);
  handleToggleHomework(id, checkbox.checked);
});

document.getElementById('open-add-hw-btn').addEventListener('click', () => openQuickModal());
document.getElementById('close-modal-btn').addEventListener('click', closeQuickModal);
document.getElementById('cancel-modal-btn').addEventListener('click', closeQuickModal);

modalEl.addEventListener('click', (event) => {
  if (event.target === modalEl) closeQuickModal();
});

modalForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  modalErrorEl.hidden = true;

  try {
    const created = await createHomework({
      subject: modalSubjectEl.value,
      title: modalTitleEl.value,
      deadline: modalDeadlineEl.value,
      deadlineTime: modalTimeEl.value,
      kind: modalKindEl ? modalKindEl.value : 'hw',
      priority: modalPriorityEl.value,
      optional: modalOptionalEl ? modalOptionalEl.checked : false,
      notes: modalNotesEl.value,
    });
    state.homework.push(created);
    state.homework.sort((a, b) => a.deadline.localeCompare(b.deadline));
    closeQuickModal();
    renderAll();
    showToast(t('toast.hwAdded'));
  } catch (err) {
    modalErrorEl.textContent = err.message;
    modalErrorEl.hidden = false;
  }
});

window.addEventListener('g4s:langchange', () => {
  renderAll();
});

async function init() {
  scheduleContainerEl.innerHTML = renderSkeletonSchedule();
  deadlinesContainerEl.innerHTML = renderSkeletonHomeworkItems(4);
  
  try {
    const [scheduleData, homeworkItems] = await Promise.all([
      fetchSchedule(),
      fetchHomework(),
      fetchMe(),
    ]);
    state.days = scheduleData.days;
    state.subjects = scheduleData.subjects;
    state.calendar = scheduleData.calendar || [];
    state.overrides = scheduleData.overrides || [];
    state.homework = homeworkItems;
    state.selectedDay = resolveDefaultDay(state.days);

    renderAuthWidget(() => renderAll());
    renderAll();
  } catch (err) {
    scheduleContainerEl.innerHTML = `<div class="card empty-state">${escapeHtml(t('schedule.loadError', { msg: err.message }))}</div>`;
  }
}

init();
