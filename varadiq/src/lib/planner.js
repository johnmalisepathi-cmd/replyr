import { supabase } from "./cloud.js";
import { truckByWeight } from "./plannerTakeoff.js";

// The whole-job planner: every job from the first email to delivery.
// A job has the stages it needs (cutting, bending, rolling, fabrication,
// painting, galvanising, transport), each done in-house or by a supplier.
// Rollie (the AI) reads dropped emails and proposes changes; nothing is
// applied until you approve it.

export const STAGES = [
  { key: "cutting", label: "Cutting", icon: "✂️", trade: "laser / plasma cutting" },
  { key: "bending", label: "Bending", icon: "📐", trade: "press brake bending" },
  { key: "rolling", label: "Rolling", icon: "🌀", trade: "plate and section rolling" },
  { key: "fabrication", label: "Fabrication", icon: "🔥", trade: "welding and fabrication" },
  { key: "painting", label: "Painting", icon: "🎨", trade: "painting / powder coating" },
  { key: "galvanising", label: "Galvanising", icon: "🧪", trade: "hot-dip galvanising" },
  { key: "transport", label: "Transport", icon: "🚚", trade: "transport / delivery" },
];
export const STAGE_KEYS = STAGES.map((s) => s.key);

// Status of one stage. "requested/quoted" apply to outside suppliers.
export const STATUS = [
  ["todo", "To do"],
  ["requested", "Quote requested"],
  ["quoted", "Quoted"],
  ["booked", "Booked"],
  ["in_progress", "In progress"],
  ["done", "Done"],
];
export const STATUS_LABEL = Object.fromEntries(STATUS);

// Board columns, in order.
export const PHASES = [
  { key: "enquiry", label: "Enquiry & quoting", icon: "📥", c: "#93A1B4" },
  { key: "quoted", label: "Quote sent", icon: "📨", c: "#6C8CFF" },
  { key: "won", label: "Won · material", icon: "📦", c: "#4FA8FF" },
  { key: "production", label: "In production", icon: "⚙️", c: "#FFB454" },
  { key: "dispatch", label: "Ready / dispatch", icon: "🚚", c: "#FF8A3D" },
  { key: "delivered", label: "Delivered", icon: "✅", c: "#4ADE80" },
];

const today = () => new Date().toISOString().slice(0, 10);
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function blankJob(jobs = []) {
  const n = Math.max(1000, ...jobs.map((j) => Number(String(j.ref || "").replace(/\D/g, "")) || 0)) + 1;
  return {
    id: uid(),
    ref: `J-${n}`,
    title: "",
    customer: "",
    contact: "",
    contactEmail: "",
    po: "",
    quoteNo: "",
    customerRef: "",
    receivedAt: today(),
    dueDate: "",
    priority: "normal",
    deliveryAddress: "",
    status: "open", // open | quote_sent | won | lost
    materialStatus: "", // "" | ordered | received
    notes: "",
    stages: Object.fromEntries(STAGE_KEYS.map((k) => [k, { needed: false, inHouse: false, status: "todo", supplier: "", price: "", leadDays: "", date: "", note: "" }])),
    drawings: [], // { name, data (drawing reader result), summary }
    emails: [], // { at, subject, from, summary }
    log: [], // { at, by, text }
    quote: { ownCost: "", marginPct: 20, sentAt: "", total: "" },
    createdAt: new Date().toISOString(),
  };
}

const needed = (j) => STAGES.filter((s) => j.stages?.[s.key]?.needed);
const prodStages = (j) => needed(j).filter((s) => s.key !== "transport");

/** Which board column a job sits in. */
export function phaseOf(j) {
  if (j.status === "lost") return "lost";
  const tr = j.stages?.transport;
  if (j.deliveredAt || (tr?.needed && tr.status === "done")) return "delivered";
  if (j.status === "won") {
    const ps = prodStages(j);
    if (ps.length && ps.every((s) => j.stages[s.key].status === "done")) return "dispatch";
    if (ps.some((s) => ["in_progress", "done"].includes(j.stages[s.key].status)) || j.materialStatus === "received") return "production";
    return "won";
  }
  if (j.status === "quote_sent") return "quoted";
  return "enquiry";
}

