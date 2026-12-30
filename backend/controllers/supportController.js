const crypto = require("crypto");
const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const SupportTicket = require("../models/SupportTicket");
const Tenant = require("../models/Tenant");
const { pick } = require("../utils/pick");
const { notify } = require("../utils/inApp");
const { pushTicket } = require("../utils/supportPush");
const { ADMINS } = require("../middleware/auth");

const fail = (res, code, msg) => {
  res.status(code);
  throw new Error(msg);
};
// Admins follow every ticket of the clinic; other staff only their own.
const scope = (req) => ({
  tenantId: req.tenantId,
  ...(!ADMINS.includes(req.user.role) && { submittedBy: req.user._id }),
});
const push = async (t, user, reply) => {
  const tenant = await Tenant.findById(t.tenantId).select("name");
  await pushTicket(t, { clinic: tenant?.name, by: user.email, reply });
};

const getAll = asyncHandler(async (req, res) => {
  const data = await SupportTicket.find(scope(req)).populate("submittedBy", "name").sort({ createdAt: -1 }).limit(200);
  res.json({ success: true, count: data.length, data });
});

const create = asyncHandler(async (req, res) => {
  const b = pick(req.body, ["subject", "issueType", "priority", "description"]);
  if (!String(b.subject || "").trim() || !String(b.description || "").trim())
    fail(res, 400, "Subject and description are required");
  const t = await SupportTicket.create({ ...b, tenantId: req.tenantId, submittedBy: req.user._id });
  res.status(201).json({ success: true, data: t });
  push(t, req.user).catch(() => {});
});

const text = (res, v) => {
  const m = typeof v === "string" ? v.trim() : "";
  if (!m || m.length > 2000) fail(res, 400, "Write a message of up to 2000 characters");
  return m;
};

const reply = asyncHandler(async (req, res) => {
  const message = text(res, req.body.message);
  const t = await SupportTicket.findOne({ _id: req.params.id, ...scope(req) });
  if (!t) fail(res, 404, "Ticket not found");
  if (t.status === "closed") fail(res, 409, "This ticket is closed. Raise a new one if you still need help.");
  t.replies.push({ userId: req.user._id, authorName: req.user.name, message });
  if (t.status === "resolved") t.status = "in_progress"; // a reply after "resolved" means it isn't
  await t.save();
  res.json({ success: true, data: t });
  push(t, req.user, { message, senderName: req.user.name }).catch(() => {});
});

const close = asyncHandler(async (req, res) => {
  const t = await SupportTicket.findOneAndUpdate(
    { _id: req.params.id, ...scope(req) },
    { status: "closed", statusUpdatedAt: new Date() },
    { new: true },
  );
  if (!t) fail(res, 404, "Ticket not found");
  res.json({ success: true, data: t });
  push(t, req.user).catch(() => {});
});

// POST /webhook/:id { status?, message?, senderName? }: the support team answered from the agency dashboard.
const webhook = asyncHandler(async (req, res) => {
  const given = Buffer.from(String(req.headers["x-api-key"] || ""));
  const want = Buffer.from(process.env.NESTCARE_SECRET || "");
  if (!want.length || given.length !== want.length || !crypto.timingSafeEqual(given, want)) fail(res, 401, "Unauthorized");
  if (!mongoose.isValidObjectId(req.params.id)) fail(res, 404, "Ticket not found");
  const t = await SupportTicket.findById(req.params.id);
  if (!t) fail(res, 404, "Ticket not found");
  const status = req.body.status === "new" ? "open" : req.body.status;
  if (status !== undefined) {
    if (!SupportTicket.schema.path("status").enumValues.includes(status)) fail(res, 400, "Invalid status");
    t.status = status;
    t.statusUpdatedAt = new Date();
  }
  if (req.body.message !== undefined) {
    t.replies.push({
      authorName: String(req.body.senderName || "Pixelate Nest Support").slice(0, 80),
      source: "platform",
      message: text(res, req.body.message),
    });
    if (t.status === "open") t.status = "in_progress";
  }
  await t.save();
  notify([t.submittedBy], {
    tenantId: t.tenantId,
    type: "support",
    title: req.body.message ? "Support replied to your ticket" : `Ticket ${t.status.replace("_", " ")}`,
    body: `${t.ticketNumber}: ${t.subject}`,
    link: "/support",
  });
  res.json({ success: true, data: { status: t.status } });
});

module.exports = { getAll, create, reply, close, webhook };
