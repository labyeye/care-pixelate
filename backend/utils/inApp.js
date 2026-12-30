// In-app inbox. Fire-and-forget: never throws and never needs awaiting, so it can't slow down or fail a request.
const Notification = require("../models/Notification");

/** payload: { tenantId, type, title, body?, link? } */
async function notify(userIds, payload) {
  try {
    const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (!ids.length || !payload?.tenantId) return;
    await Notification.insertMany(
      ids.map((userId) => ({ ...payload, userId })),
      { ordered: false },
    );
  } catch (e) {
    console.error("[inApp] failed:", e.message);
  }
}

module.exports = { notify };
