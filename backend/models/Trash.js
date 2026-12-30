const mongoose = require("mongoose");

// A deleted record, kept whole so it can be put back exactly as it was. `data` is never returned by the API.
const trashSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant", required: true },
    modelName: { type: String, required: true },
    originalId: { type: mongoose.Schema.Types.ObjectId, required: true },
    label: { type: String, default: "", maxlength: 160 },
    data: { type: mongoose.Schema.Types.Mixed, required: true, select: false },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    deletedByName: { type: String, default: "" },
  },
  // minimize would drop empty sub-objects and the restored record would differ from the original
  { timestamps: true, minimize: false },
);

trashSchema.index({ tenantId: 1, createdAt: -1 });

module.exports = mongoose.model("Trash", trashSchema);
