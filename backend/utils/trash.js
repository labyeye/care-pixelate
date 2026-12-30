// Deletes that can be undone. trashOne() is a drop-in for Model.findOneAndDelete(filter): same return value, but the
// record is first copied to Trash. The raw document is copied, so select:false fields survive a restore too.
const Trash = require("../models/Trash");

const person = (d) => [d.firstName, d.lastName].filter(Boolean).join(" ");
const LABEL = {
  Patient: (d) => `${person(d)} (${d.patientId || "-"})`,
  Doctor: (d) => `Dr. ${person(d)} (${d.doctorId || "-"})`,
  Appointment: (d) => `Appointment on ${new Date(d.scheduledAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}`,
  LabOrder: (d) => `Lab order ${d.number || ""}`,
  Medicine: (d) => d.name || d.brandName || "Medicine",
  Vendor: (d) => d.businessName || "Vendor",
  Department: (d) => d.name,
  Clinic: (d) => d.name,
  Announcement: (d) => d.title,
};

async function trashOne(Model, filter, req) {
  const hit = await Model.findOne(filter).select("_id");
  if (!hit) return null;
  const raw = await Model.collection.findOne({ _id: hit._id });
  if (!raw) return null;
  const copy = await Trash.create({
    tenantId: req.tenantId,
    modelName: Model.modelName,
    originalId: raw._id,
    label: String(LABEL[Model.modelName](raw) || "").slice(0, 160),
    data: raw,
    deletedBy: req.user._id,
    deletedByName: req.user.name || "",
  });
  const gone = await Model.findOneAndDelete(filter);
  if (!gone) await copy.deleteOne(); // someone else deleted it in between
  return gone;
}

module.exports = { trashOne, KINDS: Object.keys(LABEL) };
