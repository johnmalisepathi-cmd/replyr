import { useEffect, useState } from "react";
import SignInBox from "../components/SignInBox.jsx";
import { RFQ_STATUS, acceptOffer, aud, customerOffers, myRfqs, ownFileLink, payRfq } from "../lib/rfq.js";
import JobQA from "../components/JobQA.jsx";
import JobTrack from "../components/JobTrack.jsx";
import { go } from "../lib/router.js";

// A customer's requests for quote: status, parts and files, and the offers
// from workshops (shown as Offer A, B, C; VaradIQ manages the job).

const TONE = { amber: "bg-amber-100 text-amber-800", blue: "bg-blue-100 text-blue-800", teal: "bg-emerald-100 text-emerald-800", grey: "bg-slate-100 text-slate-600" };
const date = (s) => (s ? new Date(s).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "-");

export default function MyQuotes({ user }) {
  const [rfqs, setRfqs] = useState(null);
  const [err, setErr] = useState("");
  const load = () => myRfqs(user.id).then(setRfqs).catch((e) => setErr(e.message));
  useEffect(() => {
    if (user) load();
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <main className="section py-12"><SignInBox title="Sign in to see your quotes" text="Use the email you sent your request with." next="/my-quotes" /></main>;
  return (
    <main className="section py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">My quotes</p>
          <h1 className="text-2xl font-bold">Requests for quote</h1>
          <p className="mt-1 text-slate-600">Prices come from verified workshops. VaradIQ manages the job from quote to delivery.</p>
        </div>
        <button onClick={() => go("/develop")} className="btn-primary">New request from a drawing</button>
      </div>
      {err && <p className="mt-4 text-sm text-red-700" role="alert">{err}</p>}
      {rfqs === null ? (
        <p className="mt-10 text-center text-slate-500" role="status">Loading…</p>
      ) : !rfqs.length ? (
        <div className="card mt-6 p-8 text-center text-slate-600">No requests yet. Open <b>Develop</b>, read a drawing and click <b>Send for quote</b>.</div>
      ) : (
        <ul className="mt-6 space-y-4">{rfqs.map((r) => <RfqCard key={r.id} r={r} reload={load} />)}</ul>
      )}
    </main>
  );
}

function RfqCard({ r, reload }) {
  const [open, setOpen] = useState(r.status === "offers" || r.status === "awarded");
  const [offers, setOffers] = useState(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [label, tone] = RFQ_STATUS[r.status] || [r.status, "grey"];
  const parts = [...(r.rfq_parts || [])].sort((a, b) => a.line - b.line);
  useEffect(() => {
    if (open && ["offers", "awarded"].includes(r.status)) customerOffers(r.id).then(setOffers).catch((e) => setErr(e.message));
  }, [open, r.id, r.status]);

  const dl = async (f) => {
    try {
      window.open(await ownFileLink(f.path, f.name), "_blank", "noopener");
    } catch (e) {
      setErr(e.message);
    }
  };
  const pay = async () => {
    setBusy("pay");
    setErr("");
    try {
      await payRfq(r.id);
    } catch (e) {
      setErr(e.message);
      setBusy("");
    }
  };
  const accept = async (o) => {
    if (!window.confirm(`Accept ${o.label} for ${aud(o.price)} ex GST (${aud(o.price * 1.1)} incl. GST)? You'll then pay to confirm the order.`)) return;
    setBusy(o.id);
    try {
      await acceptOffer(o.id);
      await reload();
    } catch (e) {
      setErr(e.message);
    }
    setBusy("");
  };

  return (
    <li className="card p-5">
      <button onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-center justify-between gap-3 text-left" aria-expanded={open}>
        <div>
          <p className="text-sm font-semibold text-slate-500">{r.ref} · {date(r.created_at)}</p>
          <p className="text-lg font-bold">{r.title}</p>
          <p className="text-sm text-slate-600">{parts.length} parts · {Math.round(r.total_kg || 0).toLocaleString("en-AU")} kg · needed by {date(r.needed_by)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${TONE[tone]}`}>{label}</span>
      </button>
      {open && (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
          {["offers", "awarded"].includes(r.status) && (
            <div>
              <h3 className="font-semibold">Offers</h3>
              {!offers ? (
                <p className="mt-2 text-sm text-slate-500">Loading offers…</p>
              ) : (
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  {offers.map((o, i) => (
                    <div key={o.id} className={`rounded-xl border p-4 ${o.status === "accepted" ? "border-emerald-500 bg-emerald-50" : "border-slate-200"}`}>
                      <div className="flex items-center justify-between">
                        <p className="font-bold">{o.label}</p>
                        {i === 0 && o.status === "released" && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">Lowest price</span>}
                        {o.status === "accepted" && <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">Accepted</span>}
                      </div>
                      <p className="mt-2 text-2xl font-bold">{aud(o.price)}</p>
                      <p className="text-xs text-slate-500">ex GST · AUD</p>
                      <p className="mt-2 text-sm">Lead time <b>{o.lead_days} working days</b></p>
                      <p className="text-sm text-slate-600">Workshop in {o.region || "Australia"} · verified by VaradIQ</p>
                      {o.valid_until && <p className="text-xs text-slate-500">Valid until {date(o.valid_until)}</p>}
                      {r.status === "offers" && o.status === "released" && (
                        <button onClick={() => accept(o)} disabled={!!busy} className="btn-primary mt-3 w-full">{busy === o.id ? "Accepting…" : "Accept this offer"}</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {r.status === "awarded" && !r.paid_at && (() => {
                const won = (offers || []).find((o) => o.status === "accepted");
                return (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-navy-950 p-4 text-white">
                    <div>
                      <p className="font-semibold">Pay to confirm your order</p>
                      <p className="text-sm text-slate-300">{won ? `${aud(won.price)} + GST ${aud(won.price * 0.1)} = ` : ""}<b className="text-white">{won ? aud(won.price * 1.1) : ""}</b> · secure card payment by Stripe. Production starts once paid.</p>
                    </div>
                    <button onClick={pay} disabled={!!busy} className="btn-primary">{busy === "pay" ? "Opening…" : "Pay now"}</button>
                  </div>
                );
              })()}
              {r.status === "awarded" && r.paid_at && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">Paid {aud(r.amount_paid)} incl. GST on {date(r.paid_at)}. Thank you! Your parts are in production; follow them below.</p>}
            </div>
          )}
          {r.status === "awarded" && <JobTrack rfqId={r.id} />}
          {["open", "offers", "awarded"].includes(r.status) && <JobQA rfqId={r.id} role="customer" />}
          {r.status === "review" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">VaradIQ is checking your parts before sending them to workshops. This usually takes less than one working day.</p>}
          {r.status === "open" && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">Workshops are pricing your job. We'll email you when offers are ready.</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Mark</th><th>Description</th><th>Material</th><th className="text-right">Qty</th><th className="text-right">Kg each</th><th className="pl-4">Files</th></tr></thead>
              <tbody>
                {parts.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100">
                    <td className="py-1.5 font-semibold">{p.mark}</td>
                    <td className="text-slate-600">{p.description}</td>
                    <td className="text-slate-600">{[p.grade, p.thickness_mm ? `${p.thickness_mm} mm` : ""].filter(Boolean).join(" · ")}</td>
                    <td className="text-right">{p.qty}</td>
                    <td className="text-right">{p.kg_each}</td>
                    <td className="pl-4">{(p.files || []).map((f) => <button key={f.path} onClick={() => dl(f)} className="mr-2 text-brand-700 underline">{f.name.split(".").pop().toUpperCase()}</button>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {err && <p className="text-sm text-red-700" role="alert">{err}</p>}
        </div>
      )}
    </li>
  );
}
