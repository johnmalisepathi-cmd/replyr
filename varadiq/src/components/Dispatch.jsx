import { useMemo, useState } from "react";
import { LEGAL, TRUCKS, planDispatch, rolledEnvelope } from "../lib/develop/dispatch.js";
import { calcPart } from "../lib/develop/partCalc.js";
import { mark } from "../lib/develop/exports.js";
import { developSection, sectionOutline, sizeLabel } from "../lib/develop/sections.js";

// Dispatch: every part's weight and size, bundles of identical items, and the
// trucks to send them on (with oversize and pilot warnings).

const COLORS = ["#73a0dc", "#5cbd99", "#f2ad5c", "#b88fdc", "#eb808c", "#80b8c7", "#ccbd66"];
const t2 = (kg) => `${(kg / 1000).toFixed(2)} t`;
const mm = (v) => Math.round(v).toLocaleString("en-AU");
let nextId = 1;

const download = (data, name, type) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

/** Items from the plate parts and rolled sections on the other tabs. */
function autoItems(parts, sections) {
  const out = [];
  parts.forEach((p) => {
    try {
      const c = calcPart(p);
      out.push({ id: `p${p.id}`, mark: mark({ assy: p.assy, part: p.name }), desc: [p.desc, `${p.grade} ${c.t} mm`].filter(Boolean).join(" · "), L: c.env.L, W: c.env.W, H: c.env.H, kg: c.kgEach, qty: Number(p.qty) || 1, auto: true });
    } catch {
      /* parts with missing values are skipped */
    }
  });
  sections.forEach((x) => {
    try {
      const r = developSection(x);
      const o = sectionOutline(x.type, x.size, x.orient);
      const vs = o.outer.map((q) => q[1]);
      const env = rolledEnvelope(r, Math.max(...vs) - Math.min(...vs));
      const pcs = Math.round(r.totalMass / (r.massEach || 1)) || r.pieces;
      out.push({ id: `s${x.id}`, mark: [x.assy, x.name].filter(Boolean).join("-") || x.name, desc: `${sizeLabel(x.type, x.size)} rolled R${x.radius}${r.pieces > 1 ? ` (${r.pieces} pieces each)` : ""}`, L: env.L, W: env.W, H: env.H, kg: r.massEach, qty: pcs, auto: true });
    } catch {
      /* skip */
    }
  });
  return out;
}

