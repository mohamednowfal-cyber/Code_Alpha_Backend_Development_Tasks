const express = require("express");
const { shortenUrl, redirectUrl } = require("../controllers/urlController");

const router = express.Router();

router.post("/api/urls", shortenUrl);
router.get("/:shortCode", redirectUrl);

module.exports = router;
