import { useEffect, useState } from "react";
import { RFQ_STATUS, QUOTE_STATUS, adminMargin, adminRfqs, aud, inviteWorkshops, markWorkshopPaid, ownFileLink, quoteFileLink, releaseOffers, setRfqStatus } from "../lib/rfq.js";
import JobQA from "./JobQA.jsx";
import JobTrack from "./JobTrack.jsx";

// Admin: every request for quote. Send it to matching workshops, see their
// prices, add VaradIQ's margin and release offers to the customer.

const date = (s) => (s ? new Date(s).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "-");
const TONE = { amber: "bg-amber-100 text-amber-800", blue: "bg-blue-100 text-blue-800", teal: "bg-emerald-100 text-emerald-800", grey: "bg-slate-100 text-slate-600" };

export default function AdminRfqs({ suppliers }) {
  const [rfqs, setRfqs] = useState(null);
  const [margin, setMargin] = useState(12);
  const [err, setErr] = useState("");
  const load = () => adminRfqs().then(setRfqs).catch((e) => setErr(`Couldn't load requests for quote: ${e.message}. Has supabase/rfq.sql been run?`));
  useEffect(() => {
    load();
    adminMargin().then(setMargin);
  }, []);
  if (err) return <p className="mt-4 text-sm text-red-700" role="alert">{err}</p>;
  if (!rfqs) return <p className="mt-6 text-sm text-slate-500" role="status">Loading…</p>;
  if (!rfqs.length) return <p className="mt-4 text-sm text-slate-500">No requests for quote yet. They arrive from Develop → Send for quote.</p>;
  return <ul className="mt-4 space-y-4">{rfqs.map((r) => <RfqAdminCard key={r.id} r={r} suppliers={suppliers} margin={margin} reload={load} />)}</ul>;
}

