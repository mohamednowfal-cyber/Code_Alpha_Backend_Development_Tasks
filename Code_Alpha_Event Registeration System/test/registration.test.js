import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';

async function availablePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

test('registration workflow against PostgreSQL', { timeout: 90_000 }, async (t) => {
  const tempRoot = resolve(tmpdir());
  const dataDirectory = await mkdtemp(join(tempRoot, 'gather-integration-'));
  let base;
  let database;
  let server;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise((done) => server.close(done));
      await database?.close();
    } finally {
      const target = resolve(dataDirectory);
      assert.equal(dirname(target), tempRoot);
      assert.match(basename(target), /^gather-integration-[a-z0-9]+$/i);
      await rm(target, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
    }
  });
  const databaseOptions = {
    connectionString: '',
    dataDirectory,
    port: await availablePort(),
  };

  async function start(seed) {
    database = await openDatabase({ ...databaseOptions, seed });
    server = createApp(database.pool).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  }

  await start(true);
  const signupData = { name: 'Test Attendee', password: 'A sample password for tests' };
  const eventPath = '/api/events/after-dark-live';

  async function request(path, { method = 'GET', cookie, data, headers = {} } = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const body = response.status === 204 ? null : await response.json();
    return { status: response.status, body, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }

  let first;
  let second;
  const register = (cookie) => request(`${eventPath}/registrations`, { method: 'POST', cookie, data: {} });

  await t.test('serves the browser app, event list, filters, and event details', async () => {
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Upcoming events/);
    assert.equal((await request('/api/health')).body.status, 'ok');
    const { body } = await request('/api/events');
    assert.equal(body.events.length, 6);
    assert.ok(body.events[0].startsAt < body.events[1].startsAt);
    const filtered = await request('/api/events?q=clay&category=Workshops');
    assert.deepEqual(filtered.body.events.map((event) => event.slug), ['clay-and-coffee']);
    const sorted = await request('/api/events?sort=latest');
    assert.equal(sorted.body.events[0].slug, body.events.at(-1).slug);
    assert.equal((await request(eventPath)).body.event.spotsRemaining, 120);
    assert.equal((await request('/api/events/missing-event')).status, 404);
  });

  await t.test('creates and verifies accounts and requires a session to register', async () => {
    assert.equal((await register()).status, 401);
    assert.equal((await request('/api/registrations')).status, 401);
    const one = await request('/api/auth/signup', { method: 'POST', data: { ...signupData, email: 'first@example.test' } });
    const two = await request('/api/auth/signup', { method: 'POST', data: { ...signupData, email: 'second@example.test' } });
    assert.equal(one.status, 201);
    assert.equal(two.status, 201);
    assert.ok(one.cookie && two.cookie);
    first = one.cookie;
    second = two.cookie;
    assert.equal((await request('/api/auth/me', { cookie: first })).body.user.email, 'first@example.test');
    assert.equal((await request('/api/auth/login', {
      method: 'POST', data: { email: 'first@example.test', password: 'incorrect password' },
    })).status, 401);
  });

  await t.test('enforces capacity when two attendees compete for the last spot', async () => {
    await database.pool.query('UPDATE events SET capacity = 1 WHERE slug = $1', ['after-dark-live']);
    const results = await Promise.all([register(first), register(second)]);
    assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
    const winnerIndex = results.findIndex((result) => result.status === 201);
    const [winner, other] = winnerIndex === 0 ? [first, second] : [second, first];
    const { id } = results[winnerIndex].body.registration;
    assert.equal((await register(winner)).status, 409);
    assert.equal((await request(eventPath)).body.event.spotsRemaining, 0);

    const list = await request('/api/registrations', { cookie: winner });
    assert.equal(list.body.registrations[0].id, id);
    assert.equal(list.body.registrations[0].status, 'confirmed');
    assert.deepEqual((await request('/api/registrations', { cookie: other })).body.registrations, []);

    const cancelPath = `/api/registrations/${id}`;
    assert.equal((await request(cancelPath, { method: 'DELETE', cookie: other })).status, 404);
    assert.equal((await request(cancelPath, {
      method: 'DELETE', cookie: winner, headers: { 'Sec-Fetch-Site': 'cross-site' },
    })).status, 403);
    assert.equal((await request(cancelPath, { method: 'DELETE', cookie: winner })).status, 204);
    assert.equal((await request(cancelPath, { method: 'DELETE', cookie: winner })).status, 204);
    assert.equal((await request('/api/registrations', { cookie: winner })).body.registrations[0].status, 'cancelled');
    assert.equal((await request(eventPath)).body.event.spotsRemaining, 1);
    const rebooked = await register(winner);
    assert.equal(rebooked.status, 201);
    assert.equal(rebooked.body.registration.id, id);
    assert.equal(rebooked.body.registration.cancelledAt, null);
  });

  await t.test('revokes the cookie on logout and permits login again', async () => {
    assert.equal((await request('/api/auth/logout', { method: 'POST', cookie: first, data: {} })).status, 204);
    assert.equal((await request('/api/auth/me', { cookie: first })).body.user, null);
    const login = await request('/api/auth/login', {
      method: 'POST', data: { email: 'FIRST@example.test', password: signupData.password },
    });
    assert.equal(login.status, 200);
    assert.ok(login.cookie);
    assert.equal((await request('/api/auth/me', { cookie: login.cookie })).body.user.email, 'first@example.test');
  });

  await t.test('retains confirmed and cancelled registrations after an app and database restart', async () => {
    const options = { method: 'POST', cookie: second, data: {} };
    const clay = await request('/api/events/clay-and-coffee/registrations', options);
    const gallery = await request('/api/events/open-gallery-night/registrations', options);
    assert.equal(clay.status, 201);
    assert.equal(gallery.status, 201);
    const clayId = clay.body.registration.id;
    const galleryId = gallery.body.registration.id;
    assert.equal((await request(`/api/registrations/${clayId}`, {
      method: 'DELETE', cookie: second,
    })).status, 204);

    await new Promise((done) => server.close(done));
    await database.close();
    database = undefined;
    await start(false);

    const list = await request('/api/registrations', { cookie: second });
    assert.equal(list.status, 200);
    assert.ok(list.body.registrations.some((item) =>
      item.id === clayId && item.event.slug === 'clay-and-coffee' &&
      item.status === 'cancelled' && item.cancelledAt));
    assert.ok(list.body.registrations.some((item) =>
      item.id === galleryId && item.event.slug === 'open-gallery-night' &&
      item.status === 'confirmed' && item.cancelledAt === null));
    assert.equal((await request('/api/events/clay-and-coffee')).body.event.spotsRemaining, 12);
  });
});
