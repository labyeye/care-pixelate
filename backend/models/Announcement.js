const mongoose = require("mongoose");

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: "User" };

const schema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant", required: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    content: { type: String, required: true, trim: true, maxlength: 4000 },
    category: { type: String, enum: ["general", "policy", "urgent", "event", "holiday"], default: "general" },
    // Who sees it: "staff" = everyone who works here, "patients" = the patient portal, "roles" = the listed staff roles.
    audience: { type: String, enum: ["staff", "patients", "everyone", "roles"], default: "staff" },
    roles: { type: [String], default: [] },
    pinned: { type: Boolean, default: false },
    expiryDate: { type: Date, default: null },
    acknowledgementRequired: { type: Boolean, default: false },
    readBy: [userRef],
    acknowledgedBy: [userRef],
    postedBy: { ...userRef, required: true },
  },
  { timestamps: true },
);

schema.index({ tenantId: 1, pinned: -1, createdAt: -1 });

module.exports = mongoose.model("Announcement", schema);
