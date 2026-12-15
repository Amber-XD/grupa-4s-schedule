import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildLogoutCookie,
  buildSessionCookie,
  createSessionToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from './auth.js';
import {
  createLibsqlClient,
  HomeworkRepository,
  initializeDatabase,
  LessonOverrideRepository,
  UserRepository,
} from './db.js';
import {
  ACADEMIC_CALENDAR,
  DAYS_SCHEDULE,
  SCHEDULE_META,
  SUBJECTS,
} from './scheduleData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      return Promise.resolve(req.body ? JSON.parse(req.body) : {});
    }
    return Promise.resolve(req.body || {});
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    const maxBytes = 1024 * 64;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });

    req.on('error', reject);
  });
}

function serveStaticFile(res, relativePath) {
  const safePath = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': content.length,
    });
    res.end(content);
  });
}

function isSecureRequest(req) {
  return (
    req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(process.env.VERCEL)
  );
}

function canEditHomework(user) {
  return Boolean(user && (user.role === 'editor' || user.role === 'admin'));
}

function canDeleteHomework(user) {
  return Boolean(user && user.role === 'admin');
}

/**
 * Creates a reusable request handler compatible with both Node http.Server and Vercel Serverless Functions.
 */
export function createRequestHandler({
  dbUrl,
  authToken,
  seedInitial = true,
  adminUsername,
  adminPassword,
  authSecret,
  serveStatic = true,
} = {}) {
  const client = createLibsqlClient({ url: dbUrl, authToken });
  const homeworkRepo = new HomeworkRepository(client);
  const userRepo = new UserRepository(client);
  const overrideRepo = new LessonOverrideRepository(client);

  let initPromise = null;
  function ensureReady() {
    if (!initPromise) {
      initPromise = initializeDatabase(client, {
        seedInitial,
        adminUsername,
        adminPassword,
      }).catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    return initPromise;
  }

  async function resolveCurrentUser(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    const claims = verifySessionToken(token, { secret: authSecret });
    if (!claims) return null;
    return userRepo.getById(Number(claims.uid));
  }

  async function handle(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    try {
      await ensureReady();

      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/schedule' && method === 'GET') {
        const dayFilter = url.searchParams.get('day');
        const days = dayFilter
          ? DAYS_SCHEDULE.filter((d) => d.key === dayFilter)
          : DAYS_SCHEDULE;
        const overrides = await overrideRepo.list();
        sendJson(res, 200, {
          meta: SCHEDULE_META,
          days,
          subjects: SUBJECTS,
          calendar: ACADEMIC_CALENDAR,
          overrides,
        });
        return;
      }

      if (pathname === '/api/schedule/override' && method === 'PUT') {
        const user = await resolveCurrentUser(req);
        if (!user) {
          sendJson(res, 401, { error: 'Потрібна авторизація.' });
          return;
        }
        if (!canEditHomework(user)) {
          sendJson(res, 403, { error: 'Змінювати розклад можуть лише Редактор або Адмін.' });
          return;
        }
        const body = await readJsonBody(req);
        const result = await overrideRepo.upsert(body, { username: user.username });
        if (result.error) {
          sendJson(res, 400, { error: result.error });
          return;
        }
        sendJson(res, 200, { item: result.item, removed: Boolean(result.removed) });
        return;
      }

      if (pathname === '/api/schedule/override' && method === 'DELETE') {
        const user = await resolveCurrentUser(req);
        if (!user) {
          sendJson(res, 401, { error: 'Потрібна авторизація.' });
          return;
        }
        if (!canEditHomework(user)) {
          sendJson(res, 403, { error: 'Змінювати розклад можуть лише Редактор або Адмін.' });
          return;
        }
        const date = url.searchParams.get('date') || '';
        const startTime = url.searchParams.get('startTime') || '';
        await overrideRepo.delete(date, startTime);
        sendJson(res, 200, { deleted: true });
        return;
      }

      // --- Auth endpoints ---
      if (pathname === '/api/auth/me' && method === 'GET') {
        const user = await resolveCurrentUser(req);
        sendJson(res, 200, {
          user,
          permissions: {
            canEdit: canEditHomework(user),
            canDelete: canDeleteHomework(user),
            canManageUsers: Boolean(user && user.role === 'admin'),
          },
        });
        return;
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = await userRepo.authenticate(body.username, body.password);
        if (result.error) {
          sendJson(res, 401, { error: result.error });
          return;
        }
        const token = createSessionToken(result.user, { secret: authSecret });
        sendJson(
          res,
          200,
          { user: result.user },
          { 'Set-Cookie': buildSessionCookie(token, { isSecure: isSecureRequest(req) }) }
        );
        return;
      }

      if (pathname === '/api/auth/register' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = await userRepo.register(body.username, body.password);
        if (result.error) {
          sendJson(res, 400, { error: result.error });
          return;
        }
        const token = createSessionToken(result.user, { secret: authSecret });
        sendJson(
          res,
          201,
          { user: result.user },
          { 'Set-Cookie': buildSessionCookie(token, { isSecure: isSecureRequest(req) }) }
        );
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': buildLogoutCookie({ isSecure: isSecureRequest(req) }) }
        );
        return;
      }

      // --- Admin user/role management ---
      if (pathname === '/api/users' && method === 'GET') {
        const user = await resolveCurrentUser(req);
        if (!user) {
          sendJson(res, 401, { error: 'Потрібна авторизація.' });
          return;
        }
        if (user.role !== 'admin') {
          sendJson(res, 403, { error: 'Доступ лише для адміністратора.' });
          return;
        }
        const users = await userRepo.listAll();
        sendJson(res, 200, { users });
        return;
      }

      const userMatch = pathname.match(/^\/api\/users\/(\d+)$/);
      if (userMatch) {
        const currentUser = await resolveCurrentUser(req);
        if (!currentUser) {
          sendJson(res, 401, { error: 'Потрібна авторизація.' });
          return;
        }
        if (currentUser.role !== 'admin') {
          sendJson(res, 403, { error: 'Доступ лише для адміністратора.' });
          return;
        }

        const targetId = Number(userMatch[1]);
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const result = await userRepo.updateRole(targetId, body.role);
          if (result.notFound) {
            sendJson(res, 404, { error: 'Користувача не знайдено.' });
            return;
          }
          if (result.error) {
            sendJson(res, 400, { error: result.error });
            return;
          }
          sendJson(res, 200, { user: result.user });
          return;
        }

        if (method === 'DELETE') {
          const result = await userRepo.deleteUser(targetId);
          if (result.notFound) {
            sendJson(res, 404, { error: 'Користувача не знайдено.' });
            return;
          }
          if (result.error) {
            sendJson(res, 400, { error: result.error });
            return;
          }
          sendJson(res, 200, { deleted: true });
          return;
        }
      }

      // --- Homework endpoints ---
      if (pathname === '/api/homework' && method === 'GET') {
        const status = url.searchParams.get('status') || 'all';
        const subject = url.searchParams.get('subject') || '';
        const items = await homeworkRepo.list({ status, subject });
        sendJson(res, 200, { items });
        return;
      }

      if (pathname === '/api/homework' && method === 'POST') {
        const user = await resolveCurrentUser(req);
        if (!user) {
          sendJson(res, 401, { error: 'Увійдіть у свій акаунт, щоб додавати ДЗ.' });
          return;
        }
        if (!canEditHomework(user)) {
          sendJson(res, 403, {
            error: 'У вас роль «Спостерігач». Попросіть адміністратора надати роль «Редактор».',
          });
          return;
        }

        const body = await readJsonBody(req);
        const result = await homeworkRepo.create(body, { username: user.username });
        if (result.error) {
          sendJson(res, 400, { error: result.error });
          return;
        }
        sendJson(res, 201, { item: result.item });
        return;
      }

      const hwMatch = pathname.match(/^\/api\/homework\/(\d+)$/);
      if (hwMatch) {
        const id = Number(hwMatch[1]);

        if (method === 'PATCH') {
          const user = await resolveCurrentUser(req);
          if (!user) {
            sendJson(res, 401, { error: 'Увійдіть, щоб редагувати завдання.' });
            return;
          }
          if (!canEditHomework(user)) {
            sendJson(res, 403, {
              error: 'У вас роль «Спостерігач». Редагування доступне редакторам і адміну.',
            });
            return;
          }

          const body = await readJsonBody(req);
          const result = await homeworkRepo.update(id, body);
          if (result.notFound) {
            sendJson(res, 404, { error: 'Завдання не знайдено.' });
            return;
          }
          if (result.error) {
            sendJson(res, 400, { error: result.error });
            return;
          }
          sendJson(res, 200, { item: result.item });
          return;
        }

        if (method === 'DELETE') {
          const user = await resolveCurrentUser(req);
          if (!user) {
            sendJson(res, 401, { error: 'Увійдіть як адміністратор для видалення.' });
            return;
          }
          if (!canDeleteHomework(user)) {
            sendJson(res, 403, { error: 'Видаляти ДЗ може лише адміністратор.' });
            return;
          }

          const deleted = await homeworkRepo.delete(id);
          if (!deleted) {
            sendJson(res, 404, { error: 'Завдання не знайдено.' });
            return;
          }
          sendJson(res, 200, { deleted: true });
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'Endpoint not found' });
        return;
      }

      if (serveStatic && method === 'GET') {
        if (pathname === '/' || pathname === '/index.html') {
          serveStaticFile(res, 'index.html');
          return;
        }
        if (pathname === '/homework' || pathname === '/homework.html') {
          serveStaticFile(res, 'homework.html');
          return;
        }
        if (pathname === '/admin' || pathname === '/admin.html') {
          serveStaticFile(res, 'admin.html');
          return;
        }
        serveStaticFile(res, pathname.slice(1));
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed' });
    } catch (err) {
      if (err.message === 'Invalid JSON') {
        sendJson(res, 400, { error: 'Некоректний JSON у запиті.' });
        return;
      }
      if (err.message === 'Payload too large') {
        sendJson(res, 413, { error: 'Запит занадто великий.' });
        return;
      }
      console.error(err);
      sendJson(res, 500, { error: 'Внутрішня помилка сервера.' });
    }
  }

  return {
    handle,
    close: () => client.close(),
  };
}

export function createAppServer(options = {}) {
  const { handle, close } = createRequestHandler(options);
  const server = http.createServer(handle);
  server.on('close', close);
  return server;
}
