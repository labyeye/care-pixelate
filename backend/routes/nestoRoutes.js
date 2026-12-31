const express = require("express");
const mongoose = require("mongoose");
const asyncHandler = require("express-async-handler");
const Appointment = require("../models/Appointment");
const Invoice = require("../models/Invoice");
const Medicine = require("../models/Medicine");
const Patient = require("../models/Patient");
require("../models/Doctor"); // registers the model used by populate("doctorId")
const Tenant = require("../models/Tenant");
const { authorize, pageAccess, ADMINS } = require("../middleware/auth");
const tenantScope = require("../middleware/tenantScope");
const { own } = require("../utils/doctorScope");
const { effectivePages } = require("../utils/permissions");
const { dayStart, isDateStr, istDateString } = require("../utils/slots");
const { mount, fail } = require("../utils/nestoConnect");

// Read-only data for Nesto: appointment times, billing totals and stock. Medical data never leaves NestDoc:
// no reason for the visit, notes, diagnosis, prescription, lab result, age, phone or address.
// Access follows the organisation's own role permissions, and a doctor sees only their own appointments.
const router = express.Router();
const MAX_ROWS = 50;
const DAY = 24 * 3600000;

mount(router, async (user, res) => {
  if (user.role === "patient") fail(res, 403, "Only clinic staff can connect Nesto.");
  const tenant =
    user.role !== "super_admin" &&
    user.tenantId &&
    (await Tenant.findById(user.tenantId).select("name status planExpiresAt security").lean());
  if (!tenant) fail(res, 403, "This account has no organisation in NestDoc.");
  if (tenant.status !== "active" || (tenant.planExpiresAt && tenant.planExpiresAt < new Date()))
    fail(res, 403, "The NestDoc plan of this organisation is not active.");
  if (tenant.security?.requireMfa && ["doctor", ...ADMINS].includes(user.role) && !user.totpEnabled)
    fail(res, 403, "Your organisation requires two-factor authentication. Turn it on in NestDoc first.");
  return { name: user.name, role: user.role, company: tenant.name };
});

router.use(
  asyncHandler(async (req, res, next) => {
    const tenant = await Tenant.findById(req.user.tenantId).select("rolePermissions").lean();
    req.rolePages = effectivePages(req.user.role, tenant?.rolePermissions);
    next();
  }),
  tenantScope,
);

const text = (v) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
const fullName = (p) => [p?.firstName, p?.middleName, p?.lastName].filter(Boolean).join(" ");
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
// Whole Indian days, from the start of `from` to the end of `to`.
function between(res, from, to) {
  if (!isDateStr(from) || !isDateStr(to) || from > to)
    fail(res, 400, "Dates must be YYYY-MM-DD, with the start before the end.");
  return { $gte: dayStart(from), $lt: new Date(+dayStart(to) + DAY) };
}
const tenantOf = (req) => ({ tenantId: new mongoose.Types.ObjectId(String(req.tenantId)) });

