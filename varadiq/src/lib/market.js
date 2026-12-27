import { supabase } from "./cloud.js";

// The manufacturing marketplace: workshops (suppliers), quote requests with
// uploaded drawings, and the admin view. Tables and rules: supabase/market.sql.

export const PROCESSES = [
  "Laser cutting",
  "Plasma cutting",
  "Waterjet cutting",
  "CNC machining (milling)",
  "CNC turning",
  "Press brake bending",
  "Plate & section rolling",
  "Welding (MIG/TIG)",
  "Fabrication & assembly",
  "Drilling & tapping",
  "Powder coating",
  "Galvanising",
  "Painting",
  "Sandblasting",
];

export const MATERIALS = ["Mild steel", "Stainless steel", "Aluminium", "Galvanised steel", "Wear plate (e.g. Hardox)", "Brass / copper", "Plastics"];

export const STATES = ["WA", "NSW", "VIC", "QLD", "SA", "TAS", "ACT", "NT"];

export const FILE_TYPES = ".step,.stp,.iges,.igs,.dxf,.dwg,.pdf,.sldprt,.sldasm,.x_t,.stl,.zip";
export const MAX_FILE_MB = 50;

export const REQUEST_STATUS = {
  new: "Received",
  reviewing: "Reviewing your files",
  quoting: "Getting prices from workshops",
  quoted: "Quote ready",
  ordered: "Ordered",
  in_production: "In production",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export const SUPPLIER_STATUS = { pending: "Pending review", verified: "Verified ✓", rejected: "Not approved" };

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/** Whether the signed-in person is a VaradIQ admin. */
export async function isAdmin() {
  const { data, error } = await supabase.rpc("is_admin");
  if (error) return false;
  return !!data;
}

// ---------- workshops ----------

export async function mySupplier(userId) {
  return must(await supabase.from("suppliers").select("*").eq("user_id", userId).maybeSingle());
}

/** Creates or updates the signed-in workshop's profile. */
export async function saveSupplier(userId, form, existing) {
  const row = { ...form, user_id: userId };
  delete row.status;
  delete row.admin_note;
  if (existing) return must(await supabase.from("suppliers").update({ ...row, updated_at: new Date().toISOString() }).eq("id", existing.id).select().single());
  return must(await supabase.from("suppliers").insert(row).select().single());
}

// ---------- quote requests ----------

const safeName = (name) => name.replace(/[^\w.\-]+/g, "_").slice(-120);

/**
 * Uploads the drawings and creates a quote request. onProgress(i, total)
 * reports each finished file. Resolves the new request.
 */
export async function createRequest(userId, form, files, onProgress = () => {}) {
  const folder = `${userId}/${crypto.randomUUID()}`;
  const uploaded = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const path = `${folder}/${safeName(f.name)}`;
    const { error } = await supabase.storage.from("request-files").upload(path, f, { upsert: false, contentType: f.type || "application/octet-stream" });
    if (error) throw error;
    uploaded.push({ path, name: f.name, size: f.size });
    onProgress(i + 1, files.length);
  }
  return must(await supabase.from("quote_requests").insert({ ...form, user_id: userId, files: uploaded }).select().single());
}

export async function myRequests(userId) {
  return must(await supabase.from("quote_requests").select("*").eq("user_id", userId).order("created_at", { ascending: false }));
}

/** A short-lived download link for an uploaded file. */
export async function fileLink(path) {
  const { data, error } = await supabase.storage.from("request-files").createSignedUrl(path, 600, { download: true });
  if (error) throw error;
  return data.signedUrl;
}

// ---------- admin ----------

export async function allRequests() {
  return must(await supabase.from("quote_requests").select("*").order("created_at", { ascending: false }));
}

export async function allSuppliers() {
  return must(await supabase.from("suppliers").select("*").order("created_at", { ascending: false }));
}

export async function setRequestStatus(id, status, admin_note) {
  return must(await supabase.from("quote_requests").update({ status, admin_note, updated_at: new Date().toISOString() }).eq("id", id).select().single());
}

export async function setSupplierStatus(id, status, admin_note) {
  return must(await supabase.from("suppliers").update({ status, admin_note }).eq("id", id).select().single());
}

/** Workshops that are verified and offer every process in `needs`. */
export function matchSuppliers(suppliers, needs = []) {
  return suppliers.filter((s) => s.status === "verified" && needs.every((p) => s.processes.includes(p)));
}

/** Tells VaradIQ (by email) about a new workshop or quote request. Never throws. */
export async function notifyAdmin(kind, id) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return;
    await fetch("/api/notify", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ kind, id }) });
  } catch {
    // The admin page still lists it; the email is a convenience.
  }
}

export const fmtSize = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
export const fmtDate = (s) => (s ? new Date(s).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "");
