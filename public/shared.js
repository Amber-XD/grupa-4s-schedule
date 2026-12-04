export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIsoDate() {
  return formatIsoDate(new Date());
}

export function getOffsetIsoDate(offsetDays = 1) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return formatIsoDate(date);
}

export function parseLocalDate(isoDate) {
  const [year, month, day] = String(isoDate).split('-').map(Number);
  return new Date(year, month - 1, day);
}

const UK_MONTHS = [
  'січ.',
  'лют.',
  'бер.',
  'квіт.',
  'трав.',
  'черв.',
  'лип.',
  'серп.',
  'вер.',
  'жовт.',
  'лист.',
  'груд.',
];

const UK_WEEKDAYS = [
  'Неділя',
  'Понеділок',
  'Вівторок',
  'Середа',
  'Четвер',
  'П’ятниця',
  'Субота',
];

export function formatShortNumericDate(isoDate) {
  const date = parseLocalDate(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${d}.${m}`;
}

export function formatDeadlineDate(isoDate, deadlineTime = '') {
  if (!isoDate) return '';
  const date = parseLocalDate(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  const formatted = `${date.getDate()} ${UK_MONTHS[date.getMonth()]}`;
  return deadlineTime ? `${formatted}, ${deadlineTime}` : formatted;
}

export function formatDayHeading(isoDate) {
  const date = parseLocalDate(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return `${UK_WEEKDAYS[date.getDay()]}, ${date.getDate()} ${UK_MONTHS[date.getMonth()]}`;
}

/**
 * Returns the Monday of the active school week.
 * On Saturday/Sunday, defaults to the upcoming Monday so next week's classes/homework are immediately visible.
 */
export function getBaseSchoolMonday(referenceDate = new Date()) {
  const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const jsDay = d.getDay(); // 0=Sun, 1=Mon..6=Sat
  if (jsDay === 6) {
    d.setDate(d.getDate() + 2);
  } else if (jsDay === 0) {
    d.setDate(d.getDate() + 1);
  } else {
    d.setDate(d.getDate() - (jsDay - 1));
  }
  return d;
}

export function getMondayForDate(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const jsDay = d.getDay();
  const diffToMon = jsDay === 0 ? -6 : 1 - jsDay;
  d.setDate(d.getDate() + diffToMon);
  return d;
}

export function getWeekInfo(weekOffset = 0, baseMonday = getBaseSchoolMonday()) {
  const monday = new Date(baseMonday);
  monday.setDate(monday.getDate() + weekOffset * 7);

  const friday = new Date(monday);
  friday.setDate(friday.getDate() + 4);

  const datesByDayIndex = {};
  for (let i = 0; i < 5; i += 1) {
    const dayDate = new Date(monday);
    dayDate.setDate(monday.getDate() + i);
    datesByDayIndex[i + 1] = formatIsoDate(dayDate);
  }

  const sameMonth = monday.getMonth() === friday.getMonth();
  const rangeLabel = sameMonth
    ? `${monday.getDate()}–${friday.getDate()} ${UK_MONTHS[friday.getMonth()]} ${friday.getFullYear()}`
    : `${monday.getDate()} ${UK_MONTHS[monday.getMonth()]} – ${friday.getDate()} ${UK_MONTHS[friday.getMonth()]} ${friday.getFullYear()}`;

  return {
    weekOffset,
    mondayIso: formatIsoDate(monday),
    fridayIso: formatIsoDate(friday),
    rangeLabel,
    datesByDayIndex,
  };
}

export function getWeekBucketLabel(isoDate) {
  const target = parseLocalDate(isoDate);
  const targetMonday = getMondayForDate(target);
  const todayMonday = getMondayForDate(new Date());
  const diffWeeks = Math.round(
    (targetMonday.getTime() - todayMonday.getTime()) / (1000 * 60 * 60 * 24 * 7)
  );

  if (diffWeeks < 0) return 'Попередні тижні';
  if (diffWeeks === 0) return 'Цей тиждень';
  if (diffWeeks === 1) return 'Наступний тиждень';

  const friday = new Date(targetMonday);
  friday.setDate(targetMonday.getDate() + 4);
  return `Тиждень ${targetMonday.getDate()} ${UK_MONTHS[targetMonday.getMonth()]} – ${friday.getDate()} ${UK_MONTHS[friday.getMonth()]}`;
}

export function groupHomeworkByWeekAndDay(items, baseMonday = getBaseSchoolMonday()) {
  const weekGroups = [];
  const weekMap = new Map();

  for (const item of items) {
    const targetMonday = getMondayForDate(parseLocalDate(item.deadline));
    const weekKey = formatIsoDate(targetMonday);
    if (!weekMap.has(weekKey)) {
      const group = {
        weekKey,
        weekLabel: getWeekBucketLabel(item.deadline, baseMonday),
        days: [],
        dayMap: new Map(),
      };
      weekMap.set(weekKey, group);
      weekGroups.push(group);
    }

    const weekGroup = weekMap.get(weekKey);
    if (!weekGroup.dayMap.has(item.deadline)) {
      const dayGroup = {
        dateIso: item.deadline,
        dayLabel: formatDayHeading(item.deadline),
        items: [],
      };
      weekGroup.dayMap.set(item.deadline, dayGroup);
      weekGroup.days.push(dayGroup);
    }
    weekGroup.dayMap.get(item.deadline).items.push(item);
  }

  return weekGroups;
}

export function getDeadlineMeta(isoDate, deadlineTime = '', completed = false) {
  if (completed) {
    return {
      label: 'Виконано',
      badgeClass: 'badge-done',
      isUrgent: false,
      diffDays: 999,
    };
  }

  const today = parseLocalDate(getTodayIsoDate());
  const target = parseLocalDate(isoDate);
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    const overdueDays = Math.abs(diffDays);
    return {
      label: `Прострочено (${overdueDays} дн.)`,
      badgeClass: 'badge-overdue',
      isUrgent: true,
      diffDays,
    };
  }
  if (diffDays === 0) {
    return {
      label: deadlineTime ? `Сьогодні о ${deadlineTime}` : 'Сьогодні',
      badgeClass: 'badge-urgent',
      isUrgent: true,
      diffDays,
    };
  }
  if (diffDays === 1) {
    return {
      label: deadlineTime ? `Завтра о ${deadlineTime}` : 'Завтра',
      badgeClass: 'badge-urgent',
      isUrgent: true,
      diffDays,
    };
  }
  if (diffDays <= 3) {
    return {
      label: `Через ${diffDays} дн.`,
      badgeClass: 'badge-soon',
      isUrgent: true,
      diffDays,
    };
  }
  return {
    label: `Через ${diffDays} дн.`,
    badgeClass: 'badge-upcoming',
    isUrgent: false,
    diffDays,
  };
}

export function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

export function updateNavActiveCount(items) {
  const badge = document.getElementById('nav-hw-count');
  if (!badge) return;
  const activeCount = items.filter((item) => !item.completed).length;
  badge.textContent = String(activeCount);
}

export async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Помилка запиту до сервера');
  }
  return data;
}

export async function fetchSchedule() {
  return apiRequest('/api/schedule');
}

export async function fetchHomework(params = {}) {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.subject) query.set('subject', params.subject);
  const qs = query.toString();
  const data = await apiRequest(`/api/homework${qs ? `?${qs}` : ''}`);
  return data.items || [];
}

export async function createHomework(payload) {
  const data = await apiRequest('/api/homework', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.item;
}

export async function updateHomework(id, payload) {
  const data = await apiRequest(`/api/homework/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return data.item;
}

export async function deleteHomework(id) {
  return apiRequest(`/api/homework/${id}`, {
    method: 'DELETE',
  });
}

export function initThemeToggle() {
  if (typeof document === 'undefined') return;

  const btn = document.getElementById('theme-toggle-btn');
  if (!btn) return;

  const updateIcon = () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    btn.textContent = isDark ? '☀️' : '🌙';
    btn.title = isDark ? 'Увімкнути світлу тему' : 'Увімкнути темну тему';
    btn.setAttribute('aria-label', btn.title);
  };

  updateIcon();

  btn.addEventListener('click', () => {
    const nextIsDark = document.documentElement.getAttribute('data-theme') !== 'dark';
    if (nextIsDark) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('g4s_theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('g4s_theme', 'light');
    }
    updateIcon();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initThemeToggle);
  } else {
    initThemeToggle();
  }
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration failure in restricted environments
    });
  });
}

export function renderSkeletonHomeworkItems(count = 3) {
  return Array(count)
    .fill(0)
    .map(
      () => `
    <div class="hw-item skeleton-item" style="border-color: var(--border); background: var(--surface);">
      <div class="hw-item-left" style="width: 100%;">
        <div class="skeleton" style="width: 20%; height: 18px; margin-bottom: 8px;"></div>
        <div class="skeleton" style="width: 60%; height: 22px; margin-bottom: 8px;"></div>
        <div class="skeleton" style="width: 40%; height: 16px;"></div>
      </div>
    </div>
  `
    )
    .join('');
}

export function renderSkeletonSchedule() {
  return `
    <div class="card day-section skeleton-item" style="border-color: var(--border);">
      <div class="day-section-header skeleton" style="height: 48px; border-radius: 0;"></div>
      <div class="schedule-table-head" style="height: 40px; background: var(--surface-muted);"></div>
      <div style="padding: 20px; display: flex; flex-direction: column; gap: 15px;">
        <div class="skeleton" style="height: 60px; width: 100%;"></div>
        <div class="skeleton" style="height: 60px; width: 100%;"></div>
        <div class="skeleton" style="height: 60px; width: 100%;"></div>
      </div>
    </div>
  `;
}

