import { useMemo, useState } from "react";
import { SIZES, TYPES, defaultTail, developSection, fromChordRise, parseSize, sectionProps, sizeLabel } from "../lib/develop/sections.js";
import { rollingPDF } from "../lib/develop/rollingPdf.js";

const ORIENT = {
  SHS: [],
  CHS: [],
  RHS: [["hard", "Hard way (long side across bend)"], ["easy", "Easy way (short side across bend)"]],
  FB: [["easy", "Easy way (flat)"], ["hard", "Hard way (on edge)"]],
  EA: [["out-long", "Leg out (toe away from centre)"], ["in-long", "Leg in (toe to centre)"]],
  UA: [["out-long", "Leg out, long leg radial"], ["in-long", "Leg in, long leg radial"], ["out-short", "Leg out, short leg radial"], ["in-short", "Leg in, short leg radial"]],
};
let nextId = 1;

export function blankSection(type = "RHS", extra = {}) {
  const size = SIZES[type][Math.floor(SIZES[type].length / 3)];
  return {
    id: nextId++,
    assy: "",
    name: `R${nextId - 1}`,
    type,
    size,
    orient: ORIENT[type][0]?.[0] || "",
    radius: 2000,
    radiusTo: "inside",
    angle: 90,
    ring: false,
    chord: "",
    rise: "",
    tail: defaultTail(sectionProps(type, size, ORIENT[type][0]?.[0]).depth),
    cutTails: true,
    stock: TYPES[type].stock,
    qty: 1,
    grade: type === "CHS" ? "C350L0" : type === "EA" || type === "UA" || type === "FB" ? "300PLUS" : "C450L0",
    checked: false,
    notes: "",
    ...extra,
  };
}

/** A rolled section read off a drawing by the AI. */
export function sectionFromDrawing(r, assy) {
  const type = TYPES[r.section_type] ? r.section_type : "RHS";
  const size = parseSize(type, r.size) || SIZES[type][0];
  const ring = Number(r.arc_angle_deg) >= 359.5;
  const viaChord = !r.arc_angle_deg && r.chord_mm && r.rise_mm ? fromChordRise(r.chord_mm, r.rise_mm) : null;
  return blankSection(type, {
    assy: assy || "",
    name: r.name || undefined,
    size,
    radius: r.radius_mm ?? viaChord?.R ?? "",
    radiusTo: r.radius_to === "outside" ? "outside" : r.radius_to === "centreline" ? "centre" : "inside",
    radiusUnknown: r.radius_to === "unknown",
    angle: ring ? 360 : r.arc_angle_deg ?? (viaChord ? Number(viaChord.angle.toFixed(2)) : ""),
    ring,
    qty: r.quantity || 1,
    notes: [r.orientation, r.notes].filter(Boolean).join(" · "),
    confidence: r.confidence,
  });
}

