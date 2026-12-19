# Restaurant Management System

An Express 5 REST API with a SQLite database and a browser dashboard for restaurant staff.

## Run locally

Use Node.js 24 or later and run these commands from the project directory.

```sh
npm ci
npm run setup
npm run seed
npm start
```

Sign in with the value of `ADMIN_TOKEN` in the generated `.env` file. On Windows PowerShell, use `npm.cmd` if PowerShell blocks `npm.ps1`. [Open the staff dashboard](http://127.0.0.1:3000/)

`npm run setup` creates the local configuration once. The optional seed command adds sample dishes, ingredients, and tables and preserves existing rows when rerun. SQLite creates the database at `data/restaurant.sqlite` on first use. Set `DATABASE_PATH` to use a different SQLite file. Set `HOST` and `PORT` to change where the server listens.

Run `npm test` to check the API, order and reservation conflicts, and database persistence.

## How it works

1. **Menu and recipes.** Each menu item has a price and a recipe containing ingredient IDs and quantities per serving. The public menu shows active dishes and indicates whether the current stock can cover one serving. Store money in paise (`32900` means ₹329.00) and stock in whole units such as grams, millilitres, or pieces.
2. **Order placement.** A staff member submits a dine-in order with a table ID or a takeaway order with no table ID. The server looks up current prices, totals ingredient requirements across all dishes, saves the order, and deducts stock in a single transaction. When stock is insufficient, the transaction rolls back. Order lines retain their original names and prices even after menu edits.
3. **Order processing.** Orders move from `pending` to `preparing`, then `ready`, then `completed`. Cancelling a pending order returns the exact quantities originally deducted. Dine-in orders record which table to serve. Reservations manage booking availability.
4. **Reservations.** The server checks the party size against table capacity and rejects overlapping confirmed bookings. Without a table ID, it assigns the smallest available table that fits. Bookings may meet at the same start/end boundary. Cancelling an active or upcoming booking releases its slot.
5. **Inventory and reporting.** Staff submit positive or negative adjustments for deliveries, waste, or stock counts. A stock alert appears at or below an ingredient’s threshold. Daily sales use UTC dates and count orders on the day staff mark them completed. The dashboard shows reservation and order times in the browser’s local time.

## API

The health, menu, and availability endpoints are public. Send `Authorization: Bearer <ADMIN_TOKEN>` with other API requests. Send `Content-Type: application/json` with POST and PATCH requests.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check that the server and database respond |
| GET | `/api/menu` | View active dishes and their availability |
| GET | `/api/tables/availability` | Pass `startsAt`, `endsAt`, and `partySize` to find available tables |
| GET, POST | `/api/tables` | List tables or create one with `name` and `capacity` |
| GET, POST | `/api/admin/menu` | List all menu items or create a dish and its recipe |
| GET, PATCH | `/api/admin/menu/:id` | Read a dish with its recipe or update its details, price, recipe, or visibility |
| GET, POST | `/api/orders` | List or place orders |
| GET | `/api/orders/:id` | Read an order with its line items |
| PATCH | `/api/orders/:id/status` | Advance or cancel an order with `{"status":"preparing"}` or another valid next status |
| GET, POST | `/api/reservations` | List or book reservations |
| GET, PATCH | `/api/reservations/:id` | View a reservation or cancel it with `{"status":"cancelled"}` |
| GET, POST | `/api/inventory` | List ingredients or add one with `name`, `unit`, `quantity`, and `lowStockThreshold` |
| GET, PATCH | `/api/inventory/:id` | View an ingredient or adjust it with a signed integer such as `{"delta":500}` |
| GET | `/api/reports/daily-sales` | Summarize completed sales for `?date=YYYY-MM-DD` (defaults to today in UTC) |
| GET | `/api/reports/stock-alerts` | List ingredients at or below their thresholds |

Order and reservation lists are newest-first. Use `limit` (1–100, default 50) and pass the last ID as `beforeId` to read older records.

For order placement, reservations, and inventory adjustments, use a unique `Idempotency-Key` for each intended operation. Retrying a successful request with the same key and values returns the current resource without applying the operation again. Reusing the key for different values returns `409 Conflict`. Validation failures return `400`, missing resources return `404`, and unavailable inventory, booking conflicts, or invalid status transitions return `409`.

### Example request bodies

Create a menu item through `POST /api/admin/menu`. Use ingredient IDs from `GET /api/inventory`. Supplying `recipe` to PATCH replaces the entire recipe.

```json
{
  "name": "Rice bowl",
  "category": "Mains",
  "description": "Basmati rice with grilled paneer.",
  "priceMinor": 32900,
  "recipe": [
    { "inventoryItemId": 1, "quantity": 90 },
    { "inventoryItemId": 2, "quantity": 150 }
  ]
}
```

Place an order through `POST /api/orders`. Use menu and table IDs from the API.

```json
{
  "tableId": 1,
  "items": [{ "menuItemId": 1, "quantity": 2 }]
}
```

Book a table through `POST /api/reservations`. Replace the example times with future ISO 8601 timestamps and include `Z` or a UTC offset. Add `tableId` to request a specific table.

```json
{
  "guestName": "Asha Rao",
  "partySize": 2,
  "startsAt": "2030-06-20T19:00:00+05:30",
  "endsAt": "2030-06-20T20:30:00+05:30"
}
```

## Project layout

| Path | Responsibility |
| --- | --- |
| `src/app.js` | Express routes, staff authentication, request parsing, and error responses |
| `src/schema.sql` | SQLite models, relationships, constraints, and indexes |
| `src/catalog.js` | Menu, ingredient, and table records |
| `src/operations.js` | Order processing, stock changes, bookings, and daily sales |
| `public/` | Staff dashboard |
| `test/api.test.js` | HTTP integration tests and database persistence check |
