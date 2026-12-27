import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { SITE } from "./_lib/watch.js";
import { mail } from "./_lib/mail.js";

// Stripe tells VaradIQ when a customer has paid. Only this endpoint (with the secret
// key) marks a job paid; it checks Stripe's signature first.
// Stripe Dashboard → Developers → Webhooks → endpoint https://www.varadiq.com/api/stripe-webhook,
// event checkout.session.completed. Its signing secret goes in Vercel as STRIPE_WEBHOOK_SECRET.

export const config = { api: { bodyParser: false } };

const raw = async (req) => {
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
  return Buffer.concat(chunks);
};

/** True when the Stripe-Signature header matches the body (and is under 5 minutes old). */
export function verify(body, header, secret, now = Date.now() / 1000) {
  const parts = Object.fromEntries(String(header || "").split(",").map((kv) => kv.split("=")).filter((kv) => kv.length === 2 && kv[0] !== "v1"));
  const sigs = String(header || "").split(",").filter((kv) => kv.startsWith("v1=")).map((kv) => kv.slice(3));
  const t = Number(parts.t);
  if (!t || !sigs.length || Math.abs(now - t) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${body.toString("utf8")}`).digest("hex");
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !key) return res.status(500).json({ error: "not_configured" });
  const body = await raw(req);
  if (!verify(body, req.headers["stripe-signature"], secret)) return res.status(400).json({ error: "bad_signature" });

  const event = JSON.parse(body.toString("utf8"));
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") return res.status(200).json({ ok: true, ignored: event.type });
  const s = event.data?.object || {};
  if (s.payment_status !== "paid") return res.status(200).json({ ok: true, pending: true });
  const rfqId = s.metadata?.rfq_id;
  if (!rfqId) return res.status(200).json({ ok: true, ignored: "no_rfq" });

  const db = createClient(process.env.VITE_SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: r } = await db.from("rfqs").select("*").eq("id", rfqId).maybeSingle();
  if (!r) return res.status(200).json({ ok: true, ignored: "unknown_rfq" });
  if (r.paid_at) return res.status(200).json({ ok: true, already: true });
  const amount = (s.amount_total || 0) / 100;
  await db.from("rfqs").update({ paid_at: new Date().toISOString(), amount_paid: amount, stripe_session: s.id, updated_at: new Date().toISOString() }).eq("id", rfqId);

  const { data: q } = await db.from("supplier_quotes").select("total, lead_days, suppliers(company, email)").eq("rfq_id", rfqId).eq("status", "accepted").maybeSingle();
  await mail([process.env.ADMIN_EMAIL || "hello@varadiq.com"], `Paid: ${r.ref} ${r.title}`, [
    ["Customer paid", `$${amount.toLocaleString("en-AU", { minimumFractionDigits: 2 })} incl. GST`],
    ["Workshop", q?.suppliers?.company || "?"],
    ["Pay the workshop", q ? `$${q.total} ex GST after delivery` : "?"],
  ], ["Open in Admin →", `${SITE}/#/admin`]);
  if (q?.suppliers?.email) {
    await mail([q.suppliers.email], `Confirmed, please start: ${r.ref} ${r.title}`, [
      ["Job", `${r.ref} ${r.title}`],
      ["Order value", `$${q.total} ex GST`],
      ["Lead time", `${q.lead_days} working days`],
      ["Updates", "Move parts through the stages on your Jobs page so the customer can follow along."],
    ], ["Open the job →", `${SITE}/#/jobs`]);
  }
  return res.status(200).json({ ok: true });
}
