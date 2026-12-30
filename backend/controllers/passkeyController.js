// Sign in with fingerprint / Face ID / screen lock (WebAuthn), plus the list of signed-in devices.
const asyncHandler = require("express-async-handler");
const jwt = require("jsonwebtoken");
const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require("@simplewebauthn/server");
const User = require("../models/User");
const Session = require("../models/Session");
const { sendSecurityAlertEmail } = require("../utils/notify");
const { describeDevice } = require("../utils/devices");
const { sendSession, assertActive, clearAuthCookies } = require("./authController");

const ORIGINS = [process.env.CLIENT_URL || "http://localhost:8080", process.env.PASSKEY_ORIGINS || ""]
  .join(",")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
// The passkey is bound to this domain: the web app's host, or a parent of it.
const RP_ID = process.env.PASSKEY_RP_ID || new URL(ORIGINS[0]).hostname;
const MAX_PASSKEYS = 10;

const fail = (res, code, msg) => {
  res.status(code);
  throw new Error(msg);
};

// Challenges are stateless: a short-lived signed token the client echoes back. Its own secret, so `protect` can
// never take one for an access token.
const secret = () => `${process.env.JWT_SECRET}:passkey`;
const signChallenge = (challenge, purpose, uid) =>
  jwt.sign({ challenge, purpose, uid }, secret(), { expiresIn: "5m", algorithm: "HS256" });
const readChallenge = (res, token, purpose) => {
  try {
    const p = jwt.verify(String(token || ""), secret(), { algorithms: ["HS256"] });
    if (p.purpose === purpose) return p;
  } catch {
    /* fall through */
  }
  fail(res, 400, "Passkey request expired. Please try again.");
};

// POST /auth/passkeys/options { currentPassword } — the password is asked again so a stolen session can't plant
// a permanent way in.
const registerOptions = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("+password +passkeys");
  if (!req.body?.currentPassword || !(await user.matchPassword(String(req.body.currentPassword))))
    fail(res, 400, "Password is incorrect");
  if (user.passkeys.length >= MAX_PASSKEYS) fail(res, 400, `You can add up to ${MAX_PASSKEYS} passkeys. Remove one first.`);
  const options = await generateRegistrationOptions({
    rpName: "NestDoc",
    rpID: RP_ID,
    userName: user.email,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(String(user._id)),
    attestationType: "none",
    excludeCredentials: user.passkeys.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  res.json({ success: true, data: { ...options, challengeToken: signChallenge(options.challenge, "register", user._id) } });
});

// POST /auth/passkeys { challengeToken, name, ...attestation }
const registerVerify = asyncHandler(async (req, res) => {
  const { challengeToken, name, ...credential } = req.body;
  const c = readChallenge(res, challengeToken, "register");
  if (String(c.uid) !== String(req.user._id)) fail(res, 400, "Passkey request does not match this account");
  let v;
  try {
    v = await verifyRegistrationResponse({
      response: credential,
      expectedChallenge: c.challenge,
      expectedOrigin: ORIGINS,
      expectedRPID: RP_ID,
      requireUserVerification: true,
    });
  } catch (e) {
    console.error("[Passkey] registration verify failed:", e.message);
  }
  if (!v?.verified) fail(res, 400, "Passkey could not be verified");
  const { credential: cred } = v.registrationInfo;
  if (await User.exists({ "passkeys.credentialId": cred.id })) fail(res, 409, "This passkey is already registered");
  await User.updateOne(
    { _id: req.user._id },
    {
      $push: {
        passkeys: {
          credentialId: cred.id,
          publicKey: Buffer.from(cred.publicKey).toString("base64url"),
          counter: cred.counter,
          transports: cred.transports || [],
          name: String(name || "").trim().slice(0, 60) || describeDevice(req).deviceName,
        },
      },
    },
  );
  sendSecurityAlertEmail({ to: req.user.email, name: req.user.name, what: "A passkey was added to your NestDoc account." }).catch(() => {});
  res.status(201).json({ success: true, data: {} });
});

const listPasskeys = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("+passkeys");
  res.json({
    success: true,
    data: user.passkeys.map((p) => ({ _id: p._id, name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt || null })),
  });
});

const deletePasskey = asyncHandler(async (req, res) => {
  const r = await User.updateOne({ _id: req.user._id, "passkeys._id": req.params.id }, { $pull: { passkeys: { _id: req.params.id } } });
  if (!r.matchedCount) fail(res, 404, "Passkey not found");
  res.json({ success: true, data: {} });
});

// Discoverable credentials: no email needed, the passkey identifies the user.
const loginOptions = asyncHandler(async (req, res) => {
  const options = await generateAuthenticationOptions({ rpID: RP_ID, userVerification: "required" });
  res.json({ success: true, data: { ...options, challengeToken: signChallenge(options.challenge, "login") } });
});

// Possession of the device + its biometric/PIN is already two factors, so TOTP isn't asked again.
const loginVerify = asyncHandler(async (req, res) => {
  const { challengeToken, ...assertion } = req.body;
  const c = readChallenge(res, challengeToken, "login");
  if (typeof assertion.id !== "string") fail(res, 400, "Invalid passkey response");
  const user = await User.findOne({ "passkeys.credentialId": assertion.id }).select("+passkeys");
  const stored = user?.passkeys.find((p) => p.credentialId === assertion.id);
  if (!stored) fail(res, 401, "Passkey not recognised. Sign in another way.");
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response: assertion,
      expectedChallenge: c.challenge,
      expectedOrigin: ORIGINS,
      expectedRPID: RP_ID,
      requireUserVerification: true,
      credential: {
        id: stored.credentialId,
        publicKey: Buffer.from(stored.publicKey, "base64url"),
        counter: stored.counter,
        transports: stored.transports,
      },
    });
  } catch (e) {
    console.error("[Passkey] assertion verify failed:", e.message);
  }
  if (!v?.verified) fail(res, 401, "Passkey verification failed");
  assertActive(res, user);
  await User.updateOne(
    { _id: user._id, "passkeys._id": stored._id },
    {
      $set: { "passkeys.$.counter": v.authenticationInfo.newCounter, "passkeys.$.lastUsedAt": new Date(), failedLogins: 0 },
      $unset: { lockUntil: 1 },
    },
  );
  await sendSession(req, res, user);
});

// ---- signed-in devices ----
const mine = (req) => ({ userId: req.user._id, tv: req.user.tokenVersion || 0 });

const listSessions = asyncHandler(async (req, res) => {
  const rows = await Session.find(mine(req)).sort({ lastActiveAt: -1 }).limit(50);
  res.json({
    success: true,
    data: rows.map((s) => ({
      _id: s._id,
      deviceName: s.deviceName,
      platform: s.platform,
      ip: s.ip,
      lastActiveAt: s.lastActiveAt,
      createdAt: s.createdAt,
      current: String(s._id) === req.sessionId,
    })),
  });
});

const removeSession = asyncHandler(async (req, res) => {
  const gone = await Session.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!gone) fail(res, 404, "Device not found");
  if (String(gone._id) === req.sessionId) clearAuthCookies(res);
  res.json({ success: true, data: {} });
});

module.exports = {
  registerOptions,
  registerVerify,
  listPasskeys,
  deletePasskey,
  loginOptions,
  loginVerify,
  listSessions,
  removeSession,
};
