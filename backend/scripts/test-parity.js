// Passkeys, device list, file encryption, trash/restore, inbox, announcements and support on a THROWAWAY in-memory DB:
//   node scripts/test-parity.js
const assert = require("assert");
const crypto = require("crypto");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const { isoCBOR } = require("@simplewebauthn/server/helpers");

// A minimal software authenticator: enough of WebAuthn to register and sign in for real.
const ORIGIN = "http://localhost:8080";
const sha = (b) => crypto.createHash("sha256").update(b).digest();
const b64 = (b) => Buffer.from(b).toString("base64url");
const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const credId = crypto.randomBytes(32);
const clientData = (type, challenge, origin = ORIGIN) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
const authData = (flags, count, extra = Buffer.alloc(0)) => {
  const n = Buffer.alloc(4);
  n.writeUInt32BE(count);
  return Buffer.concat([sha("localhost"), Buffer.from([flags]), n, extra]);
};
const attest = (challenge) => {
  const jwk = publicKey.export({ format: "jwk" });
  const cose = isoCBOR.encode(new Map([[1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x, "base64url"))], [-3, new Uint8Array(Buffer.from(jwk.y, "base64url"))]]));
  const extra = Buffer.concat([Buffer.alloc(16), Buffer.from([0, credId.length]), credId, Buffer.from(cose)]);
  const att = isoCBOR.encode(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", new Uint8Array(authData(0x45, 0, extra))]]));
  return { id: b64(credId), rawId: b64(credId), type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: b64(clientData("webauthn.create", challenge)), attestationObject: b64(att), transports: ["internal"] } };
};
const assertion = (challenge, { count = 1, flags = 0x05, origin } = {}) => {
  const cd = clientData("webauthn.get", challenge, origin);
  const ad = authData(flags, count);
  const signature = crypto.sign("sha256", Buffer.concat([ad, sha(cd)]), privateKey);
  return { id: b64(credId), rawId: b64(credId), type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: b64(cd), authenticatorData: b64(ad), signature: b64(signature), userHandle: null } };
};

