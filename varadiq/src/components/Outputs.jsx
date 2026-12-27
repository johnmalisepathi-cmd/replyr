import { useState } from "react";

// Outputs for the whole job: assembly numbers and instructions, then one Excel take-off
// and one PDF drawing set, both built from the parts exactly as they are now.

const KIND = { cone: "Plate rolling", cylinder: "Plate rolling", bent_plate: "Forming", flat_plate: "Flat cutting" };
const save = (data, name, type) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

export default function Outputs({ parts, sections, assemblies, setAssemblies, job, setJob, onQuote, bomCheck }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const assyNos = [...new Set([...parts, ...sections].map((p) => p.assy || ""))].sort();
  const set = (a, k) => (e) => setAssemblies({ ...assemblies, [a]: { ...(assemblies[a] || { qty: 1 }), [k]: e.target.value } });
  const count = (fn) => parts.filter(fn).length;
  const cats = [
    ["Flat cutting", count((p) => p.shape === "flat_plate" || (p.shape === "transition" && p.top === "rect" && p.bottom !== "round" && (p.build || "plates") === "plates")), "laser / plasma, no bending"],
    ["Forming", count((p) => ["bent_plate", "cone", "cylinder", "transition"].includes(p.shape) && !(p.shape === "transition" && p.top === "rect" && p.bottom !== "round" && (p.build || "plates") === "plates")), "press brake and plate rolling"],
    ["Section rolling", sections.length, "SHS, RHS, CHS, PFC, angles, flat bar"],
  ];
  const fileName = (ext) => `${(job.title || "VaradIQ job").replace(/[^\w.-]+/g, "_")}${job.rev ? `-Rev${job.rev}` : ""}.${ext}`;

  const make = (what) => async () => {
    setBusy(what);
    setErr("");
    try {
      const t = await import("../lib/takeoff.js");
      const lines = await t.takeoffLines(parts, sections, assemblies);
      if (!lines.length) throw new Error("No complete parts yet. Fill in the missing values first.");
      if (what === "xlsx") save(await t.takeoffWorkbook({ ...job, bomCheck }, assemblies, lines), fileName("xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      else save(await t.drawingSet(job, assemblies, lines), fileName("pdf"), "application/pdf");
      const skipped = parts.length + sections.length - lines.length;
      if (skipped > 0) setErr(`${skipped} part${skipped > 1 ? "s were" : " was"} left out because values are missing. Check the parts list.`);
    } catch (e) {
      setErr(e.message || "Couldn't make the file.");
    }
    setBusy("");
  };

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h2 className="text-lg font-bold">Job</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
          <label><span className="text-sm font-medium">Job name</span><input className="input mt-1" value={job.title} onChange={(e) => setJob({ ...job, title: e.target.value })} placeholder="e.g. Hopper refurbishment" /></label>
          <label><span className="text-sm font-medium">Revision</span><input className="input mt-1" value={job.rev} onChange={(e) => setJob({ ...job, rev: e.target.value })} placeholder="A" maxLength={4} /></label>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="text-lg font-bold">Assemblies</h2>
        <p className="text-sm text-slate-600">Part quantities are <b>per assembly</b>. Enter how many of each assembly you need; every output multiplies it in.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Assy No.</th><th>Description</th><th className="w-24">No. off</th><th>Instructions / notes</th><th className="text-right">Parts</th></tr></thead>
            <tbody>
              {assyNos.map((a) => (
                <tr key={a} className="border-b border-slate-100">
                  <td className="py-1.5 pr-2 font-semibold">{a || <span className="text-slate-400">(no assy no.)</span>}</td>
                  <td className="pr-2"><input className="input" value={assemblies[a]?.desc || ""} onChange={set(a, "desc")} placeholder="e.g. Hopper" aria-label={`Description ${a}`} /></td>
                  <td className="pr-2"><input className="input" type="number" min="1" value={assemblies[a]?.qty ?? 1} onChange={set(a, "qty")} aria-label={`Number of ${a || "assemblies"}`} /></td>
                  <td className="pr-2"><input className="input" value={assemblies[a]?.notes || ""} onChange={set(a, "notes")} placeholder="e.g. Weld all round, 2-pack grey" aria-label={`Instructions ${a}`} /></td>
                  <td className="text-right">{[...parts, ...sections].filter((p) => (p.assy || "") === a).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="text-lg font-bold">Take-off and drawings</h2>
        <p className="text-sm text-slate-600">Made from the parts exactly as they are now. Change a part (green, split, radius, thickness) and download again: every file updates.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {cats.map(([k, n, sub]) => (
            <div key={k} className="rounded-xl bg-slate-50 p-3">
              <p className="text-2xl font-bold">{n}</p>
              <p className="text-sm font-semibold">{k}</p>
              <p className="text-xs text-slate-500">{sub}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-500">The Excel workbook has: Summary · 1 Assemblies · 2 Flat cutting · 3 Forming · 4 Section rolling · 5 Material order (plate sheets and stock bars) · 6 Finishing (paint area, galv weight) · 7 Bought-out items · 8 Parts list check (when the drawing has a parts list).</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button onClick={make("xlsx")} disabled={!!busy} className="btn-primary">{busy === "xlsx" ? "Making…" : "⬇ Take-off (Excel)"}</button>
          <button onClick={make("pdf")} disabled={!!busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">{busy === "pdf" ? "Making…" : "⬇ Drawing set (PDF)"}</button>
          <button onClick={onQuote} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Send for quote →</button>
        </div>
        {err && <p className="mt-3 text-sm text-amber-800" role="alert">{err}</p>}
      </div>
    </div>
  );
}
