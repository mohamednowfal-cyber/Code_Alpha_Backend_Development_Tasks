import { fileURLToPath } from 'node:url';
import { openDatabase, transaction } from '../src/db.js';

export function seedDemo(db) {
  transaction(db, () => {
    const addTable = db.prepare(`
      INSERT INTO dining_tables (name, capacity) VALUES (?, ?) ON CONFLICT (name) DO NOTHING
    `);
    for (const [name, capacity] of [['Table 01', 2], ['Table 02', 2], ['Table 03', 4], ['Table 04', 4], ['Table 05', 6]]) {
      addTable.run(name, capacity);
    }

    const addStock = db.prepare(`
      INSERT INTO inventory_items (name, unit, quantity, low_stock_threshold)
      VALUES (?, ?, ?, ?) ON CONFLICT (name) DO NOTHING
    `);
    const stockId = db.prepare('SELECT id FROM inventory_items WHERE name = ? AND unit = ?');
    const stock = new Map();
    for (const [key, name, unit, quantity, threshold] of [
      ['rice', 'Basmati rice', 'g', 7000, 1500],
      ['paneer', 'Paneer', 'g', 4500, 1000],
      ['tomato', 'Tomatoes', 'g', 6000, 1200],
      ['chickpea', 'Cooked chickpeas', 'g', 3200, 750],
      ['yogurt', 'Yogurt', 'g', 2200, 500],
      ['mango', 'Mango pulp', 'ml', 600, 600]
    ]) {
      addStock.run(name, unit, quantity, threshold);
      const ingredient = stockId.get(name, unit);
      if (!ingredient) throw new Error(`Demo inventory conflicts with the existing unit for ${name}.`);
      stock.set(key, ingredient.id);
    }

    const addMenu = db.prepare(`
      INSERT INTO menu_items (name, category, description, price_minor)
      VALUES (?, ?, ?, ?) ON CONFLICT (name) DO NOTHING RETURNING id
    `);
    const addIngredient = db.prepare('INSERT INTO menu_ingredients VALUES (?, ?, ?)');
    for (const [name, category, description, price, recipe] of [
      ['Paneer Tikka Bowl', 'Mains', 'Grilled paneer, basmati rice and tomato masala.', 32900, { paneer: 150, rice: 90, tomato: 80 }],
      ['Chana Masala Bowl', 'Mains', 'Spiced chickpeas and basmati rice.', 24900, { chickpea: 180, rice: 90, tomato: 100 }],
      ['Jeera Rice', 'Sides', 'Fragrant basmati rice with roasted cumin.', 12900, { rice: 120 }],
      ['Mango Lassi', 'Drinks', 'Chilled mango and yogurt.', 11900, { yogurt: 180, mango: 100 }]
    ]) {
      const item = addMenu.get(name, category, description, price);
      if (!item) continue;
      for (const [ingredient, quantity] of Object.entries(recipe)) {
        addIngredient.run(item.id, stock.get(ingredient), quantity);
      }
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = openDatabase();
  try {
    seedDemo(db);
    console.log('Demo tables, ingredients, and menu are ready.');
  } finally {
    db.close();
  }
}
