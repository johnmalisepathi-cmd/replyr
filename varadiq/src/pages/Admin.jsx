import { useEffect, useState } from "react";
import { PROCESSES, REQUEST_STATUS, SUPPLIER_STATUS, allRequests, allSuppliers, fileLink, fmtDate, fmtSize, isAdmin, matchSuppliers, setRequestStatus, setSupplierStatus } from "../lib/market.js";
import SignInBox from "../components/SignInBox.jsx";
import AdminRfqs from "../components/AdminRfqs.jsx";
import { TwoStepCard } from "../components/TwoStep.jsx";
import { twoStepStatus } from "../lib/twoStep.js";

// VaradIQ's own view: every quote request and every workshop.
export default function Admin({ user }) {
  const [allowed, setAllowed] = useState(null);
  const [tab, setTab] = useState("rfqs");
  const [requests, setRequests] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [note, setNote] = useState("");

  const load = async () => {
    try {
      const [r, s] = await Promise.all([allRequests(), allSuppliers()]);
      setRequests(r);
      setSuppliers(s);
    } catch (e) {
      setNote(`Couldn't load: ${e.message}`);
    }
  };
  useEffect(() => {
    if (!user) return;
    // Admins see every job and workshop, so the admin page needs two-step sign-in.
    Promise.all([isAdmin(), twoStepStatus().catch(() => ({ on: false }))]).then(([ok, two]) => {
      setAllowed(ok ? (two.on ? true : "needs-two-step") : false);
      if (ok && two.on) load();
    });
  }, [user]);

  if (!user) return <main className="section py-12"><SignInBox title="Admin sign-in" text="Sign in with your VaradIQ admin email." next="/admin" /></main>;
  if (allowed === null) return <main className="section py-16 text-center text-slate-500" role="status">Checking access…</main>;
  if (!allowed) return <main className="section py-16 text-center text-slate-600">This page is for the VaradIQ team only.</main>;
  if (allowed === "needs-two-step")
    return (
      <main className="section max-w-lg py-12">
        <h1 className="text-2xl font-bold">Turn on two-step sign-in first</h1>
        <p className="mt-2 text-slate-600">The admin page shows every customer, workshop and price, so it needs a 6-digit code from Google Authenticator as well as the sign-in email. Turn it on below, then reload this page.</p>
        <TwoStepCard />
      </main>
    );

  const pending = suppliers.filter((s) => s.status === "pending").length;
  const open = requests.filter((r) => !["delivered", "cancelled"].includes(r.status)).length;
  const replace = (list, row) => list.map((x) => (x.id === row.id ? row : x));

  return (
    <main className="section py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Admin</p>
          <h1 className="text-2xl font-bold">VaradIQ marketplace</h1>
        </div>
        <button onClick={load} className="btn-ghost px-4 py-2">↻ Refresh</button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat n={open} label="Open requests" />
        <Stat n={requests.length} label="All requests" />
        <Stat n={suppliers.filter((s) => s.status === "verified").length} label="Verified workshops" />
        <Stat n={pending} label="Workshops to review" />
      </div>
      <div className="mt-6 flex flex-wrap gap-2" role="tablist">
        <Tab on={tab === "rfqs"} onClick={() => setTab("rfqs")}>Requests for quote</Tab>
        <Tab on={tab === "requests"} onClick={() => setTab("requests")}>Simple quote requests ({requests.length})</Tab>
        <Tab on={tab === "suppliers"} onClick={() => setTab("suppliers")}>Workshops ({suppliers.length}){pending ? ` · ${pending} new` : ""}</Tab>
      </div>
      {note && <p className="mt-3 text-sm text-red-700" role="alert">{note}</p>}

      {tab === "rfqs" ? (
        <AdminRfqs suppliers={suppliers} />
      ) : tab === "requests" ? (
        <ul className="mt-4 space-y-4">
          {requests.length === 0 && <li className="text-sm text-slate-500">No requests yet.</li>}
          {requests.map((r) => <RequestCard key={r.id} r={r} suppliers={suppliers} onSaved={(row) => setRequests(replace(requests, row))} />)}
        </ul>
      ) : (
        <ul className="mt-4 space-y-4">
          {suppliers.length === 0 && <li className="text-sm text-slate-500">No workshops yet.</li>}
          {suppliers.map((s) => <SupplierCard key={s.id} s={s} onSaved={(row) => setSuppliers(replace(suppliers, row))} />)}
        </ul>
      )}
    </main>
  );
}

