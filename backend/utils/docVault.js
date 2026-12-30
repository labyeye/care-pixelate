// At-rest encryption for patient-uploaded files (MedicalRecord.data): "NDOCENC1" | iv(12) | tag(16) | ciphertext.
// Files saved before this existed have no prefix and are still readable; scripts/encrypt-records.js converts them.
const crypto = require("crypto");

const MAGIC = Buffer.from("NDOCENC1");

// scrypt is deliberately slow, so each secret is derived once per process.
const derived = new Map();
const deriveKey = (secret) => {
  if (!derived.has(secret)) derived.set(secret, crypto.scryptSync(secret, "nestdoc-doc-vault", 32));
  return derived.get(secret);
};
// ponytail: changing DOC_ENC_KEY after files were sealed with it makes them unreadable; add a key-id byte if rotation is needed.
const key = () => deriveKey(process.env.DOC_ENC_KEY || process.env.JWT_SECRET);

const isEncrypted = (buf) => buf.length >= MAGIC.length + 28 && buf.subarray(0, MAGIC.length).equals(MAGIC);

function encryptBuffer(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), ct]);
}

function decryptBuffer(input) {
  const buf = Buffer.from(input);
  if (!isEncrypted(buf)) return buf;
  const o = MAGIC.length;
  const open = (k) => {
    const d = crypto.createDecipheriv("aes-256-gcm", k, buf.subarray(o, o + 12));
    d.setAuthTag(buf.subarray(o + 12, o + 28));
    return Buffer.concat([d.update(buf.subarray(o + 28)), d.final()]);
  };
  try {
    return open(key());
  } catch (e) {
    // Sealed with the JWT_SECRET-derived key before DOC_ENC_KEY was set.
    if (!process.env.DOC_ENC_KEY) throw e;
    return open(deriveKey(process.env.JWT_SECRET));
  }
}

module.exports = { encryptBuffer, decryptBuffer, isEncrypted };
