const { randomBytes } = require("node:crypto");
const db = require("../config/database");

const insertUrl = db.prepare(`
    INSERT INTO urls (original_url, short_code)
    VALUES (?, ?)
    ON CONFLICT(short_code) DO NOTHING
`);

const selectUrl = db.prepare(`
    SELECT original_url
    FROM urls
    WHERE short_code = ?
`);

function createShortUrl(originalUrl) {
    for (let attempt = 0; attempt < 10; attempt++) {
        const shortCode = randomBytes(6).toString("base64url");
        const result = insertUrl.run(originalUrl, shortCode);

        if (result.changes === 1) {
            return shortCode;
        }
    }

    throw new Error("Unable to generate a unique short code.");
}

function getOriginalUrl(shortCode) {
    return selectUrl.get(shortCode);
}

module.exports = { createShortUrl, getOriginalUrl };
