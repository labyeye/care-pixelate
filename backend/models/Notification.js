const mongoose = require("mongoose");

// One row per recipient: the in-app inbox (staff and patients).
const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant", required: true },
    type: { type: String, required: true }, // appointment_confirmed, lab_report_ready, announcement, support...
    title: { type: String, required: true, maxlength: 140 },
    body: { type: String, default: "", maxlength: 500 },
    link: { type: String, default: "" }, // web path a click opens
    read: { type: Boolean, default: false },
    // Rows delete themselves after 90 days so the inbox never grows without bound.
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 },
  },
  { versionKey: false },
);

schema.index({ userId: 1, createdAt: -1 });
schema.index({ userId: 1, read: 1 });

module.exports = mongoose.model("Notification", schema);
