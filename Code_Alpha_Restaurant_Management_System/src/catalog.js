import { transaction } from './db.js';
import { array, flag, HttpError, integer, object, text } from './validation.js';

export const MAX_STOCK = 1_000_000_000;

const inventoryColumns = `
  id, name, unit, quantity, low_stock_threshold AS lowStockThreshold
`;
const menuColumns = `
  id, name, category, description, price_minor AS priceMinor, active
`;

function uniqueName(error, kind) {
  if (error.errcode === 2067) throw new HttpError(409, `${kind} name already exists.`);
  throw error;
}

function inventoryView(item) {
  return { ...item, lowStock: item.quantity <= item.lowStockThreshold };
}

export function getInventoryItem(db, id) {
  const item = db.prepare(`SELECT ${inventoryColumns} FROM inventory_items WHERE id = ?`).get(id);
  if (!item) throw new HttpError(404, 'Inventory item not found.');
  return inventoryView(item);
}

export function listInventory(db, lowOnly = false) {
  const filter = lowOnly ? 'WHERE quantity <= low_stock_threshold' : '';
  return db.prepare(`SELECT ${inventoryColumns} FROM inventory_items ${filter} ORDER BY name`)
    .all().map(inventoryView);
}

export function createInventoryItem(db, body) {
  const name = text(body.name, 'name');
  const unit = text(body.unit, 'unit', 20);
  const quantity = integer(body.quantity, 'quantity', 0, MAX_STOCK);
  const threshold = integer(body.lowStockThreshold, 'lowStockThreshold', 0, MAX_STOCK);

  try {
    const result = db.prepare(`
      INSERT INTO inventory_items (name, unit, quantity, low_stock_threshold)
      VALUES (?, ?, ?, ?) RETURNING ${inventoryColumns}
    `).get(name, unit, quantity, threshold);
    return inventoryView(result);
  } catch (error) {
    uniqueName(error, 'Inventory item');
  }
}

export function listTables(db) {
  return db.prepare('SELECT id, name, capacity FROM dining_tables ORDER BY capacity, id').all();
}

export function createTable(db, body) {
  const name = text(body.name, 'name');
  const capacity = integer(body.capacity, 'capacity', 1, 100);
  try {
    return db.prepare('INSERT INTO dining_tables (name, capacity) VALUES (?, ?) RETURNING *')
      .get(name, capacity);
  } catch (error) {
    uniqueName(error, 'Table');
  }
}

export function listMenu(db, staff = false) {
  const filter = staff ? '' : 'WHERE active = 1';
  return db.prepare(`
    SELECT ${menuColumns}, NOT EXISTS (
      SELECT 1 FROM menu_ingredients AS recipe
      JOIN inventory_items AS stock ON stock.id = recipe.inventory_item_id
      WHERE recipe.menu_item_id = menu_items.id AND stock.quantity < recipe.quantity
    ) AS hasStock
    FROM menu_items ${filter} ORDER BY category, name
  `).all().map(({ active, hasStock, ...item }) => {
    const view = { ...item, available: Boolean(active && hasStock) };
    return staff ? { ...view, active: Boolean(active) } : view;
  });
}

export function getMenuItem(db, id) {
  const item = db.prepare(`SELECT ${menuColumns} FROM menu_items WHERE id = ?`).get(id);
  if (!item) throw new HttpError(404, 'Menu item not found.');
  const recipe = db.prepare(`
    SELECT inventory_item_id AS inventoryItemId, quantity
    FROM menu_ingredients WHERE menu_item_id = ? ORDER BY inventory_item_id
  `).all(id);
  return { ...item, active: Boolean(item.active), recipe };
}

function parseRecipe(value) {
  const recipe = array(value, 'recipe', 1, 50).map((entry) => {
    object(entry, 'Recipe entry');
    return {
      inventoryItemId: integer(entry.inventoryItemId, 'inventoryItemId'),
      quantity: integer(entry.quantity, 'ingredient quantity', 1, 1_000_000)
    };
  });
  if (new Set(recipe.map((entry) => entry.inventoryItemId)).size !== recipe.length) {
    throw new HttpError(400, 'Each ingredient may appear once per recipe.');
  }
  return recipe;
}

export function saveMenuItem(db, body, id) {
  try {
    return transaction(db, () => {
      const current = id === undefined ? {} : getMenuItem(db, id);
      const name = text(body.name === undefined ? current.name : body.name, 'name');
      const category = text(body.category === undefined ? current.category : body.category, 'category', 60);
      const description = text(body.description === undefined ? current.description ?? '' : body.description,
        'description', 500, true);
      const price = integer(body.priceMinor === undefined ? current.priceMinor : body.priceMinor,
        'priceMinor', 1, 100_000_000);
      const active = body.active === undefined ? current.active ?? true : flag(body.active, 'active');
      const recipe = body.recipe === undefined && id !== undefined ? undefined : parseRecipe(body.recipe);

      if (id === undefined) {
        id = db.prepare(`
          INSERT INTO menu_items (name, category, description, price_minor, active)
          VALUES (?, ?, ?, ?, ?) RETURNING id
        `).get(name, category, description, price, Number(active)).id;
      } else {
        db.prepare(`
          UPDATE menu_items SET name = ?, category = ?, description = ?, price_minor = ?, active = ?
          WHERE id = ?
        `).run(name, category, description, price, Number(active), id);
      }

      if (recipe) {
        const insert = db.prepare(`
          INSERT INTO menu_ingredients (menu_item_id, inventory_item_id, quantity) VALUES (?, ?, ?)
        `);
        db.prepare('DELETE FROM menu_ingredients WHERE menu_item_id = ?').run(id);
        for (const entry of recipe) {
          getInventoryItem(db, entry.inventoryItemId);
          insert.run(id, entry.inventoryItemId, entry.quantity);
        }
      }
      return getMenuItem(db, id);
    });
  } catch (error) {
    uniqueName(error, 'Menu item');
  }
}
