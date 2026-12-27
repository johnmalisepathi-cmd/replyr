import { go } from "../lib/router.js";
import { useEffect, useState } from "react";
import SignInBox from "../components/SignInBox.jsx";
import { Field, Select } from "./Quote.jsx";
import { MATERIALS, PROCESSES, STATES, SUPPLIER_STATUS, mySupplier, notifyAdmin, saveSupplier } from "../lib/market.js";

const blank = { company: "", abn: "", contact_name: "", phone: "", email: "", suburb: "", state: "WA", postcode: "", processes: [], materials: [], max_thickness_mm: "", max_size: "", lead_time_days: "", certifications: "", notes: "" };

// Workshops: join the network and say what they can make.
export default function Suppliers({ user }) {
  const [existing, setExisting] = useState(undefined);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const toggle = (k, v) => setForm({ ...form, [k]: form[k].includes(v) ? form[k].filter((x) => x !== v) : [...form[k], v] });

  useEffect(() => {
    if (!user) return;
    mySupplier(user.id)
      .then((s) => {
        setExisting(s);
        setForm(s ? { ...blank, ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ?? (Array.isArray(blank[k]) ? [] : "")])) } : { ...blank, email: user.email });
      })
      .catch(() => {
        setExisting(null);
        setForm({ ...blank, email: user.email });
      });
  }, [user]);

  if (!user) {
    return (
      <main className="section py-12">
        <Intro />
        <div className="mt-8">
          <SignInBox title="Sign in to join as a workshop" text="We'll email you a sign-in link. Then tell us what your workshop makes. It takes about 3 minutes." next="/suppliers" />
        </div>
      </main>
    );
  }
  if (existing === undefined) return <main className="section py-16 text-center text-slate-500" role="status">Loading…</main>;

  const submit = async (e) => {
    e.preventDefault();
    if (!form.processes.length) return setNote("Please tick at least one process you offer.");
    setBusy(true);
    setNote("");
    try {
      const num = (v) => (v === "" || v === null ? null : Number(v));
      const { id, user_id, created_at, updated_at, status, admin_note, ...fields } = form;
      const row = await saveSupplier(user.id, { ...fields, max_thickness_mm: num(form.max_thickness_mm), lead_time_days: num(form.lead_time_days) }, existing);
      if (!existing) notifyAdmin("supplier", row.id);
      setExisting(row);
      setSaved(true);
    } catch (err) {
      setNote(/load failed|failed to fetch|network/i.test(err?.message || "") ? "We couldn't reach our servers just now. Please try again in a minute." : `Couldn't save: ${err?.message || "please try again"}.`);
    }
    setBusy(false);
  };

  return (
    <main className="section py-10">
      <Intro />
      {existing && (
        <div className={`card mt-6 p-5 ${existing.status === "verified" ? "border-emerald-200 bg-emerald-50" : existing.status === "rejected" ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}`} role="status">
          <p className="font-semibold">{existing.company}: {SUPPLIER_STATUS[existing.status]}</p>
          <p className="mt-1 text-sm text-slate-700">
            {existing.status === "verified"
              ? "You're in the network. We'll email you requests for quotes that match your processes."
              : existing.status === "rejected"
                ? existing.admin_note || "We can't add your workshop right now. Email hello@varadiq.com if you have questions."
                : "Thanks! We'll check your details (usually within 2 business days) and may call to confirm your capabilities."}
          </p>
          {existing.status === "verified" && <button onClick={() => go("/jobs")} className="btn-primary mt-3">Open jobs to quote →</button>}
          {saved && <p className="mt-2 text-sm font-medium text-emerald-700">✓ Saved</p>}
        </div>
      )}

      <form onSubmit={submit} className="card mt-6 space-y-6 p-6">
        <h2 className="text-xl font-bold">{existing ? "Your workshop details" : "Join as a workshop"}</h2>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="sr-only">Business</legend>
          <Field label="Company name" id="s-co" required value={form.company} onChange={set("company")} />
          <Field label="ABN" id="s-abn" inputMode="numeric" value={form.abn} onChange={set("abn")} placeholder="11 digits" />
          <Field label="Contact name" id="s-name" required value={form.contact_name} onChange={set("contact_name")} />
          <Field label="Phone" id="s-phone" type="tel" required value={form.phone} onChange={set("phone")} />
          <Field label="Email for quote requests" id="s-email" type="email" required value={form.email} onChange={set("email")} />
          <Field label="Suburb" id="s-sub" required value={form.suburb} onChange={set("suburb")} placeholder="e.g. Welshpool" />
          <Select label="State" id="s-state" value={form.state} onChange={set("state")} options={STATES} />
          <Field label="Postcode" id="s-pc" inputMode="numeric" value={form.postcode} onChange={set("postcode")} />
        </fieldset>

        <fieldset>
          <legend className="label">Processes you offer</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {PROCESSES.map((p) => (
              <Chip key={p} on={form.processes.includes(p)} onClick={() => toggle("processes", p)}>{p}</Chip>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="label">Materials you work with</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {MATERIALS.map((m) => (
              <Chip key={m} on={form.materials.includes(m)} onClick={() => toggle("materials", m)}>{m}</Chip>
            ))}
          </div>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="sr-only">Capacity</legend>
          <Field label="Max thickness (mm)" id="s-thick" type="number" min="0" step="0.1" value={form.max_thickness_mm} onChange={set("max_thickness_mm")} placeholder="e.g. 25" />
          <Field label="Max sheet / part size" id="s-size" value={form.max_size} onChange={set("max_size")} placeholder="e.g. 3000 × 1500 mm" />
          <Field label="Typical lead time (days)" id="s-lead" type="number" min="0" value={form.lead_time_days} onChange={set("lead_time_days")} placeholder="e.g. 5" />
        </fieldset>

        <Field label="Certifications (optional)" id="s-cert" value={form.certifications} onChange={set("certifications")} placeholder="e.g. ISO 9001, AS/NZS 1554 welding" />
        <div>
          <label htmlFor="s-notes" className="label">Anything else? (machines, specialities, minimum order)</label>
          <textarea id="s-notes" rows={3} className="input" value={form.notes} onChange={set("notes")} />
        </div>

        {note && <p className="text-sm text-red-700" role="alert">{note}</p>}
        <button type="submit" disabled={busy} className="btn-primary w-full py-3 text-base">{busy ? "Saving…" : existing ? "Save changes" : "Join the network"}</button>
        <p className="text-xs text-slate-500">Free to join. You only quote on jobs you want, and you're paid for every job you accept.</p>
      </form>
    </main>
  );
}

function Chip({ on, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${on ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"}`}>
      {on ? "✓ " : ""}{children}
    </button>
  );
}

function Intro() {
  return (
    <div className="max-w-2xl">
      <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">For workshops</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">Get more work for your machines.</h1>
      <p className="mt-2 text-slate-600">
        Join VaradIQ's network of verified local workshops. We send you clear, ready-to-quote parts that match your processes
        (laser cutting, bending, machining, welding, coating and more). No cold calls, no chasing customers.
      </p>
    </div>
  );
}
