const crypto = require("crypto");
const asyncHandler = require("express-async-handler");
const User = require("../models/User");
const NestoGrant = require("../models/NestoGrant");
const terms = require("./terms");
const { protect } = require("../middleware/auth");

// Lets a signed-in person connect Nesto (AI assistant) with one Allow click. Nesto never sees their password.
// Same file as in NestLeads; only `accountOf` differs, in routes/nestoRoutes.js.
// The token is random text, not a JWT, so `protect` rejects it: it opens nothing except /api/nesto.
const CODE_MS = 60 * 1000;
const TOKEN_MS = 30 * 24 * 3600 * 1000;
const RANDOM = /^[A-Za-z0-9_-]{43}$/; // 32 bytes, base64url
const hash = (v) => crypto.createHash("sha256").update(v).digest("base64url");
const random = () => crypto.randomBytes(32).toString("base64url");
const nestoUrl = () => (process.env.NESTO_URL || "").trim().replace(/\/+$/, "");

const fail = (res, status, message) => {
  res.status(status);
  throw new Error(message);
};

// accountOf(user, res) returns { name, role, company } or refuses with fail() when the company may not use the product.
function mount(router, accountOf) {
  // Off until NESTO_URL is set on the server.
  router.use((req, res, next) =>
    nestoUrl()
      ? next()
      : res.status(404).json({ success: false, message: "Not found" }),
  );

  router.post(
    "/authorize",
    protect,
    asyncHandler(async (req, res) => {
      const { challenge, state } = req.body || {};
      if (!RANDOM.test(String(challenge)) || !RANDOM.test(String(state)))
        fail(res, 400, "This link is not valid. Start again from Nesto.");
      await accountOf(req.user, res);
      const code = random();
      await NestoGrant.create({
        user: req.user._id,
        tokenVersion: req.user.tokenVersion || 0,
        codeHash: hash(code),
        challenge,
        expiresAt: new Date(Date.now() + CODE_MS),
      });
      // Always our own Nesto address, never one from the request. After "#", so it stays out of server logs.
      res.json({
        success: true,
        data: {
          redirect: `${nestoUrl()}/connect/callback#code=${code}&state=${state}`,
        },
      });
    }),
  );

  router.post(
    "/token",
    asyncHandler(async (req, res) => {
      const { code, verifier } = req.body || {};
      const bad = "This link has expired. Connect again from Nesto.";
      if (!RANDOM.test(String(code)) || !RANDOM.test(String(verifier)))
        fail(res, 400, bad);
      // Deleted first, so a code works once even when two requests race or the verifier is wrong.
      const grant = await NestoGrant.findOneAndDelete({ codeHash: hash(code) });
      if (
        !grant ||
        grant.expiresAt < new Date() ||
        grant.challenge !== hash(verifier)
      )
        fail(res, 400, bad);
      const token = random();
      const expiresAt = new Date(Date.now() + TOKEN_MS);
      await NestoGrant.create({
        user: grant.user,
        tokenVersion: grant.tokenVersion,
        tokenHash: hash(token),
        expiresAt,
      });
      res.json({ success: true, data: { token, expiresAt } });
    }),
  );

  // Everything below needs a connection token. The person is loaded again each time, so a changed role,
  // a disabled login or an ended plan counts at once.
  router.use(
    asyncHandler(async (req, res, next) => {
      const token = (req.headers.authorization || "").replace(/^Bearer /, "");
      const grant =
        RANDOM.test(token) &&
        (await NestoGrant.findOne({
          tokenHash: hash(token),
          expiresAt: { $gt: new Date() },
        }).lean());
      const user = grant && (await User.findById(grant.user).select("-password"));
      if (
        !user ||
        user.status === "inactive" ||
        (user.tokenVersion || 0) !== grant.tokenVersion
      )
        fail(res, 401, "Not connected");
      req.user = user;
      req.nestoGrant = grant._id;
      next();
    }),
  );

  // Works for a person who may no longer read, so it comes before the checks below.
  router.post(
    "/disconnect",
    asyncHandler(async (req, res) => {
      await NestoGrant.deleteOne({ _id: req.nestoGrant });
      res.json({ success: true });
    }),
  );

  router.use(
    asyncHandler(async (req, res, next) => {
      if (terms.blocks(req)) return terms.refuse(res);
      req.account = await accountOf(req.user, res);
      next();
    }),
  );

  router.get("/me", (req, res) =>
    res.json({ success: true, data: req.account }),
  );
}

module.exports = { mount, fail };
