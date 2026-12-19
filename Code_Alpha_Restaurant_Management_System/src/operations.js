import { getInventoryItem, MAX_STOCK } from './catalog.js';
import { transaction } from './db.js';
import { array, HttpError, integer, object, reservationWindow, text, utcDay } from './validation.js';

function applyMutation(db, operation, key, input, apply) {
  return transaction(db, () => {
    if (!key) return { id: apply(), replayed: false };

    const payload = JSON.stringify(input);
    const saved = db.prepare(`
      SELECT payload, resource_id AS id FROM request_keys WHERE operation = ? AND key = ?
    `).get(operation, key);
    if (saved) {
      if (saved.payload !== payload) throw new HttpError(409, 'Idempotency key is already in use for another request.');
      return { id: saved.id, replayed: true };
    }

    const id = apply();
    db.prepare('INSERT INTO request_keys (operation, key, payload, resource_id) VALUES (?, ?, ?, ?)')
      .run(operation, key, payload, id);
    return { id, replayed: false };
  });
}

const reservationSelect = `
  SELECT reservations.id, table_id AS tableId, dining_tables.name AS tableName,
    guest_name AS guestName, party_size AS partySize, starts_at AS startsAt, ends_at AS endsAt, status
  FROM reservations JOIN dining_tables ON dining_tables.id = reservations.table_id
`;

function reservationView(row) {
  return { ...row, startsAt: new Date(row.startsAt).toISOString(), endsAt: new Date(row.endsAt).toISOString() };
}

export function findTables(db, start, end, partySize, tableId = null) {
  return db.prepare(`
    SELECT id, name, capacity FROM dining_tables AS tables
    WHERE capacity >= ? AND (? IS NULL OR id = ?)
      AND NOT EXISTS (
        SELECT 1 FROM reservations
        WHERE table_id = tables.id AND status = 'confirmed' AND starts_at < ? AND ends_at > ?
      )
    ORDER BY capacity, id
  `).all(partySize, tableId, tableId, end, start);
}

export function getReservation(db, id) {
  const row = db.prepare(`${reservationSelect} WHERE reservations.id = ?`).get(id);
  if (!row) throw new HttpError(404, 'Reservation not found.');
  return reservationView(row);
}

export function listReservations(db, limit, beforeId) {
  return db.prepare(`
    ${reservationSelect} WHERE reservations.id < ? ORDER BY reservations.id DESC LIMIT ?
  `).all(beforeId, limit).map(reservationView);
}

export function makeReservation(db, body, key) {
  const { start, end } = reservationWindow(body.startsAt, body.endsAt);
  const partySize = integer(body.partySize, 'partySize', 1, 100);
  const guestName = text(body.guestName, 'guestName');
  const tableId = body.tableId == null ? null : integer(body.tableId, 'tableId');

  return applyMutation(db, 'reservation', key, { start, end, partySize, guestName, tableId }, () => {
    if (start < Date.now()) throw new HttpError(400, 'Reservation must start in the future.');
    if (tableId !== null) requireTable(db, tableId);
    const [table] = findTables(db, start, end, partySize, tableId);
    if (!table) throw new HttpError(409, 'No matching table is available for that time and party size.');

    return db.prepare(`
      INSERT INTO reservations (table_id, guest_name, party_size, starts_at, ends_at)
      VALUES (?, ?, ?, ?, ?) RETURNING id
    `).get(table.id, guestName, partySize, start, end).id;
  });
}

export function cancelReservation(db, id) {
  return transaction(db, () => {
    const reservation = getReservation(db, id);
    if (reservation.status === 'cancelled') return reservation;
    if (Date.parse(reservation.endsAt) <= Date.now()) throw new HttpError(409, 'This reservation has ended.');
    db.prepare("UPDATE reservations SET status = 'cancelled' WHERE id = ?").run(id);
    return { ...reservation, status: 'cancelled' };
  });
}

function requireTable(db, id) {
  if (!db.prepare('SELECT 1 FROM dining_tables WHERE id = ?').get(id)) {
    throw new HttpError(404, 'Table not found.');
  }
}

export function adjustInventory(db, id, body, key) {
  const delta = integer(body.delta, 'delta', -MAX_STOCK, MAX_STOCK);
  if (delta === 0) throw new HttpError(400, 'delta must be nonzero.');
  return applyMutation(db, 'inventory-adjustment', key, { id, delta }, () => {
    const item = getInventoryItem(db, id);
    changeStock(db, item, delta);
    return id;
  });
}

function changeStock(db, item, delta) {
  const result = db.prepare(`
    UPDATE inventory_items SET quantity = quantity + ?
    WHERE id = ? AND quantity + ? BETWEEN 0 AND ?
  `).run(delta, item.id, delta, MAX_STOCK);
  if (!result.changes) throw new HttpError(409, `Stock adjustment for ${item.name} exceeds the allowed range.`);
}

const orderSelect = `
  SELECT orders.id, table_id AS tableId, dining_tables.name AS tableName, status,
    total_minor AS totalMinor, created_at AS createdAt, completed_at AS completedAt
  FROM orders LEFT JOIN dining_tables ON dining_tables.id = orders.table_id
`;

