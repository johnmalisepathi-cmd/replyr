import { calcPart } from "./partCalc.js";
import { mark, toDXF, toPDF } from "./exports.js";
import { developSection, sectionOutline, sizeLabel } from "./sections.js";
import { rollingPDF } from "./rollingPdf.js";
import { rolledEnvelope } from "./dispatch.js";

// Turns the parts on the Develop page into request-for-quote lines, each with
// its production files (PDF and DXF for plate parts, a rolling sheet for
// sections). Nothing here names the customer: the files carry only the
// assembly and part numbers.

const PROC = {
  cone: ["Laser cutting", "Plate & section rolling"],
  transition: ["Laser cutting", "Press brake bending"],
  cylinder: ["Laser cutting", "Plate & section rolling"],
  bent: ["Laser cutting", "Press brake bending"],
  plate: ["Laser cutting"],
  section: ["Plate & section rolling"],
};
const KIND_NAME = { transition: "Transition", cone: "Cone", cylinder: "Rolled shell", bent: "Bent plate", plate: "Flat plate", section: "Rolled section" };
const perimeter = (pts) => pts.reduce((s, q, i) => s + Math.hypot(q[0] - pts[(i + 1) % pts.length][0], q[1] - pts[(i + 1) % pts.length][1]), 0);
const n0 = (v) => Math.round(Number(v) || 0).toLocaleString("en-AU");
const safe = (s) => String(s).replace(/[^\w.-]+/g, "_");

/**
 * lines: [{ line, mark, description, kind, processes, material, grade, thickness_mm, qty, kg_each, blank, details, blobs: [{ name, type, data }] }]
 * Each plate part becomes one line; each rolled section one line.
 */
