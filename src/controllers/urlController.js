const urlService = require("../services/urlService");

const baseUrl = (process.env.BASE_URL || "http://localhost:3000")
    .replace(/\/+$/, "");

function shortenUrl(req, res) {
    const { originalUrl } = req.body || {};

    if (typeof originalUrl !== "string" || !originalUrl.trim()) {
        return res.status(400).json({ error: "Original URL is required." });
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(originalUrl.trim());
    } catch {
        return res.status(400).json({ error: "Please enter a valid URL." });
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        return res.status(400).json({ error: "Only HTTP and HTTPS URLs are allowed." });
    }

    const shortCode = urlService.createShortUrl(parsedUrl.href);

    return res.status(201).json({
        message: "URL shortened successfully.",
        originalUrl: parsedUrl.href,
        shortCode,
        shortUrl: `${baseUrl}/${shortCode}`
    });
}

function redirectUrl(req, res) {
    const result = urlService.getOriginalUrl(req.params.shortCode);

    if (!result) {
        return res.status(404).json({ error: "Short URL not found." });
    }

    return res.redirect(302, result.original_url);
}

module.exports = { shortenUrl, redirectUrl };