export const isOverdue = (j) => !!j.dueDate && j.dueDate < today() && !["delivered", "lost"].includes(phaseOf(j));
export const daysLeft = (j) => (j.dueDate ? Math.round((new Date(j.dueDate) - new Date(today())) / 864e5) : null);

/** Progress 0–1 over the stages the job needs (supplier quotes count as early steps). */
export function progressOf(j) {
  const ns = needed(j);
  if (!ns.length) return j.status === "won" ? 0.2 : 0;
  const w = { todo: 0, requested: 0.1, quoted: 0.2, booked: 0.35, in_progress: 0.65, done: 1 };
  return ns.reduce((s, x) => s + (w[j.stages[x.key].status] || 0), 0) / ns.length;
}

// ---------- quotes ----------
const num = (v) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));

/** Customer quote from supplier prices, your own costs and margin (all ex GST). */
export function quoteOf(j) {
  const lines = needed(j).map((s) => ({ key: s.key, label: s.label, supplier: j.stages[s.key].inHouse ? "In-house" : j.stages[s.key].supplier, cost: num(j.stages[s.key].price) }));
  const own = num(j.quote?.ownCost) || 0;
  const missing = lines.filter((l) => l.cost == null && !j.stages[l.key].inHouse);
  const cost = lines.reduce((s, l) => s + (l.cost || 0), 0) + own;
  const margin = num(j.quote?.marginPct) ?? 20;
  const sell = Math.round(cost * (1 + margin / 100));
  return { lines, own, cost, margin, sell, gst: Math.round(sell * 0.1), total: Math.round(sell * 1.1), missing };
}

const money = (v) => `$${Number(v || 0).toLocaleString("en-AU")}`;

/** Draft quote request to a supplier for one stage. Replies quoting the job ref are matched back by Rollie. */
export function supplierDraft(j, key, supplier, company = "VaradIQ") {
  const s = STAGES.find((x) => x.key === key);
  const st = j.stages[key];
  const t = j.takeoff || {};
  const facts = [
    t.parts ? `${t.parts} parts${t.kg ? `, about ${Math.round(t.kg)} kg in total` : ""}` : "",
    key === "painting" && (j.paintSpec || st.note) ? `Finish: ${j.paintSpec || st.note}` : "",
    key === "painting" && t.paintM2 ? `Paint area about ${t.paintM2.toFixed(1)} m² (both faces)` : "",
    key === "galvanising" && t.kg ? `Galvanising weight about ${Math.round(t.kg)} kg` : "",
    key === "transport" ? `Deliver to: ${j.deliveryAddress || "(site address)"}${t.kg ? ` · load about ${Math.round(t.kg)} kg` : ""}${t.truck ? ` · suggested truck: ${t.truck}` : ""}` : "",
    key === "rolling" && t.rolling ? `Rolling: ${t.rolling}` : "",
    key === "bending" && t.bending ? `Bending: ${t.bending}` : "",
    st.note && key !== "painting" ? `Notes: ${st.note}` : "",
  ].filter(Boolean);
  const subject = `Quote request ${j.ref}: ${s.label.toLowerCase()}${j.title ? ` – ${j.title}` : ""}`;
  const body = [
    `Hi ${supplier?.name ? supplier.name.split(" ")[0] : "there"},`,
    "",
    `Please quote ${s.trade} for our job ${j.ref}${j.title ? ` (${j.title})` : ""}.`,
    "",
    ...facts.map((f) => `• ${f}`),
    j.dueDate ? `• Needed by: ${new Date(j.dueDate).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}` : "",
    "",
    "Drawings attached.",
    `Please reply with your price (ex GST) and lead time, and keep "${j.ref}" in the subject so we can match it.`,
    "",
    "Thanks,",
    company,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === ""));
  return { subject, body: body.join("\n") };
}

