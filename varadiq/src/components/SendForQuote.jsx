import { useState } from "react";
import SignInBox from "./SignInBox.jsx";
import { go } from "../lib/router.js";
import { mark } from "../lib/develop/exports.js";

// Sends the parts on the Develop page to VaradIQ for quoting. VaradIQ checks
// the request, sends it to matching workshops without the customer's name,
// and comes back with offers to compare.

const STATES = ["WA", "NSW", "VIC", "QLD", "SA", "TAS", "ACT", "NT"];

export default function SendForQuote({ user, parts, sections, title, onClose }) {
  const all = [...parts.map((p) => ({ key: `p${p.id}`, label: mark({ assy: p.assy, part: p.name }), sub: p.desc || p.shape.replace("_", " "), qty: p.qty, part: p })), ...sections.map((x) => ({ key: `s${x.id}`, label: [x.assy, x.name].filter(Boolean).join("-") || x.name, sub: `${x.type} rolled`, qty: x.qty, section: x }))];
  const [picked, setPicked] = useState(() => Object.fromEntries(all.map((a) => [a.key, true])));
  const assy = [...new Set([...parts, ...sections].map((x) => x.assy).filter(Boolean))].join(", ");
  const [form, setForm] = useState({ title: title || (assy ? `Assembly ${assy}` : ""), needed_by: "", delivery_suburb: "", delivery_state: "WA", notes: "", contact_name: "", contact_phone: "" });
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const chosen = all.filter((a) => picked[a.key]);

  const send = async () => {
    setErr("");
    if (!form.title.trim()) return setErr("Give the job a name, e.g. Hopper refurbishment.");
    if (!form.delivery_suburb.trim()) return setErr("Enter the delivery suburb so workshops can price freight.");
    if (!chosen.length) return setErr("Tick at least one part.");
    try {
      setBusy("Making the drawings and DXF files…");
      const [{ buildRfqLines }, { createRfq }] = await Promise.all([import("../lib/develop/rfqPackage.js"), import("../lib/rfq.js")]);
      const lines = await buildRfqLines(chosen.filter((c) => c.part).map((c) => c.part), chosen.filter((c) => c.section).map((c) => c.section));
      if (!lines.length) throw new Error("None of the ticked parts could be developed. Check their values first.");
      const rfq = await createRfq(user.id, { ...form, assy: assy || null, needed_by: form.needed_by || null, contact_email: user.email }, lines, setBusy);
      setDone({ ...rfq, lines: lines.length });
    } catch (e) {
      setErr(e.message || "Couldn't send. Please try again.");
    }
    setBusy("");
  };

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 sm:p-8" role="dialog" aria-modal="true" aria-label="Send for quote">
      <div className="card w-full max-w-2xl p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Send for quote</h2>
            <p className="mt-1 text-sm text-slate-600">VaradIQ checks your parts and sends them to verified workshops that do the work. Your company name and contact details are not shared with workshops. You compare the offers and choose one.</p>
          </div>
          <button onClick={onClose} className="text-2xl leading-none text-slate-400 hover:text-slate-700" aria-label="Close">×</button>
        </div>

        {!user ? (
          <div className="mt-4"><SignInBox title="Sign in to send for quote" text="We'll email you when offers are ready." next="/develop" /></div>
        ) : done ? (
          <div className="mt-6 rounded-xl bg-emerald-50 p-5 text-emerald-900">
            <p className="text-lg font-bold">{done.ref} sent ✓</p>
            <p className="mt-1 text-sm">{done.lines} parts with their PDF and DXF files. VaradIQ will check them and send them to matching workshops. We'll email you when offers are ready.</p>
            <div className="mt-4 flex gap-2">
              <button onClick={() => go("/my-quotes")} className="btn-primary">Track it in My quotes</button>
              <button onClick={onClose} className="rounded-lg border border-emerald-300 px-4 py-2 text-sm font-semibold">Back to Develop</button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Parts to quote ({chosen.length} of {all.length})</p>
              <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {all.map((a) => (
                  <li key={a.key}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50">
                      <input type="checkbox" checked={!!picked[a.key]} onChange={() => setPicked({ ...picked, [a.key]: !picked[a.key] })} />
                      <b>{a.label}</b>
                      <span className="text-slate-500">{a.sub}</span>
                      <span className="ml-auto text-slate-500">Qty {a.qty}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2"><span className="text-sm font-medium">Job name</span><input className="input mt-1" value={form.title} onChange={set("title")} placeholder="e.g. Hopper refurbishment" /></label>
              <label><span className="text-sm font-medium">Needed by</span><input type="date" className="input mt-1" value={form.needed_by} onChange={set("needed_by")} /></label>
              <div className="grid grid-cols-[1fr_90px] gap-2">
                <label><span className="text-sm font-medium">Deliver to (suburb)</span><input className="input mt-1" value={form.delivery_suburb} onChange={set("delivery_suburb")} placeholder="e.g. Welshpool" /></label>
                <label><span className="text-sm font-medium">State</span><select className="input mt-1" value={form.delivery_state} onChange={set("delivery_state")}>{STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
              </div>
              <label><span className="text-sm font-medium">Your name <span className="text-slate-400">(VaradIQ only)</span></span><input className="input mt-1" value={form.contact_name} onChange={set("contact_name")} /></label>
              <label><span className="text-sm font-medium">Phone <span className="text-slate-400">(VaradIQ only)</span></span><input className="input mt-1" value={form.contact_phone} onChange={set("contact_phone")} /></label>
              <label className="sm:col-span-2"><span className="text-sm font-medium">Notes for workshops</span><textarea className="input mt-1" rows={2} value={form.notes} onChange={set("notes")} placeholder="e.g. Hardox seams bevelled outside. Galvanise after fabrication. No company names here: they stay private." /></label>
            </div>
            {err && <p className="mt-3 text-sm text-red-700" role="alert">{err}</p>}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">Each part is sent as its PDF drawing and DXF (rolled sections as a rolling sheet). Your original drawing is not shared.</p>
              <button onClick={send} disabled={!!busy} className="btn-primary">{busy || `Send ${chosen.length} part${chosen.length === 1 ? "" : "s"} for quote`}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
