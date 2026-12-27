// Branded VaradIQ emails through Resend (shared by the quote and payment endpoints).
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const mail = async (to, subject, lines, button, replyTo) => {
  if (!process.env.RESEND_API_KEY || !to?.length) return false;
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;max-width:560px">
    <p style="font-size:22px;font-weight:800;margin:0 0 16px">Varad<span style="color:#10b981">IQ</span></p>
    <h2 style="margin:0 0 12px;font-size:18px">${esc(subject)}</h2>
    <table style="border-collapse:collapse;font-size:14px">${lines.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${esc(v)}</td></tr>`).join("")}</table>
    ${button ? `<p style="margin-top:18px"><a href="${button[1]}" style="display:inline-block;background:#10b981;color:#fff;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:10px">${esc(button[0])}</a></p>` : ""}
  </div>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.ALERTS_FROM || "VaradIQ <alerts@varadiq.com>", to, subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!r.ok) console.error("rfq: email failed", r.status, (await r.text()).slice(0, 200));
  return r.ok;
};

