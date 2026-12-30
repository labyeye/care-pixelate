const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Trash = require("../models/Trash");
const slotLock = require("../utils/slotLock");
const { assertWithinLimit } = require("../utils/limits");
const { KINDS } = require("../utils/trash");
const { pageOpts } = require("../utils/pick");

["Patient", "Doctor", "Appointment", "LabOrder", "Medicine", "Vendor", "Department", "Compliance", "Announcement"].forEach((m) =>
  require(`../models/${m}`),
);

const fail = (res, code, msg) => {
  res.status(code);
  throw new Error(msg);
};

const list = asyncHandler(async (req, res) => {
  const { limit, skip } = pageOpts(req.query);
  const filter = { tenantId: req.tenantId };
  if (KINDS.includes(req.query.kind)) filter.modelName = req.query.kind;
  const [data, total] = await Promise.all([
    Trash.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Trash.countDocuments(filter),
  ]);
  res.json({ success: true, count: data.length, total, data });
});

const find = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) fail(res, 404, "Item not found in trash");
  const item = await Trash.findOne({ _id: req.params.id, tenantId: req.tenantId }).select("+data").lean();
  if (!item) fail(res, 404, "Item not found in trash");
  return item;
};

const restore = asyncHandler(async (req, res) => {
  const item = await find(req, res);
  const Model = mongoose.model(item.modelName);
  const d = item.data;

  // Delete -> add another -> restore must not become a way past the plan's caps.
  if (item.modelName === "Patient")
    await assertWithinLimit(req, res, "patientLimit", () => Model.countDocuments({ tenantId: req.tenantId }), "patients");
  if (item.modelName === "Doctor" && d.accountStatus === "active")
    await assertWithinLimit(
      req,
      res,
      "doctorLimit",
      () => Model.countDocuments({ tenantId: req.tenantId, accountStatus: "active" }),
      "active doctors",
    );

  // A live future booking needs its time on the doctor's calendar back (409 if someone took it meanwhile).
  const holds =
    item.modelName === "Appointment" && d.status === "scheduled" && d.type !== "walk_in" && d.endsAt > new Date();
  if (holds)
    await slotLock.acquire({
      tenantId: d.tenantId,
      doctorId: d.doctorId,
      appointmentId: d._id,
      start: d.scheduledAt,
      end: d.endsAt,
    });
  try {
    await Model.collection.insertOne(d);
  } catch (e) {
    if (holds) await slotLock.release(d._id);
    if (e.code === 11000) fail(res, 409, "Another record with the same details exists now, so this one cannot be restored");
    throw e;
  }
  await Trash.deleteOne({ _id: item._id });
  res.json({ success: true, data: { modelName: item.modelName, id: item.originalId } });
});

const purge = asyncHandler(async (req, res) => {
  const item = await find(req, res);
  await Trash.deleteOne({ _id: item._id });
  res.json({ success: true, data: {} });
});

module.exports = { list, restore, purge };
