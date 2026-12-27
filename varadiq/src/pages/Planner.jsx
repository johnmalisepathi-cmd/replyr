import { useEffect, useMemo, useRef, useState } from "react";
import { go } from "../lib/router.js";
import { cloudEnabled } from "../lib/cloud.js";
import { PHASES, STAGES, STATUS, STATUS_LABEL, blankJob, customerDraft, daysLeft, deleteJob, diffOf, isOverdue, jobFromEmail, loadAll, mailto, phaseOf, progressOf, quoteOf, saveJob, saveSuppliers, supplierDraft, uid, updateFromEmail, clearBrowser, newWins } from "../lib/planner.js";
import { fromText, isPdf, isStep, readEmailFile } from "../lib/emailFile.js";
import { takeoffSummary } from "../lib/plannerTakeoff.js";
import RollieBot from "../components/RollieBot.jsx";
import { aiPost, AI_LIMIT_ERR } from "../lib/aiFetch.js";
import { supplierJobs } from "../lib/rfq.js";

// Whole-job planner: every job from the first email to delivery. Drop an email
// and Rollie (the AI) reads it, splits the job into the stages it needs and
// drafts the supplier quote requests. Nothing changes until you approve.

const MAX_PDF = 3e6;
const money = (v) => `$${Math.round(Number(v) || 0).toLocaleString("en-AU")}`;
const dateTxt = (d) => (d ? new Date(d).toLocaleDateString("en-AU", { day: "numeric", month: "short" }) : "");
const TONE = {
  todo: "bg-slate-100 text-slate-600",
  requested: "bg-amber-100 text-amber-800",
  quoted: "bg-sky-100 text-sky-800",
  booked: "bg-indigo-100 text-indigo-800",
  in_progress: "bg-orange-100 text-orange-800",
  done: "bg-emerald-100 text-emerald-800",
};
const ERR = {
  ...AI_LIMIT_ERR,
  timeout: "That took too long. Try again.",
  busy: "Rollie is busy. Try again in a minute.",
  refused: "Rollie couldn't read this email.",
  nothing_to_read: "That email looks empty.",
  ai_not_configured: "The AI isn't set up on this site yet.",
};

const toB64 = (bytes) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(new Blob([bytes]));
  });

/** Reads drawing attachments (PDF through the drawing reader, STEP in the browser). */
async function readDrawings(files, onNote) {
  const out = [];
  for (const f of files) {
    try {
      if (isStep(f)) {
        const { meshStep, stepToParts } = await import("../lib/develop/stepRead.js");
        const data = stepToParts(await meshStep(f.bytes), f.name);
        out.push({ name: f.name, data });
      } else if (isPdf(f)) {
        if (f.bytes.byteLength > MAX_PDF) {
          onNote(`${f.name} is over 3 MB, so it wasn't read. Open it in Develop instead.`);
          continue;
        }
        const { res, data } = await aiPost("/api/read-drawing", { pdf: await toB64(f.bytes) });
        if (!res.ok || data.error) {
          onNote(`${f.name} couldn't be read${ERR[data.error] ? `: ${ERR[data.error]}` : ""}.`);
          continue;
        }
        out.push({ name: f.name, data });
      }
    } catch (e) {
      onNote(`${f.name} couldn't be read${e?.message ? `: ${e.message}` : ""}.`);
    }
  }
  return out;
}

/** Adds read drawings to a job: take-off summary, and the stages they need. */
function withDrawings(job, read) {
  if (!read.length) return job;
  const j = { ...job, drawings: [...(job.drawings || []), ...read] };
  j.takeoff = takeoffSummary(j.drawings);
  j.stages = { ...j.stages };
  j.takeoff.stages.forEach((k) => (j.stages[k] = { ...j.stages[k], needed: true }));
  j.log = [{ at: new Date().toISOString(), by: "Rollie", text: `Read ${read.length} drawing${read.length > 1 ? "s" : ""}: ${j.takeoff.parts} parts, about ${Math.round(j.takeoff.kg).toLocaleString("en-AU")} kg` }, ...(j.log || [])];
  return j;
}

