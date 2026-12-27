import { useEffect, useState } from "react";
import { answerQuestion, askQuestion, jobQuestions } from "../lib/rfq.js";

// Questions on a job, with VaradIQ in the middle. Workshops ask; the customer or VaradIQ
// answers. Every invited workshop sees every answer. Nobody sees who the other side is.
//   role: "workshop" | "customer" | "admin"

const when = (s) => new Date(s).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function JobQA({ rfqId, role, canAsk = true }) {
  const [list, setList] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = () => jobQuestions(rfqId).then(setList).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, [rfqId]); // eslint-disable-line react-hooks/exhaustive-deps

  const ask = async () => {
    if (text.trim().length < 3) return;
    setBusy(true);
    setErr("");
    try {
      await askQuestion(rfqId, text.trim());
      setText("");
      await load();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  const open = (list || []).filter((q) => !q.answer).length;

  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="font-semibold">
        Questions on this job {list && list.length > 0 && <span className="font-normal text-slate-500">· {list.length}{open ? `, ${open} waiting for an answer` : ""}</span>}
      </p>
      <p className="text-xs text-slate-500">
        {role === "workshop" ? "Your question goes to the customer through VaradIQ. Every workshop quoting sees the answer; your name stays private." : role === "customer" ? "Workshops quoting your job ask here. Your answer goes to every one of them; names stay private both ways." : "Workshop names are shown to admins only."}
      </p>
      {list === null ? (
        <p className="mt-2 text-sm text-slate-500" role="status">Loading…</p>
      ) : list.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">No questions yet.</p>
      ) : (
        <ul className="mt-3 space-y-3">{list.map((q) => <Question key={q.id} q={q} role={role} rfqId={rfqId} reload={load} />)}</ul>
      )}
      {role === "workshop" && canAsk && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <textarea className="input flex-1 text-sm" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Is the cone seam bevel 30° or 37.5°?" aria-label="Your question" maxLength={2000} />
          <button onClick={ask} disabled={busy || text.trim().length < 3} className="btn-primary self-start">{busy ? "Sending…" : "Ask"}</button>
        </div>
      )}
      {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
    </div>
  );
}

function Question({ q, role, rfqId, reload }) {
  const canAnswer = role === "customer" || role === "admin";
  const [edit, setEdit] = useState(!q.answer && canAnswer);
  const [text, setText] = useState(q.answer || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      await answerQuestion(q.id, rfqId, text);
      setEdit(false);
      await reload();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  return (
    <li className="rounded-lg bg-slate-50 p-3 text-sm">
      <p className="text-xs text-slate-500">
        <b className="text-slate-700">{q.mine ? "You" : q.from}</b>{q.company ? ` (${q.company})` : ""} · {when(q.created_at)}
      </p>
      <p className="mt-0.5 whitespace-pre-wrap">{q.question}</p>
      {q.answer && !edit && (
        <div className="mt-2 rounded-lg border-l-4 border-brand-500 bg-white p-2">
          <p className="text-xs text-slate-500"><b className="text-slate-700">{q.answered_by === "varadiq" ? "VaradIQ" : "Customer"}</b> · {when(q.answered_at)}</p>
          <p className="whitespace-pre-wrap">{q.answer}</p>
          {canAnswer && <button onClick={() => setEdit(true)} className="mt-1 text-xs text-brand-700 underline">Edit answer</button>}
        </div>
      )}
      {!q.answer && !canAnswer && <p className="mt-1 text-xs font-semibold text-amber-700">Waiting for an answer</p>}
      {edit && canAnswer && (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <textarea className="input flex-1 text-sm" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your answer (no company names)" aria-label="Answer" maxLength={4000} />
          <button onClick={save} disabled={busy || !text.trim()} className="btn-primary self-start">{busy ? "Saving…" : "Answer"}</button>
        </div>
      )}
      {err && <p className="mt-1 text-xs text-red-700" role="alert">{err}</p>}
    </li>
  );
}
