const mongoose = require("mongoose");

// A question to the Pixelate Nest support team. Mirrored into the agency dashboard's support inbox (utils/supportPush.js).
const schema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant", required: true },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    ticketNumber: { type: String, unique: true },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    issueType: {
      type: String,
      enum: ["patients", "appointments", "consultations", "lab", "pharmacy", "billing", "whatsapp", "reports", "login", "settings", "other"],
      default: "other",
    },
    priority: { type: String, enum: ["low", "medium", "high", "critical"], default: "medium" },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    status: { type: String, enum: ["open", "in_progress", "resolved", "closed"], default: "open" },
    statusUpdatedAt: { type: Date },
    replies: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, // null = our support team
        authorName: { type: String, default: "" },
        source: { type: String, enum: ["user", "platform"], default: "user" },
        message: { type: String, required: true, maxlength: 2000 },
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

schema.index({ tenantId: 1, createdAt: -1 });

schema.pre("save", function (next) {
  if (!this.ticketNumber) this.ticketNumber = `ND-${String(this._id).slice(-8).toUpperCase()}`;
  next();
});

module.exports = mongoose.model("SupportTicket", schema);