router.get(
  "/appointments",
  pageAccess(["appointments", "calendar"]),
  asyncHandler(async (req, res) => {
    const [from, to, status] = ["from", "to", "status"].map((k) => text(req.query[k]));
    const all = { ...tenantOf(req), ...own(req), scheduledAt: between(res, from, to) };
    const filter = { ...all, ...(status && { status }) };
    const [counts, total, rows] = await Promise.all([
      Appointment.aggregate([{ $match: all }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      Appointment.countDocuments(filter),
      Appointment.find(filter)
        .select("scheduledAt status type tokenNo checkedInAt patientId doctorId")
        .populate("patientId", "firstName middleName lastName")
        .populate("doctorId", "firstName middleName lastName")
        .sort({ scheduledAt: 1 })
        .limit(MAX_ROWS)
        .lean(),
    ]);
    res.json({
      success: true,
      data: {
        from,
        to,
        scope: req.ownDoctorId ? "own appointments" : "clinic",
        by_status: Object.fromEntries(counts.map((c) => [c._id, c.n])),
        total,
        appointments: rows.map((a) => ({
          date: istDateString(a.scheduledAt),
          time: new Date(+a.scheduledAt + 5.5 * 3600000).toISOString().slice(11, 16),
          patient: fullName(a.patientId),
          doctor: fullName(a.doctorId),
          type: a.type,
          status: a.status,
          arrived: !!a.checkedInAt,
        })),
      },
    });
  }),
);

router.get(
  "/billing",
  pageAccess("invoices"),
  authorize(...ADMINS, "receptionist", "billing_executive"),
  asyncHandler(async (req, res) => {
    const [from, to] = [text(req.query.from), text(req.query.to)];
    const range = between(res, from, to);
    const live = { ...tenantOf(req), status: { $ne: "void" } };
    const [billed, collected, unpaid] = await Promise.all([
      Invoice.aggregate([{ $match: { ...live, createdAt: range } }, { $group: { _id: null, n: { $sum: 1 }, total: { $sum: "$total" } } }]),
      Invoice.aggregate([
        { $match: live },
        { $unwind: "$payments" },
        { $match: { "payments.receivedAt": range } },
        { $group: { _id: "$payments.mode", total: { $sum: "$payments.amount" } } },
        { $sort: { total: -1 } },
      ]),
      Invoice.find({ ...tenantOf(req), status: { $in: ["unpaid", "partial"] } })
        .select("number total paid createdAt patientId")
        .populate("patientId", "firstName middleName lastName")
        .lean(),
    ]);
    const due = unpaid
      .map((i) => ({ invoice: i.number, patient: fullName(i.patientId), date: istDateString(i.createdAt), due: r2(i.total - i.paid) }))
      .sort((a, b) => b.due - a.due);
    res.json({
      success: true,
      data: {
        from,
        to,
        invoices: billed[0]?.n || 0,
        billed: r2(billed[0]?.total),
        collected: r2(collected.reduce((t, c) => t + c.total, 0)),
        collected_by_mode: Object.fromEntries(collected.map((c) => [c._id, r2(c.total)])),
        unpaid_now: r2(due.reduce((t, d) => t + d.due, 0)),
        unpaid_invoices: due.length,
        unpaid: due.slice(0, MAX_ROWS),
      },
    });
  }),
);

router.get(
  "/stock",
  pageAccess("medicines"),
  authorize(...ADMINS, "pharmacist", "doctor", "nurse"),
  asyncHandler(async (req, res) => {
    const search = text(req.query.search);
    const like = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const active = { ...tenantOf(req), isActive: true };
    const soon = new Date(Date.now() + 90 * DAY);
    const low = { ...active, $expr: { $lte: ["$stockQty", "$reorderLevel"] } };
    const expiring = { ...active, stockQty: { $gt: 0 }, expiryDate: { $lte: soon } };
    const list = (filter, sort) => Medicine.find(filter).select("name strength stockQty reorderLevel unit expiryDate").sort(sort).limit(MAX_ROWS).lean();
    const view = (m) => ({ name: [m.name, m.strength].filter(Boolean).join(" "), stock: m.stockQty, unit: m.unit, reorder_at: m.reorderLevel, earliest_expiry: m.expiryDate ? istDateString(m.expiryDate) : null });
    if (search) {
      const filter = { ...active, $or: ["name", "genericName", "brandName"].map((k) => ({ [k]: like })) };
      const [total, rows] = await Promise.all([Medicine.countDocuments(filter), list(filter, { name: 1 })]);
      return res.json({ success: true, data: { total, medicines: rows.map(view) } });
    }
    const [total, lowTotal, expiringTotal, lowRows, expiringRows] = await Promise.all([
      Medicine.countDocuments(active),
      Medicine.countDocuments(low),
      Medicine.countDocuments(expiring),
      list(low, { stockQty: 1 }),
      list(expiring, { expiryDate: 1 }),
    ]);
    res.json({
      success: true,
      data: { medicines: total, low_or_out_of_stock: lowTotal, expired_or_expiring_in_90_days: expiringTotal, low: lowRows.map(view), expiring: expiringRows.map(view) },
    });
  }),
);

router.get(
  "/summary",
  pageAccess("dashboard"),
  asyncHandler(async (req, res) => {
    if (req.ownDoctorId || !ADMINS.includes(req.user.role))
      fail(res, 403, "Your role in NestDoc does not allow this.");
    const [from, to] = [text(req.query.from), text(req.query.to)];
    const range = between(res, from, to);
    const [patients, fresh, visits, byDoctor] = await Promise.all([
      Patient.countDocuments(tenantOf(req)),
      Patient.countDocuments({ ...tenantOf(req), createdAt: range }),
      Appointment.aggregate([{ $match: { ...tenantOf(req), scheduledAt: range } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      Appointment.aggregate([
        { $match: { ...tenantOf(req), scheduledAt: range } },
        { $group: { _id: "$doctorId", n: { $sum: 1 } } },
        { $sort: { n: -1 } },
        { $limit: 20 },
        { $lookup: { from: "doctors", localField: "_id", foreignField: "_id", as: "d" } },
      ]),
    ]);
    res.json({
      success: true,
      data: {
        from,
        to,
        patients_total: patients,
        patients_new: fresh,
        appointments_by_status: Object.fromEntries(visits.map((v) => [v._id, v.n])),
        appointments_by_doctor: byDoctor.map((d) => ({ doctor: fullName(d.d[0]), appointments: d.n })),
      },
    });
  }),
);

module.exports = router;