function RequestCard({ r, suppliers, onSaved }) {
  const [status, setStatus] = useState(r.status);
  const [note, setNote] = useState(r.admin_note || "");
  const [needs, setNeeds] = useState([]);
  const [msg, setMsg] = useState("");
  const matches = needs.length ? matchSuppliers(suppliers, needs) : [];
  const open = async (path) => {
    try {
      window.open(await fileLink(path), "_blank", "noopener");
    } catch (e) {
      setMsg(`Couldn't open the file: ${e.message}`);
    }
  };
  return (
    <li className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold">{r.title}</p>
          <p className="text-sm text-slate-500">
            {fmtDate(r.created_at)} · {r.contact_name || "No name"} {r.contact_phone ? `· ${r.contact_phone}` : ""}
          </p>
        </div>
        <span className="rounded-full bg-sky-100 px-3 py-1 text-sm font-semibold text-sky-800">{REQUEST_STATUS[r.status]}</span>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <Info k="Quantity" v={`${r.quantity} sets`} />
        <Info k="Material" v={r.material} />
        <Info k="Finish" v={r.finish} />
        <Info k="Needed by" v={fmtDate(r.needed_by)} />
        <Info k="Deliver to" v={r.delivery_suburb} />
      </dl>
      {r.description && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{r.description}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {r.files.map((f) => (
          <button key={f.path} onClick={() => open(f.path)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:border-slate-400">📄 {f.name} <span className="text-slate-400">{fmtSize(f.size)}</span></button>
        ))}
      </div>

      <details className="mt-4 rounded-xl bg-slate-50 p-3">
        <summary className="cursor-pointer text-sm font-semibold">Find matching workshops</summary>
        <p className="mt-2 text-xs text-slate-500">Tick the processes this job needs:</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {PROCESSES.map((p) => (
            <button key={p} type="button" aria-pressed={needs.includes(p)} onClick={() => setNeeds(needs.includes(p) ? needs.filter((x) => x !== p) : [...needs, p])} className={`rounded-full border px-2.5 py-1 text-xs ${needs.includes(p) ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 bg-white"}`}>{p}</button>
          ))}
        </div>
        {needs.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {matches.length === 0 && <li className="text-slate-500">No verified workshop offers all of these yet. Try fewer processes.</li>}
            {matches.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
                <span><strong>{s.company}</strong> · {s.suburb} {s.state} · {s.lead_time_days ? `${s.lead_time_days} days` : "lead time ?"}</span>
                <a className="text-brand-700 underline" href={`mailto:${s.email}?subject=${encodeURIComponent(`Quote request: ${r.title}`)}`}>Email</a>
              </li>
            ))}
          </ul>
        )}
      </details>

      <div className="mt-4 grid gap-2 sm:grid-cols-[200px_minmax(0,1fr)_auto]">
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {Object.entries(REQUEST_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Internal note (only admins see this)" aria-label="Internal note" />
        <button
          className="btn-dark px-4"
          onClick={async () => {
            try {
              onSaved(await setRequestStatus(r.id, status, note));
              setMsg("Saved ✓");
            } catch (e) {
              setMsg(`Couldn't save: ${e.message}`);
            }
          }}
        >
          Save
        </button>
      </div>
      {msg && <p className="mt-2 text-sm text-slate-600" role="status">{msg}</p>}
    </li>
  );
}

function SupplierCard({ s, onSaved }) {
  const [note, setNote] = useState(s.admin_note || "");
  const [msg, setMsg] = useState("");
  const set = async (status) => {
    try {
      onSaved(await setSupplierStatus(s.id, status, note));
      setMsg(`Marked ${SUPPLIER_STATUS[status]}`);
    } catch (e) {
      setMsg(`Couldn't save: ${e.message}`);
    }
  };
  return (
    <li className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-semibold">{s.company}</p>
          <p className="text-sm text-slate-500">{s.suburb} {s.state} {s.postcode} · ABN {s.abn || "not given"} · joined {fmtDate(s.created_at)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${s.status === "verified" ? "bg-emerald-100 text-emerald-800" : s.status === "rejected" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{SUPPLIER_STATUS[s.status]}</span>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <Info k="Contact" v={`${s.contact_name} · ${s.phone || ""}`} />
        <Info k="Email" v={s.email} />
        <Info k="Max thickness" v={s.max_thickness_mm ? `${s.max_thickness_mm} mm` : ""} />
        <Info k="Max size" v={s.max_size} />
        <Info k="Lead time" v={s.lead_time_days ? `${s.lead_time_days} days` : ""} />
        <Info k="Certifications" v={s.certifications} />
      </dl>
      <p className="mt-3 text-sm"><strong>Processes:</strong> {s.processes.join(", ") || "none"}</p>
      <p className="mt-1 text-sm"><strong>Materials:</strong> {s.materials.join(", ") || "none"}</p>
      {s.notes && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{s.notes}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input className="input max-w-md flex-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to the workshop (shown if not approved)" aria-label="Note" />
        <button className="btn bg-emerald-600 px-4 text-white hover:bg-emerald-700" onClick={() => set("verified")}>Verify</button>
        <button className="btn border border-red-300 px-4 text-red-700 hover:bg-red-50" onClick={() => set("rejected")}>Reject</button>
        {s.status !== "pending" && <button className="btn-ghost px-3 text-sm" onClick={() => set("pending")}>Back to pending</button>}
      </div>
      {msg && <p className="mt-2 text-sm text-slate-600" role="status">{msg}</p>}
    </li>
  );
}

const Info = ({ k, v }) => (v ? <div><dt className="inline text-slate-500">{k}: </dt><dd className="inline">{v}</dd></div> : null);
const Stat = ({ n, label }) => <div className="card px-4 py-3"><p className="text-2xl font-bold">{n}</p><p className="text-xs text-slate-500">{label}</p></div>;
const Tab = ({ on, onClick, children }) => <button role="tab" aria-selected={on} onClick={onClick} className={`rounded-full px-4 py-2 text-sm font-semibold ${on ? "bg-navy-950 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>{children}</button>;
