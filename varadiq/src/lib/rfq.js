import { supabase } from "./cloud.js";

// Request for quote (RFQ), client side. Tables and rules: supabase/rfq.sql.
// Server actions (emails, workshop file links, admin invites): api/rfq.js.

export const RFQ_STATUS = {
  review: ["VaradIQ is checking your request", "amber"],
  open: ["With workshops for pricing", "blue"],
  offers: ["Offers ready to compare", "teal"],
  awarded: ["Offer accepted", "teal"],
  cancelled: ["Cancelled", "grey"],
};
export const QUOTE_STATUS = {
  submitted: "Sent to VaradIQ",
  released: "Sent to the customer",
  accepted: "Accepted: you won this job",
  not_selected: "Not selected",
  withdrawn: "Withdrawn",
};

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};
const safe = (s) => String(s).replace(/[^\w.-]+/g, "_").slice(-120);

async function api(action, payload = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error("Please sign in again.");
  const r = await fetch("/api/rfq", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error({ not_found: "Not found, or not shared with you.", forbidden: "This is for the VaradIQ team only.", no_verified_workshops: "None of those workshops are verified yet.", signin: "Please sign in again." }[out.error] || "Something went wrong. Please try again.");
  return out;
}

// ---------- customers ----------

/** Creates the RFQ, uploads every line's files and saves the lines. onProgress(text). */
export async function createRfq(userId, form, lines, onProgress = () => {}) {
  const processes = [...new Set(lines.flatMap((l) => l.processes))];
  const total_kg = Math.round(lines.reduce((s, l) => s + (l.kg_each || 0) * (l.qty || 1), 0));
  const rfq = must(await supabase.from("rfqs").insert({ ...form, user_id: userId, processes, total_kg }).select().single());
  const rows = [];
  const files = lines.flatMap((l) => l.blobs);
  let done = 0;
  for (const l of lines) {
    const saved = [];
    for (const b of l.blobs) {
      const path = `${userId}/${rfq.id}/${safe(b.name)}`;
      const { error } = await supabase.storage.from("rfq-files").upload(path, new Blob([b.data], { type: b.type }), { upsert: true, contentType: b.type });
      if (error) throw error;
      saved.push({ path, name: b.name, type: b.type });
      done += 1;
      onProgress(`Uploading drawings ${done} of ${files.length}…`);
    }
    const { blobs, ...rest } = l; // eslint-disable-line no-unused-vars
    rows.push({ ...rest, rfq_id: rfq.id, files: saved });
  }
  onProgress("Saving the parts list…");
  must(await supabase.from("rfq_parts").insert(rows));
  api("new", { rfq: rfq.id }).catch(() => {}); // the admin page lists it even if the email fails
  return rfq;
}

export async function myRfqs(userId) {
  return must(await supabase.from("rfqs").select("*, rfq_parts(*)").eq("user_id", userId).order("created_at", { ascending: false }));
}

export async function ownFileLink(path, name) {
  const { data, error } = await supabase.storage.from("rfq-files").createSignedUrl(path, 600, { download: name || true });
  if (error) throw error;
  return data.signedUrl;
}

export async function customerOffers(rfqId) {
  return must(await supabase.rpc("customer_offers", { p_rfq: rfqId }));
}

export async function acceptOffer(quoteId) {
  const r = must(await supabase.rpc("accept_offer", { p_quote: quoteId }));
  if (!r?.ok) throw new Error("This offer can't be accepted any more. Refresh the page.");
  api("accepted", { rfq: r.rfq }).catch(() => {});
  return r;
}

/** Opens Stripe Checkout for the accepted offer (price + 10% GST). */
export async function payRfq(rfqId) {
  const r = await api("pay", { rfq: rfqId });
  if (r.error === "already_paid") throw new Error("This job is already paid. Thank you!");
  if (!r.url) throw new Error("Payments aren't switched on yet. VaradIQ will send you an invoice instead.");
  window.location.assign(r.url);
}

// ---------- questions on a job (names hidden both ways) ----------

export const jobQuestions = async (rfqId) => must(await supabase.rpc("job_questions", { p_rfq: rfqId })) || [];
export async function askQuestion(rfqId, text) {
  const r = must(await supabase.rpc("ask_question", { p_rfq: rfqId, p_text: text }));
  if (!r?.ok) throw new Error("You can't ask on this job.");
  api("asked", { rfq: rfqId }).catch(() => {});
}
export async function answerQuestion(questionId, rfqId, text) {
  const r = must(await supabase.rpc("answer_question", { p_question: questionId, p_text: text }));
  if (!r?.ok) throw new Error("That answer couldn't be saved.");
  api("answered", { rfq: rfqId }).catch(() => {});
}

// ---------- progress tracking ----------

export const STAGES = [
  ["ordered", "Ordered"],
  ["cutting", "Cutting"],
  ["forming", "Bending / rolling"],
  ["welding", "Welding"],
  ["finishing", "Painting / finishing"],
  ["ready", "Ready"],
  ["dispatched", "Dispatched"],
  ["delivered", "Delivered"],
];
export const stageLabel = (k) => (STAGES.find(([s]) => s === k) || [k, k])[1];
export const stageIndex = (k) => Math.max(0, STAGES.findIndex(([s]) => s === k));
export const jobProgress = async (rfqId) => must(await supabase.rpc("job_progress", { p_rfq: rfqId }));
export async function setStage(rfqId, partIds, stage, note) {
  const r = must(await supabase.rpc("set_stage", { p_rfq: rfqId, p_parts: partIds, p_stage: stage, p_note: note || "" }));
  if (!r?.ok) throw new Error(r?.error === "not_awarded" ? "This job isn't an order yet." : "You can't update this job.");
  api("stage", { rfq: rfqId, stage }).catch(() => {});
}
export async function markWorkshopPaid(rfqId, paid) {
  must(await supabase.from("rfqs").update({ supplier_paid_at: paid ? new Date().toISOString() : null }).eq("id", rfqId));
}

// ---------- workshops ----------

export async function supplierJobs() {
  return must(await supabase.rpc("supplier_jobs"));
}

/** Short download links for a job's files (workshop). */
export async function jobFiles(rfqId) {
  return (await api("files", { rfq: rfqId })).files;
}

/**
 * Saves (or updates) a workshop's quote. q: { method, lines, total, lead_days, valid_until, notes, file? (File) }
 */
export async function submitQuote(userId, supplierId, rfqId, q, existing) {
  let file = existing?.file || null;
  if (q.file) {
    const path = `${userId}/${rfqId}/${Date.now()}-${safe(q.file.name)}`;
    const { error } = await supabase.storage.from("quote-files").upload(path, q.file, { upsert: false, contentType: q.file.type || "application/octet-stream" });
    if (error) throw error;
    file = { path, name: q.file.name };
  }
  const row = { method: q.method, lines: q.lines || [], total: q.total, lead_days: q.lead_days, valid_until: q.valid_until || null, notes: q.notes || null, file };
  const saved = existing
    ? must(await supabase.from("supplier_quotes").update({ ...row, status: "submitted" }).eq("id", existing.id).select().single())
    : must(await supabase.from("supplier_quotes").insert({ ...row, rfq_id: rfqId, supplier_id: supplierId }).select().single());
  api("quoted", { rfq: rfqId }).catch(() => {});
  return saved;
}

export async function withdrawQuote(id) {
  return must(await supabase.from("supplier_quotes").update({ status: "withdrawn" }).eq("id", id).select().single());
}

// ---------- admin ----------

export async function adminRfqs() {
  return must(await supabase.from("rfqs").select("*, rfq_parts(*), rfq_invites(supplier_id, viewed_at, created_at), supplier_quotes(*, suppliers(company, suburb, state, email, phone))").order("created_at", { ascending: false }));
}

export async function adminMargin() {
  const { data } = await supabase.rpc("rfq_margin");
  return Number(data) || 12;
}

export const inviteWorkshops = (rfq, suppliers, quoteDue) => api("invite", { rfq, suppliers, quoteDue });
export const releaseOffers = (rfq, offers) => api("release", { rfq, offers });
export const quoteFileLink = async (path) => (await api("quotefile", { path })).url;

export async function setRfqStatus(id, status, admin_note) {
  return must(await supabase.from("rfqs").update({ status, admin_note, updated_at: new Date().toISOString() }).eq("id", id).select().single());
}

export const aud = (v) => `$${Number(v || 0).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
