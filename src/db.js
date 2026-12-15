import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { hashPassword, verifyPassword } from './auth.js';

function formatIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(baseDate, offsetDays) {
  const copy = new Date(baseDate);
  copy.setDate(copy.getDate() + offsetDays);
  return formatIsoDate(copy);
}

const VALID_PRIORITIES = new Set(['low', 'normal', 'high']);
const VALID_KINDS = new Set(['hw', 'test', 'colloquium', 'exam', 'project']);
const VALID_LESSON_TYPES = new Set(['regular', 'colloquium', 'test', 'exam', 'cancelled']);
const VALID_ASSIGNABLE_ROLES = new Set(['viewer', 'editor']);

/**
 * Creates a libSQL/Turso client. Uses Turso when TURSO_DATABASE_URL is configured,
 * otherwise falls back to a local SQLite file (or :memory: in tests).
 * On Vercel (serverless), only Turso URLs are supported - local files are not persistent.
 */
export function createLibsqlClient({ url, authToken } = {}) {
  const isVercel = Boolean(process.env.VERCEL);
  const resolvedUrl =
    url ||
    process.env.TURSO_DATABASE_URL ||
    (isVercel ? '' : `file:${path.resolve(process.cwd(), 'data', 'schedule.db')}`);

  if (!resolvedUrl) {
    throw new Error('Database URL is required. Set TURSO_DATABASE_URL or provide a local file path.');
  }

  // Only create local directory for file: URLs (not on Vercel)
  if (!isVercel && resolvedUrl.startsWith('file:')) {
    const filePath = resolvedUrl.slice('file:'.length);
    if (filePath && filePath !== ':memory:') {
      try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
      } catch {
        // Ignore mkdir errors in read-only environments
      }
    }
  }

  return createClient({
    url: resolvedUrl,
    authToken: authToken ?? process.env.TURSO_AUTH_TOKEN,
  });
}

async function ensureColumn(client, tableName, columnName, definitionSql) {
  const info = await client.execute(`PRAGMA table_info(${tableName})`);
  const exists = info.rows.some((row) => row.name === columnName);
  if (!exists) {
    await client.execute(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
  }
}

export async function initializeDatabase(
  client,
  { seedInitial = true, adminUsername, adminPassword } = {}
) {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      deadline TEXT NOT NULL,
      deadline_time TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'normal',
      kind TEXT NOT NULL DEFAULT 'hw',
      optional INTEGER NOT NULL DEFAULT 0,
      completed INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  await ensureColumn(client, 'homework', 'created_by', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(client, 'homework', 'kind', "TEXT NOT NULL DEFAULT 'hw'");
  await ensureColumn(client, 'homework', 'optional', 'INTEGER NOT NULL DEFAULT 0');

  await client.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS lesson_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      lesson_type TEXT NOT NULL DEFAULT 'regular',
      custom_subject TEXT NOT NULL DEFAULT '',
      custom_room TEXT NOT NULL DEFAULT '',
      custom_instructor TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(date, start_time)
    )
  `);

  // Ensure strictly 1 admin account synced with env vars
  const resolvedAdminUser = String(
    adminUsername || process.env.ADMIN_USERNAME || 'admin'
  ).trim();
  const rawAdminPass = adminPassword || process.env.ADMIN_PASSWORD;
  if (process.env.VERCEL && !rawAdminPass) {
    throw new Error('ADMIN_PASSWORD is required when running on Vercel.');
  }
  const resolvedAdminPass = String(rawAdminPass || 'admin1234');
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${resolvedAdminUser}:${resolvedAdminPass}`)
    .digest('hex');

  const fpRow = await client.execute({
    sql: 'SELECT value FROM meta WHERE key = ?',
    args: ['admin_fingerprint'],
  });

  if (fpRow.rows[0]?.value !== fingerprint) {
    const existingAdmin = await client.execute({
      sql: 'SELECT id FROM users WHERE role = ? LIMIT 1',
      args: ['admin'],
    });
    const passHash = hashPassword(resolvedAdminPass);

    if (existingAdmin.rows.length > 0) {
      await client.execute({
        sql: 'UPDATE users SET username = ?, password_hash = ? WHERE id = ?',
        args: [resolvedAdminUser, passHash, Number(existingAdmin.rows[0].id)],
      });
    } else {
      await client.execute({
        sql: `INSERT INTO users (username, password_hash, role)
              VALUES (?, ?, 'admin')
              ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash, role = 'admin'`,
        args: [resolvedAdminUser, passHash],
      });
    }

    await client.execute({
      sql: `INSERT INTO meta (key, value) VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      args: ['admin_fingerprint', fingerprint],
    });
  }

  if (seedInitial) {
    const seededRow = await client.execute({
      sql: 'SELECT value FROM meta WHERE key = ?',
      args: ['initial_seed_done'],
    });

    if (seededRow.rows.length === 0) {
      const existingCount = await client.execute('SELECT COUNT(*) AS cnt FROM homework');
      if (Number(existingCount.rows[0]?.cnt || 0) === 0) {
        const today = new Date();
        await client.batch(
          [
            {
              sql: `INSERT INTO homework (subject, title, notes, deadline, deadline_time, priority, completed, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
              args: [
                'Gramatyka polska',
                'Вправи з відмінювання іменників',
                'Підручник стор. 42–44, вправи 3 та 5',
                addDays(today, 1),
                '09:50',
                'high',
                resolvedAdminUser,
              ],
            },
            {
              sql: `INSERT INTO homework (subject, title, notes, deadline, deadline_time, priority, completed, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
              args: [
                'Informatyka B (II)',
                'Лабораторна робота №3',
                'Завантажити звіт та код перед парою',
                addDays(today, 3),
                '13:30',
                'normal',
                resolvedAdminUser,
              ],
            },
            {
              sql: `INSERT INTO homework (subject, title, notes, deadline, deadline_time, priority, completed, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
              args: [
                'Matematyka B inżynierska',
                'Задачі на інтеграли',
                'Розв’язати список задач 1–8',
                addDays(today, 5),
                '',
                'normal',
                resolvedAdminUser,
              ],
            },
          ],
          'write'
        );
      }

      await client.execute({
        sql: 'INSERT INTO meta (key, value) VALUES (?, ?)',
        args: ['initial_seed_done', '1'],
      });
    }
  }
}

