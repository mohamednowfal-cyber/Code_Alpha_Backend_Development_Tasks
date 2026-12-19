CREATE TABLE IF NOT EXISTS dining_tables (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 100)
) STRICT;

CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  unit TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 0 AND 1000000000),
  low_stock_threshold INTEGER NOT NULL CHECK (low_stock_threshold BETWEEN 0 AND 1000000000)
) STRICT;

CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  price_minor INTEGER NOT NULL CHECK (price_minor BETWEEN 1 AND 100000000),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
) STRICT;

CREATE TABLE IF NOT EXISTS menu_ingredients (
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id),
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 1000000),
  PRIMARY KEY (menu_item_id, inventory_item_id)
) STRICT;

CREATE TABLE IF NOT EXISTS reservations (
  id INTEGER PRIMARY KEY,
  table_id INTEGER NOT NULL REFERENCES dining_tables(id),
  guest_name TEXT NOT NULL,
  party_size INTEGER NOT NULL CHECK (party_size BETWEEN 1 AND 100),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled'))
) STRICT;

CREATE INDEX IF NOT EXISTS reservations_by_table_and_window
  ON reservations (table_id, starts_at, ends_at) WHERE status = 'confirmed';

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  table_id INTEGER REFERENCES dining_tables(id),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'preparing', 'ready', 'completed', 'cancelled')),
  total_minor INTEGER NOT NULL CHECK (total_minor > 0),
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
) STRICT;

CREATE INDEX IF NOT EXISTS orders_by_completion
  ON orders (completed_at) WHERE status = 'completed';

CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id),
  name TEXT NOT NULL,
  unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor > 0),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  PRIMARY KEY (order_id, menu_item_id)
) STRICT;

CREATE TABLE IF NOT EXISTS order_ingredients (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (order_id, inventory_item_id)
) STRICT;

CREATE TABLE IF NOT EXISTS request_keys (
  operation TEXT NOT NULL CHECK (operation IN ('order', 'reservation', 'inventory-adjustment')),
  key TEXT NOT NULL,
  payload TEXT NOT NULL,
  resource_id INTEGER NOT NULL,
  PRIMARY KEY (operation, key)
) STRICT;
