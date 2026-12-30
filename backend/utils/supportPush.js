// Pushes a support ticket (and later replies) to the agency dashboard's shared inbox. Best effort: no-ops when
// FINAL_PIXELATE_URL isn't set and never throws into the caller. NESTCARE_SECRET is the same key the dashboard
// already uses to call this backend (NESTCARE_CRM_SECRET there).
async function pushTicket(t, { clinic, by, reply } = {}) {
  const url = process.env.FINAL_PIXELATE_URL;
  const key = process.env.NESTCARE_SECRET;
  if (!url || !key) return;
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/api/nestdoc/support-tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key },
      body: JSON.stringify({
        nestdocTicketId: String(t._id),
        ticketNumber: t.ticketNumber,
        companyName: clinic,
        submittedBy: by,
        subject: t.subject,
        issueType: t.issueType,
        priority: t.priority,
        description: t.description,
        status: t.status === "open" ? "new" : t.status,
        createdAt: t.createdAt,
        ...(reply && { reply }),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.warn("[support] push failed", res.status);
  } catch (e) {
    console.warn("[support] push errored", e.message);
  }
}

module.exports = { pushTicket };
