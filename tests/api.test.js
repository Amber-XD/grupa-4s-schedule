import assert from 'node:assert/strict';
import test from 'node:test';
import { createAppServer } from '../src/app.js';

async function startTestServer(options = {}) {
  const server = createAppServer({
    dbUrl: 'file::memory:',
    seedInitial: false,
    adminUsername: 'testadmin',
    adminPassword: 'testpass123',
    authSecret: 'test-secret-key-32-chars-xxxxxxx',
    ...options,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { server, baseUrl };
}

function extractCookie(response) {
  const setCookie = response.headers.get('set-cookie') || '';
  const match = setCookie.match(/g4s_session=([^;]+)/);
  return match ? match[1] : '';
}

test('GET /api/schedule returns full 5-day Grupa 4S schedule and supports day filter', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/schedule`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.meta.group, '4S');
    assert.equal(data.days.length, 5);
    assert.equal(data.subjects.length, 9);
    assert.ok(Array.isArray(data.calendar));
    assert.ok(data.calendar.some((c) => c.startDate === '2026-12-21' && c.endDate === '2027-01-10'));
    assert.ok(data.calendar.some((c) => c.startDate === '2026-12-16' && c.endDate === '2026-12-18'));

    const wedRes = await fetch(`${baseUrl}/api/schedule?day=wednesday`);
    const wedData = await wedRes.json();
    assert.equal(wedData.days.length, 1);
    assert.equal(wedData.days[0].plName, 'ŚRODA');
  } finally {
    server.close();
  }
});

test('Auth: login, register, role-based access control, admin user management', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // /api/auth/me for anonymous user
    const anonRes = await fetch(`${baseUrl}/api/auth/me`);
    const anonData = await anonRes.json();
    assert.equal(anonData.user, null);
    assert.equal(anonData.permissions.canEdit, false);

    // Login as admin
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'testadmin', password: 'testpass123' }),
    });
    assert.equal(loginRes.status, 200);
    const adminCookie = extractCookie(loginRes);
    assert.ok(adminCookie.length > 10);

    // /api/auth/me for admin
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `g4s_session=${adminCookie}` },
    });
    const meData = await meRes.json();
    assert.equal(meData.user.username, 'testadmin');
    assert.equal(meData.user.role, 'admin');
    assert.equal(meData.permissions.canEdit, true);
    assert.equal(meData.permissions.canDelete, true);
    assert.equal(meData.permissions.canManageUsers, true);

    // Register a new user (viewer by default)
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'student1', password: 'pass123456' }),
    });
    assert.equal(regRes.status, 201);
    const studentCookie = extractCookie(regRes);

    // Student (viewer) cannot create homework
    const createFail = await fetch(`${baseUrl}/api/homework`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: `g4s_session=${studentCookie}` },
      body: JSON.stringify({
        subject: 'Fizyka B (II)',
        title: 'Test',
        deadline: '2026-12-01',
      }),
    });
    assert.equal(createFail.status, 403);

    // Admin promotes student to editor
    const usersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Cookie: `g4s_session=${adminCookie}` },
    });
    const usersData = await usersRes.json();
    const studentUser = usersData.users.find((u) => u.username === 'student1');
    assert.ok(studentUser);
    assert.equal(studentUser.role, 'viewer');

    const promoteRes = await fetch(`${baseUrl}/api/users/${studentUser.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: `g4s_session=${adminCookie}` },
      body: JSON.stringify({ role: 'editor' }),
    });
    assert.equal(promoteRes.status, 200);

    // Editor can now create homework (including test kind + optional flag)
    const createOk = await fetch(`${baseUrl}/api/homework`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: `g4s_session=${studentCookie}` },
      body: JSON.stringify({
        subject: 'Fizyka B (II)',
        title: "Rozv'yazaty zadachi",
        deadline: '2026-12-01',
        kind: 'test',
        optional: true,
      }),
    });
    assert.equal(createOk.status, 201);

    // Editor cannot delete homework
    const hwData = await createOk.json();
    assert.equal(hwData.item.kind, 'test');
    assert.equal(hwData.item.optional, true);
    const delFail = await fetch(`${baseUrl}/api/homework/${hwData.item.id}`, {
      method: 'DELETE',
      headers: { Cookie: `g4s_session=${studentCookie}` },
    });
    assert.equal(delFail.status, 403);

    // Admin can delete homework
    const delOk = await fetch(`${baseUrl}/api/homework/${hwData.item.id}`, {
      method: 'DELETE',
      headers: { Cookie: `g4s_session=${adminCookie}` },
    });
    assert.equal(delOk.status, 200);

    // Editor can set a lesson override (e.g. colloquium) and cancel/restore a day
    const ovRes = await fetch(`${baseUrl}/api/schedule/override`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: `g4s_session=${studentCookie}` },
      body: JSON.stringify({
        date: '2026-12-15',
        startTime: '08:00',
        lessonType: 'colloquium',
        customRoom: 'Łódź (13)',
        note: 'Колоквіум з тем 1-3',
      }),
    });
    assert.equal(ovRes.status, 200);
    const ovData = await ovRes.json();
    assert.equal(ovData.item.lessonType, 'colloquium');
    assert.equal(ovData.item.customRoom, 'Łódź (13)');

    const schedAfterOv = await fetch(`${baseUrl}/api/schedule`).then((r) => r.json());
    assert.equal(schedAfterOv.overrides.length, 1);

    const ovDel = await fetch(`${baseUrl}/api/schedule/override?date=2026-12-15&startTime=08:00`, {
      method: 'DELETE',
      headers: { Cookie: `g4s_session=${studentCookie}` },
    });
    assert.equal(ovDel.status, 200);

    // Admin can delete a user
    const delUser = await fetch(`${baseUrl}/api/users/${studentUser.id}`, {
      method: 'DELETE',
      headers: { Cookie: `g4s_session=${adminCookie}` },
    });
    assert.equal(delUser.status, 200);

    // Logout
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: `g4s_session=${adminCookie}` },
    });
    assert.equal(logoutRes.status, 200);
  } finally {
    server.close();
  }
});