export default function Dispatch({ parts, sections }) {
  const [manual, setManual] = useState([]);
  const [noBundle, setNoBundle] = useState({});
  const [avail, setAvail] = useState(["t6", "t8", "t13", "semi"]);
  const [cat, setCat] = useState(TRUCKS);
  const [pick, setPick] = useState(null);
  const [showTrucks, setShowTrucks] = useState(false);
  const [busy, setBusy] = useState(false);

  const auto = useMemo(() => autoItems(parts, sections), [parts, sections]);
  const items = [...auto, ...manual].map((it) => ({ ...it, bundle: !noBundle[it.id] }));
  const plan = useMemo(() => planDispatch(items, avail, cat), [JSON.stringify(items), avail, cat]);
  const choice = plan.options.find((o) => o.truck.id === pick && o.ok) || plan.best;
  const colorOf = Object.fromEntries(items.map((it, i) => [it.id, COLORS[i % COLORS.length]]));
  const job = [...new Set([...parts, ...sections].map((x) => x.assy).filter(Boolean))].join(", ") || "Job";

  const setM = (id, patch) => setManual(manual.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  const addManual = () => setManual([...manual, { id: `m${nextId++}`, mark: `ITEM ${manual.length + 1}`, desc: "", L: 6000, W: 300, H: 300, kg: 250, qty: 1 }]);
  const pdf = async () => {
    setBusy(true);
    const { dispatchPDF } = await import("../lib/develop/dispatchPdf.js");
    download(await dispatchPDF(plan, choice, job), `${job.replace(/[^\w.-]+/g, "_")}-dispatch-plan.pdf`, "application/pdf");
    setBusy(false);
  };
  const anyOver = choice?.trucks.some((t) => t.over.level > 0);

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Dispatch: weights, sizes and trucks</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Every part from the other tabs is listed with its finished size and weight. Identical items go in one bundle (e.g. 10 angles), and the planner picks the trucks you have. Loads over 2.5 m wide are flagged with the permit and pilot vehicles they need.
            </p>
          </div>
          <button onClick={pdf} disabled={!items.length || busy} className="btn-primary">{busy ? "Making PDF…" : "Dispatch plan PDF"}</button>
        </div>
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Trucks you can get</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {cat.map((t) => {
              const on = avail.includes(t.id);
              return (
                <button key={t.id} onClick={() => setAvail(on ? avail.filter((x) => x !== t.id) : [...avail, t.id])} aria-pressed={on} className={`rounded-full border px-3 py-1 text-sm ${on ? "border-brand-500 bg-brand-50 font-semibold text-brand-700" : "border-slate-300 text-slate-500"}`}>
                  {on ? "✓ " : ""}{t.name}
                </button>
              );
            })}
            <button onClick={() => setShowTrucks(!showTrucks)} className="px-2 text-sm text-slate-500 underline">{showTrucks ? "Hide truck sizes" : "Edit truck sizes"}</button>
          </div>
          {showTrucks && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Truck</th><th>Payload (kg)</th><th>Deck length (mm)</th><th>Deck width (mm)</th><th>Deck height (mm)</th></tr></thead>
                <tbody>
                  {cat.map((t) => (
                    <tr key={t.id}>
                      <td className="py-1 pr-2">{t.name}</td>
                      {["payload", "deckL", "deckW", "deckH"].map((k) => (
                        <td key={k} className="pr-2"><input className="input w-28" type="number" value={t[k]} onChange={(e) => setCat(cat.map((c) => (c.id === t.id ? { ...c, [k]: Number(e.target.value) || 0 } : c)))} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-xs text-slate-500">Typical Australian sizes. Change them to match your transport company's trucks.</p>
            </div>
          )}
        </div>
      </div>

      <div className="card overflow-x-auto p-5">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Items ({items.length})</h3>
          <button onClick={addManual} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold">+ Add item</button>
        </div>
        {!items.length ? (
          <p className="mt-3 text-sm text-slate-500">Parts from the Plate parts and Section rolling tabs appear here. You can also add other items (frames, beams, crates) by hand.</p>
        ) : (
          <table className="mt-3 w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2">Mark</th><th>Description</th><th className="text-right">L × W × H (mm)</th><th className="text-right">Qty</th><th className="text-right">Each</th><th className="text-right">Total</th><th className="pl-3">Bundle</th><th />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const wide = [it.L, it.W, it.H].map(Number).sort((a, b) => b - a)[1] > LEGAL.width;
                return (
                  <tr key={it.id} className="border-b border-slate-100 align-middle">
                    <td className="py-1.5 pr-2">
                      <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorOf[it.id] }} />
                      {it.auto ? <b>{it.mark}</b> : <input className="input w-28" value={it.mark} onChange={(e) => setM(it.id, { mark: e.target.value })} aria-label="Mark" />}
                    </td>
                    <td className="pr-2 text-slate-600">{it.auto ? it.desc : <input className="input w-48" value={it.desc} onChange={(e) => setM(it.id, { desc: e.target.value })} placeholder="Description" aria-label="Description" />}</td>
                    <td className="whitespace-nowrap text-right">
                      {it.auto ? (
                        <span className={wide ? "font-semibold text-red-600" : ""}>{mm(it.L)} × {mm(it.W)} × {mm(it.H)}</span>
                      ) : (
                        ["L", "W", "H"].map((k) => <input key={k} className="input ml-1 w-20" type="number" value={it[k]} onChange={(e) => setM(it.id, { [k]: e.target.value })} aria-label={k} />)
                      )}
                    </td>
                    <td className="text-right">{it.auto ? it.qty : <input className="input w-16" type="number" value={it.qty} onChange={(e) => setM(it.id, { qty: e.target.value })} aria-label="Quantity" />}</td>
                    <td className="whitespace-nowrap text-right">{it.auto ? `${Math.round(it.kg).toLocaleString("en-AU")} kg` : <><input className="input w-20" type="number" value={it.kg} onChange={(e) => setM(it.id, { kg: e.target.value })} aria-label="Kg each" /> kg</>}</td>
                    <td className="whitespace-nowrap text-right font-semibold">{t2((Number(it.kg) || 0) * (Number(it.qty) || 1))}</td>
                    <td className="pl-3">{Number(it.qty) > 1 && [it.L, it.W, it.H].map(Number).sort((x, y) => y - x)[1] <= 1200 && <input type="checkbox" checked={it.bundle} onChange={() => setNoBundle({ ...noBundle, [it.id]: it.bundle })} aria-label="Bundle together" />}</td>
                    <td className="text-right">{!it.auto && <button onClick={() => setManual(manual.filter((m) => m.id !== it.id))} className="text-xs text-slate-500 hover:text-red-600">Remove</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {items.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Tile label="Total weight" value={t2(plan.totalKg)} sub={`${plan.units.length} loads (bundles and single items)`} />
            <Tile label="Heaviest lift" value={plan.heaviest ? t2(plan.heaviest.kg) : "-"} sub={plan.heaviest?.label} />
            <Tile label="Recommended" value={choice ? (choice.mixed ? `${choice.count} trucks` : `${choice.count} × ${choice.truck.name.split(" (")[0]}`) : "None fits"} sub={choice ? (choice.mixed ? choice.truck.name.replace("Mixed: ", "") : `${t2(choice.truck.payload)} payload each`) : "Tick a bigger truck"} tone={choice ? "teal" : "red"} />
            <Tile label="Oversize" value={anyOver ? (choice.pilots ? `${choice.pilots} pilot${choice.pilots > 1 ? "s" : ""}` : "Permit") : "No"} sub={anyOver ? "Signs, flags and lights" : "All within 2.5 m wide"} tone={anyOver ? (choice.pilots ? "red" : "amber") : "teal"} />
          </div>

          {plan.advice.length > 0 && (
            <div className="space-y-2">
              {plan.advice.map((a, i) => (
                <p key={i} className={`rounded-lg border-l-4 p-3 text-sm ${a.tone === "red" ? "border-red-500 bg-red-50 text-red-900" : "border-amber-500 bg-amber-50 text-amber-900"}`}>{a.text}</p>
              ))}
            </div>
          )}

          <div className="card overflow-x-auto p-5">
            <h3 className="font-semibold">Truck options</h3>
            <table className="mt-3 w-full min-w-[640px] text-sm">
              <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2" /><th>Truck</th><th className="text-right">Trucks</th><th className="text-right">Pilots</th><th className="pl-4">Result</th></tr></thead>
              <tbody>
                {plan.options.map((o) => {
                  const sel = choice && o.truck.id === choice.truck.id;
                  return (
                    <tr key={o.truck.id} className={`border-b border-slate-100 ${sel ? "bg-emerald-50" : ""}`}>
                      <td className="py-1.5 pr-2"><input type="radio" name="truckplan" disabled={!o.ok} checked={!!sel} onChange={() => setPick(o.truck.id)} aria-label={`Use ${o.truck.name}`} /></td>
                      <td className={sel ? "font-semibold" : ""}>{o.truck.name}</td>
                      <td className="text-right font-semibold">{o.ok ? o.count : "-"}</td>
                      <td className="text-right">{o.ok ? o.pilots : "-"}</td>
                      <td className={`pl-4 ${o.ok ? "text-slate-600" : "text-red-600"}`}>{sel && plan.best && o.truck.id === plan.best.truck.id ? "Recommended" : o.ok ? "Carries everything" : o.cannot[0] ? `Can't take ${o.cannot[0].u.label}: ${o.cannot[0].why}` : "Can't carry everything"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {choice && (
            <div className="grid gap-4 lg:grid-cols-2">
              {choice.trucks.map((tr, i) => (
                <TruckCard key={i} n={i + 1} tr={tr} t={tr.truck || choice.truck} colorOf={colorOf} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Tile({ label, value, sub, tone }) {
  const bg = tone === "red" ? "bg-red-50" : tone === "amber" ? "bg-amber-50" : tone === "teal" ? "bg-emerald-50" : "bg-slate-50";
  const fg = tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : "text-slate-900";
  return (
    <div className={`rounded-xl p-4 ${bg}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${fg}`}>{value}</p>
      {sub && <p className="mt-0.5 truncate text-xs text-slate-600">{sub}</p>}
    </div>
  );
}

function TruckCard({ n, tr, t, colorOf }) {
  const width = Math.max(tr.width, t.deckW);
  const W = 520;
  const k = (W - 50) / t.deckL;
  const hgt = width * k + 30;
  const top = 14 + ((width - t.deckW) / 2) * k;
  const pct = Math.round((tr.kg / t.payload) * 100);
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Truck {n}: {t.name}</h3>
        <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
          <span className={`rounded-full px-2 py-0.5 ${pct > 95 ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{t2(tr.kg)} of {t2(t.payload)} ({pct}%)</span>
          <span className={`rounded-full px-2 py-0.5 ${tr.totalH > LEGAL.height ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-700"}`}>{(tr.totalH / 1000).toFixed(2)} m high</span>
          {tr.over.level > 0 && <span className={`rounded-full px-2 py-0.5 ${tr.over.pilots ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{tr.over.pilots ? `Oversize · ${tr.over.pilots} pilot${tr.over.pilots > 1 ? "s" : ""}${tr.over.police ? " + police" : ""}` : "Oversize · permit, signs, flags"}</span>}
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${hgt}`} className="mt-3 w-full" role="img" aria-label={`Deck plan for truck ${n}`}>
        <rect x={6} y={top + t.deckW * k * 0.15} width={20} height={t.deckW * k * 0.7} rx={4} fill="#0b1220" />
        <rect x={30} y={top} width={t.deckL * k} height={t.deckW * k} fill="#f4f6f8" stroke="#475569" />
        {tr.width > LEGAL.width &&
          [top - ((LEGAL.width - t.deckW) / 2) * k, top + ((LEGAL.width + t.deckW) / 2) * k].map((y, j) => <line key={j} x1={30} x2={30 + t.deckL * k} y1={y} y2={y} stroke="#cc2222" strokeDasharray="4 3" />)}
        {tr.rows.flatMap((r, ri) =>
          r.items.map(({ u, o, x }, j) => (
            <g key={`${ri}-${j}`}>
              <rect x={30 + r.y * k + 0.5} y={top + x * k + 0.5} width={o.l * k - 1} height={o.w * k - 1} fill={colorOf[u.item.id]} fillOpacity={0.85} stroke="#0f172a" strokeWidth={0.6} />
              {o.l * k > 34 && o.w * k > 10 && <text x={30 + r.y * k + 4} y={top + x * k + (o.w * k) / 2 + 3.5} fontSize={9} fontWeight={700} fill="#0f172a">{u.item.mark}</text>}
            </g>
          )),
        )}
        <text x={30 + (t.deckL * k) / 2} y={hgt - 4} fontSize={10} textAnchor="middle" fill="#475569">{(t.deckL / 1000).toFixed(1)} m deck · front on the left</text>
      </svg>
      <ul className="mt-3 divide-y divide-slate-100 text-sm">
        {tr.placed.map(({ u, o }, j) => (
          <li key={j} className="flex items-center justify-between gap-3 py-1.5">
            <span><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorOf[u.item.id] }} /><b>{u.label}</b></span>
            <span className="whitespace-nowrap text-slate-600">{mm(o.l)} × {mm(o.w)} × {mm(o.h)} · <b className="text-slate-900">{t2(u.kg)}</b></span>
          </li>
        ))}
      </ul>
      {tr.over.notes.map((s, j) => <p key={j} className={`mt-2 rounded-lg p-2 text-xs ${tr.over.pilots ? "bg-red-50 text-red-900" : "bg-amber-50 text-amber-900"}`}>{s}</p>)}
    </div>
  );
}