export async function buildRfqLines(parts, sections) {
  const lines = [];
  for (const p of parts) {
    let c;
    try {
      c = calcPart(p);
    } catch {
      continue;
    }
    const kind = c.dev.flatCut ? "plate" : c.dev.kind;
    const info = { assy: p.assy, part: p.name, desc: p.desc, grade: p.grade, thickness: c.t, qty: p.qty, bevels: p.bevels, flatCut: !!c.dev.flatCut, ga: { kind: c.dev.kind, dims: c.dev.dims, t: c.t, segments: Number(p.segments) || 1, holes: ["cone", "transition"].includes(p.shape) ? [] : p.holes } };
    const m = mark(info);
    const base = safe(`${m}-${p.grade}-${c.t}mm`);
    const pdf = await toPDF(c.pieces, info, c.dev.facts);
    const dxf = toDXF(c.pieces, info);
    const pc = c.pieces[0];
    const greenAny = c.pieces.some((q) => Object.values(q.green || {}).some((g) => Number(g) > 0));
    const bevelAny = Object.values(p.bevels || {}).some((b) => Number(b?.angle) > 0);
    lines.push({
      mark: m,
      description: [p.desc || (c.dev.flatCut ? "Chute / hopper plates, welded at corners" : KIND_NAME[kind]), c.pieces.length > 1 ? `${c.pieces.length} segments` : ""].filter(Boolean).join(", "),
      kind,
      processes: [...PROC[kind], ...(bevelAny ? ["Welding (MIG/TIG)"] : [])],
      material: p.family,
      grade: p.grade,
      thickness_mm: c.t,
      qty: Number(p.qty) || 1,
      kg_each: Math.round(c.kgEach * 10) / 10,
      blank: `${n0(pc.box.w)} × ${n0(pc.box.h)} mm${c.pieces.length > 1 ? ` × ${c.pieces.length} pcs` : ""}`,
      details: {
        pieces: c.pieces.length,
        area_m2: Math.round((c.pieces.reduce((s, q) => s + q.area, 0) / 1e6) * 1000) / 1000,
        cut_m: Math.round((c.pieces.reduce((s, q) => s + q.cutLength, 0) / 1000) * 100) / 100,
        bends: (pc.bendLines || []).length,
        holes: (pc.holes || []).length,
        green: greenAny,
        bevels: bevelAny,
        envelope: `${n0(c.env.L)} × ${n0(c.env.W)} × ${n0(c.env.H)}`,
        symmetric: c.pieces.every((q) => q.sym?.symmetric),
        env: c.env,
        bend_lines: [...(pc.bendLines || []).map((b) => b.label), ...c.pieces.flatMap((q) => (q.etchLines || []).map((e) => e.label))],
        radius_in: kind === "bent" ? c.R : null,
        k: kind === "bent" ? Math.round(c.K * 1000) / 1000 : null,
        etch_lines: c.pieces.reduce((s, q) => s + (q.etchLines || []).length, 0),
        form: p.shape === "transition" && p.bottom !== "round" && p.top === "rect" ? `${p.rectL} × ${p.rectW} → ${p.topL} × ${p.topW} × ${p.height} high (${p.basis})` : kind === "transition" ? `${p.bottom === "round" ? `Ø${p.dLarge}` : `${p.rectL} × ${p.rectW}`} → Ø${p.dSmall} × ${p.height} high${Number(p.offsetX) || Number(p.offsetY) ? `, offset X${p.offsetX || 0} Y${p.offsetY || 0}` : ""} (${p.basis})` : kind === "cone" ? `Ø${p.dLarge} → Ø${p.dSmall} × ${p.height} high (${p.basis} Ø)` : kind === "cylinder" ? `Ø${p.diameter} × ${p.height} high (${p.basis} Ø)` : kind === "bent" ? `${(p.legs || []).map((l) => l.leg_mm).join(" / ")} legs · ${p.length} long` : `${p.length} × ${p.width}`,
        bevels_text: Object.entries(p.bevels || {}).filter(([, b]) => Number(b?.angle) > 0).map(([e, b]) => `${e}: ${b.angle}°${b.side ? ` ${b.side}` : ""}`).join(", "),
        notes: p.notes || "",
      },
      assy: p.assy || "",
      qty_per_assy: p._perAssy ?? (Number(p.qty) || 1),
      blobs: [
        { name: `${base}.pdf`, type: "application/pdf", data: pdf },
        { name: `${base}.dxf`, type: "application/dxf", data: new TextEncoder().encode(dxf) },
      ],
    });
  }
  for (const x of sections) {
    let r;
    try {
      r = developSection(x);
    } catch {
      continue;
    }
    const m = [x.assy, x.name].filter(Boolean).join("-") || x.name;
    const o = sectionOutline(x.type, x.size, x.orient);
    const vs = o.outer.map((q) => q[1]);
    const env = rolledEnvelope(r, Math.max(...vs) - Math.min(...vs));
    const pdf = await rollingPDF([x], [r]);
    const pcs = Math.round(r.totalMass / (r.massEach || 1)) || r.pieces;
    lines.push({
      mark: m,
      description: `${sizeLabel(x.type, x.size)} rolled ${r.p.toe ? r.p.toe.toLowerCase() : r.p.desc?.split(",")[0] || ""} to R${x.radius} ${x.radiusTo}${x.ring ? ", full ring" : `, ${x.angle}° arc`}`.replace(/\s+/g, " "),
      kind: "section",
      processes: PROC.section,
      material: x.type,
      grade: x.grade,
      thickness_mm: null,
      qty: pcs,
      kg_each: Math.round(r.massEach * 10) / 10,
      blank: `${n0(r.cutEach)} mm cut length · ${r.stockBars} × ${n0(x.stock)} mm stock`,
      details: {
        section: sizeLabel(x.type, x.size),
        radius: `R${x.radius} ${x.radiusTo}`,
        critical_ok: r.crit.ok,
        pieces_per_item: r.pieces,
        items: Number(x.qty) || 1,
        stock_bars: r.stockBars,
        stock_mm: Number(x.stock),
        envelope: `${n0(env.L)} × ${n0(env.W)} × ${n0(env.H)}`,
        env,
        toe: r.p.toe || r.p.desc || "",
        arc: x.ring ? "Full ring" : `${x.angle}°`,
        developed_mm: Math.round(r.cutEach),
        perimeter_mm: Math.round(perimeter(o.outer)),
        notes: x.notes || "",
      },
      assy: x.assy || "",
      qty_per_assy: x._perAssy ?? (Number(x.qty) || 1),
      blobs: [{ name: `${safe(m)}-rolling-sheet.pdf`, type: "application/pdf", data: pdf }],
    });
  }
  return lines.map((l, i) => ({ ...l, line: i + 1 }));
}
