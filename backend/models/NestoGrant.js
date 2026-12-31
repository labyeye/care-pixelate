const mongoose = require("mongoose");

// One person's permission for Nesto (AI assistant) to read their data. Only hashes are stored.
// A row starts as a one-time code (60 seconds) and becomes a 30-day connection when Nesto swaps the code.
const nestoGrantSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    tokenVersion: { type: Number, default: 0 }, // a password change ends the connection
    codeHash: { type: String },
    challenge: { type: String },
    tokenHash: { type: String },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true },
);
nestoGrantSchema.index({ codeHash: 1 }, { unique: true, sparse: true });
nestoGrantSchema.index({ tokenHash: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("NestoGrant", nestoGrantSchema);
