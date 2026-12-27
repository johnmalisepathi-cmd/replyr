import { useEffect, useMemo, useState } from "react";
import SignInBox from "../components/SignInBox.jsx";
import { mySupplier } from "../lib/market.js";
import { QUOTE_STATUS, aud, jobFiles, submitQuote, supplierJobs, withdrawQuote } from "../lib/rfq.js";
import { go } from "../lib/router.js";
import JobQA from "../components/JobQA.jsx";
import JobTrack from "../components/JobTrack.jsx";

// Workshops: jobs VaradIQ has sent for pricing. Download the package (Excel
// spreadsheet, PDF and DXF files), then quote in one of three ways:
//   1. price each line here,  2. upload the filled-in spreadsheet,  3. upload your own quote PDF.

const date = (s) => (s ? new Date(s).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "-");
const save = (data, name, type) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export default function Jobs({ user }) {
  const [sup, setSup] = useState(undefined);
  const [jobs, setJobs] = useState(null);
  const [err, setErr] = useState("");
  const load = () => supplierJobs().then(setJobs).catch((e) => setErr(e.message));
  useEffect(() => {
    if (!user) return;
    mySupplier(user.id).then((s) => {
      setSup(s);
      if (s?.status === "verified") load();
    }).catch((e) => setErr(e.message));
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <main className="section py-12"><SignInBox title="Workshop sign-in" text="Sign in with the email your workshop is registered with." next="/jobs" /></main>;
  if (sup === undefined) return <main className="section py-16 text-center text-slate-500" role="status">Loading…</main>;
  if (!sup || sup.status !== "verified")
    return (
      <main className="section py-12">
        <div className="card mx-auto max-w-xl p-8 text-center">
          <h1 className="text-xl font-bold">Jobs are for verified workshops</h1>
          <p className="mt-2 text-slate-600">{!sup ? "Register your workshop first. VaradIQ checks every workshop before sending jobs." : "Your workshop is waiting for VaradIQ to check it. We'll email you when it's verified."}</p>
          <button onClick={() => go("/suppliers")} className="btn-primary mt-4">{!sup ? "Register your workshop" : "View your workshop profile"}</button>
        </div>
      </main>
    );
  return (
    <main className="section py-8">
      <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Jobs · {sup.company}</p>
      <h1 className="text-2xl font-bold">Jobs to quote</h1>
      <p className="mt-1 max-w-3xl text-slate-600">Download the package (spreadsheet, PDF drawings and DXF files) and price it your way. Send your price here, as the filled-in spreadsheet, or as your own quote PDF. VaradIQ manages the customer and the order.</p>
      {err && <p className="mt-4 text-sm text-red-700" role="alert">{err}</p>}
      {jobs === null ? (
        <p className="mt-10 text-center text-slate-500" role="status">Loading…</p>
      ) : !jobs.length ? (
        <div className="card mt-6 p-8 text-center text-slate-600">No jobs yet. We'll email you when a job matches your processes.</div>
      ) : (
        <ul className="mt-6 space-y-4">{jobs.map((j) => <JobCard key={j.id} job={j} user={user} sup={sup} reload={load} />)}</ul>
      )}
    </main>
  );
}

function JobCard({ job, user, sup, reload }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [files, setFiles] = useState(null);
  const q = job.my_quote;
  const locked = q && q.status !== "submitted" && q.status !== "withdrawn";
  const kg = job.parts.reduce((s, p) => s + (Number(p.kg_each) || 0) * p.qty, 0);
  const jobInfo = { ref: job.ref, title: job.title, assy: job.assy, needed_by: job.needed_by, quote_due: job.quote_due, delivery_suburb: job.delivery_suburb, delivery_state: job.delivery_state, notes: job.notes };

  const getFiles = async () => {
    if (files) return files;
    const f = await jobFiles(job.id);
    setFiles(f);
    return f;
  };
  const sheet = async () => {
    const { quoteWorkbook } = await import("../lib/rfqSheet.js");
    return quoteWorkbook(jobInfo, job.parts);
  };
  const run = (label, fn) => async () => {
    setBusy(label);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(e.message || "Something went wrong.");
    }
    setBusy("");
  };
  const downloadSheet = run("sheet", async () => save(await sheet(), `${job.ref}-quote.xlsx`, XLSX));
  const downloadAll = run("zip", async () => {
    const [{ zipSync }, list, xl] = await Promise.all([import("fflate"), getFiles(), sheet()]);
    const entries = { [`${job.ref}-quote.xlsx`]: new Uint8Array(xl) };
    for (const f of list) {
      const r = await fetch(f.url);
      if (!r.ok) throw new Error(`Couldn't download ${f.name}. Try again.`);
      entries[`drawings/${f.name}`] = new Uint8Array(await r.arrayBuffer());
    }
    save(zipSync(entries, { level: 6 }), `${job.ref}-package.zip`, "application/zip");
  });
  const openFile = run("file", async () => {
    await getFiles();
  });

  return (
    <li className="card p-5">
      <button onClick={() => { setOpen(!open); if (!open) openFile(); }} className="flex w-full flex-wrap items-center justify-between gap-3 text-left" aria-expanded={open}>
        <div>
          <p className="text-sm font-semibold text-slate-500">{job.ref} · sent {date(job.created_at)}{job.quote_due ? ` · quotes due ${date(job.quote_due)}` : ""}</p>
          <p className="text-lg font-bold">{job.title}</p>
          <p className="text-sm text-slate-600">{job.parts.length} lines · {Math.round(kg).toLocaleString("en-AU")} kg · {job.processes.join(", ")} · deliver to {[job.delivery_suburb, job.delivery_state].filter(Boolean).join(" ")}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${q ? (q.status === "accepted" ? "bg-emerald-600 text-white" : "bg-emerald-100 text-emerald-800") : "bg-amber-100 text-amber-800"}`}>{q ? (q.status === "accepted" ? "Won · order" : QUOTE_STATUS[q.status]) : "Waiting for your price"}</span>
      </button>
      {open && (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
          {job.notes && <p className="rounded-lg bg-slate-50 p-3 text-sm"><b>Notes:</b> {job.notes}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={downloadAll} disabled={!!busy} className="btn-primary">{busy === "zip" ? "Packing…" : "⬇ Download everything (.zip)"}</button>
            <button onClick={downloadSheet} disabled={!!busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">{busy === "sheet" ? "Making…" : "⬇ Quote spreadsheet (.xlsx)"}</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">#</th><th>Mark</th><th>Description</th><th>Process</th><th>Material</th><th className="text-right">Qty</th><th className="text-right">Kg each</th><th className="pl-4">Blank / cut size</th><th className="pl-4">Files</th></tr></thead>
              <tbody>
                {job.parts.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 align-top">
                    <td className="py-1.5">{p.line}</td>
                    <td className="whitespace-nowrap pr-2 font-semibold">{p.mark}</td>
                    <td className="text-slate-600">{p.description}</td>
                    <td className="text-slate-600">{p.processes.join(", ")}</td>
                    <td className="text-slate-600">{[p.grade, p.thickness_mm ? `${p.thickness_mm} mm` : ""].filter(Boolean).join(" · ")}</td>
                    <td className="text-right">{p.qty}</td>
                    <td className="text-right">{p.kg_each}</td>
                    <td className="pl-4 text-slate-600">{p.blank}</td>
                    <td className="whitespace-nowrap pl-4">
                      {(files || []).filter((f) => f.part_id === p.id).map((f) => <a key={f.name} href={f.url} className="mr-2 text-brand-700 underline">{f.name.split(".").pop().toUpperCase()}</a>)}
                      {!files && <span className="text-slate-400">…</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {err && <p className="text-sm text-red-700" role="alert">{err}</p>}
          {q?.status === "accepted" && <JobTrack rfqId={job.id} canEdit />}
          <JobQA rfqId={job.id} role="workshop" canAsk={!q || ["submitted", "withdrawn", "accepted"].includes(q.status)} />
          {locked ? (
            <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">Your quote of <b>{aud(q.total)}</b> ex GST, {q.lead_days} working days, is <b>{QUOTE_STATUS[q.status].toLowerCase()}</b>. Contact VaradIQ to change it.</p>
          ) : (
            <QuoteForm job={job} user={user} sup={sup} existing={q} reload={reload} />
          )}
        </div>
      )}
    </li>
  );
}

function QuoteForm({ job, user, sup, existing, reload }) {
  const [method, setMethod] = useState(existing?.method || "online");
  const [prices, setPrices] = useState(() => Object.fromEntries((existing?.lines || []).map((l) => [l.part_id, l.unit_price ?? ""])));
  const [lead, setLead] = useState(existing?.lead_days || "");
  const [valid, setValid] = useState(existing?.valid_until || "");
  const [notes, setNotes] = useState(existing?.notes || "");
  const [total, setTotal] = useState(existing?.method === "own_pdf" ? existing.total : "");
  const [file, setFile] = useState(null);
  const [sheetNote, setSheetNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const lineTotal = useMemo(() => job.parts.reduce((s, p) => s + (Number(prices[p.id]) || 0) * p.qty, 0), [prices, job.parts]);

  const readSheet = async (f) => {
    setErr("");
    setSheetNote("");
    setFile(f);
    if (!f) return;
    try {
      const { readQuoteWorkbook } = await import("../lib/rfqSheet.js");
      const r = await readQuoteWorkbook(await f.arrayBuffer(), job.parts);
      setPrices(Object.fromEntries(r.lines.map((l) => [l.part_id, l.unit_price ?? ""])));
      if (r.lead_days) setLead(r.lead_days);
      if (r.valid_until) setValid(r.valid_until);
      if (r.notes || r.ref) setNotes([r.ref ? `Our ref ${r.ref}` : "", r.notes].filter(Boolean).join(". "));
      setSheetNote(`Read ${r.lines.length} lines · total ${aud(r.total)}${r.missing ? ` · ${r.missing} line${r.missing > 1 ? "s" : ""} without a price` : ""}${r.lead_days ? ` · ${r.lead_days} days` : ""}. Check below, then send.`);
    } catch (e) {
      setFile(null);
      setErr(e.message);
    }
  };

  const send = async () => {
    setErr("");
    setOk("");
    const lines = job.parts.map((p) => ({ part_id: p.id, unit_price: prices[p.id] === "" || prices[p.id] == null ? null : Number(prices[p.id]) }));
    const t = method === "own_pdf" ? Number(total) : Math.round(lineTotal * 100) / 100;
    if (method !== "own_pdf" && lines.some((l) => l.unit_price === null)) return setErr("Enter a unit price for every line (0 if it's included elsewhere).");
    if (!(t > 0)) return setErr("Enter your total price.");
    if (!(Number(lead) > 0)) return setErr("Enter your lead time in working days.");
    if (method === "own_pdf" && !file && !existing?.file) return setErr("Attach your quote PDF.");
    if (method === "spreadsheet" && !file && !existing?.file) return setErr("Upload the filled-in spreadsheet.");
    setBusy(true);
    try {
      await submitQuote(user.id, sup.id, job.id, { method, lines: method === "own_pdf" ? [] : lines, total: t, lead_days: Math.round(Number(lead)), valid_until: valid, notes, file }, existing);
      setOk(`Sent: ${aud(t)} ex GST, ${lead} working days. VaradIQ will be in touch.`);
      await reload();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  const withdraw = async () => {
    if (!window.confirm("Withdraw your quote for this job?")) return;
    await withdrawQuote(existing.id);
    await reload();
  };

  const tabs = [["online", "1. Price here"], ["spreadsheet", "2. Upload spreadsheet"], ["own_pdf", "3. Upload your own quote"]];
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <h3 className="font-semibold">{existing && existing.status === "submitted" ? "Update your quote" : "Send your price"}</h3>
      <div className="mt-3 flex flex-wrap gap-2" role="tablist">
        {tabs.map(([k, v]) => (
          <button key={k} role="tab" aria-selected={method === k} onClick={() => { setMethod(k); setFile(null); setSheetNote(""); }} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${method === k ? "bg-navy-950 text-white" : "border border-slate-300 text-slate-600"}`}>{v}</button>
        ))}
      </div>

      {method === "spreadsheet" && (
        <label className="mt-3 block rounded-lg border-2 border-dashed border-slate-300 p-4 text-center text-sm text-slate-600">
          Fill the yellow cells in the quote spreadsheet, save it, and choose it here. Prices are read in automatically.
          <input type="file" accept=".xlsx" className="mt-2 block w-full text-sm" onChange={(e) => readSheet(e.target.files?.[0])} aria-label="Filled-in spreadsheet" />
        </label>
      )}
      {sheetNote && <p className="mt-2 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900">{sheetNote}</p>}
      {method === "own_pdf" && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block rounded-lg border-2 border-dashed border-slate-300 p-4 text-sm text-slate-600 sm:col-span-2">
            Your quote from your own software (PDF).{existing?.file ? ` Current: ${existing.file.name}` : ""}
            <input type="file" accept=".pdf,application/pdf" className="mt-2 block w-full text-sm" onChange={(e) => setFile(e.target.files?.[0] || null)} aria-label="Your quote PDF" />
          </label>
          <label><span className="text-sm font-medium">Total ex GST ($)</span><input className="input mt-1" type="number" min="0" step="0.01" value={total} onChange={(e) => setTotal(e.target.value)} /></label>
        </div>
      )}
      {method !== "own_pdf" && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Mark</th><th className="text-right">Qty</th><th className="pl-4">Unit price ex GST ($)</th><th className="text-right">Line total</th></tr></thead>
            <tbody>
              {job.parts.map((p) => (
                <tr key={p.id} className="border-b border-slate-100">
                  <td className="py-1.5 font-semibold">{p.mark} <span className="font-normal text-slate-500">{p.description}</span></td>
                  <td className="text-right">{p.qty}</td>
                  <td className="pl-4"><input className="input w-32 bg-amber-50" type="number" min="0" step="0.01" value={prices[p.id] ?? ""} onChange={(e) => setPrices({ ...prices, [p.id]: e.target.value })} aria-label={`Unit price ${p.mark}`} /></td>
                  <td className="text-right font-semibold">{prices[p.id] !== "" && prices[p.id] != null ? aud(Number(prices[p.id]) * p.qty) : "-"}</td>
                </tr>
              ))}
              <tr><td className="py-2 font-bold" colSpan={3}>Total ex GST</td><td className="text-right text-lg font-bold">{aud(lineTotal)}</td></tr>
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label><span className="text-sm font-medium">Lead time (working days)</span><input className="input mt-1" type="number" min="1" value={lead} onChange={(e) => setLead(e.target.value)} /></label>
        <label><span className="text-sm font-medium">Valid until</span><input className="input mt-1" type="date" value={valid || ""} onChange={(e) => setValid(e.target.value)} /></label>
        <label><span className="text-sm font-medium">Notes / exclusions</span><input className="input mt-1" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Ex works, galv excluded" /></label>
      </div>
      {err && <p className="mt-3 text-sm text-red-700" role="alert">{err}</p>}
      {ok && <p className="mt-3 text-sm text-emerald-700" role="status">{ok}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button onClick={send} disabled={busy} className="btn-primary">{busy ? "Sending…" : existing && existing.status === "submitted" ? "Update quote" : "Send quote to VaradIQ"}</button>
        {existing?.status === "submitted" && <button onClick={withdraw} className="text-sm text-slate-500 hover:text-red-600">Withdraw</button>}
        <p className="text-xs text-slate-500">Prices in AUD, excluding GST. You can update your quote until VaradIQ sends it to the customer.</p>
      </div>
    </div>
  );
}