(async () => {
  const rs = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instanceOpts: [{ launchTimeout: 90000, args: ["--setParameter", "diagnosticDataCollectionEnabled=false"] }],
  });
  Object.assign(process.env, {
    MONGO_URI: rs.getUri("nestdoc_parity"),
    JWT_SECRET: "parity-secret-parity-secret-1234",
    DOC_ENC_KEY: "parity-doc-key",
    NESTCARE_SECRET: "parity-crm-key",
    CLIENT_URL: ORIGIN,
    PASSKEY_RP_ID: "localhost",
    FINAL_PIXELATE_URL: "",
    WHATSAPP_PLATFORM_ACCESS_TOKEN: "",
    SMTP_USER: "",
    NODE_ENV: "test",
    PORT: "5095",
  });
  require("../server");
  const mongoose = require("mongoose");
  await new Promise((r) => (mongoose.connection.readyState === 1 ? r() : mongoose.connection.once("open", r)));
  await new Promise((r) => setTimeout(r, 1000));
  const M = (n) => mongoose.model(n);
  const base = "http://localhost:5095/api";
  const call = async (token, method, path, body, headers = {}) => {
    const r = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const buf = Buffer.from(await r.arrayBuffer());
    let json = {};
    try { json = JSON.parse(buf); } catch { /* file download */ }
    return { status: r.status, body: json, data: json.data, buf };
  };
  const ok = (r, code = 200) => (assert.strictEqual(r.status, code, `${r.status} ${JSON.stringify(r.body)}`), r.data);
  const until = async (fn) => {
    for (let i = 0; i < 40; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); }
    return false;
  };

  const PW = "Kx7#mQv29!";
  const clinic = async (n) => {
    const t = ok(await call("", "POST", "/auth/register", { name: `Owner ${n}`, email: `o${n}@p.test`, phone: `987654321${n}`, password: PW, acceptTerms: true }), 201).token;
    const slug = `clinic-code-${n}`;
    ok(await call(t, "POST", "/auth/onboard", { orgName: `Clinic ${n}`, orgType: "clinic", city: "Pune", state: "MH", doctorCount: 2, clinicCode: slug }), 201);
    ok(await call(t, "POST", "/legal/accept", {}));
    return { t, slug };
  };
  const { t: A, slug } = await clinic(1);
  const { t: B } = await clinic(2);

  // ---- devices
  const second = ok(await call("", "POST", "/auth/login", { email: "o1@p.test", password: PW }, { "X-Device-Name": "Test Phone", "X-Device-Platform": "android" })).token;
  let devices = ok(await call(A, "GET", "/auth/sessions"));
  assert.strictEqual(devices.length, 2);
  assert.strictEqual(devices.filter((d) => d.current).length, 1);
  const phone = devices.find((d) => d.deviceName === "Test Phone");
  assert.strictEqual((await call(B, "DELETE", `/auth/sessions/${phone._id}`)).status, 404, "cannot sign out someone else's device");
  ok(await call(A, "DELETE", `/auth/sessions/${phone._id}`));
  assert.strictEqual((await call(second, "GET", "/auth/me")).status, 401, "removed device is signed out");
  assert.strictEqual((await call("", "POST", "/auth/refresh", {}, { Cookie: `access_token=${second}; csrf_token=x`, "X-CSRF-Token": "x" })).status, 401, "and cannot refresh its way back");
  ok(await call(A, "GET", "/auth/me"));

  // ---- a phone renews its expired token, a removed or browser one cannot
  const jwt = require("jsonwebtoken");
  const aged = (tok, hoursAgo) => {
    const { exp, iat, ...claims } = jwt.decode(tok);
    const now = Math.floor(Date.now() / 1000);
    return jwt.sign({ ...claims, ssa: now - hoursAgo * 3600, iat: now - 7200, exp: now - 3600 }, process.env.JWT_SECRET);
  };
  const app = ok(await call("", "POST", "/auth/login", { email: "o1@p.test", password: PW }, { "X-Device-Platform": "ios" })).token;
  const renewed = ok(await call(aged(app, 100), "POST", "/auth/refresh")).token;
  ok(await call(renewed, "GET", "/auth/me"));
  assert.strictEqual((await call(aged(app, 24 * 40), "POST", "/auth/refresh")).status, 401, "30-day ceiling");
  assert.strictEqual((await call(aged(A, 100), "POST", "/auth/refresh")).status, 401, "a browser session keeps the 24 h ceiling");
  assert.strictEqual((await call(aged(second, 1), "POST", "/auth/refresh")).status, 401, "removed device cannot renew");

  // ---- passkeys
  assert.strictEqual((await call(A, "POST", "/auth/passkeys/options", { currentPassword: "wrong" })).status, 400);
  let o = ok(await call(A, "POST", "/auth/passkeys/options", { currentPassword: PW }));
  assert.strictEqual((await call(B, "POST", "/auth/passkeys", { challengeToken: o.challengeToken, ...attest(o.challenge) })).status, 400, "challenge belongs to another account");
  assert.strictEqual((await call(o.challengeToken, "GET", "/auth/me")).status, 401, "challenge token is not an access token");
  ok(await call(A, "POST", "/auth/passkeys", { challengeToken: o.challengeToken, name: "Laptop", ...attest(o.challenge) }), 201);
  const signIn = async (opt) => {
    const q = ok(await call("", "POST", "/auth/passkey/options", {}));
    return call("", "POST", "/auth/passkey/verify", { challengeToken: q.challengeToken, ...assertion(q.challenge, opt) });
  };
  const pk = ok(await signIn()).token;
  ok(await call(pk, "GET", "/auth/me"));
  assert.strictEqual((await signIn({ count: 1 })).status, 401, "replayed counter (cloned key) refused");
  assert.strictEqual((await signIn({ count: 5, origin: "https://evil.test" })).status, 401, "phishing origin refused");
  assert.strictEqual((await signIn({ count: 5, flags: 0x01 })).status, 401, "no biometric/PIN check refused");
  const keys = ok(await call(A, "GET", "/auth/passkeys"));
  assert.ok(keys.length === 1 && keys[0].lastUsedAt && !keys[0].publicKey);
  ok(await call(A, "DELETE", `/auth/passkeys/${keys[0]._id}`));
  assert.strictEqual((await signIn({ count: 9 })).status, 401, "removed passkey refused");

  // ---- patient files are encrypted at rest and readable by their owner; old plaintext files still open
  const patient = ok(await call("", "POST", "/auth/register-patient", { clinicCode: slug, name: "Asha Rao", email: "asha@p.test", phone: "9811111111", password: "Zq4#Lm82Rt!v", dob: "1990-01-01", gender: "female", acceptTerms: true }), 201).token;
  await call(patient, "POST", "/legal/accept", {});
  const pdf = Buffer.from("%PDF-1.4 secret diagnosis");
  const routes = require("fs").readFileSync(require("path").join(__dirname, "../routes/patientPortalRoutes.js"), "utf8");
  const recPath = "/me" + routes.match(/["'](\/records?)["']/)[1];
  const rec = ok(await call(patient, "POST", recPath, { title: "Report", type: "lab_report", mimeType: "application/pdf", dataBase64: pdf.toString("base64") }), 201);
  const raw = await M("MedicalRecord").collection.findOne({ _id: new mongoose.Types.ObjectId(rec._id) });
  assert.ok(!Buffer.from(raw.data.buffer).includes("secret diagnosis"), "file is not readable in the database");
  const filePath = `${recPath}/${rec._id}${/records?\/:id\/(\w+)/.test(routes) ? "/" + routes.match(/records?\/:id\/(\w+)/)[1] : ""}`;
  assert.ok((await call(patient, "GET", filePath)).buf.equals(pdf), "owner gets the original file");
  await M("MedicalRecord").updateOne({ _id: rec._id }, { $set: { data: pdf } });
  assert.ok((await call(patient, "GET", filePath)).buf.equals(pdf), "old unencrypted file still opens");

  // ---- trash
  const P = await M("Patient").findOne({ "contact.email": "asha@p.test" });
  await M("Patient").collection.updateOne({ _id: P._id }, { $set: { legacyField: "kept" } });
  const before = await M("Patient").collection.findOne({ _id: P._id });
  ok(await call(A, "DELETE", `/patients/${P._id}`));
  assert.strictEqual(await M("Patient").countDocuments({ _id: P._id }), 0);
  let bin = ok(await call(A, "GET", "/trash"));
  assert.ok(bin.length === 1 && bin[0].label.includes("Asha Rao") && !bin[0].data, "listed without the record itself");
  assert.strictEqual(ok(await call(B, "GET", "/trash")).length, 0, "other clinic sees nothing");
  assert.strictEqual((await call(B, "POST", `/trash/${bin[0]._id}/restore`)).status, 404);
  assert.strictEqual((await call(patient, "GET", "/trash")).status, 403);
  await M("Tenant").updateOne({ slug }, { $set: { "limits.patientLimit": 1 } });
  await M("Patient").collection.insertOne({ ...before, _id: new mongoose.Types.ObjectId(), patientId: "NC-9", userId: null });
  assert.strictEqual((await call(A, "POST", `/trash/${bin[0]._id}/restore`)).status, 402, "plan cap holds on restore");
  await M("Tenant").updateOne({ slug }, { $set: { "limits.patientLimit": 0 } });
  ok(await call(A, "POST", `/trash/${bin[0]._id}/restore`));
  assert.deepStrictEqual(await M("Patient").collection.findOne({ _id: P._id }), before, "restored exactly as it was");
  assert.strictEqual(ok(await call(A, "GET", "/trash")).length, 0);

  // ---- appointment: restore takes its slot back, unless someone else has it now; both sides get an inbox row
  const doc = ok(await call(A, "POST", "/doctors", { firstName: "Dev", lastName: "Shah", contact: { phone: "9822222222", email: "dev@p.test" }, professionalDetails: { registrationNumber: "MH123", registrationCouncil: "MMC" }, consultation: { consultationFee: 500, consultationModes: ["in_person"], acceptingAppointments: true } }), 201);
  const docUser = await M("User").create({ name: "Dev Shah", email: "dev@p.test", phone: "9822222222", password: "Wd9!kfPq3#x", role: "doctor", tenantId: P.tenantId });
  await M("Doctor").updateOne({ _id: doc._id }, { $set: { userId: docUser._id, accountStatus: "active" } });
  const at = new Date(Date.now() + 2 * 86400000); at.setUTCMinutes(0, 0, 0);
  const bookIt = () => call(A, "POST", "/appointments", { patientId: P._id, doctorId: doc._id, scheduledAt: at, reason: "Check" });
  const ap = ok(await bookIt(), 201);
  assert.ok(await until(async () => (await M("Notification").countDocuments({ type: "appointment_confirmed" })) === 2), "patient and doctor are told");
  const inboxP = ok(await call(patient, "GET", "/notifications"));
  assert.ok(inboxP.unread === 1 && inboxP.items[0].link === "/my/appointments");
  ok(await call(patient, "POST", "/notifications/read", {}));
  assert.strictEqual(ok(await call(patient, "GET", "/notifications")).unread, 0);
  assert.strictEqual(await M("Notification").countDocuments({ userId: docUser._id, read: false }), 1, "only my own rows are marked");
  ok(await call(A, "DELETE", `/appointments/${ap._id}`));
  const [t1] = ok(await call(A, "GET", "/trash"));
  const other = ok(await bookIt(), 201);
  assert.strictEqual((await call(A, "POST", `/trash/${t1._id}/restore`)).status, 409, "slot taken meanwhile");
  ok(await call(A, "DELETE", `/appointments/${other._id}`));
  ok(await call(A, "POST", `/trash/${t1._id}/restore`));
  assert.strictEqual((await bookIt()).status, 409, "restored visit holds its slot again");

  // ---- announcements
  const dr = ok(await call("", "POST", "/auth/login", { email: "dev@p.test", password: "Wd9!kfPq3#x" })).token;
  await call(dr, "POST", "/legal/accept", {});
  const post = (b, who = A) => call(who, "POST", "/announcements", { title: "T", content: "C", ...b });
  assert.strictEqual((await post({}, dr)).status, 403, "only admins post");
  assert.strictEqual((await post({ audience: "roles", roles: ["patient"] })).status, 400);
  assert.strictEqual((await post({ expiryDate: "2020-01-01" })).status, 400);
  ok(await post({ title: "Staff only" }), 201);
  ok(await post({ title: "Holiday", audience: "patients" }), 201);
  const nurses = ok(await post({ title: "Nurses", audience: "roles", roles: ["nurse"] }), 201);
  const titles = async (t) => ok(await call(t, "GET", "/announcements")).map((a) => a.title).sort();
  assert.deepStrictEqual(await titles(dr), ["Staff only"]);
  assert.deepStrictEqual(await titles(patient), ["Holiday"]);
  assert.deepStrictEqual(await titles(B), []);
  assert.strictEqual((await call(dr, "POST", `/announcements/${nurses._id}/read`, {})).status, 404, "cannot touch a post you cannot see");
  const [mineA] = ok(await call(dr, "GET", "/announcements"));
  ok(await call(dr, "POST", `/announcements/${mineA._id}/read`, { acknowledge: true }));
  const adminView = ok(await call(A, "GET", "/announcements")).find((a) => a.title === "Staff only");
  assert.ok(adminView.readCount === 1 && adminView.ackCount === 1 && !adminView.readBy);
  assert.ok(await until(async () => (await M("Notification").countDocuments({ type: "announcement", userId: docUser._id })) === 1));

  // ---- support
  const tk = ok(await call(dr, "POST", "/support", { subject: "Printer", description: "Rx prints blank", priority: "high" }), 201);
  assert.ok(/^ND-/.test(tk.ticketNumber));
  assert.strictEqual(ok(await call(A, "GET", "/support")).length, 1, "admin follows the clinic's tickets");
  assert.strictEqual(ok(await call(B, "GET", "/support")).length, 0);
  assert.strictEqual((await call(patient, "GET", "/support")).status, 403);
  assert.strictEqual((await call("", "POST", `/support/webhook/${tk._id}`, { message: "x" })).status, 401);
  ok(await call("", "POST", `/support/webhook/${tk._id}`, { message: "Try now", status: "resolved" }, { "x-api-key": "parity-crm-key" }));
  const [seen] = ok(await call(dr, "GET", "/support"));
  assert.ok(seen.status === "resolved" && seen.replies[0].source === "platform");
  assert.strictEqual(ok(await call(dr, "POST", `/support/${tk._id}/reply`, { message: "Still blank" })).status, "in_progress");
  ok(await call(dr, "POST", `/support/${tk._id}/close`));
  assert.strictEqual((await call(dr, "POST", `/support/${tk._id}/reply`, { message: "hm" })).status, 409);

  console.log("PARITY OK");
  await rs.stop();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
