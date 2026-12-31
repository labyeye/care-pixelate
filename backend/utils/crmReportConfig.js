// NestDoc side of the CRM reports (utils/crmReports.js, utils/crmBilling.js, utils/usageInsights.js).
const m = (name) => require(`../models/${name}`);
const User = m("User");
const Tenant = m("Tenant");
const Subscription = m("Subscription");
const { MedicalRecord } = m("PatientData");

// Which records count as using a feature. `auto` marks what happens by itself (reminders, website forms): it is shown,
// but does not make a client "active". `at` is the date field to count on (default createdAt).
const features = [
  { key: "patients", label: "Patients registered", unit: "patients", model: m("Patient") },
  { key: "appointments", label: "Appointments (reception)", unit: "appointments", model: m("Appointment"), match: { source: { $nin: ["app", "web"] } } },
  { key: "online", label: "Appointments booked by patients", unit: "appointments", model: m("Appointment"), match: { source: { $in: ["app", "web"] } }, auto: true },
  { key: "consultations", label: "Consultations", unit: "consultations", model: m("Consultation") },
  { key: "invoices", label: "Invoices", unit: "invoices", model: m("Invoice") },
  { key: "lab", label: "Lab orders", unit: "orders", model: m("LabOrder") },
  { key: "pharmacy", label: "Pharmacy sales", unit: "sales", model: m("PharmacySale") },
  { key: "purchases", label: "Medicine purchases", unit: "purchases", model: m("PurchaseInvoice") },
  { key: "medicines", label: "Medicine catalogue", unit: "medicines", model: m("Medicine") },
  { key: "doctors", label: "Doctors added", unit: "doctors", model: m("Doctor") },
  { key: "staff", label: "Staff added", unit: "people", model: m("StaffProfile") },
  { key: "announcements", label: "Announcements", unit: "posts", model: m("Announcement") },
  { key: "records", label: "Files in patient records", unit: "files", model: MedicalRecord, auto: true }, // patients upload these themselves
  { key: "messages", label: "WhatsApp messages", unit: "messages", model: m("MessageLog"), match: { status: "sent" }, auto: true },
];

// "free" = a plan that was switched on without an online payment, for example by us from the CRM.
const accounts = async () => {
  const [tenants, subs] = await Promise.all([
    Tenant.find().select("name orgType contact plan customPlanName planExpiresAt status limits.userLimit createdAt ownerUser").populate("ownerUser", "name email phone lastLogin").lean(),
    Subscription.find().select("tenant invoices.status invoices.amount").lean(),
  ]);
  const paid = new Set(subs.filter((s) => s.invoices?.some((i) => i.status === "paid" && i.amount > 0)).map((s) => String(s.tenant)));
  return tenants.map((t) => ({
    id: String(t._id),
    name: t.name,
    createdAt: t.createdAt,
    email: t.ownerUser?.email || t.contact?.email,
    phone: t.ownerUser?.phone || t.contact?.phone,
    contact: t.ownerUser?.name,
    adminLastLogin: t.ownerUser?.lastLogin,
    city: t.contact?.city,
    state: t.contact?.state,
    industry: t.orgType,
    status: t.status,
    planName: t.customPlanName || t.plan,
    planStatus: t.status,
    plan: !t.plan || t.plan === "trial" ? "trial" : paid.has(String(t._id)) ? "paid" : "free",
    renewal: t.planExpiresAt,
    seats: t.limits?.userLimit,
  }));
};

// Who a WhatsApp-credit bill is made out to.
const billTo = async (ids) => {
  const tenants = await Tenant.find({ _id: { $in: ids } }).select("name contact gstDetails ownerUser").populate("ownerUser", "email phone").lean();
  return new Map(tenants.map((t) => [String(t._id), {
    ...t.contact, name: t.gstDetails?.legalName || t.name, email: t.contact?.email || t.ownerUser?.email, phone: t.contact?.phone || t.ownerUser?.phone,
    gstNumber: t.gstDetails?.gstin, panNumber: t.gstDetails?.pan,
  }]));
};

// What clinics paid us for their plan, in the shape the dashboard's invoice pages read. Amounts are rupees.
const invoices = async () => {
  const [subs, all] = await Promise.all([Subscription.find({ "invoices.0": { $exists: true } }).select("tenant invoices").lean(), accounts()]);
  const by = new Map(all.map((a) => [a.id, a]));
  return subs.flatMap((s) => s.invoices.map((i) => {
    const a = by.get(String(s.tenant));
    return {
      invoiceNumber: i.invoiceNumber || "—", clientName: a?.name || "(deleted clinic)", clientEmail: a?.email || "", amount: i.amount || 0, gst: i.gst,
      currency: "INR", status: i.status, issuedDate: i.paidAt || i.createdAt, dueDate: i.paidAt || i.createdAt, subscriptionPlan: i.plan,
    };
  }));
};

module.exports = {
  product: "NestDoc",
  User,
  orgField: "tenantId",
  hideRoles: ["patient"], // patients have logins too; they are the clinic's customers, not its team
  features,
  records: features.filter((f) => ["patients", "appointments", "consultations", "invoices", "lab"].includes(f.key)).map((f) => (f.key === "appointments" ? { ...f, match: {} } : f)),
  main: { step: "Added patients", model: m("Patient") },
  accounts,
  CreditTopup: m("CreditTopup"),
  billTo,
  invoices,
};
