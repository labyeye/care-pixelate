const express = require("express");
const c = require("../controllers/trashController");
const { protect, authorize, requirePlan, pageAccess, ADMINS } = require("../middleware/auth");
const tenantScope = require("../middleware/tenantScope");

const router = express.Router();

router.use(protect, requirePlan, tenantScope, pageAccess("trash"), authorize(...ADMINS));

router.get("/", c.list);
router.post("/:id/restore", c.restore);
router.delete("/:id", authorize("super_admin", "tenant_owner"), c.purge); // gone for good: owner only

module.exports = router;
