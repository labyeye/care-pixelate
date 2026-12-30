// Encrypts patient files that were uploaded before at-rest encryption existed.
//   node scripts/encrypt-records.js          -> only counts them (changes nothing)
//   node scripts/encrypt-records.js --apply  -> encrypts them, verifying each one before it is saved
// Set DOC_ENC_KEY first and back the database up: without that key the files cannot be opened again.
require("dotenv").config();
const mongoose = require("mongoose");
const { MedicalRecord } = require("../models/PatientData");
const { encryptBuffer, decryptBuffer, isEncrypted } = require("../utils/docVault");

(async () => {
  const apply = process.argv.includes("--apply");
  if (apply && !process.env.DOC_ENC_KEY) throw new Error("Set DOC_ENC_KEY before running with --apply");
  await mongoose.connect(process.env.MONGO_URI);
  let plain = 0, done = 0;
  for await (const r of MedicalRecord.find().select("+data").cursor()) {
    const buf = Buffer.from(r.data);
    if (isEncrypted(buf)) continue;
    plain++;
    if (!apply) continue;
    const sealed = encryptBuffer(buf);
    if (!decryptBuffer(sealed).equals(buf)) throw new Error(`Verification failed for ${r._id}, nothing written for it`);
    await MedicalRecord.updateOne({ _id: r._id }, { $set: { data: sealed } });
    done++;
  }
  console.log(apply ? `Encrypted ${done} file(s).` : `${plain} file(s) are not encrypted yet. Run with --apply to encrypt.`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
