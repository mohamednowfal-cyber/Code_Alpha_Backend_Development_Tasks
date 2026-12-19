require("dotenv").config({ quiet: true });

const express = require("express");
const path = require("node:path");
const urlRoutes = require("./src/routes/urlRoutes");

const app = express();
app.disable("x-powered-by");
const PORT = 3000;

app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use(urlRoutes);

app.use((req, res) => {
    res.status(404).json({ error: "Route not found." });
});

app.use((error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }

    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ error: "Invalid JSON request." });
    }

    if (error.type === "entity.too.large") {
        return res.status(413).json({ error: "Request body is too large." });
    }

    if (error instanceof URIError && error.status === 400) {
        return res.status(400).json({ error: "Invalid request URL." });
    }

    console.error(error);
    return res.status(500).json({ error: "Internal server error." });
});

app.listen(PORT, "127.0.0.1", () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