export default function Planner({ user }) {
  const [jobs, setJobs] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [where, setWhere] = useState("browser");
  const [err, setErr] = useState("");
  const [openId, setOpenId] = useState(null);
  const [supOpen, setSupOpen] = useState(false);
  const [showLost, setShowLost] = useState(false);
  const [wonNote, setWonNote] = useState("");
  const timers = useRef({});
  const jobsRef = useRef([]);
  jobsRef.current = jobs || [];

  useEffect(() => {
    let live = true;
    loadAll(user)
      .then(async (r) => {
        if (!live) return;
        // Jobs this workshop won on VaradIQ come in by themselves.
        let add = [];
        if (user) {
          try {
            add = newWins(await supplierJobs(), r.jobs);
          } catch {
            add = []; // not a workshop, or the marketplace isn't set up
          }
        }
        if (!live) return;
        const all = [...add, ...r.jobs];
        setJobs(all);
        setSuppliers(r.suppliers);
        setWhere(r.where);
        if (add.length) {
          setWonNote(add.length === 1 ? `Won on VaradIQ: ${add[0].customerRef} ${add[0].title} was added to your planner.` : `${add.length} jobs you won on VaradIQ were added to your planner.`);
          for (const j of add) await saveJob(r.where, j, all).catch((e) => setErr(e.message));
        }
      })
      .catch(() => live && setJobs([]));
    return () => {
      live = false;
    };
  }, [user]);

  const putJob = (job) => {
    const all = [job, ...jobsRef.current.filter((j) => j.id !== job.id)];
    setJobs(all);
    clearTimeout(timers.current[job.id]);
    timers.current[job.id] = setTimeout(() => saveJob(where, job, all).catch((e) => setErr(e.message)), 500);
  };
  const removeJob = async (id) => {
    const job = jobsRef.current.find((j) => j.id === id);
    if (job?.varadiq) {
      // Kept (hidden) so the VaradIQ job doesn't come back next time.
      putJob({ ...job, hidden: true });
      setOpenId(null);
      return;
    }
    const all = jobsRef.current.filter((j) => j.id !== id);
    setJobs(all);
    setOpenId(null);
    await deleteJob(where, id, all).catch((e) => setErr(e.message));
  };

  const shown = jobs && jobs.filter((j) => !j.hidden);
  const live = (shown || []).filter((j) => showLost || phaseOf(j) !== "lost");
  const byPhase = useMemo(() => Object.fromEntries(PHASES.map((p) => [p.key, live.filter((j) => phaseOf(j) === p.key).sort((a, b) => (a.dueDate || "9") .localeCompare(b.dueDate || "9"))])), [live]);
  const overdue = (shown || []).filter(isOverdue).length;
  const lost = (shown || []).filter((j) => phaseOf(j) === "lost").length;
  const open = (shown || []).find((j) => j.id === openId);

  return (
    <main className="pb-10">
      <section className="bg-navy-950 text-white">
        <div className="section py-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-brand-400">Job planner</p>
              <h1 className="text-2xl font-bold sm:text-3xl">Every job, from first email to delivery</h1>
              <p className="mt-1 max-w-2xl text-slate-300">Drop an email and Rollie reads it, splits the job into stages and drafts the supplier quote requests. Nothing changes until you approve.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn border border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => setSupOpen(true)}>
                Suppliers ({suppliers.length})
              </button>
              <button
                className="btn border border-white/20 bg-white/10 text-white hover:bg-white/20"
                onClick={() => {
                  const j = blankJob(jobsRef.current);
                  j.log.unshift({ at: new Date().toISOString(), by: "You", text: "Job added by hand" });
                  putJob(j);
                  setOpenId(j.id);
                }}
              >
                + New job
              </button>
            </div>
          </div>
          <Rollie jobs={shown || []} suppliers={suppliers} putJob={putJob} openJob={setOpenId} />
        </div>
      </section>

      <div className="section">
        {where === "browser" && jobs && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <p>
            {cloudEnabled && !user ? (
              <>
                Jobs are kept in this browser only. <button className="font-semibold underline" onClick={() => go("/account")}>Sign in</button> to keep them in your account.
              </>
            ) : (
              <>Jobs are kept in this browser only. To keep them in your account, run <b>supabase/planner.sql</b> in Supabase (SQL Editor).</>
            )}{" "}
            Anyone using this computer can see them.
          </p>
          {(jobs.length > 0 || suppliers.length > 0) && (
            <button
              className="shrink-0 font-semibold underline"
              onClick={() => {
                if (!window.confirm("Remove every planner job and supplier saved in this browser? This can't be undone.")) return;
                clearBrowser();
                setJobs([]);
                setSuppliers([]);
              }}
            >
              Clear this browser
            </button>
          )}
          </div>
        )}
        {err && <p className="mt-4 text-sm text-red-700" role="alert">{err}</p>}

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {PHASES.map((p) => (
            <div key={p.key} className="card border-l-4 px-4 py-3" style={{ borderLeftColor: p.c }}>
              <p className="text-2xl font-bold tabular-nums">{byPhase[p.key]?.length || 0}</p>
              <p className="text-xs text-slate-500">{p.label}</p>
            </div>
          ))}
          <div className="card border-l-4 border-l-red-500 px-4 py-3">
            <p className={`text-2xl font-bold tabular-nums ${overdue ? "text-red-600" : ""}`}>{overdue}</p>
            <p className="text-xs text-slate-500">Overdue</p>
          </div>
        </div>

        {wonNote && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900" role="status">
            <p>🎉 {wonNote}</p>
            <button className="font-semibold underline" onClick={() => setWonNote("")}>OK</button>
          </div>
        )}
        {jobs === null ? (
          <p className="mt-10 text-center text-slate-500" role="status">Loading…</p>
        ) : !shown.length ? (
          <div className="card mt-6 p-8 text-center text-slate-600">
            No jobs yet. <b>Drop a customer's email</b> above. Rollie makes the job, reads any drawings attached and lists the stages it needs.
          </div>
        ) : (
          <div className="mt-6 flex gap-3 overflow-x-auto pb-3" aria-label="Job board">
            {PHASES.map((p) => (
              <section key={p.key} className="w-72 shrink-0 rounded-2xl bg-slate-100 p-3" aria-label={p.label}>
                <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.c }} aria-hidden="true" />
                  <span aria-hidden="true">{p.icon}</span> {p.label}
                  <span className="ml-auto text-slate-500">{byPhase[p.key].length}</span>
                </h2>
                <div className="space-y-2">
                  {byPhase[p.key].length ? byPhase[p.key].map((j) => <JobCard key={j.id} j={j} onOpen={() => setOpenId(j.id)} />) : <p className="px-1 py-4 text-center text-xs italic text-slate-400">No jobs here</p>}
                </div>
              </section>
            ))}
          </div>
        )}
        {lost > 0 && (
          <button className="mt-2 text-sm text-slate-500 underline" onClick={() => setShowLost(!showLost)}>
            {showLost ? "Hide" : "Show"} {lost} lost job{lost > 1 ? "s" : ""}
          </button>
        )}
      </div>

      {open && <JobPanel job={open} suppliers={suppliers} putJob={putJob} onClose={() => setOpenId(null)} onDelete={() => removeJob(open.id)} />}
      {supOpen && (
        <Suppliers
          list={suppliers}
          onClose={() => setSupOpen(false)}
          onSave={async (list, removed) => {
            setSuppliers(list);
            setSupOpen(false);
            await saveSuppliers(where, list, removed).catch((e) => setErr(e.message));
          }}
        />
      )}
    </main>
  );
}

