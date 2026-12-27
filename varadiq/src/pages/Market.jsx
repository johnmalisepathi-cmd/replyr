import { useState } from "react";
import { go } from "../lib/router.js";
import Mandala from "../components/Mandala.jsx";

const PROCESS_TILES = [
  ["Laser cutting", "Sheet and plate, steel, stainless and aluminium"],
  ["CNC machining", "Milling and turning to drawing tolerances"],
  ["Plate bending", "Press brake folding and forming"],
  ["Section rolling", "Plate, pipe and section rolling"],
  ["Welding", "MIG / TIG fabrication and assembly"],
  ["Surface coating", "Powder coating, galvanising, painting"],
];

const STEPS = [
  ["Upload", "Send your assembly or part drawings: STEP, DXF, DWG, PDF or CAD files."],
  ["We split it by process", "Each part is sorted by what it needs: cutting, bending, machining, welding, coating."],
  ["Verified workshops quote", "Local workshops that do that work price their parts. You don't chase anyone."],
  ["One price, one order", "You get a single combined quote with a delivery date. Approve it and we coordinate the rest."],
  ["Checked and delivered", "Parts are inspected, assembled if needed, and delivered to your site."],
];

const FAQ = [
  ["Who are the workshops?", "Local fabrication and machining businesses we check before they join: their processes, machines, certifications and references. You deal with VaradIQ; we deal with them."],
  ["Are my drawings safe?", "Your files are private. Only you and the VaradIQ team can open them, and each workshop only sees the parts it's quoting."],
  ["How long does a quote take?", "Usually 1–2 business days during early access, faster for simple sheet metal parts."],
  ["How do I pay?", "You pay VaradIQ for the whole order, and we pay the workshops. Online payment is coming soon; during early access we invoice you."],
  ["What if a part is wrong?", "Tell us. Parts are checked against your drawings before delivery, and we organise any rework with the workshop."],
];