function RfqAdminCard({ r, suppliers, margin, reload }) {
  const parts = [...(r.rfq_parts || [])].sort((a, b) => a.line - b.line);
  const invited = new Set((r.rfq_invites || []).map((i) => i.supplier_id));
  const verified = suppliers.filter((s) => s.status === "verified");
  const score = (s) => r.processes.filter((p) => s.processes.includes(p)).length;
  const ranked = [...verified].sort((a, b) => score(b) - score(a));
  const [pick, setPick] = useState(() => Object.fromEntries(ranked.filter((s) => score(s) === r.processes.length && !invited.has(s.id)).map((s) => [s.id, true])));
  const [due, setDue] = useState(r.quote_due || "");
  const quotes = (r.supplier_quotes || []).filter((q) => q.status !== "withdrawn").sort((a, b) => a.total - b.total);
  const [prices, setPrices] = useState(() => Object.fromEntries(quotes.map((q) => [q.id, q.customer_price ?? Math.round(q.total * (1 + margin / 100) * 100) / 100])));
  const [rel, setRel] = useState(() => Object.fromEntries(quotes.map((q) => [q.id, q.status === "submitted"])));
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [label, tone] = RFQ_STATUS[r.status] || [r.status, "grey"];

  useEffect(() => {
    setPrices((p) => Object.fromEntries(quotes.map((q) => [q.id, p[q.id] ?? q.customer_price ?? Math.round(q.total * (1 + margin / 100) * 100) / 100])));
  }, [margin]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = (name, fn) => async () => {
    setBusy(name);
    setMsg("");
    try {
      setMsg(await fn());
      await reload();
    } catch (e) {
      setMsg(`Couldn't: ${e.message}`);
    }
    setBusy("");
  };
  const invite = act("invite", async () => {
    const ids = Object.keys(pick).filter((k) => pick[k]);
    if (!ids.length) throw new Error("tick at least one workshop");
    const out = await inviteWorkshops(r.id, ids, due || null);
    return `Sent to ${out.invited} workshop${out.invited > 1 ? "s" : ""} (${out.emailed} emailed) ✓`;
  });
  const release = act("release", async () => {
    const offers = quotes.filter((q) => rel[q.id]).map((q) => ({ id: q.id, price: Number(prices[q.id]) }));
    if (!offers.length) throw new Error("tick at least one quote to release");
    await releaseOffers(r.id, offers);
    return `Released ${offers.length} offer${offers.length > 1 ? "s" : ""} to the customer ✓`;
  });
  const cancel = act("cancel", async () => {
    if (!window.confirm(`Cancel ${r.ref}?`)) return "";
    await setRfqStatus(r.id, "cancelled", r.admin_note);
    return "Cancelled";
  });
  const open = (fn) => async () => {
    try {
      window.open(await fn(), "_blank", "noopener");
    } catch (e) {
      setMsg(`Couldn't open: ${e.message}`);
    }
  };

  return (
    <li className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-500">{r.ref} · {date(r.created_at)}</p>
          <p className="text-lg font-bold">{r.title}</p>
          <p className="text-sm text-slate-600">{r.contact_name || "No name"} · {r.contact_email} {r.contact_phone ? `· ${r.contact_phone}` : ""}</p>
          <p className="text-sm text-slate-600">{parts.length} lines · {Math.round(r.total_kg || 0).toLocaleString("en-AU")} kg · needed by {date(r.needed_by)} · deliver to {r.delivery_suburb} {r.delivery_state}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${TONE[tone]}`}>{label}</span>
      </div>
      {r.notes && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">{r.notes}</p>}
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-semibold">Parts and files ({parts.length})</summary>
        <table className="mt-2 w-full text-sm">
          <tbody>
            {parts.map((p) => (
              <tr key={p.id} className="border-b border-slate-100">
                <td className="py-1 font-semibold">{p.mark}</td>
                <td className="text-slate-600">{p.description}</td>
                <td className="text-slate-600">{p.processes.join(", ")}</td>
                <td className="text-right">× {p.qty}</td>
                <td className="text-right">{p.kg_each} kg</td>
                <td className="pl-3">{(p.files || []).map((f) => <button key={f.path} onClick={open(() => ownFileLink(f.path, f.name))} className="mr-2 text-brand-700 underline">{f.name.split(".").pop().toUpperCase()}</button>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      {r.status !== "cancelled" && r.status !== "awarded" && (
        <div className="mt-4 rounded-xl bg-slate-50 p-4">
          <p className="text-sm font-semibold">Send to workshops <span className="font-normal text-slate-500">· needs {r.processes.join(", ")}</span></p>
          <p className="text-xs text-slate-500">Workshops see the parts, files and delivery suburb, never the customer's name or contact details.</p>
          <ul className="mt-2 space-y-1 text-sm">
            {ranked.length === 0 && <li className="text-slate-500">No verified workshops yet. Verify some on the Workshops tab.</li>}
            {ranked.map((s) => {
              const sc = score(s);
              const inv = (r.rfq_invites || []).find((i) => i.supplier_id === s.id);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-2">
                  <input type="checkbox" disabled={!!inv} checked={!!inv || !!pick[s.id]} onChange={() => setPick({ ...pick, [s.id]: !pick[s.id] })} aria-label={`Send to ${s.company}`} />
                  <b>{s.company}</b>
                  <span className="text-slate-500">{s.suburb} {s.state}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${sc === r.processes.length ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{sc}/{r.processes.length} processes</span>
                  {inv && <span className="text-xs text-slate-500">sent {date(inv.created_at)}{inv.viewed_at ? " · opened" : " · not opened yet"}</span>}
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="text-sm">Quotes due <input type="date" className="input ml-1 inline-block w-40" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            <button onClick={invite} disabled={!!busy} className="btn-primary">{busy === "invite" ? "Sending…" : "Send job to ticked workshops"}</button>
          </div>
        </div>
      )}

      {quotes.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 p-4">
          <p className="text-sm font-semibold">Quotes received ({quotes.length}) · margin {margin}%</p>
          <table className="mt-2 w-full min-w-[720px] text-sm">
            <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2" /><th>Workshop</th><th>How</th><th className="text-right">Their price</th><th className="text-right">Lead</th><th className="pl-4">Customer price ex GST</th><th>Status</th><th /></tr></thead>
            <tbody>
              {quotes.map((q) => (
                <tr key={q.id} className="border-b border-slate-100">
                  <td className="py-1.5 pr-2"><input type="checkbox" disabled={q.status !== "submitted"} checked={!!rel[q.id]} onChange={() => setRel({ ...rel, [q.id]: !rel[q.id] })} aria-label="Release this offer" /></td>
                  <td><b>{q.suppliers?.company}</b> <span className="text-slate-500">{q.suppliers?.state}</span></td>
                  <td className="text-slate-600">{{ online: "Priced online", spreadsheet: "Spreadsheet", own_pdf: "Own quote PDF" }[q.method]}</td>
                  <td className="text-right font-semibold">{aud(q.total)}</td>
                  <td className="text-right">{q.lead_days} d</td>
                  <td className="pl-4">{q.status === "submitted" ? <input className="input w-32" type="number" step="0.01" value={prices[q.id]} onChange={(e) => setPrices({ ...prices, [q.id]: e.target.value })} aria-label="Customer price" /> : aud(q.customer_price)} <span className="text-xs text-slate-500">{q.total ? `+${Math.round(((Number(prices[q.id] ?? q.customer_price) - q.total) / q.total) * 1000) / 10}%` : ""}</span></td>
                  <td className="text-slate-600">{QUOTE_STATUS[q.status]}</td>
                  <td>{q.file && <button onClick={open(() => quoteFileLink(q.file.path))} className="text-brand-700 underline">File</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {quotes.some((q) => q.notes) && <ul className="mt-2 text-xs text-slate-600">{quotes.filter((q) => q.notes).map((q) => <li key={q.id}><b>{q.suppliers?.company}:</b> {q.notes}</li>)}</ul>}
          {quotes.some((q) => q.status === "submitted") && (
            <button onClick={release} disabled={!!busy} className="btn-primary mt-3">{busy === "release" ? "Releasing…" : "Release ticked offers to the customer"}</button>
          )}
        </div>
      )}
      {r.status === "awarded" && (() => {
        const won = (r.supplier_quotes || []).find((q) => q.status === "accepted");
        return (
          <div className="mt-4 space-y-3">
            <div className="grid gap-2 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-4">
              <div><p className="text-xs text-slate-500">Customer pays (incl. GST)</p><p className="font-bold">{won ? aud(won.customer_price * 1.1) : "-"}</p></div>
              <div><p className="text-xs text-slate-500">Paid</p><p className={`font-bold ${r.paid_at ? "text-emerald-700" : "text-amber-700"}`}>{r.paid_at ? `${aud(r.amount_paid)} · ${new Date(r.paid_at).toLocaleDateString("en-AU")}` : "Not yet"}</p></div>
              <div><p className="text-xs text-slate-500">Pay {won?.suppliers?.company || "workshop"} (ex GST)</p><p className="font-bold">{won ? aud(won.total) : "-"}</p></div>
              <div><p className="text-xs text-slate-500">VaradIQ margin (ex GST)</p><p className="font-bold text-emerald-700">{won ? aud(won.customer_price - won.total) : "-"}</p></div>
              <label className="flex items-center gap-2 sm:col-span-4"><input type="checkbox" checked={!!r.supplier_paid_at} onChange={act("wpaid", async () => { await markWorkshopPaid(r.id, !r.supplier_paid_at); return r.supplier_paid_at ? "Marked workshop not paid" : "Marked workshop paid ✓"; })} /> Workshop paid{r.supplier_paid_at ? ` on ${new Date(r.supplier_paid_at).toLocaleDateString("en-AU")}` : ""}</label>
            </div>
            <JobTrack rfqId={r.id} canEdit />
          </div>
        );
      })()}
      {["open", "offers", "awarded"].includes(r.status) && <div className="mt-4"><JobQA rfqId={r.id} role="admin" /></div>}
      <div className="mt-3 flex items-center justify-between">
        {msg ? <p className="text-sm text-slate-700" role="status">{msg}</p> : <span />}
        {!["cancelled", "awarded"].includes(r.status) && <button onClick={cancel} className="text-sm text-slate-500 hover:text-red-600">Cancel request</button>}
      </div>
    </li>
  );
}
