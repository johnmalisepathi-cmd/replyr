import { createClient } from "@supabase/supabase-js";
import { SITE } from "./_lib/watch.js";

// Request for quote, server side. VaradIQ stays in the middle: workshops never
// get the customer's details, customers never get the workshop's.
//
// POST { action, ... } with the person's own sign-in token:
//   new      (customer)  { rfq }                     → emails VaradIQ about a new RFQ
//   files    (workshop)  { rfq }                     → short download links for the job's files
//   quoted   (workshop)  { rfq }                     → emails VaradIQ that a quote came in
//   quotefile(admin)     { path }                    → short link to a workshop's uploaded quote
//   invite   (admin)     { rfq, suppliers: [ids] }   → sends the job to workshops, emails them
//   release  (admin)     { rfq, offers: [{ id, price }] } → releases offers to the customer, emails them

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LINK_SECONDS = 900;

const mail = async (to, subject, lines, button, replyTo) => {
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

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST" });
  }
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !process.env.VITE_SUPABASE_URL) return res.status(500).json({ error: "not_configured" });
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const body = req.body || {};
  if (!token || typeof body.action !== "string") return res.status(400).json({ error: "bad_request" });

  const db = createClient(process.env.VITE_SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: who, error: authError } = await db.auth.getUser(token);
  if (authError || !who?.user) return res.status(401).json({ error: "signin" });
  const uid = who.user.id;
  const { data: adminRow } = await db.from("admins").select("user_id").eq("user_id", uid).maybeSingle();
  const admin = !!adminRow;
  const adminEmail = [process.env.ADMIN_EMAIL || "hello@varadiq.com"];

  const getRfq = async (id) => {
    if (typeof id !== "string") return null;
    const { data } = await db.from("rfqs").select("*").eq("id", id).maybeSingle();
    return data;
  };
  const mySupplier = async () => {
    const { data } = await db.from("suppliers").select("*").eq("user_id", uid).eq("status", "verified").maybeSingle();
    return data;
  };
  const invited = async (rfqId, supplierId) => {
    const { data } = await db.from("rfq_invites").select("rfq_id").eq("rfq_id", rfqId).eq("supplier_id", supplierId).maybeSingle();
    return !!data;
  };

  try {
    switch (body.action) {
      case "new": {
        const r = await getRfq(body.rfq);
        if (!r || r.user_id !== uid) return res.status(404).json({ error: "not_found" });
        const { count } = await db.from("rfq_parts").select("id", { count: "exact", head: true }).eq("rfq_id", r.id);
        await mail(adminEmail, `New request for quote: ${r.ref} ${r.title}`, [
          ["Customer", who.user.email],
          ["Parts", `${count ?? "?"} lines · ${Math.round(r.total_kg || 0).toLocaleString("en-AU")} kg`],
          ["Processes", (r.processes || []).join(", ")],
          ["Needed by", r.needed_by || "not given"],
          ["Deliver to", `${r.delivery_suburb || ""} ${r.delivery_state || ""}`],
        ], ["Review and send to workshops →", `${SITE}/#/admin`], who.user.email);
        return res.status(200).json({ ok: true });
      }

      case "files": {
        const r = await getRfq(body.rfq);
        const s = await mySupplier();
        if (!r || !s || r.status === "cancelled" || !(await invited(r.id, s.id))) return res.status(404).json({ error: "not_found" });
        const { data: parts } = await db.from("rfq_parts").select("id, mark, files").eq("rfq_id", r.id).order("line");
        const files = [];
        for (const p of parts || []) {
          for (const f of p.files || []) {
            const { data } = await db.storage.from("rfq-files").createSignedUrl(f.path, LINK_SECONDS, { download: f.name });
            if (data?.signedUrl) files.push({ part_id: p.id, mark: p.mark, name: f.name, type: f.type, url: data.signedUrl });
          }
        }
        await db.from("rfq_invites").update({ viewed_at: new Date().toISOString() }).eq("rfq_id", r.id).eq("supplier_id", s.id).is("viewed_at", null);
        return res.status(200).json({ files });
      }

      case "quoted": {
        const r = await getRfq(body.rfq);
        const s = await mySupplier();
        if (!r || !s) return res.status(404).json({ error: "not_found" });
        const { data: q } = await db.from("supplier_quotes").select("*").eq("rfq_id", r.id).eq("supplier_id", s.id).maybeSingle();
        if (!q) return res.status(404).json({ error: "not_found" });
        await mail(adminEmail, `Quote received: ${r.ref} from ${s.company}`, [
          ["Job", `${r.ref} ${r.title}`],
          ["Workshop", `${s.company} (${s.suburb} ${s.state || ""})`],
          ["Total (ex GST)", `$${Number(q.total).toLocaleString("en-AU", { minimumFractionDigits: 2 })}`],
          ["Lead time", `${q.lead_days} days`],
          ["How", { online: "Priced in VaradIQ", spreadsheet: "Filled-in spreadsheet", own_pdf: "Their own quote PDF" }[q.method]],
        ], ["Review quotes →", `${SITE}/#/admin`], s.email);
        return res.status(200).json({ ok: true });
      }

      case "quotefile": {
        if (!admin || typeof body.path !== "string") return res.status(403).json({ error: "forbidden" });
        const { data, error } = await db.storage.from("quote-files").createSignedUrl(body.path, LINK_SECONDS, { download: true });
        if (error) return res.status(404).json({ error: "not_found" });
        return res.status(200).json({ url: data.signedUrl });
      }

      case "invite": {
        if (!admin) return res.status(403).json({ error: "forbidden" });
        const r = await getRfq(body.rfq);
        const ids = Array.isArray(body.suppliers) ? body.suppliers.filter((x) => typeof x === "string").slice(0, 50) : [];
        if (!r || !ids.length) return res.status(400).json({ error: "bad_request" });
        const { data: sups } = await db.from("suppliers").select("id, company, email").in("id", ids).eq("status", "verified");
        if (!sups?.length) return res.status(400).json({ error: "no_verified_workshops" });
        const { error } = await db.from("rfq_invites").upsert(sups.map((s) => ({ rfq_id: r.id, supplier_id: s.id })), { onConflict: "rfq_id,supplier_id", ignoreDuplicates: true });
        if (error) throw error;
        const patch = { status: r.status === "review" ? "open" : r.status, updated_at: new Date().toISOString() };
        if (body.quoteDue) patch.quote_due = body.quoteDue;
        await db.from("rfqs").update(patch).eq("id", r.id);
        let sent = 0;
        for (const s of sups) {
          const ok = await mail([s.email], `New job to quote: ${r.ref} ${r.title}`, [
            ["Job", `${r.ref} ${r.title}`],
            ["Processes", (r.processes || []).join(", ")],
            ["Total weight", `${Math.round(r.total_kg || 0).toLocaleString("en-AU")} kg`],
            ["Needed by", r.needed_by || "not given"],
            ["Quotes due", body.quoteDue || r.quote_due || "as soon as you can"],
            ["Deliver to", `${r.delivery_suburb || ""} ${r.delivery_state || ""}`],
          ], ["Open the job and download the package →", `${SITE}/#/jobs`]);
          if (ok) sent += 1;
        }
        return res.status(200).json({ ok: true, invited: sups.length, emailed: sent });
      }

      case "release": {
        if (!admin) return res.status(403).json({ error: "forbidden" });
        const r = await getRfq(body.rfq);
        const offers = Array.isArray(body.offers) ? body.offers.filter((o) => typeof o?.id === "string" && Number(o.price) > 0) : [];
        if (!r || !offers.length) return res.status(400).json({ error: "bad_request" });
        for (const o of offers) {
          const { error } = await db.from("supplier_quotes").update({ status: "released", customer_price: Math.round(Number(o.price) * 100) / 100 }).eq("id", o.id).eq("rfq_id", r.id);
          if (error) throw error;
        }
        await db.from("rfqs").update({ status: "offers", updated_at: new Date().toISOString() }).eq("id", r.id);
        const { data: cust } = await db.auth.admin.getUserById(r.user_id);
        if (cust?.user?.email) {
          await mail([cust.user.email], `Your quotes are ready: ${r.ref} ${r.title}`, [
            ["Job", `${r.ref} ${r.title}`],
            ["Offers", `${offers.length} from verified workshops`],
            ["Lowest", `$${Math.min(...offers.map((o) => Number(o.price))).toLocaleString("en-AU", { minimumFractionDigits: 2 })} ex GST`],
          ], ["Compare offers →", `${SITE}/#/my-quotes`]);
        }
        return res.status(200).json({ ok: true });
      }

      default:
        return res.status(400).json({ error: "bad_request" });
    }
  } catch (e) {
    console.error("rfq:", e?.message || e);
    return res.status(500).json({ error: "server" });
  }
}
