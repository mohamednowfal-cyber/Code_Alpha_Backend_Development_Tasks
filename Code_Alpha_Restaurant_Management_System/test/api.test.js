import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { seedDemo } from '../scripts/seed.js';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';

const token = 'test-admin-token-for-staff-only';
const hour = 3_600_000;

async function fixture(t, db = openDatabase(':memory:')) {
  const server = createApp(db, token).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return async (path, status, { method = 'GET', body, auth = true, key, raw } = {}) => {
    const headers = {};
    if (auth) headers.Authorization = `Bearer ${token}`;
    if (key) headers['Idempotency-Key'] = key;
    if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${origin}${path}`, {
      method, headers, body: raw ?? JSON.stringify(body)
    });
    const type = response.headers.get('content-type');
    const data = type?.includes('json') ? await response.json() : await response.text();
    if (status !== undefined) assert.equal(response.status, status, JSON.stringify(data));
    return { data, status: response.status, headers: response.headers };
  };
}

const post = (body, key) => ({ method: 'POST', body, key });
const patch = (body, key) => ({ method: 'PATCH', body, key });

async function createStock(request, name, quantity) {
  const result = await request('/api/inventory', 201, post({ name, unit: 'g', quantity, lowStockThreshold: 2 }));
  return result.data.id;
}

async function createMenu(request, name, recipe, priceMinor = 32500) {
  const result = await request('/api/admin/menu', 201, post({ name, category: 'Mains', priceMinor, recipe }));
  return result.data.id;
}

test('serves the dashboard and menu, protects staff APIs, and validates JSON and catalog changes', async (t) => {
  const request = await fixture(t);
  assert.match((await request('/', 200, { auth: false })).data, /Staff sign-in/);
  await request('/dashboard.js', 200, { auth: false });
  const health = await request('/api/health', 200, { auth: false });
  assert.equal(health.data.status, 'ok');
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.equal((await request('/api/inventory', 401, { auth: false })).headers.get('www-authenticate'),
    'Bearer realm="Restaurant staff"');
  for (const path of ['/api/orders', '/api/reservations', '/api/reports/daily-sales']) {
    await request(path, 401, { auth: false });
  }
  await request('/api/orders', 415, { method: 'POST' });
  await request('/api/orders', 400, { method: 'POST', raw: '{ nope' });
  await request('/api/orders', 400, post({ items: [] }));
  await request('/api/inventory', 400, post({ name: 'Rice', unit: 'g', quantity: -1, lowStockThreshold: 2 }));

  const id = await createStock(request, 'Rice', 0);
  await request('/api/inventory', 409, post({ name: 'rice', unit: 'g', quantity: 4, lowStockThreshold: 2 }));
  const menuId = await createMenu(request, 'Rice bowl', [{ inventoryItemId: id, quantity: 3 }]);
  const publicMenu = () => request('/api/menu', 200, { auth: false });
  const firstMenu = (await publicMenu()).data;
  assert.equal(firstMenu.currency, 'INR');
  assert.equal(firstMenu.items[0].available, false);

  await request(`/api/admin/menu/${menuId}`, 404, patch({
    name: 'New bowl', recipe: [{ inventoryItemId: 999, quantity: 3 }]
  }));
  const saved = (await request(`/api/admin/menu/${menuId}`, 200)).data;
  assert.equal(saved.name, 'Rice bowl');
  assert.equal(saved.recipe[0].inventoryItemId, id);
  await request(`/api/admin/menu/${menuId}`, 200, patch({ active: false }));
  assert.deepEqual((await publicMenu()).data.items, []);
});

test('deducts shared ingredients once, rolls back failed orders and restores the original recipe on cancellation', async (t) => {
  const request = await fixture(t);
  const rice = await createStock(request, 'Rice', 20);
  const sauce = await createStock(request, 'Sauce', 2);
  const bowl = await createMenu(request, 'Rice bowl', [{ inventoryItemId: rice, quantity: 3 }]);
  const curry = await createMenu(request, 'Curry', [
    { inventoryItemId: rice, quantity: 4 }, { inventoryItemId: sauce, quantity: 3 }
  ], 28000);
  const stock = async (id) => (await request(`/api/inventory/${id}`, 200)).data.quantity;
  const items = [{ menuItemId: bowl, quantity: 2 }, { menuItemId: curry, quantity: 1 }];
  await request('/api/orders', 409, post({ items }, 'order-1'));
  assert.equal(await stock(rice), 20);
  assert.deepEqual((await request('/api/orders', 200)).data, []);

  await request(`/api/inventory/${sauce}`, 200, patch({ delta: 1 }, 'adjust'));
  await request(`/api/inventory/${sauce}`, 200, patch({ delta: 1 }, 'adjust'));
  await request(`/api/inventory/${sauce}`, 409, patch({ delta: 2 }, 'adjust'));
  assert.equal(await stock(sauce), 3);
  const order = await request('/api/orders', 201, post({ items }, 'order-1'));
  assert.equal(order.data.totalMinor, 93000);
  assert.equal(order.headers.get('location'), `/api/orders/${order.data.id}`);
  const repeatedItems = [items[1], { menuItemId: bowl, quantity: 1 }, { menuItemId: bowl, quantity: 1 }];
  const replay = await request('/api/orders', 200, post({ items: repeatedItems }, 'order-1'));
  assert.equal(replay.data.id, order.data.id);
  await request('/api/orders', 409, post({ items: [items[0]] }, 'order-1'));
  assert.equal(await stock(rice), 10);
  assert.equal(await stock(sauce), 0);
  assert.deepEqual((await request('/api/reports/stock-alerts', 200)).data.map((item) => item.id), [sauce]);

  await request(`/api/admin/menu/${curry}`, 200, patch({
    name: 'New curry', priceMinor: 62000, recipe: [{ inventoryItemId: sauce, quantity: 1 }]
  }));
  const statusPath = `/api/orders/${order.data.id}/status`;
  const cancelled = await request(statusPath, 200, patch({ status: 'cancelled' }));
  assert.equal(cancelled.data.items[1].name, 'Curry');
  assert.equal(cancelled.data.items[1].unitPriceMinor, 28000);
  await request(statusPath, 200, patch({ status: 'cancelled' }));
  await request(statusPath, 409, patch({ status: 'preparing' }));
  await request(`/api/inventory/${rice}`, 409, patch({ delta: -21 }));
  assert.equal(await stock(rice), 20);
  assert.equal(await stock(sauce), 3);
});

test('handles competing orders, validates the status flow, and reports only completed sales', async (t) => {
  const request = await fixture(t);
  const stock = await createStock(request, 'Paneer', 5);
  const menu = await createMenu(request, 'Paneer bowl', [{ inventoryItemId: stock, quantity: 5 }]);
  const input = { items: [{ menuItemId: menu, quantity: 1 }] };
  const results = await Promise.all(['a', 'b'].map((key) => request('/api/orders', undefined, post(input, key))));
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  const order = results.find((result) => result.status === 201).data;
  const path = `/api/orders/${order.id}/status`;
  assert.equal((await request('/api/reports/daily-sales', 200)).data.completedOrders, 0);
  await request(path, 409, patch({ status: 'completed' }));
  await request(path, 200, patch({ status: 'preparing' }));
  await request(path, 409, patch({ status: 'cancelled' }));
  await request(path, 200, patch({ status: 'ready' }));
  const completed = await request(path, 200, patch({ status: 'completed' }));
  await request(path, 200, patch({ status: 'completed' }));
  const date = completed.data.completedAt.slice(0, 10);
  const summary = (await request(`/api/reports/daily-sales?date=${date}`, 200)).data;
  assert.deepEqual(summary, { date, timeZone: 'UTC', currency: 'INR', completedOrders: 1, salesMinor: 32500 });
  await request('/api/reports/daily-sales?date=2026-02-30', 400);
  assert.equal((await request(`/api/inventory/${stock}`, 200)).data.quantity, 0);
});

test('checks table capacity and booking overlap, accepts adjacent reservations, and frees cancelled slots', async (t) => {
  const request = await fixture(t);
  const two = (await request('/api/tables', 201, post({ name: 'Window', capacity: 2 }))).data.id;
  const four = (await request('/api/tables', 201, post({ name: 'Booth', capacity: 4 }))).data.id;
  const start = Date.now() + hour;
  const iso = (time) => new Date(time).toISOString();
  const dates = { startsAt: iso(start), endsAt: iso(start + hour), partySize: 2 };
  const find = (params) => request(`/api/tables/availability?${new URLSearchParams(params)}`, 200, { auth: false });
  assert.deepEqual((await find(dates)).data.map((table) => table.id), [two, four]);
  await request('/api/reservations', 409, post({ ...dates, guestName: 'Guest', partySize: 3, tableId: two }));
  await request('/api/reservations', 400, post({ ...dates, guestName: 'Guest', endsAt: dates.startsAt }));
  await request('/api/reservations', 400, post({ ...dates, guestName: 'Guest', startsAt: '2040-02-30T12:00:00Z' }));
  const booking = (await request('/api/reservations', 201, post({ ...dates, guestName: 'First' }, 'booking'))).data;
  assert.equal(booking.tableId, two);
  assert.equal((await request('/api/reservations', 200, post({ ...dates, guestName: 'First' }, 'booking'))).data.id,
    booking.id);
  assert.deepEqual((await find(dates)).data.map((table) => table.id), [four]);
  const competing = ['Second', 'Third'].map((guestName) =>
    request('/api/reservations', undefined, post({ ...dates, guestName, tableId: four })));
  assert.deepEqual((await Promise.all(competing)).map((result) => result.status).sort(), [201, 409]);

  const adjacent = { ...dates, startsAt: dates.endsAt, endsAt: iso(start + 2 * hour) };
  const third = (await request('/api/reservations', 201, post({ ...adjacent, guestName: 'Next', tableId: two }))).data;
  assert.equal(third.tableId, two);
  assert.deepEqual((await find(dates)).data, []);
  await request(`/api/reservations/${booking.id}`, 200, patch({ status: 'cancelled' }));
  assert.deepEqual((await find(dates)).data.map((table) => table.id), [two]);
  const previous = (await request(`/api/reservations?limit=1&beforeId=${third.id}`, 200)).data;
  assert.equal(previous.length, 1);
  assert.ok(previous[0].id < third.id);
});

test('persists seeded records and manual inventory changes across database connections', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'restaurant-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'restaurant.sqlite');
  let db = openDatabase(file);
  try {
    seedDemo(db);
    db.prepare("UPDATE inventory_items SET quantity = 499 WHERE name = 'Mango pulp'").run();
  } finally {
    db.close();
  }
  db = openDatabase(file);
  try {
    seedDemo(db);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM menu_items').get().count, 4);
    assert.equal(db.prepare("SELECT quantity FROM inventory_items WHERE name = 'Mango pulp'").get().quantity, 499);
  } finally {
    db.close();
  }
});
