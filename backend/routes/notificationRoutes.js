// The signed-in person's own inbox (staff and patients).
const express = require("express");
const mongoose = require("mongoose");
const asyncHandler = require("express-async-handler");
const Notification = require("../models/Notification");
const { protect } = require("../middleware/auth");

const router = express.Router();
router.use(protect);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const mine = { userId: req.user._id };
    const [data, unread] = await Promise.all([
      Notification.find(mine).sort({ createdAt: -1 }).limit(50),
      Notification.countDocuments({ ...mine, read: false }),
    ]);
    res.json({ success: true, data: { items: data, unread } });
  }),
);

// { id } marks one, no id marks all
router.post(
  "/read",
  asyncHandler(async (req, res) => {
    const id = req.body?.id;
    if (id !== undefined && !mongoose.isValidObjectId(id)) {
      res.status(400);
      throw new Error("Invalid id");
    }
    await Notification.updateMany({ userId: req.user._id, read: false, ...(id && { _id: id }) }, { $set: { read: true } });
    res.json({ success: true, data: {} });
  }),
);

module.exports = router;