function DueChip({ j }) {
  const d = daysLeft(j);
  if (d == null) return null;
  const done = ["delivered", "lost"].includes(phaseOf(j));
  const cls = done ? "bg-slate-100 text-slate-500" : d < 0 ? "bg-red-100 text-red-700" : d <= 3 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600";
  const txt = done ? `Due ${dateTxt(j.dueDate)}` : d < 0 ? `${-d} day${d === -1 ? "" : "s"} late` : d === 0 ? "Due today" : `${d} day${d === 1 ? "" : "s"} left`;
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{txt}</span>;
}

function JobCard({ j, onOpen }) {
  const pct = Math.round(progressOf(j) * 100);
  return (
    <button onClick={onOpen} className="card block w-full p-3 text-left transition hover:border-brand-400">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-500">
            {j.ref}
            {j.po ? ` · ${j.po}` : ""}
            {j.varadiq && <span className="ml-1.5 rounded bg-brand-100 px-1 py-px text-[10px] font-bold uppercase text-brand-800">VaradIQ</span>}
          </p>
          <p className="truncate font-semibold">{j.title || "Untitled job"}</p>
          <p className="truncate text-sm text-slate-600">{j.customer || "Customer not set"}</p>
        </div>
        {j.priority === "rush" && <span className="rounded-md border border-red-300 bg-red-50 px-1.5 text-[10px] font-bold text-red-700">RUSH</span>}
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {STAGES.filter((s) => j.stages?.[s.key]?.needed).map((s) => (
          <span key={s.key} className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${TONE[j.stages[s.key].status] || TONE.todo}`} title={`${s.label}: ${STATUS_LABEL[j.stages[s.key].status]}`}>
            <span aria-hidden="true">{s.icon}</span> {s.label}
            {j.stages[s.key].status === "done" ? " ✓" : ""}
          </span>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <div className="h-1.5 flex-1 rounded-full bg-slate-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
          <div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
        </div>
        <DueChip j={j} />
      </div>
    </button>
  );
}

// ---------- Rollie: drop an email ----------
function Rollie({ jobs, suppliers, putJob, openJob }) {
  const [drag, setDrag] = useState(false);
  const [paste, setPaste] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [state, setState] = useState(""); // "" | reading | applying
  const [note, setNote] = useState("");
  const [oops, setOops] = useState(false);
  const [prop, setProp] = useState(null); // { r, mail, target, pick }
  const fileIn = useRef(null);

  const read = async (mail) => {
    setState("reading");
    setNote("");
    setOops(false);
    setProp(null);
    try {
      const { res, data: r } = await aiPost("/api/read-email", {
          today: new Date().toISOString().slice(0, 10),
          email: { subject: mail.subject, from: mail.from, to: mail.to, date: String(mail.date || ""), text: mail.text, attachments: mail.attachments.map((a) => a.name) },
          jobs: jobs.filter((j) => !["delivered", "lost"].includes(phaseOf(j))).map((j) => ({ ref: j.ref, title: j.title, customer: j.customer, po: j.po, quoteNo: j.quoteNo, stages: STAGES.filter((s) => j.stages?.[s.key]?.needed).map((s) => s.key), phase: phaseOf(j) })),
          suppliers: suppliers.map((s) => ({ name: s.name, email: s.email, trades: s.trades })),
      });
      if (!res.ok || r.error) throw new Error(ERR[r.error] || "Rollie couldn't read that email. Try again, or paste the text.");
      const match = jobs.find((j) => j.ref === r.match_ref);
      const target = r.kind === "update" ? match?.id || "" : "new";
      const roles = Object.fromEntries((r.attachments || []).map((a) => [a.name, a.role]));
      const pick = Object.fromEntries(mail.attachments.filter((a) => isPdf(a) || isStep(a)).map((a) => [a.name, isStep(a) || roles[a.name] === "drawing" || (!roles[a.name] && target === "new")]));
      setProp({ r, mail, target, pick, roles });
    } catch (e) {
      setNote(e.message);
      setOops(true);
    }
    setState("");
  };

  const onFile = async (f) => {
    if (!f) return;
    try {
      const mail = await readEmailFile(f);
      if (!mail.text && !mail.subject) throw new Error("That file has no email text in it.");
      await read(mail);
    } catch (e) {
      setNote(e.message || "That email file couldn't be opened.");
      setOops(true);
      setState("");
    }
  };

  const target = prop && prop.target !== "new" ? jobs.find((j) => j.id === prop.target) : null;
  const preview = useMemo(() => {
    if (!prop || prop.target === "") return null;
    if (prop.target === "new") return jobFromEmail(prop.r, jobs, prop.mail);
    return target ? updateFromEmail(target, prop.r, prop.mail) : null;
  }, [prop, target, jobs]);
  const diff = preview ? diffOf(target, preview) : [];

  const approve = async () => {
    setState("applying");
    const notes = [];
    const files = prop.mail.attachments.filter((a) => prop.pick[a.name]);
    const read = files.length ? await readDrawings(files, (n) => notes.push(n)) : [];
    const j = withDrawings({ ...preview, emails: preview.emails.map((e, i, a) => (i === a.length - 1 ? { ...e, attachments: prop.mail.attachments.map((x) => `${x.name}${prop.roles[x.name] ? ` (${prop.roles[x.name].replace(/_/g, " ")})` : ""}`) } : e)) }, read);
    putJob(j);
    setProp(null);
    setPaste("");
    setShowPaste(false);
    setState("");
    setNote(notes.join(" "));
    openJob(j.id);
  };

  return (
    <div className="mt-6">
      {!prop && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Drop an email for Rollie to read, or press Enter to choose a file"
          onClick={() => state || fileIn.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !state && fileIn.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (!state) onFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed p-5 transition ${drag ? "border-brand-400 bg-brand-500/10" : "border-white/25 bg-white/5 hover:border-white/40"}`}
        >
          <RollieBot size={72} mood={state ? "thinking" : oops ? "oops" : "idle"} className="shrink-0" />
          <div className="min-w-0">
            <p className="font-semibold">{state === "reading" ? "Rollie is reading the email…" : state === "applying" ? "Rollie is reading the drawings…" : "Drop an email here for Rollie"}</p>
            <p className="text-sm text-slate-300">
              {state ? "This takes a few seconds." : "Drag an email from Outlook or Gmail (.msg or .eml, with its attachments), or click to choose one. A customer enquiry makes a new job; a supplier quote, PO or delivery note updates the job it's about."}
            </p>
          </div>
          <input ref={fileIn} type="file" className="hidden" accept=".eml,.msg,.txt,message/rfc822" onChange={(e) => onFile(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
        </div>
      )}
      {!prop && !state && (
        <div className="mt-2">
          <button className="text-sm text-slate-300 underline" onClick={() => setShowPaste(!showPaste)}>
            {showPaste ? "Hide" : "Or paste the email text"}
          </button>
          {showPaste && (
            <div className="mt-2">
              <label htmlFor="paste-mail" className="sr-only">
                Email text
              </label>
              <textarea id="paste-mail" className="input min-h-32 font-mono text-xs" placeholder={"From: Sam <sam@acme.com.au>\nSubject: Quote request\n\nHi, please quote 6 off 8 mm plates…"} value={paste} onChange={(e) => setPaste(e.target.value)} />
              <button className="btn-primary mt-2" disabled={paste.trim().length < 10} onClick={() => read(fromText(paste))}>
                Ask Rollie to read it
              </button>
            </div>
          )}
        </div>
      )}
      {note && (
        <p className="mt-3 rounded-xl bg-amber-100 px-4 py-2.5 text-sm text-amber-900" role="status">
          {note}
        </p>
      )}

      {prop && (
        <div className="card mt-2 p-5 text-slate-900" aria-live="polite">
          <div className="flex items-start gap-3">
            <RollieBot size={52} mood={state === "applying" ? "thinking" : "happy"} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{prop.mail.subject || "Email"}{prop.mail.from ? ` · ${prop.mail.from}` : ""}</p>
              <p className="font-semibold">{prop.r.summary}</p>
              {prop.r.kind === "update" && prop.r.match_reason && <p className="text-sm text-slate-600">{prop.r.match_reason}</p>}
            </div>
          </div>

          <div className="mt-4">
            <label className="label" htmlFor="prop-target">
              {prop.r.kind === "unrelated" ? "Rollie thinks this email isn't about a job. Use it for:" : "Apply to"}
            </label>
            <select id="prop-target" className="input max-w-md" value={prop.target} onChange={(e) => setProp({ ...prop, target: e.target.value })}>
              <option value="">Choose…</option>
              <option value="new">A new job</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.ref} · {j.title || "Untitled"}
                  {j.customer ? ` (${j.customer})` : ""}
                </option>
              ))}
            </select>
          </div>

          {preview && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">What changes</caption>
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-1 pr-3 font-semibold">{prop.target === "new" ? `New job ${preview.ref}` : `Changes to ${preview.ref}`}</th>
                    {prop.target !== "new" && <th className="py-1 pr-3 font-semibold">Now</th>}
                    <th className="py-1 font-semibold">{prop.target === "new" ? "" : "After"}</th>
                  </tr>
                </thead>
                <tbody>
                  {diff.length ? (
                    diff.map(([k, a, b]) => (
                      <tr key={k} className="border-t border-slate-100">
                        <td className="py-1.5 pr-3 text-slate-500">{k}</td>
                        {prop.target !== "new" && <td className="py-1.5 pr-3 text-slate-400 line-through">{a}</td>}
                        <td className="py-1.5 font-medium">{b}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="py-2 text-slate-500" colSpan={3}>
                        No field changes. The email is added to the job's history.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {prop.mail.attachments.length > 0 && (
            <div className="mt-4">
              <p className="label">Attachments</p>
              <ul className="space-y-1 text-sm">
                {prop.mail.attachments.map((a) => (
                  <li key={a.name} className="flex flex-wrap items-center gap-2">
                    {a.name in prop.pick ? (
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={prop.pick[a.name]} onChange={(e) => setProp({ ...prop, pick: { ...prop.pick, [a.name]: e.target.checked } })} />
                        <span>{a.name}</span>
                        <span className="text-slate-500">· read as a drawing</span>
                      </label>
                    ) : (
                      <span>📎 {a.name}</span>
                    )}
                    {prop.roles[a.name] && <span className="chip">{prop.roles[a.name].replace(/_/g, " ")}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {prop.r.questions?.length > 0 && (
            <ul className="mt-4 list-disc space-y-1 rounded-xl bg-amber-50 py-2.5 pl-8 pr-4 text-sm text-amber-900">
              {prop.r.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={!preview || state === "applying"} onClick={approve}>
              {state === "applying" ? "Reading drawings…" : prop.target === "new" ? `Approve: create ${preview?.ref || "job"}` : preview ? `Approve: update ${preview.ref}` : "Approve"}
            </button>
            <button className="btn-ghost" disabled={state === "applying"} onClick={() => setProp(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- one job ----------
function Field({ label, children, id }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children}
    </div>
  );
}

function Draft({ draft, to, onSent, sentLabel }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="text-xs text-slate-500">To: {to || "(add their email)"}</p>
      <p className="mt-1 text-sm font-semibold">{draft.subject}</p>
      <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap font-sans text-sm text-slate-700">{draft.body}</pre>
      <div className="mt-3 flex flex-wrap gap-2">
        <a className="btn-primary px-4 py-2" href={mailto(to, draft)}>
          Open in email
        </a>
        <button
          className="btn-ghost px-4 py-2"
          onClick={() => {
            navigator.clipboard?.writeText(`${draft.subject}\n\n${draft.body}`);
            setCopied(true);
          }}
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
        <button className="btn-ghost px-4 py-2" onClick={onSent}>
          {sentLabel}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-500">Attach the drawings yourself (download them from Develop). Replies that keep the job number in the subject can be dropped on Rollie.</p>
    </div>
  );
}

function JobPanel({ job, suppliers, putJob, onClose, onDelete }) {
  const [draftFor, setDraftFor] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const fileIn = useRef(null);
  const ref = useRef(null);
  const j = job;
  const set = (patch, log) => putJob({ ...j, ...patch, log: log ? [{ at: new Date().toISOString(), by: "You", text: log }, ...(j.log || [])] : j.log });
  const setStage = (k, patch, log) => set({ stages: { ...j.stages, [k]: { ...j.stages[k], ...patch } } }, log);
  const inp = (k) => ({ id: `job-${k}`, className: "input", value: j[k] || "", onChange: (e) => set({ [k]: e.target.value }) });
  const q = quoteOf(j);
  const phase = phaseOf(j);

  useEffect(() => {
    ref.current?.focus();
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const addDrawings = async (files) => {
    setBusy(true);
    setNote("");
    const notes = [];
    const list = await Promise.all([...files].map(async (f) => ({ name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) })));
    const read = await readDrawings(list, (n) => notes.push(n));
    if (read.length) putJob(withDrawings(j, read));
    setNote(notes.join(" ") || (read.length ? "" : "Choose a PDF drawing or a STEP model."));
    setBusy(false);
  };
  const openDevelop = () => {
    sessionStorage.setItem("varadiq-import", JSON.stringify(j.drawings.map((d) => ({ ...d.data, jobTitle: `${j.ref}${j.title ? ` ${j.title}` : ""}` }))));
    go("/develop");
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-navy-950/50" onClick={onClose}>
      <aside ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Job ${j.ref}`} className="h-full w-full max-w-2xl overflow-y-auto bg-white p-5 shadow-2xl outline-none sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-500">
              {j.ref} · {PHASES.find((p) => p.key === phase)?.label || "Lost"}
            </p>
            <label htmlFor="job-title" className="sr-only">
              Job title
            </label>
            <input {...inp("title")} id="job-title" placeholder="Job title" className="w-full border-0 p-0 text-xl font-bold focus:outline-none focus:ring-0" />
          </div>
          <button onClick={onClose} className="rounded-full p-2 text-slate-500 hover:bg-slate-100" aria-label="Close">
            ✕
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {j.status === "open" && <button className="btn-ghost px-4 py-2" onClick={() => set({ status: "quote_sent" }, "Marked quote sent")}>Quote sent</button>}
          {["open", "quote_sent"].includes(j.status) && <button className="btn-primary px-4 py-2" onClick={() => set({ status: "won" }, "Job won")}>Won: start the job</button>}
          {j.status === "won" && j.materialStatus !== "received" && <button className="btn-ghost px-4 py-2" onClick={() => set({ materialStatus: "received" }, "Material received")}>Material received</button>}
          {phase === "dispatch" && <button className="btn-primary px-4 py-2" onClick={() => set({ deliveredAt: new Date().toISOString(), stages: j.stages.transport?.needed ? { ...j.stages, transport: { ...j.stages.transport, status: "done" } } : j.stages }, "Delivered")}>Mark delivered</button>}
          {j.status !== "lost" && phase !== "delivered" && <button className="btn-ghost px-4 py-2" onClick={() => set({ status: "lost" }, "Marked lost")}>Lost</button>}
          {(j.status === "lost" || phase === "delivered") && <button className="btn-ghost px-4 py-2" onClick={() => set({ status: j.status === "lost" ? "open" : j.status, deliveredAt: null }, "Reopened")}>Reopen</button>}
        </div>

        <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">Customer</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Field label="Customer" id="job-customer"><input {...inp("customer")} /></Field>
          <Field label="Contact" id="job-contact"><input {...inp("contact")} /></Field>
          <Field label="Contact email" id="job-contactEmail"><input {...inp("contactEmail")} type="email" /></Field>
          <Field label="Customer PO" id="job-po"><input {...inp("po")} /></Field>
          <Field label="Our quote #" id="job-quoteNo"><input {...inp("quoteNo")} /></Field>
          <Field label="Customer's reference" id="job-customerRef"><input {...inp("customerRef")} /></Field>
          <Field label="Due date" id="job-dueDate"><input {...inp("dueDate")} type="date" /></Field>
          <Field label="Priority" id="job-priority">
            <select {...inp("priority")}>
              <option value="normal">Normal</option>
              <option value="rush">Rush</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Delivery address (if we deliver)" id="job-deliveryAddress"><input {...inp("deliveryAddress")} /></Field>
          </div>
        </div>

        <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">Drawings &amp; take-off</h3>
        {j.takeoff ? (
          <div className="mt-2 rounded-xl bg-slate-50 p-3 text-sm">
            <p>
              <b>{j.takeoff.parts}</b> parts · about <b>{Math.round(j.takeoff.kg).toLocaleString("en-AU")} kg</b>
              {j.takeoff.paintM2 != null && <> · paint about <b>{j.takeoff.paintM2} m²</b></>}
            </p>
            {j.takeoff.flat > 0 && <p className="text-slate-600">Flat cutting: {j.takeoff.flat} parts</p>}
            {j.takeoff.bending && <p className="text-slate-600">Bending: {j.takeoff.bending}</p>}
            {j.takeoff.rolling && <p className="text-slate-600">Rolling: {j.takeoff.rolling}</p>}
            {j.takeoff.other > 0 && <p className="text-slate-600">Check by hand: {j.takeoff.other} parts</p>}
            {j.takeoff.truck && <p className="text-slate-600">Truck: {j.takeoff.truck}</p>}
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-500">No drawings read yet.</p>
        )}
        {j.parts?.length > 0 && (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Parts</caption>
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-1 pr-2">Mark</th>
                  <th className="py-1 pr-2">Description</th>
                  <th className="py-1 pr-2">Material</th>
                  <th className="py-1 pr-2 text-right">Qty</th>
                  <th className="py-1 text-right">kg each</th>
                </tr>
              </thead>
              <tbody>
                {j.parts.map((p, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="py-1 pr-2 font-semibold">{p.mark}</td>
                    <td className="py-1 pr-2">{p.description}</td>
                    <td className="py-1 pr-2 text-slate-600">{[p.material, p.thickness ? `${p.thickness} mm` : ""].filter(Boolean).join(" · ")}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{p.qty}</td>
                    <td className="py-1 text-right tabular-nums">{p.kgEach ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {j.drawings?.length > 0 && <p className="mt-2 text-sm text-slate-600">{j.drawings.map((d) => d.name).join(", ")}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {j.drawings?.length > 0 && <button className="btn-primary px-4 py-2" onClick={openDevelop}>Open in Develop</button>}
          <button className="btn-ghost px-4 py-2" disabled={busy} onClick={() => fileIn.current?.click()}>
            {busy ? "Reading…" : "+ Add drawing (PDF or STEP)"}
          </button>
          <input ref={fileIn} type="file" multiple className="hidden" accept=".pdf,.step,.stp" onChange={(e) => addDrawings(e.target.files).finally(() => (e.target.value = ""))} />
        </div>
        {note && <p className="mt-2 text-sm text-amber-800">{note}</p>}

        <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">Stages</h3>
        <p className="text-sm text-slate-500">Tick what this job needs. For outside work, pick the supplier and draft the quote request.</p>
        <ul className="mt-2 space-y-2">
          {STAGES.map((s) => {
            const st = j.stages[s.key];
            const sup = suppliers.find((x) => x.name === st.supplier);
            const fits = [...suppliers].sort((a, b) => (b.trades || []).includes(s.key) - (a.trades || []).includes(s.key));
            const sid = `st-${s.key}`;
            return (
              <li key={s.key} className={`rounded-xl border p-3 ${st.needed ? "border-slate-300" : "border-slate-200 bg-slate-50"}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex flex-1 items-center gap-2 font-semibold">
                    <input type="checkbox" checked={st.needed} onChange={(e) => setStage(s.key, { needed: e.target.checked })} />
                    <span aria-hidden="true">{s.icon}</span> {s.label}
                  </label>
                  {st.needed && <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${TONE[st.status]}`}>{STATUS_LABEL[st.status]}</span>}
                </div>
                {st.needed && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <Field label="Who does it" id={`${sid}-who`}>
                      <select
                        id={`${sid}-who`}
                        className="input"
                        value={st.inHouse ? "__in" : st.supplier && !sup ? "__other" : st.supplier}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === "__in") setStage(s.key, { inHouse: true, supplier: "" });
                          else if (v === "__other") setStage(s.key, { inHouse: false, supplier: st.supplier || " " });
                          else setStage(s.key, { inHouse: false, supplier: v });
                        }}
                      >
                        <option value="">Choose…</option>
                        <option value="__in">In-house (our workshop)</option>
                        {fits.map((x) => (
                          <option key={x.id} value={x.name}>
                            {x.name}
                            {(x.trades || []).includes(s.key) ? "" : " (other trade)"}
                          </option>
                        ))}
                        <option value="__other">Another supplier…</option>
                      </select>
                    </Field>
                    {!st.inHouse && st.supplier !== "" && !sup ? (
                      <Field label="Supplier name" id={`${sid}-name`}>
                        <input id={`${sid}-name`} className="input" value={st.supplier.trim()} onChange={(e) => setStage(s.key, { supplier: e.target.value || " " })} />
                      </Field>
                    ) : (
                      <div className="hidden sm:block" />
                    )}
                    <Field label="Status" id={`${sid}-status`}>
                      <select id={`${sid}-status`} className="input" value={st.status} onChange={(e) => setStage(s.key, { status: e.target.value }, `${s.label}: ${STATUS_LABEL[e.target.value]}`)}>
                        {STATUS.filter(([k]) => !st.inHouse || !["requested", "quoted"].includes(k)).map(([k, l]) => (
                          <option key={k} value={k}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={st.inHouse ? "Cost ex GST" : "Price ex GST"} id={`${sid}-price`}>
                        <input id={`${sid}-price`} className="input" inputMode="decimal" value={st.price ?? ""} onChange={(e) => setStage(s.key, { price: e.target.value.replace(/[^\d.]/g, "") })} />
                      </Field>
                      <Field label="Lead (days)" id={`${sid}-lead`}>
                        <input id={`${sid}-lead`} className="input" inputMode="numeric" value={st.leadDays ?? ""} onChange={(e) => setStage(s.key, { leadDays: e.target.value.replace(/\D/g, "") })} />
                      </Field>
                    </div>
                    <Field label="Booked / ready date" id={`${sid}-date`}>
                      <input id={`${sid}-date`} type="date" className="input" value={st.date || ""} onChange={(e) => setStage(s.key, { date: e.target.value })} />
                    </Field>
                    <Field label="Note" id={`${sid}-note`}>
                      <input id={`${sid}-note`} className="input" value={st.note || ""} placeholder={s.key === "painting" ? "e.g. Powder coat, Monument" : ""} onChange={(e) => setStage(s.key, { note: e.target.value })} />
                    </Field>
                    {!st.inHouse && (
                      <div className="sm:col-span-2">
                        <button className="text-sm font-semibold text-brand-700 underline" onClick={() => setDraftFor(draftFor === s.key ? "" : s.key)}>
                          {draftFor === s.key ? "Hide quote request" : `Draft quote request${st.supplier.trim() ? ` to ${st.supplier.trim()}` : ""}`}
                        </button>
                        {draftFor === s.key && (
                          <Draft
                            draft={supplierDraft(j, s.key, sup || { name: st.supplier.trim() })}
                            to={sup?.email}
                            sentLabel="Mark as requested"
                            onSent={() => {
                              setStage(s.key, { status: "requested" }, `${s.label}: quote requested${st.supplier.trim() ? ` from ${st.supplier.trim()}` : ""}`);
                              setDraftFor("");
                            }}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {j.varadiq ? (
          <>
            <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">Agreed on VaradIQ</h3>
            <div className="mt-2 rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm">
              <p>
                <b>{j.varadiq.price == null ? "Price in Jobs" : `${money(j.varadiq.price)} ex GST`}</b>
                {j.varadiq.leadDays != null && <> · {j.varadiq.leadDays} working days</>} · {j.varadiq.ref}
              </p>
              <p className="mt-1 text-slate-600">VaradIQ manages the customer and pays you. Download the drawings, answer questions and update the customer's tracking in Jobs.</p>
              <button className="btn-primary mt-3 px-4 py-2" onClick={() => go("/jobs")}>Open in Jobs</button>
            </div>
          </>
        ) : (
        <>
        <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">Customer quote</h3>
        <div className="mt-2 rounded-xl border border-slate-200 p-3 text-sm">
          <table className="w-full">
            <caption className="sr-only">Quote build-up</caption>
            <tbody>
              {q.lines.map((l) => (
                <tr key={l.key}>
                  <td className="py-1">{l.label}</td>
                  <td className="py-1 text-slate-500">{l.supplier?.trim() || "—"}</td>
                  <td className="py-1 text-right tabular-nums">{l.cost == null ? <span className="text-amber-700">no price yet</span> : money(l.cost)}</td>
                </tr>
              ))}
              <tr>
                <td className="py-1" colSpan={2}>
                  <label htmlFor="q-own">Own costs (material, labour, welding)</label>
                </td>
                <td className="py-1 text-right">
                  <input id="q-own" className="input w-28 px-2 py-1 text-right" inputMode="decimal" value={j.quote?.ownCost ?? ""} onChange={(e) => set({ quote: { ...j.quote, ownCost: e.target.value.replace(/[^\d.]/g, "") } })} />
                </td>
              </tr>
              <tr>
                <td className="py-1" colSpan={2}>
                  <label htmlFor="q-margin">Margin %</label>
                </td>
                <td className="py-1 text-right">
                  <input id="q-margin" className="input w-28 px-2 py-1 text-right" inputMode="decimal" value={j.quote?.marginPct ?? 20} onChange={(e) => set({ quote: { ...j.quote, marginPct: e.target.value.replace(/[^\d.]/g, "") } })} />
                </td>
              </tr>
              <tr className="border-t border-slate-200 font-semibold">
                <td className="pt-2" colSpan={2}>
                  Price to customer
                </td>
                <td className="pt-2 text-right tabular-nums">
                  {money(q.sell)} + GST = {money(q.total)}
                </td>
              </tr>
            </tbody>
          </table>
          {q.missing.length > 0 && <p className="mt-2 text-amber-800">Waiting on prices: {q.missing.map((m) => m.label).join(", ")}.</p>}
          <button className="mt-3 text-sm font-semibold text-brand-700 underline" onClick={() => setDraftFor(draftFor === "customer" ? "" : "customer")}>
            {draftFor === "customer" ? "Hide quote email" : "Draft quote email to the customer"}
          </button>
          {draftFor === "customer" && (
            <Draft
              draft={customerDraft(j)}
              to={j.contactEmail}
              sentLabel="Mark quote sent"
              onSent={() => {
                set({ status: j.status === "open" ? "quote_sent" : j.status, quote: { ...j.quote, sentAt: new Date().toISOString(), total: q.total } }, `Quote sent: ${money(q.total)} incl. GST`);
                setDraftFor("");
              }}
            />
          )}
        </div>
        </>
        )}

        <div className="mt-5" />
        <Field label="Notes" id="job-notes">
          <textarea {...inp("notes")} className="input mt-1 min-h-20" />
        </Field>

        {j.emails?.length > 0 && (
          <>
            <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">Emails read</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {[...j.emails].reverse().map((e, i) => (
                <li key={i} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">
                    {dateTxt(e.at)} · {e.from || "unknown sender"}
                  </p>
                  <p className="font-medium">{e.subject || "(no subject)"}</p>
                  <p className="text-slate-600">{e.summary}</p>
                  {e.attachments?.length > 0 && <p className="text-xs text-slate-500">📎 {e.attachments.join(", ")}</p>}
                </li>
              ))}
            </ul>
          </>
        )}

        <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">History</h3>
        <ul className="mt-2 space-y-1 text-sm">
          {(j.log || []).slice(0, 30).map((l, i) => (
            <li key={i}>
              <span className="text-slate-500">
                {dateTxt(l.at)} · {l.by}:
              </span>{" "}
              {l.text}
            </li>
          ))}
        </ul>

        <button
          className="mt-8 text-sm font-semibold text-red-700 underline"
          onClick={() => {
            if (window.confirm(j.varadiq ? `Remove ${j.ref} from your planner? The order stays in Jobs and won't be added again.` : `Delete job ${j.ref}? This can't be undone.`)) onDelete();
          }}
        >
          {j.varadiq ? "Remove from planner" : "Delete job"}
        </button>
      </aside>
    </div>
  );
}

// ---------- your suppliers ----------
function Suppliers({ list, onClose, onSave }) {
  const [rows, setRows] = useState(() => (list.length ? list : [{ id: uid(), name: "", email: "", phone: "", trades: [] }]));
  const [removed, setRemoved] = useState([]);
  const up = (id, patch) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const valid = rows.filter((r) => r.name.trim());
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-navy-950/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="sup-title" className="card my-8 w-full max-w-3xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h2 id="sup-title" className="text-lg font-bold">
              Your suppliers
            </h2>
            <p className="text-sm text-slate-600">Add the companies you use once. Rollie recognises their replies, and quote requests go to their email.</p>
          </div>
          <button onClick={onClose} className="rounded-full p-2 text-slate-500 hover:bg-slate-100" aria-label="Close">
            ✕
          </button>
        </div>
        <ul className="mt-4 space-y-3">
          {rows.map((r, i) => (
            <li key={r.id} className="rounded-xl border border-slate-200 p-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <div>
                  <label className="label" htmlFor={`sup-name-${i}`}>Company</label>
                  <input id={`sup-name-${i}`} className="input" value={r.name} placeholder="e.g. Southern Coatings" onChange={(e) => up(r.id, { name: e.target.value })} />
                </div>
                <div>
                  <label className="label" htmlFor={`sup-email-${i}`}>Quote email</label>
                  <input id={`sup-email-${i}`} type="email" className="input" value={r.email} onChange={(e) => up(r.id, { email: e.target.value })} />
                </div>
                <div>
                  <label className="label" htmlFor={`sup-phone-${i}`}>Phone</label>
                  <input id={`sup-phone-${i}`} className="input" value={r.phone || ""} onChange={(e) => up(r.id, { phone: e.target.value })} />
                </div>
              </div>
              <fieldset className="mt-2">
                <legend className="sr-only">What {r.name || "this supplier"} does</legend>
                <div className="flex flex-wrap gap-1.5">
                  {STAGES.map((s) => {
                    const on = (r.trades || []).includes(s.key);
                    return (
                      <label key={s.key} className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium ${on ? "border-brand-500 bg-brand-50 text-brand-800" : "border-slate-300 text-slate-600"}`}>
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => up(r.id, { trades: on ? r.trades.filter((t) => t !== s.key) : [...(r.trades || []), s.key] })} />
                        {s.icon} {s.label}
                      </label>
                    );
                  })}
                  <button
                    className="ml-auto text-xs font-semibold text-red-700 underline"
                    onClick={() => {
                      setRows(rows.filter((x) => x.id !== r.id));
                      if (list.some((x) => x.id === r.id)) setRemoved([...removed, r.id]);
                    }}
                  >
                    Remove
                  </button>
                </div>
              </fieldset>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={() => setRows([...rows, { id: uid(), name: "", email: "", phone: "", trades: [] }])}>
            + Add supplier
          </button>
          <button className="btn-primary ml-auto" onClick={() => onSave(valid.map((r) => ({ ...r, name: r.name.trim(), email: r.email.trim() })), removed)}>
            Save suppliers
          </button>
        </div>
      </div>
    </div>
  );
}