function orderView(row) {
  return {
    ...row,
    createdAt: new Date(row.createdAt).toISOString(),
    completedAt: row.completedAt === null ? null : new Date(row.completedAt).toISOString()
  };
}

export function getOrder(db, id) {
  const order = db.prepare(`${orderSelect} WHERE orders.id = ?`).get(id);
  if (!order) throw new HttpError(404, 'Order not found.');
  const items = db.prepare(`
    SELECT menu_item_id AS menuItemId, name, unit_price_minor AS unitPriceMinor, quantity
    FROM order_items WHERE order_id = ? ORDER BY menu_item_id
  `).all(id);
  return { ...orderView(order), items };
}

export function listOrders(db, limit, beforeId) {
  return db.prepare(`
    ${orderSelect} WHERE orders.id < ? ORDER BY orders.id DESC LIMIT ?
  `).all(beforeId, limit).map(orderView);
}

function parseOrderItems(value) {
  const items = new Map();
  for (const entry of array(value, 'items', 1, 50)) {
    object(entry, 'Order item');
    const menuItemId = integer(entry.menuItemId, 'menuItemId');
    const quantity = integer(entry.quantity, 'quantity', 1, 100);
    items.set(menuItemId, integer((items.get(menuItemId) ?? 0) + quantity, 'total item quantity', 1, 100));
  }
  return [...items].sort(([left], [right]) => left - right);
}

export function placeOrder(db, body, key) {
  const tableId = body.tableId == null ? null : integer(body.tableId, 'tableId');
  const items = parseOrderItems(body.items);

  return applyMutation(db, 'order', key, { tableId, items }, () => {
    if (tableId !== null) requireTable(db, tableId);
    const requirements = new Map();
    const menuQuery = db.prepare('SELECT name, price_minor AS price FROM menu_items WHERE id = ? AND active = 1');
    const recipeQuery = db.prepare(`
      SELECT inventory_item_id AS id, quantity FROM menu_ingredients WHERE menu_item_id = ?
    `);
    const lines = items.map(([menuItemId, quantity]) => {
      const menu = menuQuery.get(menuItemId);
      if (!menu) throw new HttpError(404, `Active menu item ${menuItemId} not found.`);
      for (const ingredient of recipeQuery.all(menuItemId)) {
        const required = (requirements.get(ingredient.id) ?? 0) + ingredient.quantity * quantity;
        requirements.set(ingredient.id, required);
      }
      return { menuItemId, quantity, ...menu };
    });

    const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
    const { id } = db.prepare('INSERT INTO orders (table_id, total_minor, created_at) VALUES (?, ?, ?) RETURNING id')
      .get(tableId, total, Date.now());
    const insertLine = db.prepare(`
      INSERT INTO order_items (order_id, menu_item_id, name, unit_price_minor, quantity) VALUES (?, ?, ?, ?, ?)
    `);
    for (const line of lines) {
      insertLine.run(id, line.menuItemId, line.name, line.price, line.quantity);
    }

    const insertIngredient = db.prepare(`
      INSERT INTO order_ingredients (order_id, inventory_item_id, quantity) VALUES (?, ?, ?)
    `);
    for (const [inventoryId, quantity] of requirements) {
      const stock = getInventoryItem(db, inventoryId);
      if (stock.quantity < quantity) throw new HttpError(409, `Insufficient stock of ${stock.name}.`);
      changeStock(db, stock, -quantity);
      insertIngredient.run(id, inventoryId, quantity);
    }
    return id;
  });
}

const nextStatus = new Map([
  ['pending', ['preparing', 'cancelled']],
  ['preparing', ['ready']],
  ['ready', ['completed']]
]);

export function updateOrderStatus(db, id, status) {
  if (!['pending', 'preparing', 'ready', 'completed', 'cancelled'].includes(status)) {
    throw new HttpError(400, 'Unknown order status.');
  }

  return transaction(db, () => {
    const order = getOrder(db, id);
    if (order.status === status) return order;
    if (!nextStatus.get(order.status)?.includes(status)) {
      throw new HttpError(409, `Order cannot move from ${order.status} to ${status}.`);
    }
    if (status === 'cancelled') {
      const used = db.prepare('SELECT * FROM order_ingredients WHERE order_id = ?').all(id);
      for (const ingredient of used) {
        changeStock(db, getInventoryItem(db, ingredient.inventory_item_id), ingredient.quantity);
      }
    }
    db.prepare('UPDATE orders SET status = ?, completed_at = ? WHERE id = ?')
      .run(status, status === 'completed' ? Date.now() : null, id);
    return getOrder(db, id);
  });
}

export function dailySales(db, date) {
  const start = utcDay(date);
  const totals = db.prepare(`
    SELECT COUNT(*) AS completedOrders, COALESCE(SUM(total_minor), 0) AS salesMinor
    FROM orders WHERE status = 'completed' AND completed_at >= ? AND completed_at < ?
  `).get(start, start + 86_400_000);
  return { date, timeZone: 'UTC', currency: 'INR', ...totals };
}