export function customerDraft(j, company = "VaradIQ") {
  const q = quoteOf(j);
  const subject = `Quotation ${j.quoteNo || j.ref}${j.title ? `: ${j.title}` : ""}`;
  const body = [
    `Hi ${j.contact ? j.contact.split(" ")[0] : "there"},`,
    "",
    `Thank you for your enquiry${j.customerRef ? ` (${j.customerRef})` : ""}. Our price for ${j.title || "the work"} is:`,
    "",
    `  ${money(q.sell)} + GST ${money(q.gst)} = ${money(q.total)}`,
    "",
    `Includes: ${q.lines.map((l) => l.label.toLowerCase()).join(", ") || "as per drawings"}.`,
    j.stages.transport?.needed && j.deliveryAddress ? `Delivered to ${j.deliveryAddress}.` : "",
    j.dueDate ? `We can meet your date of ${new Date(j.dueDate).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}.` : "",
    "Valid for 30 days. Please send a purchase order to go ahead.",
    "",
    "Kind regards,",
    company,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "");
  return { subject, body: body.join("\n") };
}

export const mailto = (to, { subject, body }) => `mailto:${encodeURIComponent(to || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

// ---------- applying what Rollie read ----------

/** Turn Rollie's reading of a customer enquiry into a new job. */
export function jobFromEmail(r, jobs, email) {
  const j = blankJob(jobs);
  const f = r.job || {};
  Object.assign(j, {
    title: f.title || email.subject || "",
    customer: f.customer || "",
    contact: f.contact_name || "",
    contactEmail: f.contact_email || email.fromAddress || "",
    po: f.customer_po || "",
    quoteNo: f.quote_no || "",
    customerRef: f.customer_ref || "",
    dueDate: f.due_date || "",
    priority: f.priority === "rush" ? "rush" : "normal",
    deliveryAddress: f.delivery_address || "",
    paintSpec: r.painting_spec || "",
    notes: f.notes || "",
  });
  if (r.job_status === "won") j.status = "won";
  STAGE_KEYS.forEach((k) => {
    if (r.needs?.[k] === "yes") j.stages[k].needed = true;
  });
  if (f.delivery_needed) j.stages.transport.needed = true;
  if (r.painting_spec) j.stages.painting.note = r.painting_spec;
  applyStageUpdates(j, r.stage_updates || []);
  j.emails.push({ at: new Date().toISOString(), subject: email.subject || "", from: email.from || "", summary: r.summary || "" });
  j.log.unshift({ at: new Date().toISOString(), by: "Rollie", text: `New job from email: ${r.summary || email.subject || ""}` });
  return j;
}

export function applyStageUpdates(j, ups) {
  ups.forEach((u) => {
    const st = j.stages[u.stage];
    if (!st) return;
    st.needed = true;
    if (u.status && STATUS_LABEL[u.status]) st.status = u.status;
    if (u.supplier) st.supplier = u.supplier;
    if (u.price_ex_gst != null) st.price = u.price_ex_gst;
    if (u.lead_days != null) st.leadDays = u.lead_days;
    if (u.date) st.date = u.date;
    if (u.note) st.note = u.note;
  });
}

/** Apply Rollie's reading of a follow-up email (supplier quote, PO, delivery note…) to an existing job. */
export function updateFromEmail(job, r, email) {
  const j = structuredClone(job);
  const f = r.job || {};
  ["customer_po:po", "quote_no:quoteNo", "due_date:dueDate", "delivery_address:deliveryAddress", "contact_name:contact", "contact_email:contactEmail"].forEach((m) => {
    const [from, to] = m.split(":");
    if (f[from]) j[to] = f[from];
  });
  if (r.job_status === "won") j.status = "won";
  if (r.job_status === "lost") j.status = "lost";
  if (r.material === "received") j.materialStatus = "received";
  if (r.material === "ordered" && j.materialStatus !== "received") j.materialStatus = "ordered";
  if (r.delivered) j.deliveredAt = new Date().toISOString();
  applyStageUpdates(j, r.stage_updates || []);
  j.emails.push({ at: new Date().toISOString(), subject: email.subject || "", from: email.from || "", summary: r.summary || "" });
  j.log.unshift({ at: new Date().toISOString(), by: "Rollie", text: r.summary || `Update from ${email.from || "email"}` });
  return j;
}

/** What Rollie's reading would change on a job, for the approval card: [field, before, after]. */
export function diffOf(before, after) {
  const out = [];
  const put = (label, a, b) => String(a ?? "") !== String(b ?? "") && out.push([label, a || "—", b || "—"]);
  put("Customer", before?.customer, after.customer);
  put("PO", before?.po, after.po);
  put("Quote #", before?.quoteNo, after.quoteNo);
  const d = (v) => (v ? new Date(v).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "");
  const st = { open: "Enquiry", quote_sent: "Quote sent", won: "Won", lost: "Lost" };
  put("Due", d(before?.dueDate), d(after.dueDate));
  put("Deliver to", before?.deliveryAddress, after.deliveryAddress);
  if (before || after.status !== "open") put("Job status", st[before?.status], st[after.status]);
  put("Material", before?.materialStatus, after.materialStatus);
  STAGES.forEach((s) => {
    const a = before?.stages?.[s.key] || {};
    const b = after.stages[s.key];
    if (!b.needed && !a.needed) return;
    const txt = (x) => (x.needed ? [STATUS_LABEL[x.status], x.supplier, x.price !== "" && x.price != null ? money(x.price) : "", x.leadDays ? `${x.leadDays} days` : ""].filter(Boolean).join(" · ") : "");
    put(s.label, txt(a), txt(b));
  });
  return out;
}

// ---------- storage: your account, or this browser until the planner tables exist ----------
const LS_JOBS = "varadiq-planner-jobs";
const LS_SUP = "varadiq-planner-suppliers";
const lsGet = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k) || "[]");
  } catch {
    return [];
  }
};
const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));

/** Removes planner jobs and suppliers kept in this browser (for shared computers). */
export function clearBrowser() {
  localStorage.removeItem(LS_JOBS);
  localStorage.removeItem(LS_SUP);
}

export async function loadAll(user) {
  if (supabase && user) {
    const [a, b] = await Promise.all([supabase.from("planner_jobs").select("id, data").order("updated_at", { ascending: false }), supabase.from("planner_suppliers").select("id, data")]);
    if (!a.error && !b.error) {
      // first sign-in: move jobs kept in this browser into the account
      const local = lsGet(LS_JOBS);
      if (local.length && !a.data.length) {
        await Promise.all(local.map((j) => supabase.from("planner_jobs").upsert({ id: j.id, data: j })));
        localStorage.removeItem(LS_JOBS);
        return { jobs: local, suppliers: b.data.map((r) => ({ ...r.data, id: r.id })), where: "cloud" };
      }
      return { jobs: a.data.map((r) => ({ ...r.data, id: r.id })), suppliers: b.data.map((r) => ({ ...r.data, id: r.id })), where: "cloud" };
    }
  }
  return { jobs: lsGet(LS_JOBS), suppliers: lsGet(LS_SUP), where: "browser" };
}

export async function saveJob(where, job, all) {
  if (where === "cloud") {
    const { error } = await supabase.from("planner_jobs").upsert({ id: job.id, data: job, updated_at: new Date().toISOString() });
    if (error) throw new Error("Couldn't save to your account. Check your connection.");
  } else lsSet(LS_JOBS, all);
}
export async function deleteJob(where, id, all) {
  if (where === "cloud") await supabase.from("planner_jobs").delete().eq("id", id);
  else lsSet(LS_JOBS, all);
}
export async function saveSuppliers(where, list, removed = []) {
  if (where === "cloud") {
    if (removed.length) await supabase.from("planner_suppliers").delete().in("id", removed);
    if (list.length) await supabase.from("planner_suppliers").upsert(list.map((s) => ({ id: s.id, data: s })));
  } else lsSet(LS_SUP, list);
}

// ---------- jobs won on VaradIQ ----------
// A workshop's accepted VaradIQ quotes come into its planner by themselves,
// once each (the planner job's id is the VaradIQ request's id).

const FROM_PROCESS = [
  [/cut|laser|plasma|waterjet/i, "cutting"],
  [/brake|bend|fold/i, "bending"],
  [/roll/i, "rolling"],
  [/weld|fabricat|assembl|machin|drill|turn/i, "fabrication"],
  [/powder|paint|coat/i, "painting"],
  [/galv/i, "galvanising"],
];

/** Planner stages for VaradIQ process names, e.g. "Press brake bending" → bending. */
export function stagesForProcesses(list) {
  const out = new Set();
  (list || []).forEach((p) => FROM_PROCESS.forEach(([re, k]) => re.test(p) && out.add(k)));
  return out;
}

/** Adds n working days (Mon–Fri) to a date. */
function addWorkingDays(from, n) {
  const d = new Date(from);
  let left = Math.max(0, Math.round(n || 0));
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}

/** A planner job from a won VaradIQ job (one row of supplier_jobs()). */
export function jobFromWin(r, jobs = []) {
  const q = r.my_quote || {};
  const j = blankJob(jobs);
  const parts = r.parts || [];
  const kg = Number(r.total_kg) || parts.reduce((s, p) => s + (Number(p.kg_each) || 0) * (Number(p.qty) || 0), 0);
  const keys = stagesForProcesses([...(r.processes || []), ...parts.flatMap((p) => p.processes || [])]);
  if (r.delivery_suburb) keys.add("transport");
  STAGE_KEYS.forEach((k) => keys.has(k) && (j.stages[k] = { ...j.stages[k], needed: true, inHouse: k !== "transport" }));
  const money = (v) => `$${Number(v || 0).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return {
    ...j,
    id: r.id,
    title: [r.title, r.assy && !String(r.title).includes(r.assy) ? r.assy : ""].filter(Boolean).join(" "),
    customer: "VaradIQ",
    customerRef: r.ref,
    po: r.ref,
    dueDate: r.needed_by || addWorkingDays(new Date(), q.lead_days),
    deliveryAddress: [r.delivery_suburb, r.delivery_state].filter(Boolean).join(" "),
    status: "won",
    notes: r.notes || "",
    parts: parts.map((p) => ({ mark: p.mark || "", description: p.description || "", material: [p.material, p.grade].filter(Boolean).join(" "), thickness: p.thickness_mm, qty: p.qty, kgEach: p.kg_each, processes: p.processes || [] })),
    takeoff: { parts: parts.reduce((s, p) => s + (Number(p.qty) || 0), 0), kg: Math.round(kg * 10) / 10, paintM2: null, flat: 0, bending: "", rolling: "", other: 0, truck: truckByWeight(kg), stages: [...keys] },
    quote: { ownCost: "", marginPct: "", sentAt: "", total: "" },
    varadiq: { rfqId: r.id, ref: r.ref, quoteId: q.id || "", price: q.total ?? null, leadDays: q.lead_days ?? null, addedAt: new Date().toISOString() },
    log: [{ at: new Date().toISOString(), by: "VaradIQ", text: `Won on VaradIQ: ${r.ref}, ${money(q.total)} ex GST, ${q.lead_days ?? "?"} working days` }],
  };
}

/** New planner jobs for VaradIQ wins not in the planner yet (removed ones stay removed). */
export function newWins(supplierJobs, jobs) {
  const have = new Set(jobs.map((j) => j.varadiq?.rfqId || j.id));
  const out = [];
  (supplierJobs || [])
    .filter((r) => r.my_quote?.status === "accepted" && !have.has(r.id))
    .forEach((r) => out.push(jobFromWin(r, [...jobs, ...out])));
  return out;
}
