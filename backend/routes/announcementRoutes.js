const express = require("express");
const c = require("../controllers/announcementController");
const { protect, authorize, requirePlan, ADMINS } = require("../middleware/auth");
const tenantScope = require("../middleware/tenantScope");

const router = express.Router();

// Everyone signed in may read what is addressed to them (the controller filters); only admins post or delete.
router.use(protect, requirePlan, tenantScope);

router.route("/").get(c.getAll).post(authorize(...ADMINS), c.create);
router.post("/:id/read", c.markRead);
router.delete("/:id", authorize(...ADMINS), c.remove);

module.exports = router;
