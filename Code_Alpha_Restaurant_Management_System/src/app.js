import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  createInventoryItem, createTable, getInventoryItem, getMenuItem, listInventory, listMenu,
  listTables, saveMenuItem
} from './catalog.js';
import {
  adjustInventory, cancelReservation, dailySales, findTables, getOrder, getReservation, listOrders,
  listReservations, makeReservation, placeOrder, updateOrderStatus
} from './operations.js';
import { HttpError, object, queryInteger, requestKey, reservationWindow } from './validation.js';

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));

function authenticate(adminToken) {
  if (typeof adminToken !== 'string' || !/^[A-Za-z0-9._~-]{24,256}$/.test(adminToken)) {
    throw new Error('Set ADMIN_TOKEN to 24–256 letters, digits, or characters from . _ ~ - (npm run setup).');
  }
  const expected = Buffer.from(`Bearer ${adminToken}`);
  return (req, res, next) => {
    const provided = Buffer.from(req.get('Authorization') ?? '');
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      res.set('WWW-Authenticate', 'Bearer realm="Restaurant staff"');
      throw new HttpError(401, 'A valid staff access token is required.');
    }
    next();
  };
}

function pagination(query) {
  return [
    query.limit === undefined ? 50 : queryInteger(query.limit, 'limit', 1, 100),
    query.beforeId === undefined ? Number.MAX_SAFE_INTEGER : queryInteger(query.beforeId, 'beforeId')
  ];
}

function resourceId(req) {
  return queryInteger(req.params.id, 'id');
}

function respondCreated(res, path, mutation, resource) {
  res.location(`/api/${path}/${mutation.id}`).status(mutation.replayed ? 200 : 201).json(resource);
}

export function createApp(db, adminToken) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    });
    next();
  });

  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.get('/health', (req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  });
  api.get('/menu', (req, res) => res.json({ currency: 'INR', items: listMenu(db) }));
  api.get('/tables/availability', (req, res) => {
    const { start, end } = reservationWindow(req.query.startsAt, req.query.endsAt);
    const partySize = queryInteger(req.query.partySize, 'partySize', 1, 100);
    if (end <= Date.now()) throw new HttpError(400, 'The availability window must end in the future.');
    res.json(findTables(db, start, end, partySize));
  });

  api.use(authenticate(adminToken));
  api.use((req, res, next) => {
    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      throw new HttpError(415, 'Send a JSON request body with Content-Type: application/json.');
    }
    next();
  });
  api.use(express.json({ limit: '32kb' }));

  api.get('/admin/menu', (req, res) => res.json(listMenu(db, true)));
  api.get('/admin/menu/:id', (req, res) => res.json(getMenuItem(db, resourceId(req))));
  api.post('/admin/menu', (req, res) => {
    const item = saveMenuItem(db, object(req.body));
    res.location(`/api/admin/menu/${item.id}`).status(201).json(item);
  });
  api.patch('/admin/menu/:id', (req, res) => res.json(saveMenuItem(db, object(req.body), resourceId(req))));

  api.get('/tables', (req, res) => res.json(listTables(db)));
  api.post('/tables', (req, res) => res.status(201).json(createTable(db, object(req.body))));

  api.get('/inventory', (req, res) => res.json(listInventory(db)));
  api.get('/inventory/:id', (req, res) => res.json(getInventoryItem(db, resourceId(req))));
  api.post('/inventory', (req, res) => {
    const item = createInventoryItem(db, object(req.body));
    res.location(`/api/inventory/${item.id}`).status(201).json(item);
  });
  api.patch('/inventory/:id', (req, res) => {
    const result = adjustInventory(db, resourceId(req), object(req.body), requestKey(req));
    res.json(getInventoryItem(db, result.id));
  });

  api.get('/orders', (req, res) => res.json(listOrders(db, ...pagination(req.query))));
  api.get('/orders/:id', (req, res) => res.json(getOrder(db, resourceId(req))));
  api.post('/orders', (req, res) => {
    const result = placeOrder(db, object(req.body), requestKey(req));
    respondCreated(res, 'orders', result, getOrder(db, result.id));
  });
  api.patch('/orders/:id/status', (req, res) =>
    res.json(updateOrderStatus(db, resourceId(req), object(req.body).status)));

  api.get('/reservations', (req, res) => res.json(listReservations(db, ...pagination(req.query))));
  api.get('/reservations/:id', (req, res) => res.json(getReservation(db, resourceId(req))));
  api.post('/reservations', (req, res) => {
    const result = makeReservation(db, object(req.body), requestKey(req));
    respondCreated(res, 'reservations', result, getReservation(db, result.id));
  });
  api.patch('/reservations/:id', (req, res) => {
    if (object(req.body).status !== 'cancelled') throw new HttpError(400, 'Reservation status must be cancelled.');
    res.json(cancelReservation(db, resourceId(req)));
  });

  api.get('/reports/daily-sales', (req, res) => {
    const date = req.query.date ?? new Date().toISOString().slice(0, 10);
    res.json(dailySales(db, date));
  });
  api.get('/reports/stock-alerts', (req, res) => res.json(listInventory(db, true)));
  api.use((req, res) => res.status(404).json({ error: 'API route not found.' }));

  app.use(express.static(publicDirectory));
  app.use((req, res) => res.status(404).send('Page not found.'));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON.' });
    if (error.status === 413) return res.status(413).json({ error: 'Request body exceeds 32 KB.' });
    if (error.status === 415) return res.status(415).json({ error: 'Unsupported request encoding.' });
    if (error.status === 400) return res.status(400).json({ error: 'Malformed request.' });
    if ((error.errcode & 0xff) === 5) {
      return res.set('Retry-After', '1').status(503).json({ error: 'Database busy. Retry shortly.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
