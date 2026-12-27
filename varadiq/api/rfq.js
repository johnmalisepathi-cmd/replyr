import { createClient } from "@supabase/supabase-js";
import { passedTwoStep, twoStepOn } from "./_lib/twoStep.js";
import { SITE } from "./_lib/watch.js";
import { mail } from "./_lib/mail.js";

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
//   accepted (customer)  { rfq }                     → emails VaradIQ and the winning workshop
//   pay      (customer)  { rfq }                     → Stripe Checkout link for the accepted offer (incl. GST)
//   asked    (workshop)  { rfq }                     → emails the customer and VaradIQ that there's a question
//   answered (customer/admin) { rfq }                → emails the invited workshops that there's an answer
//   stage    (workshop/admin) { rfq, stage }         → emails the customer at key stages

const LINK_SECONDS = 900;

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
  // Two-step sign-in: if this person turned it on, this sign-in must have passed the code.
  if (!passedTwoStep(who.user, token)) return res.status(401).json({ error: "mfa_required" });
  const uid = who.user.id;
  const { data: adminRow } = await db.from("admins").select("user_id").eq("user_id", uid).maybeSingle();
  // Admins can see every job and workshop, so admin powers need two-step sign-in turned on.
  if (adminRow && !twoStepOn(who.user) && ["quotefile", "invite", "release"].includes(body.action)) return res.status(403).json({ error: "admin_needs_two_step" });
  const admin = !!adminRow && twoStepOn(who.user);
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

      case "accepted": {
        const r = await getRfq(body.rfq);
        if (!r || r.user_id !== uid || r.status !== "awarded") return res.status(404).json({ error: "not_found" });
        const { data: q } = await db.from("supplier_quotes").select("*, suppliers(company, email)").eq("rfq_id", r.id).eq("status", "accepted").maybeSingle();
        await mail(adminEmail, `Offer accepted: ${r.ref} ${r.title}`, [
          ["Workshop", q?.suppliers?.company || "?"],
          ["Workshop price", q ? `$${q.total} ex GST` : "?"],
          ["Customer price", q ? `$${q.customer_price} ex GST` : "?"],
        ], ["Open in Admin →", `${SITE}/#/admin`]);
        if (q?.suppliers?.email) {
          await mail([q.suppliers.email], `You won ${r.ref}: ${r.title}`, [
            ["Job", `${r.ref} ${r.title}`],
            ["Your price", `$${q.total} ex GST`],
            ["Lead time", `${q.lead_days} working days`],
            ["Next", "VaradIQ confirms the order once the customer has paid. Please don't start before then."],
          ], ["Open the job →", `${SITE}/#/jobs`]);
        }
        return res.status(200).json({ ok: true });
      }

      case "pay": {
        const r = await getRfq(body.rfq);
        if (!r || r.user_id !== uid || r.status !== "awarded") return res.status(404).json({ error: "not_found" });
        if (r.paid_at) return res.status(200).json({ error: "already_paid" });
        if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: "payments_off" });
        const { data: q } = await db.from("supplier_quotes").select("customer_price").eq("rfq_id", r.id).eq("status", "accepted").maybeSingle();
        if (!q?.customer_price) return res.status(404).json({ error: "not_found" });
        const exGst = Math.round(Number(q.customer_price) * 100);
        const gst = Math.round(exGst * 0.1);
        const form = new URLSearchParams({
          mode: "payment",
          success_url: `${SITE}/#/my-quotes?paid=${r.id}`,
          cancel_url: `${SITE}/#/my-quotes`,
          customer_email: who.user.email,
          client_reference_id: r.id,
          "metadata[rfq_id]": r.id,
          "payment_intent_data[metadata][rfq_id]": r.id,
          "payment_intent_data[description]": `${r.ref} ${r.title}`.slice(0, 200),
          "line_items[0][quantity]": "1",
          "line_items[0][price_data][currency]": "aud",
          "line_items[0][price_data][unit_amount]": String(exGst),
          "line_items[0][price_data][product_data][name]": `${r.ref} ${r.title}`.slice(0, 200),
          "line_items[0][price_data][product_data][description]": "Fabricated parts as quoted, ex GST",
          "line_items[1][quantity]": "1",
          "line_items[1][price_data][currency]": "aud",
          "line_items[1][price_data][unit_amount]": String(gst),
          "line_items[1][price_data][product_data][name]": "GST (10%)",
        });
        const sr = await fetch("https://api.stripe.com/v1/checkout/sessions", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `pay-${r.id}-${exGst}-${new Date().toISOString().slice(0, 13)}` },
          body: form,
        });
        const session = await sr.json();
        if (!sr.ok) {
          console.error("rfq pay: stripe", sr.status, session?.error?.message);
          return res.status(502).json({ error: "stripe" });
        }
        await db.from("rfqs").update({ stripe_session: session.id }).eq("id", r.id);
        return res.status(200).json({ url: session.url });
      }

      case "asked": {
        const r = await getRfq(body.rfq);
        const sup = await mySupplier();
        if (!r || !sup || !(await invited(r.id, sup.id))) return res.status(404).json({ error: "not_found" });
        const { data: cust } = await db.auth.admin.getUserById(r.user_id);
        const lines = [["Job", `${r.ref} ${r.title}`], ["From", "A workshop quoting your job (names stay private)"]];
        if (cust?.user?.email) await mail([cust.user.email], `A workshop has a question: ${r.ref}`, lines, ["Answer it →", `${SITE}/#/my-quotes`]);
        await mail(adminEmail, `Question on ${r.ref} from ${sup.company}`, lines, ["Open in Admin →", `${SITE}/#/admin`]);
        return res.status(200).json({ ok: true });
      }

      case "answered": {
        const r = await getRfq(body.rfq);
        if (!r || !(admin || r.user_id === uid)) return res.status(404).json({ error: "not_found" });
        const { data: inv } = await db.from("rfq_invites").select("suppliers(email)").eq("rfq_id", r.id);
        const to = (inv || []).map((i) => i.suppliers?.email).filter(Boolean);
        for (const email of to) {
          await mail([email], `Answer posted: ${r.ref} ${r.title}`, [["Job", `${r.ref} ${r.title}`], ["Note", "Every workshop quoting this job sees the same answers."]], ["Read it →", `${SITE}/#/jobs`]);
        }
        return res.status(200).json({ ok: true, emailed: to.length });
      }

      case "stage": {
        const r = await getRfq(body.rfq);
        if (!r || r.status !== "awarded") return res.status(404).json({ error: "not_found" });
        const sup = await mySupplier();
        const { data: q } = sup ? await db.from("supplier_quotes").select("id").eq("rfq_id", r.id).eq("supplier_id", sup.id).eq("status", "accepted").maybeSingle() : { data: null };
        if (!q && !admin) return res.status(404).json({ error: "not_found" });
        const KEY = { ready: "Ready for dispatch", dispatched: "Dispatched", delivered: "Delivered" };
        if (!KEY[body.stage]) return res.status(200).json({ ok: true, emailed: false });
        const { data: cust } = await db.auth.admin.getUserById(r.user_id);
        if (cust?.user?.email) {
          await mail([cust.user.email], `${KEY[body.stage]}: ${r.ref} ${r.title}`, [["Job", `${r.ref} ${r.title}`], ["Status", KEY[body.stage]]], ["Track your job →", `${SITE}/#/my-quotes`]);
        }
        return res.status(200).json({ ok: true, emailed: true });
      }

      default:
        return res.status(400).json({ error: "bad_request" });
    }
  } catch (e) {
    console.error("rfq:", e?.message || e);
    return res.status(500).json({ error: "server" });
  }
}
