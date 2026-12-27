import { useEffect, useRef, useState } from "react";
import SignInBox from "../components/SignInBox.jsx";
import { FILE_TYPES, MATERIALS, MAX_FILE_MB, REQUEST_STATUS, createRequest, fmtDate, fmtSize, myRequests, notifyAdmin } from "../lib/market.js";

const FINISHES = ["No finish (raw)", "Powder coating", "Galvanising", "Painting", "Not sure yet"];
const blank = { title: "", description: "", quantity: 1, material: "", finish: "", needed_by: "", delivery_suburb: "", contact_name: "", contact_phone: "" };

// Customers: upload an assembly or part drawings and ask for one combined quote.
export default function Quote({ user }) {
  const [form, setForm] = useState(blank);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [done, setDone] = useState(null);
  const [mine, setMine] = useState(null);
  const input = useRef(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    if (user) myRequests(user.id).then(setMine).catch(() => setMine([]));
  }, [user, done]);

  if (!user) {
    return (
      <main className="section py-12">
        <Intro />
        <div className="mt-8">
          <SignInBox title="Sign in to request a quote" text="We'll email you a sign-in link. Then upload your drawings and we'll come back with one price from local workshops." next="/quote" />
        </div>
      </main>
    );
  }

  const addFiles = (list) => {
    const next = [...files];
    for (const f of list) {
      if (f.size > MAX_FILE_MB * 1e6) setNote(`${f.name} is over ${MAX_FILE_MB} MB. Zip it, or email it to hello@varadiq.com.`);
      else if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
    }
    setFiles(next.slice(0, 20));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!files.length) return setNote("Please add at least one drawing or model file.");
    setNote("");
    setBusy(`Uploading 0 of ${files.length}…`);
    try {
      const row = await createRequest(
        user.id,
        { ...form, quantity: Math.max(1, Number(form.quantity) || 1), needed_by: form.needed_by || null, contact_name: form.contact_name || null },
        files,
        (i, n) => setBusy(`Uploading ${i} of ${n}…`)
      );
      notifyAdmin("request", row.id);
      setDone(row);
      setForm(blank);
      setFiles([]);
    } catch (err) {
      setNote(/load failed|failed to fetch|network/i.test(err?.message || "") ? "We couldn't reach our servers just now. Please try again in a minute." : `Couldn't send your request: ${err?.message || "please try again"}.`);
    }
    setBusy("");
  };

  return (
    <main className="section py-10">
      <Intro />
      {done && (
        <div className="card mt-6 border-emerald-200 bg-emerald-50 p-5" role="status">
          <p className="font-semibold text-emerald-800">✓ Request received: "{done.title}"</p>
          <p className="mt-1 text-sm text-emerald-800">We'll review your files and come back with a quote, usually within 1–2 business days. We'll email {user.email}.</p>
        </div>
      )}

      <form onSubmit={submit} className="card mt-6 space-y-5 p-6">
        <h2 className="text-xl font-bold">New quote request</h2>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }}
          className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center"
        >
          <p className="font-semibold">Drop your drawings here</p>
          <p className="mt-1 text-sm text-slate-500">STEP, DXF, DWG, PDF, IGES, SolidWorks, STL or ZIP · up to {MAX_FILE_MB} MB each</p>
          <button type="button" onClick={() => input.current?.click()} className="btn-dark mt-4 px-5 py-2">Choose files</button>
          <input ref={input} type="file" multiple accept={FILE_TYPES} className="hidden" onChange={(e) => addFiles(e.target.files)} />
          {files.length > 0 && (
            <ul className="mx-auto mt-4 max-w-lg space-y-1 text-left text-sm">
              {files.map((f) => (
                <li key={f.name + f.size} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2">
                  <span className="truncate">📄 {f.name}</span>
                  <span className="flex shrink-0 items-center gap-3 text-slate-500">
                    {fmtSize(f.size)}
                    <button type="button" onClick={() => setFiles(files.filter((x) => x !== f))} className="text-slate-400 hover:text-red-600" aria-label={`Remove ${f.name}`}>✕</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Job name" id="q-title" required value={form.title} onChange={set("title")} placeholder="e.g. Conveyor guard assembly" />
          <Field label="Quantity (sets)" id="q-qty" type="number" min="1" required value={form.quantity} onChange={set("quantity")} />
          <Select label="Main material" id="q-mat" value={form.material} onChange={set("material")} options={["", ...MATERIALS, "Mixed / see drawings"]} />
          <Select label="Finish" id="q-fin" value={form.finish} onChange={set("finish")} options={["", ...FINISHES]} />
          <Field label="Needed by" id="q-date" type="date" value={form.needed_by} onChange={set("needed_by")} />
          <Field label="Delivery suburb" id="q-sub" required value={form.delivery_suburb} onChange={set("delivery_suburb")} placeholder="e.g. Welshpool WA" />
          <Field label="Your name" id="q-name" required value={form.contact_name} onChange={set("contact_name")} />
          <Field label="Phone (optional)" id="q-phone" type="tel" value={form.contact_phone} onChange={set("contact_phone")} />
        </div>
        <div>
          <label htmlFor="q-desc" className="label">Anything we should know?</label>
          <textarea id="q-desc" rows={4} className="input" value={form.description} onChange={set("description")} placeholder="Tolerances, which parts are welded together, certificates needed, site access for delivery…" />
        </div>

        {note && <p className="text-sm text-red-700" role="alert">{note}</p>}
        <button type="submit" disabled={!!busy} className="btn-primary w-full py-3 text-base">{busy || "Send for quote"}</button>
        <p className="text-xs text-slate-500">Your files are private: only you and the VaradIQ team can open them. We share only the parts each workshop needs to quote.</p>
      </form>

      <section className="mt-10">
        <h2 className="text-lg font-bold">Your requests</h2>
        {mine === null ? (
          <p className="mt-3 text-sm text-slate-500">Loading…</p>
        ) : mine.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No requests yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {mine.map((r) => (
              <li key={r.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-semibold">{r.title}</p>
                  <p className="text-sm text-slate-500">{fmtDate(r.created_at)} · {r.quantity} {r.quantity === 1 ? "set" : "sets"} · {r.files.length} {r.files.length === 1 ? "file" : "files"}</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-sm font-semibold ${r.status === "quoted" ? "bg-emerald-100 text-emerald-800" : r.status === "cancelled" ? "bg-slate-100 text-slate-500" : "bg-sky-100 text-sky-800"}`}>
                  {REQUEST_STATUS[r.status] || r.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function Intro() {
  return (
    <div className="max-w-2xl">
      <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Get a quote</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">Upload your design. Get one price.</h1>
      <p className="mt-2 text-slate-600">
        Send an assembly or part drawings. We split the job by process (laser cutting, bending, machining, welding, coating),
        get prices from verified local workshops, and send you one combined quote.
      </p>
    </div>
  );
}

export function Field({ label, id, ...props }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} className="input" {...props} />
    </div>
  );
}

export function Select({ label, id, options, ...props }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <select id={id} className="input" {...props}>
        {options.map((o) => <option key={o} value={o}>{o || "Choose…"}</option>)}
      </select>
    </div>
  );
}