export default function SectionRolling({ items, setItems }) {
  const [sel, setSel] = useState(0);
  const item = items[sel];
  const update = (patch) => setItems(items.map((x, i) => (i === sel ? { ...x, ...patch } : x)));
  const results = useMemo(() => items.map((x) => { try { return developSection(x); } catch (e) { return { error: e.message }; } }), [items]);
  const r = results[sel];
  const totalMass = results.reduce((s, x) => s + (x.totalMass || 0), 0);
  const download = async () => {
    const bytes = await rollingPDF(items, results);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `rolling-sheet-${items[0]?.assy || "job"}.pdf`.replace(/[^\w.-]+/g, "_") });
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="card h-fit p-4">
        <p className="flex items-center justify-between font-semibold">
          <span>Rolled sections · {items.length}</span>
          <span className="text-xs text-slate-500">{items.filter((x) => x.checked).length}/{items.length} done</span>
        </p>
        <ul className="mt-3 space-y-1">
          {items.map((x, i) => (
            <li key={x.id}>
              <button onClick={() => setSel(i)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${i === sel ? "bg-navy-950 text-white" : "hover:bg-slate-100"}`}>
                <span className="truncate">{x.checked ? "✓ " : ""}{[x.assy, x.name].filter(Boolean).join("-")} · {sizeLabel(x.type, x.size)}</span>
                {results[i].pieces > 1 && <span className="ml-2 shrink-0 rounded bg-amber-100 px-1.5 text-xs text-amber-800">{results[i].pieces} pcs</span>}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs font-semibold text-slate-500">Add a rolled section</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {Object.keys(TYPES).map((t) => (
            <button key={t} onClick={() => { setItems([...items, blankSection(t)]); setSel(items.length); }} className="rounded-full border border-slate-300 px-2.5 py-1 text-xs hover:border-slate-500">+ {t}</button>
          ))}
        </div>
        {items.length > 0 && (
          <>
            <p className="mt-4 text-sm">Total: <b>{totalMass.toFixed(0)} kg</b>, {results.reduce((s, x) => s + (x.stockBars || 0), 0)} stock lengths</p>
            <button onClick={download} className="btn-dark mt-2 w-full">⬇ Rolling sheet PDF</button>
          </>
        )}
      </aside>

      {!item ? (
        <div className="card flex min-h-[260px] items-center justify-center p-8 text-center text-slate-500">Add a rolled section, or upload a drawing on the Plate parts tab: rolled sections found on it appear here.</div>
      ) : (
        <section className="space-y-4">
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <input className="input w-28" value={item.assy} onChange={(e) => update({ assy: e.target.value })} placeholder="Assy No." aria-label="Assembly number" />
                <input className="input w-28 font-semibold" value={item.name} onChange={(e) => update({ name: e.target.value })} placeholder="Part No." aria-label="Part number" />
              </div>
              <div className="flex items-center gap-3">
                <button onClick={() => update({ checked: !item.checked })} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${item.checked ? "bg-emerald-600 text-white" : "border border-slate-300"}`}>{item.checked ? "✓ Done" : "Mark as done"}</button>
                <button onClick={() => { setItems(items.filter((_, i) => i !== sel)); setSel(Math.max(0, sel - 1)); }} className="text-sm text-slate-500 hover:text-red-600">Remove</button>
              </div>
            </div>
            {item.confidence && item.confidence !== "high" && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Read from the drawing with {item.confidence} confidence. Check every value.</p>}
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              <L label="Section">
                <select className="input" value={item.type} onChange={(e) => { const t = e.target.value; const size = SIZES[t][Math.floor(SIZES[t].length / 3)]; const o = ORIENT[t][0]?.[0] || ""; update({ type: t, size, orient: o, stock: TYPES[t].stock, tail: defaultTail(sectionProps(t, size, o).depth) }); }}>
                  {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </L>
              <L label="Size">
                <select className="input" value={JSON.stringify(item.size)} onChange={(e) => update({ size: JSON.parse(e.target.value) })}>
                  {!SIZES[item.type].some((s) => JSON.stringify(s) === JSON.stringify(item.size)) && <option value={JSON.stringify(item.size)}>{sizeLabel(item.type, item.size)} (from drawing)</option>}
                  {SIZES[item.type].map((s) => <option key={s.join("x")} value={JSON.stringify(s)}>{sizeLabel(item.type, s)}</option>)}
                </select>
              </L>
              {ORIENT[item.type].length > 0 && (
                <L label="Orientation">
                  <select className="input" value={item.orient} onChange={(e) => update({ orient: e.target.value })}>
                    {ORIENT[item.type].map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </L>
              )}
              <L label="Grade"><input className="input" value={item.grade} onChange={(e) => update({ grade: e.target.value })} /></L>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              <L label="Radius (mm)"><input type="number" className="input" value={item.radius} onChange={(e) => update({ radius: e.target.value })} /></L>
              <L label="Radius is to the">
                <select className={`input ${item.radiusUnknown ? "ring-2 ring-amber-400" : ""}`} value={item.radiusTo} onChange={(e) => update({ radiusTo: e.target.value, radiusUnknown: false })}>
                  <option value="inside">Inside face{item.type === "EA" || item.type === "UA" ? " (heel, leg out)" : ""}</option>
                  <option value="centre">Centreline</option>
                  <option value="outside">Outside face{item.type === "EA" || item.type === "UA" ? " (heel, leg in)" : ""}</option>
                </select>
              </L>
              <L label="Arc">
                <div className="flex gap-2">
                  <input type="number" className="input" disabled={item.ring} value={item.ring ? 360 : item.angle} onChange={(e) => update({ angle: e.target.value })} aria-label="Arc angle in degrees" />
                  <label className="flex items-center gap-1 whitespace-nowrap text-sm"><input type="checkbox" checked={item.ring} onChange={(e) => update({ ring: e.target.checked })} /> Full ring</label>
                </div>
              </L>
              <L label="Quantity"><input type="number" min="1" className="input" value={item.qty} onChange={(e) => update({ qty: e.target.value })} /></L>
            </div>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold text-brand-700">Only have chord and rise?</summary>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <L label="Chord"><input type="number" className="input w-28" value={item.chord} onChange={(e) => update({ chord: e.target.value })} /></L>
                <L label="Rise"><input type="number" className="input w-28" value={item.rise} onChange={(e) => update({ rise: e.target.value })} /></L>
                <button className="btn-dark" onClick={() => { const c = fromChordRise(item.chord, item.rise); if (c) update({ radius: Number(c.R.toFixed(1)), angle: Number(c.angle.toFixed(2)), ring: false }); }}>Work out radius and angle</button>
              </div>
            </details>
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              <L label="Straight end each side (mm)"><input type="number" className="input" value={item.tail} onChange={(e) => update({ tail: e.target.value })} /></L>
              <L label="Straight ends">
                <select className="input" value={item.cutTails ? "cut" : "keep"} onChange={(e) => update({ cutTails: e.target.value === "cut" })}>
                  <option value="cut">Add and cut off after rolling</option>
                  <option value="keep">None (ends pre-set)</option>
                </select>
              </L>
              <L label="Stock length (mm)"><input type="number" className="input" value={item.stock} onChange={(e) => update({ stock: e.target.value })} /></L>
            </div>
            <p className="mt-2 text-xs text-slate-500">Straight ends depend on your rolling machine: the default is 1.5 × the section depth, at least 100 mm. Change it to suit.</p>
            {item.notes && <p className="mt-2 text-xs text-slate-500">Drawing notes: {item.notes}</p>}
          </div>

          {r.error ? (
            <p className="card p-5 text-sm text-red-700" role="alert">{r.error}</p>
          ) : (
            <div className="card p-5">
              {r.pieces > 1 && (
                <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                  ✂ Split needed: the developed length {(r.developed / 1000).toFixed(2)} m is longer than one {(item.stock / 1000).toFixed(1)} m length, so it is rolled in <b>{r.pieces} pieces</b> with {r.joints} joint{r.joints === 1 ? "" : "s"}.
                </p>
              )}
              <div className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl p-4 ${r.crit.ok ? "bg-emerald-50" : "bg-red-50"}`}>
                <div>
                  <p className={`text-xs font-bold uppercase tracking-wide ${r.crit.ok ? "text-emerald-700" : "text-red-700"}`}>Critical internal radius</p>
                  <p className="mt-1 text-2xl font-bold">{r.crit.inside.toFixed(0)} mm <span className="text-sm font-normal text-slate-600">minimum inside radius</span></p>
                  <p className="text-xs text-slate-600">Rule: {r.crit.rule}. Your roller's capacity chart overrides this guideline.</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">Your inside radius</p>
                  <p className={`text-2xl font-bold ${r.crit.ok ? "text-emerald-700" : "text-red-700"}`}>{r.Rin.toFixed(0)} mm</p>
                  <p className={`text-sm font-semibold ${r.crit.ok ? "text-emerald-700" : "text-red-700"}`}>{r.crit.ok ? `✓ OK · ${r.crit.margin.toFixed(1)}× the minimum` : "⚠ Too tight: increase the radius or change the section"}</p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-4">
                <Stat label="Developed length (neutral axis)" value={`${r.developed.toFixed(0)} mm`} />
                <Stat label="Cut length each" value={`${r.cutEach.toFixed(0)} mm`} sub={`${r.pieces} × ${item.qty} = ${r.pieces * item.qty} pieces`} />
                <Stat label="Weight" value={`${r.massEach.toFixed(1)} kg each cut`} sub={`${r.totalMass.toFixed(1)} kg total · ${r.massPerM.toFixed(2)} kg/m`} />
                <Stat label="Stock" value={`${r.stockBars} × ${(item.stock / 1000).toFixed(1)} m`} sub={`${r.perStock} cut${r.perStock === 1 ? "" : "s"} per length`} />
              </div>
              <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <Row k="Inside / neutral / outside radius" v={`${r.Rin.toFixed(1)} / ${r.Rn.toFixed(1)} / ${r.Rout.toFixed(1)} mm`} />
                <Row k="Arc angle" v={`${r.angle}°${r.pieces > 1 ? ` (${(r.angle / r.pieces).toFixed(2)}° each piece)` : ""}`} />
                {r.chordOut && <Row k="Outside chord / rise" v={`${r.chordOut.toFixed(1)} / ${r.riseOut.toFixed(1)} mm`} />}
                <Row k="Arc each piece (neutral axis)" v={`${r.arcEach.toFixed(1)} mm`} />
                {r.p.desc && <Row k="Rolled" v={r.p.desc} />}
              </dl>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

const L = ({ label, children }) => <label className="block"><span className="label">{label}</span>{children}</label>;
const Row = ({ k, v }) => <div><dt className="inline text-slate-500">{k}: </dt><dd className="inline font-medium">{v}</dd></div>;
const Stat = ({ label, value, sub }) => <div><p className="text-xs text-slate-500">{label}</p><p className="text-lg font-bold">{value}</p>{sub && <p className="text-xs text-slate-500">{sub}</p>}</div>;