test('Anonymous users can read schedule and homework but not modify', async () => {
  const { server, baseUrl } = await startTestServer({ seedInitial: true });
  try {
    // Can read
    const scheduleRes = await fetch(`${baseUrl}/api/schedule`);
    assert.equal(scheduleRes.status, 200);

    const hwRes = await fetch(`${baseUrl}/api/homework`);
    assert.equal(hwRes.status, 200);

    // Cannot create
    const createRes = await fetch(`${baseUrl}/api/homework`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: 'Test', title: 'Test', deadline: '2026-12-01' }),
    });
    assert.equal(createRes.status, 401);

    // Pages serve
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const hwPageRes = await fetch(`${baseUrl}/homework`);
    assert.equal(hwPageRes.status, 200);
    const adminPageRes = await fetch(`${baseUrl}/admin`);
    assert.equal(adminPageRes.status, 200);
  } finally {
    server.close();
  }
});

test('Vercel serverless handler (api/index.js) responds to /api/health and /api/schedule', async () => {
  const prevUrl = process.env.TURSO_DATABASE_URL;
  process.env.TURSO_DATABASE_URL = 'file::memory:';
  try {
    const { default: vercelHandler } = await import('../api/index.js');
    const http = await import('node:http');
    const server = http.createServer((req, res) => vercelHandler(req, res));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.deepEqual(await healthRes.json(), { ok: true });

      const schedRes = await fetch(`${baseUrl}/api/schedule`);
      assert.equal(schedRes.status, 200);
      const sched = await schedRes.json();
      assert.equal(sched.days.length, 5);
    } finally {
      server.close();
    }
  } finally {
    if (prevUrl === undefined) {
      delete process.env.TURSO_DATABASE_URL;
    } else {
      process.env.TURSO_DATABASE_URL = prevUrl;
    }
  }
});
