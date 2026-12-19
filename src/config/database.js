const Database = require("better-sqlite3");
const fs = require("node:fs");
const path = require("node:path");

const databaseFolder = path.join(__dirname, "../../database");
fs.mkdirSync(databaseFolder, { recursive: true });

const db = new Database(path.join(databaseFolder, "urls.db"));

db.exec(`
    CREATE TABLE IF NOT EXISTS urls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        original_url TEXT NOT NULL,
        short_code TEXT UNIQUE NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

console.log("SQLite database connected successfully.");

module.exports = db;
