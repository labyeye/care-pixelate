const asyncHandler = require("express-async-handler");
const Announcement = require("../models/Announcement");
const User = require("../models/User");
const { pick } = require("../utils/pick");
const { notify } = require("../utils/inApp");
const { trashOne } = require("../utils/trash");
const { EDITABLE_ROLES } = require("../utils/permissions");
const { ADMINS } = require("../middleware/auth");

const FIELDS = ["title", "content", "category", "audience", "roles", "pinned", "expiryDate", "acknowledgementRequired"];

const fail = (res, code, msg) => {
  res.status(code);
  throw new Error(msg);
};
const isAdmin = (req) => ADMINS.includes(req.user.role);

// What this person may see. Admins manage every post, so they also see expired ones.
const visibleTo = (req) => {
  const base = { tenantId: req.tenantId };
  if (isAdmin(req)) return base;
  const role = req.user.role;
  return {
    ...base,
    $and: [
      { $or: [{ expiryDate: null }, { expiryDate: { $gte: new Date() } }] },
      role === "patient"
        ? { audience: { $in: ["patients", "everyone"] } }
        : { $or: [{ audience: { $in: ["staff", "everyone"] } }, { audience: "roles", roles: role }] },
    ],
  };
};

const audienceIds = async (a) => {
  const role =
    a.audience === "patients" ? "patient" : a.audience === "roles" ? { $in: a.roles } : a.audience === "staff" ? { $ne: "patient" } : undefined;
  const users = await User.find({ tenantId: a.tenantId, status: { $ne: "inactive" }, ...(role && { role }) }).select("_id");
  return users.map((u) => String(u._id));
};

const getAll = asyncHandler(async (req, res) => {
  const admin = isAdmin(req);
  const rows = await Announcement.find(visibleTo(req))
    .populate("postedBy", "name")
    .sort({ pinned: -1, createdAt: -1 })
    .limit(100)
    .lean();
  const has = (list) => (list || []).some((id) => String(id) === String(req.user._id));
  const data = rows.map(({ readBy, acknowledgedBy, ...a }) => ({
    ...a,
    read: has(readBy),
    acknowledged: has(acknowledgedBy),
    ...(admin && { readCount: readBy.length, ackCount: acknowledgedBy.length }), // counts only for admins, never names
  }));
  res.json({ success: true, count: data.length, data });
});

const create = asyncHandler(async (req, res) => {
  const b = pick(req.body, FIELDS);
  if (!String(b.title || "").trim() || !String(b.content || "").trim()) fail(res, 400, "Title and message are required");
  b.expiryDate = b.expiryDate || null;
  if (b.expiryDate) {
    b.expiryDate = new Date(b.expiryDate);
    if (isNaN(b.expiryDate)) fail(res, 400, "Invalid expiry date");
    b.expiryDate.setUTCHours(18, 29, 59, 999); // visible until the end of that day in India
    if (b.expiryDate < new Date()) fail(res, 400, "Expiry date is in the past");
  }
  if (b.audience === "roles") {
    if (!Array.isArray(b.roles) || !b.roles.length || b.roles.some((r) => !EDITABLE_ROLES.includes(r)))
      fail(res, 400, "Choose at least one valid role");
  } else b.roles = [];
  const a = await Announcement.create({ ...b, tenantId: req.tenantId, postedBy: req.user._id });
  res.status(201).json({ success: true, data: a });
  audienceIds(a)
    .then((ids) =>
      notify(ids.filter((id) => id !== String(req.user._id)), {
        tenantId: a.tenantId,
        type: "announcement",
        title: a.title,
        body: a.content.slice(0, 200),
        link: "/announcements",
      }),
    )
    .catch((e) => console.error("[announcement] notify failed:", e.message));
});

// POST /:id/read { acknowledge? }
const markRead = asyncHandler(async (req, res) => {
  const add = { readBy: req.user._id };
  if (req.body?.acknowledge === true) add.acknowledgedBy = req.user._id;
  const r = await Announcement.updateOne({ _id: req.params.id, ...visibleTo(req) }, { $addToSet: add }, { timestamps: false });
  if (!r.matchedCount) fail(res, 404, "Announcement not found");
  res.json({ success: true, data: {} });
});

const remove = asyncHandler(async (req, res) => {
  const a = await trashOne(Announcement, { _id: req.params.id, tenantId: req.tenantId }, req);
  if (!a) fail(res, 404, "Announcement not found");
  res.json({ success: true, data: {} });
});

module.exports = { getAll, create, markRead, remove };