function mapHomeworkRow(row) {
  return {
    id: Number(row.id),
    subject: String(row.subject),
    title: String(row.title),
    notes: String(row.notes ?? ''),
    deadline: String(row.deadline),
    deadlineTime: String(row.deadline_time ?? ''),
    priority: String(row.priority || 'normal'),
    kind: VALID_KINDS.has(row.kind) ? String(row.kind) : 'hw',
    optional: Boolean(Number(row.optional)),
    completed: Boolean(Number(row.completed)),
    createdBy: String(row.created_by ?? ''),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

function mapUserRow(row) {
  return {
    id: Number(row.id),
    username: String(row.username),
    role: String(row.role),
    createdAt: String(row.created_at ?? ''),
  };
}

export class HomeworkRepository {
  constructor(client) {
    this.client = client;
  }

  async list({ status = 'all', subject = '' } = {}) {
    const conditions = [];
    const args = [];

    if (status === 'active') {
      conditions.push('completed = 0');
    } else if (status === 'completed') {
      conditions.push('completed = 1');
    }

    if (subject) {
      conditions.push('subject = ?');
      args.push(subject);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.client.execute({
      sql: `SELECT * FROM homework ${whereClause}
            ORDER BY completed ASC, deadline ASC, deadline_time ASC, id DESC`,
      args,
    });

    return res.rows.map(mapHomeworkRow);
  }

  async getById(id) {
    const res = await this.client.execute({
      sql: 'SELECT * FROM homework WHERE id = ?',
      args: [id],
    });
    return res.rows[0] ? mapHomeworkRow(res.rows[0]) : null;
  }

  async create(payload, { username = '' } = {}) {
    const subject = String(payload.subject ?? '').trim();
    const title = String(payload.title ?? '').trim();
    const notes = String(payload.notes ?? '').trim();
    const deadline = String(payload.deadline ?? '').trim();
    const deadlineTime = String(payload.deadlineTime ?? '').trim();
    const priority = VALID_PRIORITIES.has(payload.priority) ? payload.priority : 'normal';
    const kind = VALID_KINDS.has(payload.kind) ? payload.kind : 'hw';
    const optional = payload.optional ? 1 : 0;

    if (!subject) return { error: 'Оберіть предмет.' };
    if (!title) return { error: 'Вкажіть назву завдання.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      return { error: 'Вкажіть коректну дату дедлайну (YYYY-MM-DD).' };
    }
    if (deadlineTime && !/^\d{2}:\d{2}$/.test(deadlineTime)) {
      return { error: 'Час дедлайну має бути у форматі HH:MM.' };
    }

    const result = await this.client.execute({
      sql: `INSERT INTO homework (subject, title, notes, deadline, deadline_time, priority, kind, optional, completed, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      args: [subject, title, notes, deadline, deadlineTime, priority, kind, optional, username],
    });

    return { item: await this.getById(Number(result.lastInsertRowid)) };
  }

  async update(id, payload) {
    const existing = await this.getById(id);
    if (!existing) return { notFound: true };

    const nextSubject =
      payload.subject !== undefined ? String(payload.subject).trim() : existing.subject;
    const nextTitle = payload.title !== undefined ? String(payload.title).trim() : existing.title;
    const nextNotes = payload.notes !== undefined ? String(payload.notes).trim() : existing.notes;
    const nextDeadline =
      payload.deadline !== undefined ? String(payload.deadline).trim() : existing.deadline;
    const nextDeadlineTime =
      payload.deadlineTime !== undefined
        ? String(payload.deadlineTime).trim()
        : existing.deadlineTime;
    const nextPriority =
      payload.priority !== undefined
        ? VALID_PRIORITIES.has(payload.priority)
          ? payload.priority
          : existing.priority
        : existing.priority;
    const nextKind =
      payload.kind !== undefined
        ? VALID_KINDS.has(payload.kind)
          ? payload.kind
          : existing.kind
        : existing.kind;
    const nextOptional =
      payload.optional !== undefined ? (payload.optional ? 1 : 0) : existing.optional ? 1 : 0;
    const nextCompleted =
      payload.completed !== undefined ? (payload.completed ? 1 : 0) : existing.completed ? 1 : 0;

    if (!nextSubject) return { error: 'Предмет не може бути порожнім.' };
    if (!nextTitle) return { error: 'Назва завдання не може бути порожньою.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDeadline)) {
      return { error: 'Некоректна дата дедлайну (YYYY-MM-DD).' };
    }
    if (nextDeadlineTime && !/^\d{2}:\d{2}$/.test(nextDeadlineTime)) {
      return { error: 'Час дедлайну має бути у форматі HH:MM.' };
    }

    await this.client.execute({
      sql: `UPDATE homework
            SET subject = ?, title = ?, notes = ?, deadline = ?, deadline_time = ?,
                priority = ?, kind = ?, optional = ?, completed = ?, updated_at = datetime('now')
            WHERE id = ?`,
      args: [
        nextSubject,
        nextTitle,
        nextNotes,
        nextDeadline,
        nextDeadlineTime,
        nextPriority,
        nextKind,
        nextOptional,
        nextCompleted,
        id,
      ],
    });

    return { item: await this.getById(id) };
  }

  async delete(id) {
    const result = await this.client.execute({
      sql: 'DELETE FROM homework WHERE id = ?',
      args: [id],
    });
    return Number(result.rowsAffected || 0) > 0;
  }
}

export class UserRepository {
  constructor(client) {
    this.client = client;
  }

  async getById(id) {
    const res = await this.client.execute({
      sql: 'SELECT id, username, role, created_at FROM users WHERE id = ?',
      args: [id],
    });
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async authenticate(username, password) {
    const cleanUser = String(username ?? '').trim();
    const rawPass = String(password ?? '');
    if (!cleanUser || !rawPass) {
      return { error: 'Введіть логін і пароль.' };
    }

    const res = await this.client.execute({
      sql: 'SELECT id, username, password_hash, role, created_at FROM users WHERE username = ?',
      args: [cleanUser],
    });
    const row = res.rows[0];
    if (!row || !verifyPassword(rawPass, row.password_hash)) {
      return { error: 'Невірний логін або пароль.' };
    }
    return { user: mapUserRow(row) };
  }

  async register(username, password) {
    const cleanUser = String(username ?? '').trim();
    const rawPass = String(password ?? '');

    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(cleanUser)) {
      return {
        error: 'Логін має містити 3–24 символи (латинські літери, цифри, _, ., -).',
      };
    }
    if (rawPass.length < 6) {
      return { error: 'Пароль має містити щонайменше 6 символів.' };
    }

    const existing = await this.client.execute({
      sql: 'SELECT id FROM users WHERE username = ?',
      args: [cleanUser],
    });
    if (existing.rows.length > 0) {
      return { error: 'Користувач із таким логіном уже існує.' };
    }

    const countRes = await this.client.execute('SELECT COUNT(*) AS cnt FROM users');
    if (Number(countRes.rows[0]?.cnt || 0) >= 100) {
      return { error: 'Досягнуто максимальну кількість користувачів.' };
    }

    const passHash = hashPassword(rawPass);
    const result = await this.client.execute({
      sql: "INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'viewer')",
      args: [cleanUser, passHash],
    });

    return { user: await this.getById(Number(result.lastInsertRowid)) };
  }

  async listAll() {
    const res = await this.client.execute(
      "SELECT id, username, role, created_at FROM users ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, id ASC"
    );
    return res.rows.map(mapUserRow);
  }

  async updateRole(userId, nextRole) {
    if (!VALID_ASSIGNABLE_ROLES.has(nextRole)) {
      return { error: 'Можна призначити лише роль viewer або editor.' };
    }
    const target = await this.getById(userId);
    if (!target) return { notFound: true };
    if (target.role === 'admin') {
      return { error: 'Роль єдиного адміністратора не можна змінити.' };
    }

    await this.client.execute({
      sql: 'UPDATE users SET role = ? WHERE id = ?',
      args: [nextRole, userId],
    });
    return { user: await this.getById(userId) };
  }

  async deleteUser(userId) {
    const target = await this.getById(userId);
    if (!target) return { notFound: true };
    if (target.role === 'admin') {
      return { error: 'Неможливо видалити акаунт адміністратора.' };
    }

    await this.client.execute({
      sql: 'DELETE FROM users WHERE id = ?',
      args: [userId],
    });
    return { deleted: true };
  }
}

function mapOverrideRow(row) {
  return {
    id: Number(row.id),
    date: String(row.date),
    startTime: String(row.start_time),
    lessonType: VALID_LESSON_TYPES.has(row.lesson_type) ? String(row.lesson_type) : 'regular',
    customSubject: String(row.custom_subject ?? ''),
    customRoom: String(row.custom_room ?? ''),
    customInstructor: String(row.custom_instructor ?? ''),
    note: String(row.note ?? ''),
    updatedBy: String(row.updated_by ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

export class LessonOverrideRepository {
  constructor(client) {
    this.client = client;
  }

  async list() {
    const res = await this.client.execute(
      'SELECT * FROM lesson_overrides ORDER BY date ASC, start_time ASC'
    );
    return res.rows.map(mapOverrideRow);
  }

  async getByKey(date, startTime) {
    const res = await this.client.execute({
      sql: 'SELECT * FROM lesson_overrides WHERE date = ? AND start_time = ?',
      args: [date, startTime],
    });
    return res.rows[0] ? mapOverrideRow(res.rows[0]) : null;
  }

  async upsert(payload, { username = '' } = {}) {
    const date = String(payload.date ?? '').trim();
    const startTime = String(payload.startTime ?? '').trim();
    const lessonType = VALID_LESSON_TYPES.has(payload.lessonType)
      ? payload.lessonType
      : 'regular';
    const customSubject = String(payload.customSubject ?? '').trim();
    const customRoom = String(payload.customRoom ?? '').trim();
    const customInstructor = String(payload.customInstructor ?? '').trim();
    const note = String(payload.note ?? '').trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return { error: 'Некоректна дата (YYYY-MM-DD).' };
    }
    if (startTime !== '*' && !/^\d{2}:\d{2}$/.test(startTime)) {
      return { error: 'Некоректний час початку пари (HH:MM або *).' };
    }

    const isEmptyRegularLesson =
      startTime !== '*' &&
      lessonType === 'regular' &&
      !customSubject &&
      !customRoom &&
      !customInstructor &&
      !note;

    if (isEmptyRegularLesson) {
      await this.delete(date, startTime);
      return { item: null, removed: true };
    }

    await this.client.execute({
      sql: `INSERT INTO lesson_overrides
              (date, start_time, lesson_type, custom_subject, custom_room, custom_instructor, note, updated_by, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(date, start_time) DO UPDATE SET
              lesson_type = excluded.lesson_type,
              custom_subject = excluded.custom_subject,
              custom_room = excluded.custom_room,
              custom_instructor = excluded.custom_instructor,
              note = excluded.note,
              updated_by = excluded.updated_by,
              updated_at = datetime('now')`,
      args: [
        date,
        startTime,
        lessonType,
        customSubject,
        customRoom,
        customInstructor,
        note,
        username,
      ],
    });

    return { item: await this.getByKey(date, startTime) };
  }

  async delete(date, startTime) {
    const res = await this.client.execute({
      sql: 'DELETE FROM lesson_overrides WHERE date = ? AND start_time = ?',
      args: [date, startTime],
    });
    return Number(res.rowsAffected || 0) > 0;
  }
}
