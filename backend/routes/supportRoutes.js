const express = require("express");
const c = require("../controllers/supportController");
const { protect, authorize, STAFF } = require("../middleware/auth");
const tenantScope = require("../middleware/tenantScope");

const router = express.Router();

router.post("/webhook/:id", c.webhook); // agency dashboard, x-api-key

// No requirePlan: a clinic whose plan expired must still be able to reach support.
router.use(protect, tenantScope, authorize(...STAFF));
router.route("/").get(c.getAll).post(c.create);
router.post("/:id/reply", c.reply);
router.post("/:id/close", c.close);

module.exports = router;
