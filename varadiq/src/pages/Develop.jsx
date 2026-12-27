import { lazy, Suspense, useMemo, useRef, useState } from "react";
import FlatPattern from "../components/FlatPattern.jsx";
import SignInBox from "../components/SignInBox.jsx";
import { defaultK, develop, finish } from "../lib/develop/geometry.js";
import { FITUPS, RECT_SEAMS } from "../lib/develop/transition.js";
import { BASIS_LABEL, MATERIALS, findGrade, matchMaterial, minRadius } from "../lib/develop/materials.js";
import { mark, toDXF, toPDF } from "../lib/develop/exports.js";
import HolesEditor from "../components/HolesEditor.jsx";
import SectionRolling, { sectionFromDrawing } from "../components/SectionRolling.jsx";
import Dispatch from "../components/Dispatch.jsx";
import BomCheck, { BomSummary, useBomCheck } from "../components/BomCheck.jsx";
import Outputs from "../components/Outputs.jsx";
import SendForQuote from "../components/SendForQuote.jsx";

const Viewer3D = lazy(() => import("../components/Viewer3D.jsx"));

const SHAPES = { cone: "Cone", transition: "Transition / eccentric cone", cylinder: "Cylinder / shell", flat_plate: "Flat plate", bent_plate: "Bent plate" };
// Parts are worked through in groups: all cones first, then rolled shells, bent and flat plates.
const GROUPS = [
  ["cone", "Cones", "Develop, split into segments, add green"],
  ["transition", "Transitions & eccentric cones", "Square / rectangle to round, offset cones, etch lines"],
  ["cylinder", "Plate rolling (shells)", "Strakes, segments, bevels"],
  ["bent_plate", "Bending (press brake)", "Flat pattern, bend direction, holes"],
  ["flat_plate", "Laser only (flat)", "Straight to laser: holes, green"],
];
const MAX_PDF_MB = 3;
const MAX_STEP_MB = 80; // read in the browser, never uploaded
let nextId = 1;

function blankPart(shape = "cone") {
  return {
    id: nextId++,
    name: `P${nextId - 1}`,
    shape,
    qty: 1,
    family: "Mild / structural steel",
    grade: "AS/NZS 3678 Gr 250",
    thickness: 6,
    direction: "unknown",
    basis: "mean",
    dLarge: 1200,
    dSmall: 600,
    bottom: "rect",
    rectL: 1200,
    rectW: 1200,
    offsetX: 0,
    offsetY: 0,
    seam: "side1",
    seamDeg: 0,
    etchN: 6,
    height: 800,
    diameter: 1000,
    length: shape === "bent_plate" ? 1000 : 1200,
    width: 600,
    insideRadius: "",
    k: "",
    legs: [
      { leg_mm: 100, angle_deg: 90, leg_basis: "outside", up: true },
      { leg_mm: 150, angle_deg: null, leg_basis: "outside", up: true },
    ],
    segments: 1,
    green: {},
    greenAll: true,
    assy: "",
    desc: "",
    holes: [],
    bevels: {},
    notes: "",
    confidence: null,
  };
}

/** A part read off a drawing by the AI, turned into an editable part. */
function fromDrawing(p, assy) {
  const shape = SHAPES[p.shape] ? p.shape : "flat_plate";
  const base = blankPart(shape);
  const mat = matchMaterial(p.material, p.grade);
  const legs = (p.bends || []).map((b) => ({ leg_mm: b.leg_mm, angle_deg: b.angle_deg, leg_basis: b.leg_basis === "inside" ? "inside" : "outside", up: b.up !== false }));
  const v = (x, d) => (x == null ? d : x);
  return {
    ...base,
    name: p.name || base.name,
    qty: p.quantity || 1,
    ...mat,
    thickness: v(p.thickness_mm, ""),
    basis: p.diameter_basis === "unknown" ? "mean" : p.diameter_basis,
    basisUnknown: p.diameter_basis === "unknown",
    dLarge: v(p.large_diameter_mm, ""),
    dSmall: v(p.small_diameter_mm, ""),
    height: v(p.height_mm, ""),
    diameter: v(p.diameter_mm, v(p.large_diameter_mm, "")),
    length: v(p.length_mm, ""),
    width: v(p.width_mm, ""),
    insideRadius: v(p.inside_radius_mm, ""),
    legs: legs.length >= 2 ? legs : base.legs,
    assy: assy || "",
    holes: (p.holes || []).map((h, i) => ({ id: `H${i + 1}`, kind: h.opening_width_mm ? "rect" : h.slot_length_mm ? "slot" : "round", d: h.diameter_mm, length: h.opening_width_mm || h.slot_length_mm || "", r: h.corner_r || 0, vertical: !!h.vertical, x: h.x_mm, y: h.y_mm })),
    outline: p.plate_outline || "rect",
    topLength: v(p.top_length_mm, ""),
    topOffset: v(p.top_offset_mm, 0),
    desc: p.description || "",
    points: p.corner_points || "",
    notes: p.notes || "",
    confidence: p.confidence,
    bomItems: p.bom_items || [],
    otherShape: p.shape === "other",
    ...(shape === "transition"
      ? {
          bottom: p.transition_type === "eccentric_cone" ? "round" : "rect",
          top: p.transition_type === "rect_to_rect" ? "rect" : "round",
          topL: v(p.top_rect_length_mm, ""),
          topW: v(p.top_rect_width_mm, ""),
          build: "plates",
          rectL: v(p.rect_length_mm, ""),
          rectW: v(p.rect_width_mm, v(p.rect_length_mm, "")),
          offsetX: v(p.offset_x_mm, 0),
          offsetY: v(p.offset_y_mm, 0),
          seamDeg: Math.round(((Math.atan2(-(p.offset_y_mm || 0), -(p.offset_x_mm || 0)) * 180) / Math.PI + 360) % 360),
        }
      : {}),
  };
}

const toB64 = (file) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });

/** Shrinks a phone photo to at most 1600 px on its long side, as a JPEG (base64 without the prefix). */
async function shrinkImage(f) {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.88).split(",")[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

const download = (data, name, type) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

// Engineers: read a drawing (or start from a shape), check it in 3D, add green
// by clicking edges, and download the flat pattern as DXF and PDF.
export default function Develop({ user }) {
  const [parts, setParts] = useState([]);
  const [sel, setSel] = useState(0);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState("");
  const [warnings, setWarnings] = useState([]);
  const [tab, setTab] = useState("plate");
  const [sections, setSections] = useState([]);
  const [rfqOpen, setRfqOpen] = useState(false);
  const [assemblies, setAssemblies] = useState({});
  const [job, setJob] = useState({ title: "", rev: "A" });
  const [bom, setBom] = useState([]);
  // Quantities on parts are per assembly; quotes and dispatch need them for the whole job.
  const jobQty = (list) => list.map((p) => ({ ...p, qty: (Number(p.qty) || 1) * (Number(assemblies[p.assy || ""]?.qty) || 1), _perAssy: Number(p.qty) || 1 }));
  const file = useRef(null);
  const photo = useRef(null);
  const stepIn = useRef(null);
  const [mode, setMode] = useState("pdf");
  const [describe, setDescribe] = useState("");
  const [sketchNote, setSketchNote] = useState("");

  const check = useBomCheck(bom, parts, sections);
  const linkBom = (markStr, key) => {
    const add = (x) => (`${key[0]}${x.id}` === key ? { ...x, bomItems: [...(x.bomItems || []), markStr] } : x);
    if (key[0] === "p") setParts(parts.map(add));
    else setSections(sections.map(add));
  };
  const part = parts[sel];
  const update = (patch) => setParts(parts.map((p, i) => (i === sel ? { ...p, ...patch } : p)));

  const readPdf = async (f) => {
    if (!f) return;
    if (f.type && f.type !== "application/pdf") return setReadNote("Please choose a PDF drawing.");
    if (f.size > MAX_PDF_MB * 1e6) return setReadNote(`That PDF is over ${MAX_PDF_MB} MB. Send just the sheets for the parts you need, or reduce the file size.`);
    return readAny({ pdf: await toB64(f) });
  };
  const readImage = async (f) => {
    if (!f) return;
    setReadNote("");
    try {
      const img = await shrinkImage(f);
      return readAny({ image: img, imageType: "image/jpeg", description: sketchNote });
    } catch {
      setReadNote("That picture couldn't be opened. Use a JPG or PNG photo (on iPhone: Settings → Camera → Formats → Most Compatible).");
    }
  };
  const readText = () => {
    if (describe.trim().length < 10) return setReadNote("Describe the parts first, e.g. a cone 1500 at the bottom, 400 at the top, 900 high, 8 mm Hardox, qty 2.");
    return readAny({ description: describe });
  };

  const readStep = async (f) => {
    if (!f) return;
    if (!/\.(step|stp)$/i.test(f.name)) return setReadNote("Please choose a STEP file (.step or .stp).");
    if (f.size > MAX_STEP_MB * 1e6) return setReadNote(`That STEP file is over ${MAX_STEP_MB} MB. Export just the plate parts, or a sub-assembly.`);
    setReading(true);
    setReadNote("");
    try {
      const { meshStep, stepToParts } = await import("../lib/develop/stepRead.js");
      const data = stepToParts(await meshStep(new Uint8Array(await f.arrayBuffer())), f.name);
      if (!data.parts.length) throw new Error("No plate parts were found in that model. Check it has solids (not just surfaces).");
      applyRead(data);
    } catch (e) {
      setReadNote(e.message || "That STEP file couldn't be read.");
    }
    setReading(false);
  };

  const readAny = async (payload) => {
    setReading(true);
    setReadNote("");
    try {
      const res = await fetch("/api/read-drawing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        const msg = { timeout: "That took too long to read. Try fewer parts at once.", too_large: "That file is too large to read.", busy: "The reader is busy. Try again in a minute.", refused: "The AI couldn't read this.", too_many_parts: "There are too many parts to read at once. Try fewer.", nothing_to_read: "Add a drawing, a photo or a description first." }[data.error];
        throw new Error(msg || "That couldn't be read. You can still add parts by hand.");
      }
      applyRead(data);
    } catch (e) {
      setReadNote(e.message);
    }
    setReading(false);
  };

  // Drawing reader and STEP reader results land here in the same form.
  const applyRead = (data) => {
    {
      const found = (data.parts || []).filter((p) => p.shape !== "other" || !/section|shs|rhs|chs|angle|flat bar/i.test(p.notes)).map((p) => fromDrawing(p, data.assembly));
      const rolled = (data.rolled_sections || []).map((r) => ({ ...sectionFromDrawing(r, data.assembly), bomItems: r.bom_items || [] }));
      if ((data.bom || []).length) {
        setBom([...bom, ...data.bom.map((r) => ({ ...r, assy: data.assembly || "" }))]);
        if (!job.title && data.title) setJob({ ...job, title: data.title });
      }
      if (rolled.length) setSections([...sections, ...rolled]);
      if (!found.length && rolled.length) {
        setWarnings(data.warnings || []);
        setTab("sections");
        return;
      }
      if (!found.length) throw new Error("No cones, shells, plates or bent plates were found. Add more detail, or add parts by hand.");
      setParts([...parts, ...found]);
      setSel(parts.length);
      setWarnings(data.warnings || []);
    }
  };

  return (
    <main className="section py-8">
      <div className="max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Develop</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Drawing, sketch or words to flat pattern</h1>
        <p className="mt-2 text-slate-600">
          Upload a PDF drawing, a STEP 3D model, a photo of a hand sketch, or just describe the parts in words. If the drawing has a parts list, VaradIQ checks every weight against it. The AI reads each cone, shell, plate and
          bent plate; you check the values, see it in 3D, click edges to add green, and download the flat pattern as DXF and PDF.
        </p>
      </div>

      {(parts.length > 0 || sections.length > 0) && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3">
          <p className="text-sm text-slate-700"><b>Ready to get prices?</b> Send these parts to verified workshops. Your name stays private; you compare offers and choose.</p>
          <button onClick={() => setRfqOpen(true)} className="btn-primary">Send for quote</button>
        </div>
      )}
      {rfqOpen && <SendForQuote user={user} parts={jobQty(parts)} sections={jobQty(sections)} title={job.title} onClose={() => setRfqOpen(false)} />}

      <div className="mt-6 flex gap-2 border-b border-slate-200" role="tablist">
        {[["plate", `Plate parts${parts.length ? ` (${parts.length})` : ""}`], ["sections", `Section rolling${sections.length ? ` (${sections.length})` : ""}`], ["outputs", "Take-off & outputs"], ["dispatch", "Dispatch"]].map(([k, v]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${tab === k ? "border-brand-500 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{v}</button>
        ))}
      </div>

      {tab === "outputs" ? (
        <div className="mt-6 space-y-6">
          <BomCheck check={check} parts={parts} sections={sections} onLink={linkBom} onClear={() => setBom([])} />
          <Outputs parts={parts} sections={sections} assemblies={assemblies} setAssemblies={setAssemblies} job={job} setJob={setJob} onQuote={() => setRfqOpen(true)} bomCheck={check} />
        </div>
      ) : tab === "dispatch" ? (
        <div className="mt-6"><Dispatch parts={jobQty(parts)} sections={jobQty(sections)} /></div>
      ) : tab === "sections" ? (
        <div className="mt-6"><SectionRolling items={sections} setItems={setSections} /></div>
      ) : (
      <div className="mt-6 grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* LEFT: drawing + parts */}
        <aside className="space-y-4">
          <div className="card p-4">
            <p className="font-semibold">1. Read a drawing</p>
            {user ? (
              <>
                <div className="mt-2 grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-semibold" role="tablist" aria-label="How to read">
                  {[["pdf", "PDF"], ["step", "STEP 3D"], ["photo", "Photo / sketch"], ["text", "Describe"]].map(([k, v]) => (
                    <button key={k} role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setReadNote(""); }} className={`rounded-md px-1 py-1.5 ${mode === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>{v}</button>
                  ))}
                </div>
                {mode === "pdf" && (
                  <>
                    <button disabled={reading} onClick={() => file.current?.click()} className="btn-primary mt-3 w-full">{reading ? "Reading the drawing…" : "Upload PDF drawing"}</button>
                    <input ref={file} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => readPdf(e.target.files[0])} />
                    <p className="mt-2 text-xs text-slate-500">{reading ? "Usually 20–40 seconds." : `PDF up to ${MAX_PDF_MB} MB. Values are suggestions: check each one.`}</p>
                  </>
                )}
                {mode === "step" && (
                  <>
                    <button disabled={reading} onClick={() => stepIn.current?.click()} className="btn-primary mt-3 w-full">{reading ? "Opening the 3D model…" : "Upload STEP model"}</button>
                    <input ref={stepIn} type="file" accept=".step,.stp" className="hidden" onChange={(e) => readStep(e.target.files[0])} />
                    <p className="mt-2 text-xs text-slate-500">{reading ? "Big models can take a minute." : "Exact sizes from your 3D model: plates, holes, bent plates, cones and shells. The file stays on your computer."}</p>
                  </>
                )}
                {mode === "photo" && (
                  <>
                    <p className="mt-2 text-xs text-slate-600">No CAD? Take a photo of a hand sketch with the sizes written on it.</p>
                    <textarea className="input mt-2 text-sm" rows={2} value={sketchNote} onChange={(e) => setSketchNote(e.target.value)} placeholder="Optional: material, thickness, quantity, e.g. 6 mm mild steel, qty 4" aria-label="Notes for the sketch" />
                    <button disabled={reading} onClick={() => photo.current?.click()} className="btn-primary mt-2 w-full">{reading ? "Reading the sketch…" : "📷 Photo or picture of sketch"}</button>
                    <input ref={photo} type="file" accept="image/*" className="hidden" onChange={(e) => readImage(e.target.files[0])} />
                    <p className="mt-2 text-xs text-slate-500">Tip: write every size clearly and photograph it flat, in good light.</p>
                  </>
                )}
                {mode === "text" && (
                  <>
                    <textarea className="input mt-2 text-sm" rows={5} value={describe} onChange={(e) => setDescribe(e.target.value)} placeholder={"e.g. 2 cones in 8 mm Hardox 450: 1500 diameter at the bottom, 400 at the top, 900 high.\n4 brackets in 10 mm mild steel, 300 long, bent 90° with legs 120 and 80."} aria-label="Describe the parts" />
                    <button disabled={reading} onClick={readText} className="btn-primary mt-2 w-full">{reading ? "Making parts…" : "Make the parts"}</button>
                    <p className="mt-2 text-xs text-slate-500">Anything you leave out is marked so you can fill it in.</p>
                  </>
                )}
              </>
            ) : (
              <p className="mt-2 text-sm text-slate-600">Sign in to let the AI read a drawing, a sketch or your description. You can still add parts by hand below.</p>
            )}
            {readNote && <p className="mt-2 text-sm text-red-700" role="alert">{readNote}</p>}
          </div>
          {!user && <SignInBox title="Sign in" text="Free. We'll email you a sign-in link." next="/develop" />}

          <div className="card p-4">
            <p className="font-semibold">2. Parts</p>
            {parts.length === 0 && <p className="mt-2 text-sm text-slate-500">None yet.</p>}
            {GROUPS.map(([shape, label]) => {
              const inGroup = parts.map((p, i) => [p, i]).filter(([p]) => p.shape === shape);
              if (!inGroup.length) return null;
              const done = inGroup.filter(([p]) => p.checked).length;
              return (
                <div key={shape} className="mt-3">
                  <p className="flex items-center justify-between text-xs font-bold uppercase tracking-wide text-slate-500">
                    <span>{label} · {inGroup.length}</span>
                    <span className={done === inGroup.length ? "text-emerald-600" : ""}>{done}/{inGroup.length} done</span>
                  </p>
                  <ul className="mt-1 space-y-1">
                    {inGroup.map(([p, i]) => (
                      <li key={p.id}>
                        <button onClick={() => setSel(i)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${i === sel ? "bg-navy-950 text-white" : "hover:bg-slate-100"}`}>
                          <span className="truncate">{p.checked ? "✓ " : ""}{mark({ assy: p.assy, part: p.name })}</span>
                          {p.confidence && p.confidence !== "high" && !p.checked && <span className="ml-2 shrink-0 rounded bg-amber-100 px-1.5 text-xs text-amber-800">check</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            <p className="mt-3 text-xs font-semibold text-slate-500">Add by hand</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {Object.entries(SHAPES).map(([k, v]) => (
                <button key={k} onClick={() => { setParts([...parts, blankPart(k)]); setSel(parts.length); }} className="rounded-full border border-slate-300 px-2.5 py-1 text-xs hover:border-slate-500">+ {v}</button>
              ))}
            </div>
          </div>
          <BomSummary check={check} onOpen={() => setTab("outputs")} />
          {warnings.length > 0 && (
            <div className="card border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">From the drawing</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
        </aside>

        {/* RIGHT: editor */}
        {part ? <PartEditor key={part.id} part={part} update={update} addParts={(ps) => setParts([...parts, ...ps])} remove={() => { setParts(parts.filter((_, i) => i !== sel)); setSel(Math.max(0, sel - 1)); }} /> : (
          <div className="card flex min-h-[300px] items-center justify-center p-8 text-center text-slate-500">Upload a drawing or add a part to start.</div>
        )}
      </div>
      )}
    </main>
  );
}

const tType = (p) => (p.bottom === "round" ? "round" : p.top === "rect" ? "rect2rect" : "rect");

function TransitionType({ part, update, setPiece }) {
  const cur = tType(part);
  const pick = (k) => {
    update(k === "round" ? { bottom: "round", top: "round" } : k === "rect2rect" ? { bottom: "rect", top: "rect", basis: "outside", build: part.build || "plates", rectL: part.topL ? part.rectL : 400, rectW: part.topW ? part.rectW : 300, topL: part.topL || 800, topW: part.topW || 600, height: part.height || 900 } : { bottom: "rect", top: "round" });
    setPiece(0);
  };
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Transition type">
      {[["rect", "Square / rectangle to round"], ["rect2rect", "Rectangle to rectangle (chute / hopper)"], ["round", "Eccentric (offset) cone"]].map(([k, v]) => (
        <button key={k} role="radio" aria-checked={cur === k} onClick={() => pick(k)} className={`rounded-lg border px-3 py-1.5 text-sm ${cur === k ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300"}`}>{v}</button>
      ))}
    </div>
  );
}

/** Flanges for each end of a rectangular chute: opening = inside of the shell, bolt holes round the edge. */
function chuteFlanges(part, f) {
  const t = Number(part.thickness) || 0;
  const toInside = part.basis === "inside" ? 0 : part.basis === "mean" ? t : 2 * t;
  const w = Number(f.width) || 60;
  const e = Number(f.edge) || 25;
  const d = Number(f.bolt) || 18;
  const ends = [["bottom", Number(part.rectL), Number(part.rectW)], ["top", Number(part.topL), Number(part.topW)]];
  return ends.map(([end, L0, W0], i) => {
    const oL = Math.round(L0 - toInside);
    const oW = Math.round(W0 - toInside);
    const L = oL + 2 * w;
    const W = oW + 2 * w;
    const pts = [[e, e], [L / 2, e], [L - e, e], [L - e, W / 2], [L - e, W - e], [L / 2, W - e], [e, W - e], [e, W / 2]];
    const fl = blankPart("flat_plate");
    return {
      ...fl,
      name: `${part.name}-F${i + 1}`,
      qty: part.qty,
      assy: part.assy,
      family: part.family,
      grade: part.grade,
      thickness: Number(f.thk) || 12,
      outline: "rect",
      length: L,
      width: W,
      desc: `${end === "bottom" ? "Bottom" : "Top"} flange for ${part.name}`,
      holes: [{ id: "H1", kind: "rect", length: oL, d: oW, r: 0, x: L / 2, y: W / 2 }, ...pts.map(([x, y], j) => ({ id: `H${j + 2}`, kind: "round", d, length: "", vertical: false, x, y }))],
    };
  });
}

function RectChuteEditor({ part, update, set, setPiece, addParts }) {
  const build = part.build || "plates";
  const [f, setF] = useState({ width: 60, thk: 12, bolt: 18, edge: 25 });
  const [added, setAdded] = useState(false);
  return (
    <div className="mt-3 space-y-3">
      <TransitionType part={part} update={update} setPiece={setPiece} />
      <div className="grid gap-3 sm:grid-cols-4">
        <L label="Bottom length (X)"><input type="number" className="input" value={part.rectL} onChange={set("rectL")} /></L>
        <L label="Bottom width (Y)"><input type="number" className="input" value={part.rectW} onChange={set("rectW")} /></L>
        <L label="Top length (X)"><input type="number" className="input" value={part.topL} onChange={set("topL")} /></L>
        <L label="Top width (Y)"><input type="number" className="input" value={part.topW} onChange={set("topW")} /></L>
        <L label="Height"><input type="number" className="input" value={part.height} onChange={set("height")} /></L>
        <L label="Top centre offset X (→ right)"><input type="number" className="input" value={part.offsetX} onChange={set("offsetX")} /></L>
        <L label="Top centre offset Y (→ back)"><input type="number" className="input" value={part.offsetY} onChange={set("offsetY")} /></L>
        <L label="Sizes are">
          <select className="input" value={part.basis} onChange={(e) => update({ basis: e.target.value, basisUnknown: false })}>
            <option value="outside">Outside</option>
            <option value="mean">Mean (centre of plate)</option>
            <option value="inside">Inside</option>
          </select>
        </L>
      </div>
      <div>
        <p className="label">Made as</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Made as">
          {[["plates", "4 separate plates (welded corners)"], ["halves", "2 halves (bent)"], ["one", "1 piece (bent, one seam)"]].map(([k, v]) => (
            <button key={k} role="radio" aria-checked={build === k} onClick={() => { update({ build: k, segments: k === "halves" ? 2 : 1 }); setPiece(0); }} className={`rounded-lg border px-3 py-1.5 text-sm ${build === k ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300"}`}>{v}</button>
          ))}
        </div>
      </div>
      {build === "plates" ? (
        <L label="Corner fit-up (which plates sit between)">
          <select className="input max-w-md" value={part.fitup || "fb_between"} onChange={set("fitup")} aria-label="Corner fit-up">
            {FITUPS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </L>
      ) : (
        <L label="Seam position (you choose)">
          <select className="input max-w-sm" value={part.seam} onChange={set("seam")} aria-label="Seam position">
            {RECT_SEAMS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </L>
      )}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <p className="text-sm font-semibold">Flanges at both ends</p>
        <p className="text-xs text-slate-500">Makes 2 flat plates: opening = inside of the chute, bolt holes at the corners and mid-sides. You can edit them after.</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-5">
          <L label="Flange width"><input type="number" className="input" value={f.width} onChange={(e) => setF({ ...f, width: e.target.value })} aria-label="Flange width" /></L>
          <L label="Thickness"><input type="number" className="input" value={f.thk} onChange={(e) => setF({ ...f, thk: e.target.value })} aria-label="Flange thickness" /></L>
          <L label="Bolt hole Ø"><input type="number" className="input" value={f.bolt} onChange={(e) => setF({ ...f, bolt: e.target.value })} aria-label="Bolt hole diameter" /></L>
          <L label="Hole from edge"><input type="number" className="input" value={f.edge} onChange={(e) => setF({ ...f, edge: e.target.value })} aria-label="Hole from edge" /></L>
          <div className="flex items-end">
            <button onClick={() => { addParts(chuteFlanges(part, f)); setAdded(true); }} className="w-full rounded-lg bg-navy-950 px-3 py-2 text-sm font-semibold text-white">+ Add flanges</button>
          </div>
        </div>
        {added && <p className="mt-2 text-xs text-brand-700">Added {part.name}-F1 and {part.name}-F2 to the parts list.</p>}
      </div>
    </div>
  );
}

function PartEditor({ part, update, remove, addParts }) {
  const [piece, setPiece] = useState(0);
  const [edge, setEdge] = useState(null);
  const [busy, setBusy] = useState("");
  const set = (k) => (e) => update({ [k]: e.target.value });
  const t = Number(part.thickness) || 0;
  const { grade, density } = findGrade(part.family, part.grade);
  const minR = part.shape === "bent_plate" && t > 0 ? minRadius(part.family, part.grade, t, part.direction) : null;
  const R = part.insideRadius === "" ? minR?.radius ?? t : Number(part.insideRadius);
  const K = part.k === "" ? defaultK(R || 1, t || 1) : Number(part.k);

  const result = useMemo(() => {
    try {
      const dev = develop({ ...part, insideRadius: R, k: K });
      const green = part.greenAll ? Object.fromEntries(dev.pieces.map((_, i) => [i, part.green[0] || {}])) : part.green;
      return { dev, pieces: finish(dev, green, t, density, ["cone", "transition"].includes(part.shape) ? [] : part.holes) };
    } catch (e) {
      return { error: e.message };
    }
  }, [part, R, K, t, density]);

  const pc = result.pieces?.[Math.min(piece, result.pieces.length - 1)];
  const pieceIdx = part.greenAll ? 0 : Math.min(piece, (result.pieces?.length || 1) - 1);
  const edgeObj = pc?.edges.find((e) => e.id === edge);
  const setGreen = (mm) => update({ green: { ...part.green, [pieceIdx]: { ...(part.green[pieceIdx] || {}), [edge]: mm } } });
  const totalWeight = result.pieces ? result.pieces.reduce((s, p) => s + p.weight, 0) * (Number(part.qty) || 1) : 0;
  const info = { assy: part.assy, part: part.name, desc: part.desc, grade: part.grade, thickness: t, qty: part.qty, bevels: part.bevels, ga: result.dev ? { kind: result.dev.kind, dims: result.dev.dims, t, segments: Number(part.segments) || 1, holes: ["cone", "transition"].includes(part.shape) ? [] : part.holes } : null };
  const fileBase = `${[part.assy, part.name].filter(Boolean).join("-")}-${part.grade}-${t}mm`.replace(/[^\w.-]+/g, "_");
  const rolled = ["cone", "cylinder", "transition"].includes(part.shape);
  const bevel = part.bevels?.[edge] || { angle: 0, land: 2, side: "outside" };
  const setBevel = (patch) => update({ bevels: { ...part.bevels, [edge]: { ...bevel, ...patch } } });

  return (
    <section className="space-y-4">
      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <input className="input w-28" value={part.assy} onChange={set("assy")} placeholder="Assy No." aria-label="Assembly number" />
            <input className="input w-28 font-semibold" value={part.name} onChange={set("name")} placeholder="Part No." aria-label="Part number" />
            <input className="input w-44" value={part.desc} onChange={set("desc")} placeholder="Description" aria-label="Description" />
            <select className="input w-44" value={part.shape} onChange={set("shape")} aria-label="Shape">
              {Object.entries(SHAPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => update({ checked: !part.checked })} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${part.checked ? "bg-emerald-600 text-white" : "border border-slate-300"}`}>{part.checked ? "✓ Done" : "Mark as done"}</button>
            <button onClick={remove} className="text-sm text-slate-500 hover:text-red-600">Remove</button>
          </div>
        </div>
        {part.otherShape && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">The drawing shows this as another kind of part ({part.notes}). Pick the closest shape or remove it.</p>}
        {part.confidence && part.confidence !== "high" && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">The AI wasn't fully sure about this part ({part.confidence} confidence). Check every value against the drawing.</p>}

        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <L label="Material">
            <select className="input" value={part.family} onChange={(e) => update({ family: e.target.value, grade: MATERIALS.find((m) => m.family === e.target.value).grades[0].name })}>
              {MATERIALS.map((m) => <option key={m.family}>{m.family}</option>)}
            </select>
          </L>
          <L label="Grade">
            <select className="input" value={part.grade} onChange={set("grade")}>
              {findGrade(part.family).fam.grades.map((g) => <option key={g.name}>{g.name}</option>)}
            </select>
          </L>
          <L label="Thickness (mm)"><input type="number" min="0" step="0.1" className="input" value={part.thickness} onChange={set("thickness")} /></L>
          <L label="Quantity"><input type="number" min="1" className="input" value={part.qty} onChange={set("qty")} /></L>
        </div>

        {(part.shape === "cone" || part.shape === "cylinder") && (
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            {part.shape === "cone" ? (
              <>
                <L label="Large diameter"><input type="number" className="input" value={part.dLarge} onChange={set("dLarge")} /></L>
                <L label="Small diameter"><input type="number" className="input" value={part.dSmall} onChange={set("dSmall")} /></L>
              </>
            ) : (
              <L label="Diameter"><input type="number" className="input" value={part.diameter} onChange={set("diameter")} /></L>
            )}
            <L label="Height"><input type="number" className="input" value={part.height} onChange={set("height")} /></L>
            <L label="Diameters are">
              <select className={`input ${part.basisUnknown ? "ring-2 ring-amber-400" : ""}`} value={part.basis} onChange={(e) => update({ basis: e.target.value, basisUnknown: false })}>
                <option value="inside">Inside</option>
                <option value="mean">Mean (centre of plate)</option>
                <option value="outside">Outside</option>
              </select>
            </L>
            <div className="sm:col-span-4">
              <p className="label">Split into segments</p>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4, 5, 6, 8].map((n) => (
                  <button key={n} onClick={() => { update({ segments: n }); setPiece(0); }} className={`rounded-lg border px-3 py-1.5 text-sm ${Number(part.segments) === n ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300"}`}>{n === 1 ? "One piece" : `${n} pieces`}</button>
                ))}
              </div>
            </div>
          </div>
        )}

        {part.shape === "transition" && part.bottom !== "round" && part.top === "rect" && <RectChuteEditor part={part} update={update} set={set} setPiece={setPiece} addParts={addParts} />}

        {part.shape === "transition" && !(part.bottom !== "round" && part.top === "rect") && (
          <div className="mt-3 space-y-3">
            <TransitionType part={part} update={update} setPiece={setPiece} />
            <div className="grid gap-3 sm:grid-cols-4">
              {part.bottom === "round" ? (
                <L label="Bottom diameter"><input type="number" className="input" value={part.dLarge} onChange={set("dLarge")} /></L>
              ) : (
                <>
                  <L label="Bottom length (X)"><input type="number" className="input" value={part.rectL} onChange={set("rectL")} /></L>
                  <L label="Bottom width (Y)"><input type="number" className="input" value={part.rectW} onChange={set("rectW")} /></L>
                </>
              )}
              <L label="Top (round) diameter"><input type="number" className="input" value={part.dSmall} onChange={set("dSmall")} /></L>
              <L label="Height"><input type="number" className="input" value={part.height} onChange={set("height")} /></L>
              <L label="Top centre offset X (→ right)"><input type="number" className="input" value={part.offsetX} onChange={set("offsetX")} /></L>
              <L label="Top centre offset Y (→ back)"><input type="number" className="input" value={part.offsetY} onChange={set("offsetY")} /></L>
              <L label="Sizes are">
                <select className={`input ${part.basisUnknown ? "ring-2 ring-amber-400" : ""}`} value={part.basis} onChange={(e) => update({ basis: e.target.value, basisUnknown: false })}>
                  <option value="inside">Inside</option>
                  <option value="mean">Mean (centre of plate)</option>
                  <option value="outside">Outside</option>
                </select>
              </L>
              <L label={`Etch lines per ${part.bottom === "round" ? "quarter" : "corner"}`}>
                <select className="input" value={part.etchN} onChange={set("etchN")}>
                  {[3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </L>
            </div>
            <div>
              <p className="label">Seam position (you choose)</p>
              {part.bottom === "round" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(() => {
                    const ox = Number(part.offsetX) || 0;
                    const oy = Number(part.offsetY) || 0;
                    const a = (x, y) => Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
                    const opts = [...(ox || oy ? [["Long side", a(-ox, -oy)], ["Short side", a(ox, oy)]] : []), ["Front", 270], ["Right", 0], ["Back", 90], ["Left", 180]];
                    return opts.map(([k, v]) => (
                      <button key={k} onClick={() => update({ seamDeg: v })} className={`rounded-lg border px-3 py-1.5 text-sm ${Number(part.seamDeg) === v ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300"}`}>{k}</button>
                    ));
                  })()}
                  <label className="ml-2 text-sm">or angle <input type="number" className="input ml-1 inline-block w-24" value={part.seamDeg} onChange={set("seamDeg")} aria-label="Seam angle in degrees" />°</label>
                </div>
              ) : (
                <select className="input max-w-sm" value={part.seam} onChange={set("seam")} aria-label="Seam position">
                  {RECT_SEAMS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              )}
            </div>
            <div>
              <p className="label">Split into segments</p>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4].map((n) => (
                  <button key={n} onClick={() => { update({ segments: n }); setPiece(0); }} className={`rounded-lg border px-3 py-1.5 text-sm ${Number(part.segments) === n ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300"}`}>{n === 1 ? "One piece" : `${n} pieces`}</button>
                ))}
              </div>
            </div>
          </div>
        )}

        {part.shape === "flat_plate" && (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Plate outline">
              {[["rect", "Rectangle"], ["trapezoid", "Trapezoid"], ["polygon", "Any shape (corner points)"]].map(([k, v]) => (
                <button key={k} role="radio" aria-checked={(part.outline || "rect") === k} onClick={() => update({ outline: k })} className={`rounded-lg border px-3 py-1.5 text-sm ${(part.outline || "rect") === k ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300"}`}>{v}</button>
              ))}
            </div>
            {part.outline === "polygon" ? (
              <L label="Corner points x,y in mm, in order around the plate (separate with ; or new lines)">
                <textarea className="input h-24 font-mono text-sm" value={part.points || ""} onChange={set("points")} placeholder="0,0; 800,0; 600,900; 200,900" />
              </L>
            ) : (
              <div className="grid gap-3 sm:grid-cols-4">
                <L label={part.outline === "trapezoid" ? "Bottom width" : "Length"}><input type="number" className="input" value={part.length} onChange={set("length")} /></L>
                {part.outline === "trapezoid" && <L label="Top width"><input type="number" className="input" value={part.topLength} onChange={set("topLength")} /></L>}
                <L label={part.outline === "trapezoid" ? "Height (true length)" : "Width"}><input type="number" className="input" value={part.width} onChange={set("width")} /></L>
                {part.outline === "trapezoid" && <L label="Top shifted right by"><input type="number" className="input" value={part.topOffset || 0} onChange={set("topOffset")} /></L>}
              </div>
            )}
          </div>
        )}

        {part.shape === "bent_plate" && (
          <div className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <L label="Length along bends"><input type="number" className="input" value={part.length} onChange={set("length")} /></L>
              <L label="Inside radius (mm)"><input type="number" min="0" step="0.5" className={`input ${minR?.radius && R < minR.radius ? "ring-2 ring-red-400" : ""}`} value={part.insideRadius} placeholder={minR?.radius ? `${minR.radius} (safe min)` : ""} onChange={set("insideRadius")} /></L>
              <L label="K-factor"><input type="number" min="0.2" max="0.5" step="0.01" className="input" value={part.k} placeholder={K.toFixed(2)} onChange={set("k")} /></L>
              <L label="Bend line vs rolling direction">
                <select className="input" value={part.direction} onChange={set("direction")}>
                  <option value="unknown">Not known (use safer)</option>
                  <option value="transverse">Across (transverse)</option>
                  <option value="longitudinal">Along (longitudinal)</option>
                </select>
              </L>
            </div>
            <RadiusAdvice minR={minR} R={R} t={t} grade={part.grade} />
            <div>
              <p className="label">Legs (in order)</p>
              <div className="space-y-2">
                {part.legs.map((l, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <span className="w-14 text-sm text-slate-500">Leg {i + 1}</span>
                    <input type="number" className="input w-28" value={l.leg_mm} onChange={(e) => update({ legs: part.legs.map((x, j) => (j === i ? { ...x, leg_mm: e.target.value } : x)) })} aria-label={`Leg ${i + 1} length`} />
                    <select className="input w-32" value={l.leg_basis} onChange={(e) => update({ legs: part.legs.map((x, j) => (j === i ? { ...x, leg_basis: e.target.value } : x)) })} aria-label="Dimensioned to">
                      <option value="outside">to outside</option>
                      <option value="inside">to inside</option>
                    </select>
                    {i < part.legs.length - 1 && (
                      <>
                        <span className="text-sm text-slate-500">then bend</span>
                        <input type="number" className="input w-20" value={l.angle_deg ?? 90} onChange={(e) => update({ legs: part.legs.map((x, j) => (j === i ? { ...x, angle_deg: e.target.value } : x)) })} aria-label="Included angle" />
                        <span className="text-sm text-slate-500">°</span>
                        <select className="input w-24" value={l.up === false ? "down" : "up"} onChange={(e) => update({ legs: part.legs.map((x, j) => (j === i ? { ...x, up: e.target.value === "up" } : x)) })} aria-label="Bend direction">
                          <option value="up">UP</option>
                          <option value="down">DOWN</option>
                        </select>
                      </>
                    )}
                    {part.legs.length > 2 && <button onClick={() => update({ legs: part.legs.filter((_, j) => j !== i) })} className="text-sm text-slate-400 hover:text-red-600" aria-label={`Remove leg ${i + 1}`}>✕</button>}
                  </div>
                ))}
              </div>
              <button onClick={() => update({ legs: [...part.legs.slice(0, -1), { ...part.legs[part.legs.length - 1], angle_deg: 90 }, { leg_mm: 50, angle_deg: null, leg_basis: "outside", up: true }] })} className="mt-2 text-sm font-semibold text-brand-700">+ Add leg</button>
            </div>
          </div>
        )}
        {part.notes && !part.otherShape && <p className="mt-3 text-xs text-slate-500">Drawing notes: {part.notes}</p>}
      </div>

      {!["cone", "transition"].includes(part.shape) && <HolesEditor holes={part.holes} onChange={(holes) => update({ holes })} note={part.shape === "cylinder" && Number(part.segments) > 1 ? "Holes are placed on one-piece shells only." : ""} />}

      {result.error ? (
        <p className="card p-5 text-sm text-red-700" role="alert">{result.error}</p>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="card p-4">
              <p className="mb-2 font-semibold">3D view</p>
              <Suspense fallback={<div className="h-[320px] animate-pulse rounded-2xl bg-slate-100" />}>
                <Viewer3D part={{ ...part, thickness: t }} dev={result.dev} />
              </Suspense>
              <p className="mt-2 text-xs text-slate-500">Drag to rotate · scroll or pinch to zoom</p>
            </div>
            <div className="card p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Flat pattern{result.pieces.length > 1 ? `: ${pc.name}` : ""}
                  <span className={`ml-2 rounded px-1.5 py-0.5 text-xs font-bold ${pc.sym?.symmetric ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{pc.sym?.symmetric ? "SYMMETRICAL" : "NOT SYMMETRICAL"}</span>
                </p>
                {result.pieces.length > 1 && (
                  <div className="flex gap-1">
                    {result.pieces.map((_, i) => <button key={i} onClick={() => setPiece(i)} className={`h-7 w-7 rounded-md text-xs ${i === piece ? "bg-navy-950 text-white" : "bg-slate-100"}`}>{i + 1}</button>)}
                  </div>
                )}
              </div>
              <FlatPattern piece={pc} selected={edge} onPick={setEdge} />
              {edgeObj ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3">
                  <span className="text-sm font-semibold">Green on {edgeObj.label.toLowerCase()}:</span>
                  {[0, 5, 10, 15, 25].map((g) => (
                    <button key={g} onClick={() => setGreen(g)} className={`rounded-md border px-2.5 py-1 text-sm ${Number(pc.green?.[edge] || 0) === g ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-white"}`}>{g} mm</button>
                  ))}
                  <input type="number" min="0" className="input w-24" value={pc.green?.[edge] ?? 0} onChange={(e) => setGreen(e.target.value)} aria-label="Green in mm" />
                  <button onClick={() => setEdge(null)} className="ml-auto text-sm text-slate-500">Done</button>
                  {rolled && (
                    <div className="flex w-full flex-wrap items-center gap-2 border-t border-amber-200 pt-2">
                      <span className="text-sm font-semibold">Weld bevel:</span>
                      {[0, 30, 37.5, 45].map((a) => (
                        <button key={a} onClick={() => setBevel({ angle: a })} className={`rounded-md border px-2.5 py-1 text-sm ${Number(bevel.angle) === a ? "border-red-600 bg-red-600 text-white" : "border-slate-300 bg-white"}`}>{a ? `${a}°` : "None"}</button>
                      ))}
                      {Number(bevel.angle) > 0 && (
                        <>
                          <label className="text-sm">land <input type="number" min="0" className="input ml-1 inline w-16" value={bevel.land} onChange={(e) => setBevel({ land: e.target.value })} /> mm</label>
                          <select className="input w-32" value={bevel.side} onChange={(e) => setBevel({ side: e.target.value })} aria-label="Bevel side">
                            <option value="outside">Outside</option>
                            <option value="inside">Inside</option>
                            <option value="both">Both (X prep)</option>
                          </select>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-600">👆 Click any edge to add green{rolled ? " or a weld bevel" : ""}.</p>
              )}
              {result.pieces.length > 1 && (
                <label className="mt-2 flex items-center gap-2 text-sm text-slate-600">
                  <input type="checkbox" checked={part.greenAll} onChange={(e) => update({ greenAll: e.target.checked })} /> Same green on every segment
                </label>
              )}
            </div>
          </div>

          <div className="card p-5">
            <div className="grid gap-4 sm:grid-cols-4">
              <Stat label="Pieces" value={`${result.pieces.length} × ${part.qty} sets`} />
              <Stat label="Flat size (with green)" value={`${pc.box.w.toFixed(0)} × ${pc.box.h.toFixed(0)} mm`} />
              <Stat label="Weight" value={`${result.pieces[0].weight.toFixed(1)} kg each`} sub={`${totalWeight.toFixed(1)} kg in total`} />
              <Stat label="Cut length" value={`${(pc.cutLength / 1000).toFixed(2)} m each`} />
            </div>
            <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {result.dev.facts.map(([k, v]) => <div key={k}><dt className="inline text-slate-500">{k}: </dt><dd className="inline font-medium">{v}</dd></div>)}
              <div><dt className="inline text-slate-500">Density: </dt><dd className="inline font-medium">{density} kg/m³ ({grade.name})</dd></div>
            </dl>
            <div className="mt-5 flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => download(toDXF(result.pieces, info), `${fileBase}.dxf`, "application/dxf")}>⬇ Download DXF</button>
              <button
                className="btn-dark"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("pdf");
                  download(await toPDF(result.pieces, info, result.dev.facts), `${fileBase}.pdf`, "application/pdf");
                  setBusy("");
                }}
              >
                {busy ? "Making PDF…" : "⬇ Download PDF drawing"}
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-500">Check every dimension against the drawing before cutting. Developments use the mean (centre-of-plate) diameter.</p>
          </div>
        </>
      )}
    </section>
  );
}

function RadiusAdvice({ minR, R, t, grade }) {
  if (!minR || !t) return null;
  if (minR.radius == null)
    return <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">⚠ No safe bending radius is published for {grade} at {t} mm. {minR.source}.</p>;
  const low = R < minR.radius;
  return (
    <div className={`rounded-lg p-3 text-sm ${low ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-900"}`}>
      <p className="font-semibold">
        {low ? `⚠ ${R} mm is below the safe minimum inside radius of ${minR.radius} mm (${minR.ratio}t) for ${grade} at ${t} mm.` : `✓ Safe minimum inside radius for ${grade} at ${t} mm: ${minR.radius} mm (${minR.ratio}t).`}
      </p>
      <p className="mt-1 text-xs">{BASIS_LABEL[minR.basis] || ""} · Source: {minR.source}.</p>
    </div>
  );
}

const L = ({ label, children }) => <label className="block"><span className="label">{label}</span>{children}</label>;
const Stat = ({ label, value, sub }) => <div><p className="text-xs text-slate-500">{label}</p><p className="text-lg font-bold">{value}</p>{sub && <p className="text-xs text-slate-500">{sub}</p>}</div>;