// varadiq.com: the manufacturing marketplace home page.
export default function Market() {
  const [open, setOpen] = useState(0);
  return (
    <main className="bg-navy-950 text-slate-300">
      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true" style={{ background: "radial-gradient(640px 420px at 80% 20%, rgba(59,130,246,0.25), transparent 60%), radial-gradient(520px 380px at 5% 95%, rgba(139,195,74,0.14), transparent 60%)" }} />
        <div className="section relative grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-xs font-medium text-cyan-200">
              Now in Perth & WA · early access
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-6xl" style={{ textWrap: "balance" }}>
              Upload your design. <span className="ai-text">Local workshops make it.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-300">
              Send an assembly or part drawings. VaradIQ splits the job by process, gets prices from verified local workshops,
              and delivers one finished order. One quote, one contact, no chasing ten suppliers.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button onClick={() => go("/quote")} className="btn-ai px-6 py-3 text-base">Get a quote</button>
              <button onClick={() => go("/suppliers")} className="btn border border-white/25 px-6 py-3 text-base text-white hover:bg-white/10">Join as a workshop</button>
            </div>
            <p className="mt-4 text-sm text-slate-500">Free to request a quote. No obligation.</p>
          </div>
          <Flow />
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="section py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">How it works</p>
        <h2 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">From drawing to delivered parts</h2>
        <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map(([t, b], i) => (
            <li key={t} className="glass p-5">
              <p className="text-sm font-bold text-cyan-300">0{i + 1}</p>
              <p className="mt-1 font-semibold text-white">{t}</p>
              <p className="mt-2 text-sm text-slate-400">{b}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* PROCESSES */}
      <section className="section py-12">
        <h2 className="text-2xl font-bold text-white sm:text-3xl">Everything your assembly needs</h2>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PROCESS_TILES.map(([t, b]) => (
            <div key={t} className="glass p-5">
              <p className="font-semibold text-white">{t}</p>
              <p className="mt-1 text-sm text-slate-400">{b}</p>
              <p className="mt-3 text-xs font-medium text-emerald-300">✓ Verified local workshops</p>
            </div>
          ))}
        </div>
      </section>

      {/* TWO SIDES */}
      <section className="section grid gap-4 py-12 lg:grid-cols-2">
        <div className="glass p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">For engineers & buyers</p>
          <h3 className="mt-2 text-2xl font-bold text-white">One order instead of ten suppliers</h3>
          <ul className="mt-4 space-y-2 text-sm">
            <li>✓ Upload once. We find the right workshop for every part</li>
            <li>✓ One combined quote with a delivery date</li>
            <li>✓ Parts checked against your drawings before delivery</li>
            <li>✓ One contact for changes, rework and tracking</li>
          </ul>
          <button onClick={() => go("/quote")} className="btn-primary mt-6">Get a quote</button>
        </div>
        <div className="glass p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">For workshops</p>
          <h3 className="mt-2 text-2xl font-bold text-white">More work, less chasing</h3>
          <ul className="mt-4 space-y-2 text-sm">
            <li>✓ Clear, ready-to-quote parts that match your machines</li>
            <li>✓ Quote only on the jobs you want</li>
            <li>✓ No marketing or cold calls needed</li>
            <li>✓ Free to join; get paid for every job you accept</li>
          </ul>
          <button onClick={() => go("/suppliers")} className="btn mt-6 border border-white/25 text-white hover:bg-white/10">Join as a workshop</button>
        </div>
      </section>

      {/* FAQ */}
      <section className="section py-12">
        <h2 className="text-2xl font-bold text-white sm:text-3xl">Questions</h2>
        <div className="mt-6 space-y-2">
          {FAQ.map(([q, a], i) => (
            <div key={q} className="glass">
              <button className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left font-semibold text-white" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
                {q} <span className="text-slate-500">{open === i ? "−" : "+"}</span>
              </button>
              {open === i && <p className="px-5 pb-4 text-sm text-slate-400">{a}</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="section pb-20 pt-6 text-center">
        <h2 className="text-3xl font-bold text-white">Have a drawing ready?</h2>
        <p className="mt-2 text-slate-400">Upload it now and get one price from local workshops.</p>
        <button onClick={() => go("/quote")} className="btn-ai mt-6 px-8 py-3 text-base">Get a quote</button>
      </section>
    </main>
  );
}

// The flow from the user's diagram: upload → VaradIQ → processes → QC → delivery.
function Flow() {
  const box = "rounded-2xl border px-4 py-3 text-center";
  return (
    <div className="mx-auto w-full max-w-md" aria-label="How a job flows through VaradIQ">
      <div className={`${box} border-white/15 bg-white/5`}>
        <p className="font-semibold text-white">You upload an assembly</p>
        <p className="text-xs text-slate-400">STEP / DXF / PDF / CAD</p>
      </div>
      <div className="mx-auto h-5 w-px bg-white/20" />
      <div className={`${box} flex items-center justify-center gap-3 border-cyan-400/40 bg-cyan-400/10`}>
        <Mandala size={34} />
        <div>
          <p className="font-semibold text-white">VaradIQ</p>
          <p className="text-xs text-cyan-100">Splits parts · picks processes · matches workshops</p>
        </div>
      </div>
      <div className="mx-auto h-5 w-px bg-white/20" />
      <div className="grid grid-cols-3 gap-2">
        {["Laser cutting", "CNC machining", "Bending", "Rolling", "Welding", "Coating"].map((p) => (
          <div key={p} className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-2 py-2 text-center text-xs font-semibold text-emerald-100">{p}</div>
        ))}
      </div>
      <div className="mx-auto h-5 w-px bg-white/20" />
      <div className={`${box} border-white/15 bg-white/5`}>
        <p className="font-semibold text-white">Quality check & assembly</p>
      </div>
      <div className="mx-auto h-5 w-px bg-white/20" />
      <div className={`${box} border-emerald-400/40 bg-emerald-400/10`}>
        <p className="font-semibold text-white">Delivered to your site</p>
      </div>
    </div>
  );
}
