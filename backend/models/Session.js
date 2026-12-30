const mongoose = require("mongoose");

// One row per signed-in device. Tokens carry its id (`sid`); deleting the row makes `protect` reject that device's
// next request. `tv` is the user's tokenVersion at sign-in, so rows retired by a password change stop being listed.
const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tv: { type: Number, default: 0 },
    deviceName: { type: String, default: "Unknown device", maxlength: 80 },
    platform: { type: String, default: "web", maxlength: 20 },
    ip: { type: String, default: "" },
    lastActiveAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

// Drop sessions nobody has used for 90 days.
sessionSchema.index({ lastActiveAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

module.exports = mongoose.model("Session", sessionSchema);
