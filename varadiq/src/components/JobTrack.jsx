import { useEffect, useState } from "react";
import { STAGES, jobProgress, setStage, stageIndex, stageLabel } from "../lib/rfq.js";

// Progress of an order. Each part moves through the stages; the customer and VaradIQ
// see it live. The awarded workshop (or an admin) can update it: canEdit.

const when = (s) => new Date(s).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function JobTrack({ rfqId, canEdit = false }) {
  const [data, setData] = useState(null);
  const [pick, setPick] = useState({});
  const [stage, setStageSel] = useState("cutting");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () => jobProgress(rfqId).then(setData).catch((e) => setMsg(e.message));
  useEffect(() => {
    load();
  }, [rfqId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <p className="text-sm text-slate-500" role="status">{msg || "Loading progress…"}</p>;

  const parts = data.parts || [];
  const last = STAGES.length - 1;
  const overall = parts.length ? parts.reduce((s, p) => s + stageIndex(p.stage), 0) / (parts.length * last) : 0;
  const min = parts.length ? Math.min(...parts.map((p) => stageIndex(p.stage))) : 0;
  const picked = Object.keys(pick).filter((k) => pick[k]);

  const update = async () => {
    setBusy(true);
    setMsg("");
    try {
      await setStage(rfqId, picked.length ? picked : null, stage, note);
      setMsg(`Updated ${picked.length || "all"} part${picked.length === 1 ? "" : "s"} to ${stageLabel(stage)} ✓`);
      setPick({});
      setNote("");
      await load();
    } catch (e) {
      setMsg(e.message);
    }
    setBusy(false);
  };

  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">Progress</p>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${data.paid ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{data.paid ? "Paid · in production" : "Waiting for payment"}</span>
      </div>
      {/* overall stepper */}
      <ol className="mt-3 grid grid-cols-4 gap-1 text-[11px] sm:grid-cols-8" aria-label="Stages">
        {STAGES.map(([k, label], i) => (
          <li key={k} className="text-center">
            <div className={`mx-auto h-2 rounded-full ${i <= min ? "bg-brand-500" : parts.some((p) => stageIndex(p.stage) >= i) ? "bg-brand-200" : "bg-slate-200"}`} />
            <span className={`mt-1 block leading-tight ${i <= min ? "font-semibold text-slate-800" : "text-slate-500"}`}>{label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm text-slate-600">{Math.round(overall * 100)}% complete · every part is at least <b>{stageLabel(STAGES[min][0])}</b></p>

      <table className="mt-3 w-full text-sm">
        <tbody>
          {parts.map((p) => {
            const i = stageIndex(p.stage);
            return (
              <tr key={p.id} className="border-b border-slate-100">
                {canEdit && <td className="w-6 py-1.5"><input type="checkbox" checked={!!pick[p.id]} onChange={() => setPick({ ...pick, [p.id]: !pick[p.id] })} aria-label={`Select ${p.mark}`} /></td>}
                <td className="whitespace-nowrap py-1.5 pr-3 font-semibold">{p.mark}</td>
                <td className="w-full pr-3">
                  <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-brand-500" style={{ width: `${(i / last) * 100}%` }} /></div>
                </td>
                <td className="whitespace-nowrap text-slate-600">{stageLabel(p.stage)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {canEdit && (
        <div className="mt-3 rounded-lg bg-slate-50 p-3">
          <p className="text-sm font-semibold">Update {picked.length ? `${picked.length} ticked part${picked.length > 1 ? "s" : ""}` : "all parts"}</p>
          {!data.paid && <p className="text-xs text-amber-700">The customer hasn't paid yet. VaradIQ emails you when it's confirmed.</p>}
          <div className="mt-2 grid gap-2 sm:grid-cols-[200px_minmax(0,1fr)_auto]">
            <select className="input" value={stage} onChange={(e) => setStageSel(e.target.value)} aria-label="Stage">
              {STAGES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the customer, e.g. Truck booked Friday 7 am" aria-label="Note" maxLength={1000} />
            <button onClick={update} disabled={busy} className="btn-primary">{busy ? "Saving…" : "Update"}</button>
          </div>
        </div>
      )}
      {msg && <p className="mt-2 text-sm text-slate-700" role="status">{msg}</p>}

      {data.updates?.length > 0 && (
        <details className="mt-3" open={!canEdit}>
          <summary className="cursor-pointer text-sm font-semibold">Timeline ({data.updates.length})</summary>
          <ol className="mt-2 space-y-1.5 border-l-2 border-brand-200 pl-3 text-sm">
            {data.updates.map((u, i) => (
              <li key={i}>
                <span className="text-xs text-slate-500">{when(u.created_at)}</span> · <b>{stageLabel(u.stage)}</b> {u.mark ? `(${u.mark})` : "(all parts)"}
                {u.note && <span className="text-slate-600"> · {u.note}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
