// node scripts/test-crm-reports.js   Checks the CRM reports (adoption, features, overview, insights, credit bills) on
// an in-memory database (or, with TEST_MONGO_URI, a scratch database on a local test server). One identical file per product backend; everything product-specific comes from the config.
const assert = require("assert");
const express = require("express");
const mongoose = require("mongoose");

process.env.CRM_TEST_KEY = "test-key";
const DAY = 86400000;
const ago = (d) => new Date(Date.now() - d * DAY);
const oid = () => new mongoose.Types.ObjectId();

(async () => {
  mongoose.set("autoIndex", false); // half-filled records are enough here, so unique indexes would only get in the way
  const mongod = process.env.TEST_MONGO_URI ? null : await require("mongodb-memory-server").MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongod?.getUri() || process.env.TEST_MONGO_URI, { dbName: `crmtest_${process.pid}_${Date.now()}` });
  const cfg = require("../utils/crmReportConfig");
  const reports = cfg.features && require("../utils/crmReports")(cfg);
  const tele = require("../utils/telemetry")("CRM_TEST_KEY", reports?.activity);
  const app = express().use(express.json());
  app.use(tele.middleware);
  app.use("/api/telemetry", tele.ingest);
  app.use("/api/crm/metrics", tele.metrics);
  if (reports) {
    app.use("/api/crm/adoption", tele.guard, reports.router);
    app.use("/api/crm", require("../utils/crmBilling")(cfg, tele.guard));
  }
  app.use("/api/crm/insights", tele.guard, require("../utils/usageInsights")(cfg));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}/api`;
  const get = async (p, key = "test-key") => {
    const r = await fetch(url + p, { headers: { "x-api-key": key } });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };

  const put = async (model, doc) => { const d = { _id: oid(), createdAt: new Date(), ...doc }; await model.collection.insertOne(d); return d._id; };
  const Org = mongoose.models.Tenant || mongoose.models.Company || mongoose.models.Organization;
  const team = cfg.User.schema.path("role").enumValues.find((r) => !["superadmin", ...(cfg.hideRoles || [])].includes(r));
  // A works every other day, B signed up and never came back
  const [a, b] = [await put(Org, { name: "Alpha", status: "active", createdAt: ago(80) }), await put(Org, { name: "Beta", status: "active", createdAt: ago(20) })];
  const user = (org, n, role = team) => put(cfg.User, { name: n, email: `${n}@x.com`, role, status: "active", [cfg.orgField]: org, createdAt: ago(20) });
  const u1 = await user(a, "one"), u2 = await user(a, "two");
  await user(b, "three");
  const outsider = cfg.hideRoles?.[0] && (await user(a, "customer", cfg.hideRoles[0]));

  const send = (events) => fetch(`${url}/telemetry`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events }) });
  assert.strictEqual((await send([{ type: "page", platform: "web", path: "/live", userId: String(u1), role: team }])).ok, true);
  const Event = mongoose.model("UsageEvent");
  const seen = (u, d, path = "/home", role = team) => put(Event, { ts: ago(d), type: "page", platform: "web", path, userId: String(u), role, tenantId: String(a), tenantName: "Alpha" });
  for (const d of [1, 8]) await seen(u1, d);
  await seen(u2, 9);
  if (outsider) await seen(outsider, 1, "/home", cfg.hideRoles[0]);
  await put(cfg.main.model, { ...(cfg.main.match || {}), [cfg.orgField]: a, createdAt: ago(2) });

  for (const p of ["/crm/insights", "/crm/metrics", ...(reports ? ["/crm/adoption", "/crm/credit-bills"] : [])]) assert.ok([401, 403].includes((await get(p, "wrong")).status), `${p} is open`);

  const i = await get("/crm/insights?range=30d");
  assert.strictEqual(i.success, true, i.message);
  const alpha = i.companies.find((c) => c.company === "Alpha");
  assert.deepStrictEqual([alpha.employees, alpha.activeUsers, alpha.started, alpha.adoptionPct], [2, 2, true, 100]); // customers are not the team
  assert.strictEqual(i.companies.find((c) => c.company === "Beta").segment, "never used");
  assert.deepStrictEqual(i.funnel.map((f) => f.n), [2, 1, 1, 0]);

  const m = await get("/crm/metrics?window=60");
  assert.strictEqual(m.success, true, m.message);

  if (reports) {
    // one record of every feature today, to prove each model, date field and join is right
    const flat = (match = {}) => Object.fromEntries(Object.entries(match).filter(([, v]) => typeof v !== "object" || v.$in).map(([k, v]) => [k, v.$in ? v.$in[0] : v]));
    for (const f of cfg.features) {
      assert.ok(f.model?.collection, `${f.key} has no model`);
      for (const k of [f.at || "createdAt", ...Object.keys(f.match || {}), f.via ? f.via.field : cfg.orgField]) assert.ok(f.model.schema.path(k), `${f.key}: no field ${k}`);
      const owner = f.via ? { [f.via.field]: await put(f.via.model, { [cfg.orgField]: a }) } : { [cfg.orgField]: a };
      await put(f.model, { ...flat(f.match), ...owner, [f.at || "createdAt"]: new Date() });
    }
    // the two busiest features on half of the days
    const manual = cfg.features.filter((f) => !f.auto && !f.via).slice(0, 2);
    for (let d = 1; d < 60; d += 2) for (const f of manual) await put(f.model, { ...flat(f.match), [cfg.orgField]: a, [f.at || "createdAt"]: ago(d) });

    const f = await get("/crm/adoption/features");
    assert.strictEqual(f.success, true, f.message);
    const A = f.clients.find((c) => c.name === "Alpha"), B = f.clients.find((c) => c.name === "Beta");
    for (const x of cfg.features) assert.ok(A.usage[x.key]?.at(-1) >= 1, `${x.key} was not counted`);
    assert.strictEqual(A.status.at(-2), 3); // using it properly last month
    assert.strictEqual(B.lastUsed, null);

    const ad = await get("/crm/adoption");
    assert.strictEqual(ad.success, true, ad.message);
    const w = ad.customers.find((c) => c.name === "Alpha");
    assert.deepStrictEqual([w.wau, w.prevWau, w.retained], [1, 2, 1]);

    const o = await get("/crm/adoption/overview");
    assert.strictEqual(o.success, true, o.message);
    assert.deepStrictEqual([o.companies, o.employees, o.employeesActive], [2, 3, 2]);
    assert.deepStrictEqual(o.lists.notStarted.map((c) => c.name), ["Beta"]);
    assert.ok(Object.values(o.records).every((n) => n >= 1), "a record total is zero");

    const act = await reports.activity(ago(7));
    assert.deepStrictEqual(act.map((r) => [r.company, r.employees, r.marked]), [["Alpha", 2, 1], ["Beta", 1, 0]]);

    const bill = await put(cfg.CreditTopup, { [cfg.orgField]: a, credits: 1000, price: 1000, gst: 180, total: 1180, invoiceNumber: "WA-1", paymentId: "pay_1", status: "paid", paidAt: new Date() });
    await put(cfg.CreditTopup, { [cfg.orgField]: a, credits: 5, status: "created", orderId: "x2" });
    const bills = await get("/crm/credit-bills");
    assert.deepStrictEqual(bills.bills.map((x) => [x.invoiceNumber, x.company?.name]), [["WA-1", "Alpha"]]);
    const html = await get(`/crm/credit-bills/${bill}/html`);
    assert.ok(html.html.includes("Alpha") && html.html.includes(cfg.product));
    assert.strictEqual((await get("/crm/credit-bills/nope/html")).status, 404);
    if (cfg.invoices) assert.strictEqual((await get("/crm/invoices")).success, true);
  }
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await mongod?.stop();
  console.log("crm reports ok");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
