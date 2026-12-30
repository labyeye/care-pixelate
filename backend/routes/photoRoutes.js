const express = require("express");
const { photo } = require("../controllers/photoController");
const {
  protect,
  authorize,
  requirePlan,
  STAFF,
} = require("../middleware/auth");
const tenantScope = require("../middleware/tenantScope");

const router = express.Router();

// The web app shows these in <img> from its own subdomain; helmet's default (same-origin) makes the browser drop them.
router.use((req, res, next) => {
  res.set("Cross-Origin-Resource-Policy", "same-site");
  next();
});

// Staff of the tenant only; patients never browse other people's photos.
router.get(
  "/:kind/:id",
  protect,
  requirePlan,
  tenantScope,
  authorize(...STAFF),
  photo,
);

module.exports = router;
