import { createClient } from "@supabase/supabase-js";
import { passedTwoStep } from "./_lib/twoStep.js";
import { SITE } from "./_lib/watch.js";

// Emails the VaradIQ team when someone joins as a workshop or sends a quote
// request. The website calls this right after saving, with the person's own
// sign-in token; the server checks the row is really theirs before emailing.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST" });
  }
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !process.env.VITE_SUPABASE_URL || !process.env.RESEND_API_KEY) return res.status(500).json({ error: "not_configured" });
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const { kind, id } = req.body || {};
  if (!token || !["supplier", "request"].includes(kind) || typeof id !== "string") return res.status(400).json({ error: "bad_request" });

  const db = createClient(process.env.VITE_SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: who, error: authError } = await db.auth.getUser(token);
  if (authError || !who?.user) return res.status(401).json({ error: "signin" });
  if (!passedTwoStep(who.user, token)) return res.status(401).json({ error: "mfa_required" });

  const table = kind === "supplier" ? "suppliers" : "quote_requests";
  const { data: row, error } = await db.from(table).select("*").eq("id", id).maybeSingle();
  if (error || !row || row.user_id !== who.user.id) return res.status(404).json({ error: "not_found" });

  const lines =
    kind === "supplier"
      ? [
          ["Company", row.company],
          ["Contact", `${row.contact_name} · ${row.phone || ""} · ${row.email}`],
          ["Location", `${row.suburb} ${row.state || ""} ${row.postcode || ""}`],
          ["Processes", (row.processes || []).join(", ")],
          ["Materials", (row.materials || []).join(", ")],
          ["Max thickness / size", `${row.max_thickness_mm ?? "?"} mm · ${row.max_size || "?"}`],
        ]
      : [
          ["Job", row.title],
          ["From", `${row.contact_name || ""} · ${who.user.email} · ${row.contact_phone || ""}`],
          ["Quantity", row.quantity],
          ["Material / finish", `${row.material || "?"} · ${row.finish || "?"}`],
          ["Needed by", row.needed_by || "not given"],
          ["Deliver to", row.delivery_suburb],
          ["Files", (row.files || []).map((f) => f.name).join(", ")],
        ];
  const subject = kind === "supplier" ? `New workshop to review: ${row.company}` : `New quote request: ${row.title}`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;max-width:560px">
    <h2 style="margin:0 0 12px">${esc(subject)}</h2>
    <table style="border-collapse:collapse;font-size:14px">${lines.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${esc(v)}</td></tr>`).join("")}</table>
    ${row.description || row.notes ? `<p style="white-space:pre-wrap;background:#f1f5f9;padding:12px;border-radius:8px;font-size:14px">${esc(row.description || row.notes)}</p>` : ""}
    <p><a href="${SITE}/#/admin" style="display:inline-block;background:#10b981;color:#fff;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:10px">Open the admin page →</a></p>
  </div>`;

  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.ALERTS_FROM || "VaradIQ <alerts@varadiq.com>",
      to: [process.env.ADMIN_EMAIL || "hello@varadiq.com"],
      reply_to: kind === "supplier" ? row.email : who.user.email,
      subject,
      html,
    }),
  });
  if (!sent.ok) {
    console.error("notify: email failed", sent.status, (await sent.text()).slice(0, 200));
    return res.status(502).json({ error: "email_failed" });
  }
  return res.status(200).json({ ok: true });
}
