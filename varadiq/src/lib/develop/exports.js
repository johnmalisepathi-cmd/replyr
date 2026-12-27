import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { edgePoints, holeLabel, sweep } from "./geometry.js";
import { bentProfile, gaViews } from "./views.js";
import { partPolys, shadePolys } from "./shade.js";
import { transitionEnvelope } from "./transition.js";

// Production files for flat patterns: DXF (R12, millimetres) for the cutting
// machine and a scaled A3 PDF drawing for the workshop.
//
// DXF layers:  CUT      outline to cut (green included) and holes / slots
//              NOMINAL  outline without green (for marking / checking), green colour
//              BEND     bend lines (centre of the bend), blue
//              ETCH     etch lines of transitions / eccentric cones, with the bend angle at each
//              TEXT     Assy No., Part No., material, thickness, quantity, bend notes
//
// info: { assy, part, desc, grade, thickness, qty, bevels: { edgeId: { angle, land, side } } }

const GAP = 60; // mm between pieces in the DXF

function shift(e, dx, dy) {
  if (e.kind === "poly") return { ...e, pts: e.pts.map((q) => [q[0] + dx, q[1] + dy]) };
  if (e.kind === "line") return { ...e, a: [e.a[0] + dx, e.a[1] + dy], b: [e.b[0] + dx, e.b[1] + dy] };
  return { ...e, c: [e.c[0] + dx, e.c[1] + dy] };
}
const f = (n) => (Math.round(n * 1e4) / 1e4).toString();
const toDeg = (r) => {
  let d = (r * 180) / Math.PI;
  while (d < 0) d += 360;
  while (d >= 360) d -= 360;
  return d;
};
// Part names that already start with the assembly number (e.g. CH-001-01) are not prefixed twice.
export const mark = (info) => (info.assy && String(info.part || "").startsWith(info.assy) ? info.part : [info.assy, info.part].filter(Boolean).join("-") || "PART");
export const bevelText = (b) => (b && Number(b.angle) > 0 ? `BEVEL ${b.angle}°${Number(b.land) ? ` ${b.land} LAND` : ""} ${b.side === "both" ? "BOTH SIDES" : b.side === "inside" ? "INSIDE" : "OUTSIDE"}` : "");

/** DXF text for all pieces, laid side by side. */
export function toDXF(pieces, info) {
  const out = [];
  const put = (...pairs) => {
    for (let i = 0; i < pairs.length; i += 2) out.push(String(pairs[i]), String(pairs[i + 1]));
  };
  put(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 9, "$INSUNITS", 70, 4, 9, "$MEASUREMENT", 70, 1, 0, "ENDSEC");
  put(0, "SECTION", 2, "TABLES");
  put(0, "TABLE", 2, "LTYPE", 70, 2);
  put(0, "LTYPE", 2, "CONTINUOUS", 70, 0, 3, "Solid line", 72, 65, 73, 0, 40, 0);
  put(0, "LTYPE", 2, "DASHED", 70, 0, 3, "Dashed __ __ __", 72, 65, 73, 2, 40, 15, 49, 10, 49, -5);
  put(0, "ENDTAB");
  put(0, "TABLE", 2, "LAYER", 70, 5);
  [["CUT", 7, "CONTINUOUS"], ["NOMINAL", 3, "DASHED"], ["BEND", 5, "DASHED"], ["ETCH", 6, "CONTINUOUS"], ["TEXT", 2, "CONTINUOUS"]].forEach(([n, c, lt]) => put(0, "LAYER", 2, n, 70, 0, 62, c, 6, lt));
  put(0, "ENDTAB", 0, "ENDSEC");
  put(0, "SECTION", 2, "ENTITIES");

  const edge = (e, layer) => {
    if (e.kind === "line") return put(0, "LINE", 8, layer, 10, f(e.a[0]), 20, f(e.a[1]), 11, f(e.b[0]), 21, f(e.b[1]));
    if (e.kind === "poly") {
      for (let i = 1; i < e.pts.length; i++) put(0, "LINE", 8, layer, 10, f(e.pts[i - 1][0]), 20, f(e.pts[i - 1][1]), 11, f(e.pts[i][0]), 21, f(e.pts[i][1]));
      return;
    }
    if (sweep(e) > 2 * Math.PI - 1e-6) return put(0, "CIRCLE", 8, layer, 10, f(e.c[0]), 20, f(e.c[1]), 40, f(e.r));
    // DXF arcs run counter-clockwise from the start angle to the end angle.
    const [s, t] = e.ccw ? [e.start, e.end] : [e.end, e.start];
    put(0, "ARC", 8, layer, 10, f(e.c[0]), 20, f(e.c[1]), 40, f(e.r), 50, f(toDeg(s)), 51, f(toDeg(t)));
  };
  const text = (x, y, h, s) => put(0, "TEXT", 8, "TEXT", 10, f(x), 20, f(y), 40, f(h), 1, s.replace(/°/g, "%%d").replace(/[^\x20-\x7E]/g, ""));

  let x0 = 0;
  pieces.forEach((pc) => {
    const dx = x0 - pc.box.minX;
    const dy = -pc.box.minY;
    pc.cut.forEach((e) => edge(shift(e, dx, dy), "CUT"));
    (pc.holes || []).forEach((h) => h.edges.forEach((e) => edge(shift(e, dx, dy), "CUT")));
    if (Object.values(pc.green || {}).some((g) => Number(g) > 0)) pc.edges.forEach((e) => edge(shift(e, dx, dy), "NOMINAL"));
    const th = Math.max(4, Math.min(20, pc.box.h / 30));
    (pc.bendLines || []).forEach((b) => {
      put(0, "LINE", 8, "BEND", 10, f(b.a[0] + dx), 20, f(b.a[1] + dy), 11, f(b.b[0] + dx), 21, f(b.b[1] + dy));
      text(b.a[0] + dx + 3, b.a[1] + dy + th, th, b.label);
    });
    // Etch lines (press-brake lines of transitions / eccentric cones) with their bend angle.
    // They stop 3 mm short of each edge so the etch never marks the cut.
    (pc.etchLines || []).forEach((el) => {
      const d = [el.b[0] - el.a[0], el.b[1] - el.a[1]];
      const L = Math.hypot(...d) || 1;
      const u = [d[0] / L, d[1] / L];
      const A = [el.a[0] + u[0] * 3 + dx, el.a[1] + u[1] * 3 + dy];
      const B = [el.b[0] - u[0] * 3 + dx, el.b[1] - u[1] * 3 + dy];
      put(0, "LINE", 8, "ETCH", 10, f(A[0]), 20, f(A[1]), 11, f(B[0]), 21, f(B[1]));
      const tx = Math.max(3, Math.min(12, L / 25));
      const m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      put(0, "TEXT", 8, "ETCH", 10, f(m[0] + u[1] * 2), 20, f(m[1] - u[0] * 2), 40, f(tx), 1, `${el.id} ${el.angle.toFixed(1)}%%d`, 50, f(toDeg(Math.atan2(u[1], u[0]))));
    });
    const h = Math.max(5, Math.min(30, Math.min(pc.box.w, pc.box.h) / 15));
    const cx = x0 + pc.box.w * 0.15;
    const cy = pc.box.h * 0.45;
    text(cx, cy, h, `${mark(info)} ${pc.name}`);
    text(cx, cy - h * 1.6, h * 0.8, `${info.grade} ${info.thickness}mm  QTY ${info.qty}`);
    x0 += pc.box.w + GAP;
  });
  put(0, "ENDSEC", 0, "EOF");
  return out.join("\n");
}

// ---------- PDF ----------
// VaradIQ production drawing (A3 landscape):
//   page 1  general arrangement: front / top / side views with dimensions,
//           shaded isometric and information tables
//   then    one flat pattern page per piece, with edge, hole and bend tables.

const [PW, PH] = [1190.55, 841.89];
const PM = 30;
const MM = 72 / 25.4;
const SCALES = [1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200];
const clean = (s) => String(s ?? "").replace(/[^\x20-\x7E°Ø×±²·]/g, "-");
const n1 = (v) => (Math.round(Number(v) * 10) / 10).toLocaleString("en-AU", { maximumFractionDigits: 1 });
const COL = {
  navy: rgb(0.043, 0.071, 0.125),
  ink: rgb(0.06, 0.09, 0.16),
  slate: rgb(0.28, 0.33, 0.41),
  grey: rgb(0.45, 0.5, 0.58),
  line: rgb(0.86, 0.89, 0.92),
  soft: rgb(0.96, 0.97, 0.98),
  teal: rgb(0.06, 0.73, 0.51),
  tealDark: rgb(0.02, 0.47, 0.34),
  tealSoft: rgb(0.9, 0.98, 0.94),
  red: rgb(0.8, 0.13, 0.13),
  redSoft: rgb(1, 0.93, 0.93),
  amber: rgb(0.85, 0.47, 0.02),
  amberSoft: rgb(1, 0.96, 0.88),
  blue: rgb(0.15, 0.39, 0.92),
  green: rgb(0.02, 0.6, 0.35),
  white: rgb(1, 1, 1),
};
const KIND_LABEL = { cone: "CONE", cylinder: "ROLLED SHELL", bent: "PRESS BRAKE", plate: "LASER ONLY", transition: "TRANSITION · PRESS BRAKE" };

function kit(doc, F, meta) {
  let pageNo = 0;
  const text = (p, s, x, y, size = 9, o = {}) => {
    const font = o.bold ? F.bold : F.reg;
    const str = clean(s);
    const w = font.widthOfTextAtSize(str, size);
    const dx = o.align === "right" ? -w : o.align === "center" ? -w / 2 : 0;
    p.drawText(str, { x: x + dx, y, size, font, color: o.color || COL.ink, rotate: o.rotate ? degrees(o.rotate) : undefined });
    return w;
  };
  const round = (p, x, y, w, h, r, fill, border) => {
    const d = `M${r},0 H${w - r} A${r},${r} 0 0 1 ${w},${r} V${h - r} A${r},${r} 0 0 1 ${w - r},${h} H${r} A${r},${r} 0 0 1 0,${h - r} V${r} A${r},${r} 0 0 1 ${r},0 Z`;
    p.drawSvgPath(d, { x, y: y + h, color: fill, borderColor: border, borderWidth: border ? 0.75 : 0 });
  };
  const pill = (p, s, x, y, tone = "teal", size = 8) => {
    const T = { teal: [COL.tealSoft, COL.tealDark], red: [COL.redSoft, COL.red], amber: [COL.amberSoft, COL.amber], navy: [COL.navy, COL.white], blue: [rgb(0.9, 0.94, 1), COL.blue] }[tone];
    const w = F.bold.widthOfTextAtSize(clean(s), size) + 14;
    round(p, x, y - 4.5, w, size + 9, (size + 9) / 2, T[0]);
    text(p, s, x + 7, y, size, { bold: true, color: T[1] });
    return w + 6;
  };
  const page = (title) => {
    const p = doc.addPage([PW, PH]);
    pageNo += 1;
    p.drawRectangle({ x: 0, y: PH - 64, width: PW, height: 64, color: COL.navy });
    p.drawRectangle({ x: 0, y: PH - 67, width: PW, height: 3, color: COL.teal });
    const w1 = text(p, "Varad", PM, PH - 42, 26, { bold: true, color: COL.white });
    text(p, "IQ", PM + w1, PH - 42, 26, { bold: true, color: COL.teal });
    text(p, title, PW - PM, PH - 34, 12, { bold: true, color: COL.white, align: "right" });
    text(p, `${meta.mark} · ${meta.date}`, PW - PM, PH - 50, 9, { color: rgb(0.7, 0.76, 0.84), align: "right" });
    p.drawLine({ start: { x: PM, y: 32 }, end: { x: PW - PM, y: 32 }, thickness: 0.5, color: COL.line });
    text(p, "Generated by VaradIQ · varadiq.com · Dimensions in mm. Check every dimension against the design before cutting.", PM, 18, 7.5, { color: COL.grey });
    text(p, `Page ${pageNo} of ${meta.pages}`, PW - PM, 18, 8, { bold: true, color: COL.slate, align: "right" });
    return p;
  };
  /** Grouped key/value table; returns the y below it. */
  const group = (p, x, y, w, title, rows, tone) => {
    const h = rows.length * 17 + 28;
    round(p, x, y - h, w, h, 8, tone === "red" ? COL.redSoft : tone === "teal" ? COL.tealSoft : COL.soft);
    text(p, title, x + 12, y - 16, 7.5, { bold: true, color: tone === "red" ? COL.red : COL.tealDark });
    rows.forEach(([k, v, strong, c], j) => {
      const ry = y - 34 - j * 17;
      if (j) p.drawLine({ start: { x: x + 12, y: ry + 12 }, end: { x: x + w - 12, y: ry + 12 }, thickness: 0.4, color: COL.line });
      text(p, k, x + 12, ry, 8.3, { color: COL.slate });
      text(p, v, x + w - 12, ry, 8.8, { bold: strong, align: "right", color: c || COL.ink });
    });
    return y - h - 12;
  };
  /** Table with column headers; cols: [[header, xOffset, align]]. */
  const grid = (p, x, y, w, title, cols, rows, max = 16) => {
    const shown = rows.slice(0, max);
    const h = shown.length * 15 + 46 + (rows.length > max ? 14 : 0);
    round(p, x, y - h, w, h, 8, COL.soft);
    text(p, title, x + 12, y - 16, 7.5, { bold: true, color: COL.tealDark });
    cols.forEach(([c, cx, al]) => text(p, c, x + 12 + cx, y - 32, 7, { bold: true, color: COL.grey, align: al }));
    shown.forEach((r, j) => {
      const ry = y - 48 - j * 15;
      r.forEach((v, c) => text(p, v, x + 12 + cols[c][1], ry, 8.3, { bold: c === 0, align: cols[c][2], color: c === 0 ? COL.red : COL.ink }));
    });
    if (rows.length > max) text(p, `+ ${rows.length - max} more: see the DXF`, x + 12, y - h + 8, 7.5, { color: COL.grey });
    return y - h - 12;
  };
  const width = (s, size, b = true) => (b ? F.bold : F.reg).widthOfTextAtSize(clean(s), size);
  return { text, round, pill, page, group, grid, width };
}

/** Draw shaded polygons (from shadePolys) fitted into a box. */
function drawShaded(p, shaded, b) {
  const { polys, box } = shaded;
  const k = Math.min(b.w / (box.maxX - box.minX || 1), b.h / (box.maxY - box.minY || 1));
  const ox = b.x + (b.w - (box.maxX - box.minX) * k) / 2 - box.minX * k;
  const oy = b.y + (b.h - (box.maxY - box.minY) * k) / 2 - box.minY * k;
  const path = (pl) => pl.map((q, j) => `${j ? "L" : "M"}${(q[0] * k).toFixed(2)},${(-q[1] * k).toFixed(2)}`).join(" ") + " Z";
  polys.forEach((pg) => {
    const c = rgb(...pg.col);
    p.drawSvgPath(path(pg.pts), { x: ox, y: oy, color: c, borderColor: c, borderWidth: 0.2 });
    if (pg.hole) p.drawSvgPath(path(pg.hole), { x: ox, y: oy, color: COL.white });
  });
}

function partSummary(info, pieces, kind) {
  const each = pieces.reduce((s, q) => s + q.weight, 0);
  const qty = Number(info.qty) || 1;
  return { each, total: each * qty, qty, cut: pieces.reduce((s, q) => s + q.cutLength, 0), area: pieces.reduce((s, q) => s + q.area, 0), kind };
}

/** Finished outside envelope of a part (for dispatch and the GA table). */
export function envelope(kind, dims, t) {
  if (kind === "cone") return { L: 2 * dims.r1 + t, W: 2 * dims.r1 + t, H: dims.H };
  if (kind === "cylinder") return { L: dims.D + t, W: dims.D + t, H: dims.H };
  if (kind === "transition") return transitionEnvelope(dims, t);
  if (kind === "bent") {
    const o = bentProfile(dims).outline;
    const xs = o.map((q) => q[0]);
    const ys = o.map((q) => q[1]);
    return { L: dims.width, W: Math.max(...xs) - Math.min(...xs), H: Math.max(...ys) - Math.min(...ys) };
  }
  return { L: dims.L, W: dims.W, H: t };
}

export async function toPDF(pieces, info, facts) {
  const doc = await PDFDocument.create();
  doc.setTitle(`${mark(info)} production drawing`);
  doc.setCreator("VaradIQ");
  doc.setProducer("VaradIQ");
  const F = { reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const meta = { mark: mark(info), date: new Date().toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }), pages: pieces.length + (info.ga ? 1 : 0) };
  const K = kit(doc, F, meta);
  const kind = info.ga?.kind || "plate";
  const sum = partSummary(info, pieces, kind);
  if (info.ga) drawGAPage(K, info, pieces, facts, sum);
  pieces.forEach((pc, i) => drawFlatPage(K, info, pc, i, pieces.length, sum));
  return doc.save();
}

function titleRow(K, p, info, sub, pills) {
  const w = K.text(p, mark(info), PM, PH - 102, 22, { bold: true });
  K.text(p, sub, PM + w + 14, PH - 102, 12, { color: COL.slate });
  let x = PM;
  pills.forEach(([s, tone]) => (x += K.pill(p, s, x, PH - 124, tone)));
}

function drawGAPage(K, info, pieces, facts, sum) {
  const p = K.page("GENERAL ARRANGEMENT");
  const g = info.ga;
  const sym = pieces.every((q) => q.sym?.symmetric);
  titleRow(K, p, info, `${info.desc ? `${info.desc} · ` : ""}${info.grade} · ${info.thickness} mm`, [
    [info.flatCut ? "CHUTE PLATES · LASER ONLY" : KIND_LABEL[g.kind] || "PART", "navy"],
    [`${pieces.length} PIECE${pieces.length > 1 ? "S" : ""}`, "teal"],
    [sym ? "SYMMETRICAL" : "NOT SYMMETRICAL", sym ? "teal" : "red"],
    [`QTY ${sum.qty}`, "blue"],
  ]);
  // left card: orthographic views
  const card = { x: PM, y: 44, w: 760, h: PH - 140 - 44 };
  K.round(p, card.x, card.y, card.w, card.h, 12, COL.white, COL.line);
  K.text(p, "THIRD ANGLE PROJECTION", card.x + 16, card.y + card.h - 22, 7.5, { bold: true, color: COL.teal });
  const v = gaViews(g.kind, g.dims, g.t, g);
  const gap = 92;
  const fw = v.front.box.maxX - v.front.box.minX;
  const fh = v.front.box.maxY - v.front.box.minY;
  const sw = v.side.box.maxX - v.side.box.minX;
  const th = v.top.box.maxY - v.top.box.minY;
  const kFit = Math.min((card.w - gap - 150) / (fw + sw), (card.h - gap - 150) / (fh + th));
  const scale = SCALES.find((s) => MM / s <= kFit) || 500;
  const k = MM / scale;
  const usedW = (fw + sw) * k + gap;
  const usedH = (fh + th) * k + gap;
  const fx = card.x + (card.w - usedW) / 2;
  const fy = card.y + (card.h - usedH) / 2 + 10;
  const place = (vw, ox, oy) => (q) => ({ x: ox + (q[0] - vw.box.minX) * k, y: oy + (q[1] - vw.box.minY) * k });
  const drawView = (vw, P, label) => {
    const line = (pl, color, w, dash) => {
      for (let j = 1; j < pl.length; j++) p.drawLine({ start: P(pl[j - 1]), end: P(pl[j]), color, thickness: w, dashArray: dash });
    };
    vw.solid.forEach((pl) => line(pl, COL.ink, 1.1));
    vw.hidden.forEach((pl) => line(pl, COL.grey, 0.6, [4, 3]));
    vw.thin.forEach((pl) => line(pl, COL.grey, 0.5, [12, 3, 2, 3]));
    vw.dims.forEach((d) => drawDim(K, p, P, d, k));
    const lb = P([vw.box.minX, vw.box.minY]);
    K.text(p, label, lb.x, lb.y - 42, 8.5, { bold: true, color: COL.blue });
  };
  drawView(v.front, place(v.front, fx, fy), "FRONT VIEW");
  drawView(v.top, place(v.top, fx + (v.top.box.minX - v.front.box.minX) * k, fy + fh * k + gap), "TOP VIEW");
  drawView(v.side, place(v.side, fx + fw * k + gap, fy), "RIGHT SIDE VIEW");
  K.text(p, `SCALE 1:${scale} ON A3`, card.x + card.w - 16, card.y + 14, 8, { bold: true, color: COL.slate, align: "right" });

  // right column: shaded iso + tables
  const rx = card.x + card.w + 16;
  const rw = PW - PM - rx;
  const isoH = 250;
  K.round(p, rx, PH - 140 - isoH, rw, isoH, 12, COL.soft);
  K.text(p, "ISOMETRIC VIEW", rx + 14, PH - 140 - 20, 7.5, { bold: true, color: COL.grey });
  drawShaded(p, shadePolys(partPolys(g.kind, g.dims, g.t, g.kind === "plate" ? g.holes : [])), { x: rx + 20, y: PH - 140 - isoH + 18, w: rw - 40, h: isoH - 50 });
  const env = envelope(g.kind, g.dims, g.t);
  let y = PH - 140 - isoH - 12;
  y = K.group(p, rx, y, rw, "PART", [
    ["Assy No. / Part No.", `${info.assy || "-"} / ${info.part || "-"}`, true],
    ["Description", info.desc || "-"],
    ["Material", `${info.grade} · ${info.thickness} mm`],
    ["Quantity", `${sum.qty} per assembly`],
  ]);
  y = K.group(p, rx, y, rw, "SIZE & WEIGHT", [
    ["Finished envelope (L × W × H)", `${n1(env.L)} × ${n1(env.W)} × ${n1(env.H)}`],
    ["Weight each", `${n1(sum.each)} kg`, true],
    ["Weight total", `${n1(sum.total)} kg`, true],
    ["Plate area / cut length", `${(sum.area / 1e6).toFixed(3)} m² · ${(sum.cut / 1000).toFixed(2)} m`],
  ], "teal");
  y = K.group(p, rx, y, rw, "DEVELOPMENT", facts.slice(0, Math.max(2, Math.min(6, Math.floor((y - 60) / 17) - 2))).map(([a, b]) => [a, b]));
}

function drawDim(K, p, P, d, k) {
  const ink = COL.ink;
  if (d.kind === "note") {
    const q = P(d.at);
    const dx = d.dir ? d.dir[0] : 1;
    const dy = d.dir ? d.dir[1] : 0;
    const x = q.x + dx * 6;
    const y = q.y + dy * 6 - (dy < -0.5 ? 8 : dy > 0.5 ? 0 : 3);
    K.text(p, d.text, x, y, 8.5, { bold: true, color: d.tone === "red" ? COL.red : COL.blue, align: dx < -0.3 ? "right" : Math.abs(dx) <= 0.3 ? "center" : "left" });
    return;
  }
  if (d.kind === "aligned") {
    const a = P(d.a);
    const b = P(d.b);
    const off = Math.max(18, d.gap * k);
    const n = d.n;
    const A = { x: a.x + n[0] * off, y: a.y + n[1] * off };
    const B = { x: b.x + n[0] * off, y: b.y + n[1] * off };
    [[a, A], [b, B]].forEach(([s, e]) => p.drawLine({ start: { x: s.x + n[0] * 3, y: s.y + n[1] * 3 }, end: { x: e.x + n[0] * 4, y: e.y + n[1] * 4 }, thickness: 0.4, color: COL.grey }));
    p.drawLine({ start: A, end: B, thickness: 0.6, color: ink });
    const ang = Math.atan2(B.y - A.y, B.x - A.x);
    [[A, 1], [B, -1]].forEach(([q, sg]) => [-0.3, 0.3].forEach((da) => p.drawLine({ start: q, end: { x: q.x + sg * 7 * Math.cos(ang + da), y: q.y + sg * 7 * Math.sin(ang + da) }, thickness: 0.6, color: ink })));
    let deg = (ang * 180) / Math.PI;
    let flip = false;
    if (deg > 90.5 || deg < -89.5) {
      deg += 180;
      flip = true;
    }
    const r = (deg * Math.PI) / 180;
    const up = [-Math.sin(r), Math.cos(r)];
    const extra = up[0] * n[0] + up[1] * n[1] < 0 ? 10 : 3;
    const mx = (A.x + B.x) / 2 + n[0] * extra;
    const my = (A.y + B.y) / 2 + n[1] * extra;
    const tw = K.width(d.text, 9);
    K.text(p, d.text, mx - (Math.cos(r) * tw) / 2, my - (Math.sin(r) * tw) / 2, 9, { bold: true, rotate: deg });
    return;
  }
  const a = P(d.a);
  const b = P(d.b);
  const off = d.off || 20;
  if (d.side === "below" || d.side === "above") {
    const y = d.side === "below" ? Math.min(a.y, b.y) - off : Math.max(a.y, b.y) + off;
    [a, b].forEach((q) => p.drawLine({ start: { x: q.x, y: q.y + (d.side === "below" ? -3 : 3) }, end: { x: q.x, y: y + (d.side === "below" ? -4 : 4) }, thickness: 0.4, color: COL.grey }));
    p.drawLine({ start: { x: a.x, y }, end: { x: b.x, y }, thickness: 0.6, color: ink });
    [[a.x, 1], [b.x, -1]].forEach(([x, sg]) => [-1, 1].forEach((v) => p.drawLine({ start: { x, y }, end: { x: x + sg * 7, y: y + v * 2.2 }, thickness: 0.6, color: ink })));
    K.text(p, d.text, (a.x + b.x) / 2, y + (d.side === "below" ? -13 : 4), 9, { bold: true, align: "center" });
  } else {
    const x = Math.max(a.x, b.x) + off;
    [a, b].forEach((q) => p.drawLine({ start: { x: q.x + 3, y: q.y }, end: { x: x + 4, y: q.y }, thickness: 0.4, color: COL.grey }));
    p.drawLine({ start: { x, y: a.y }, end: { x, y: b.y }, thickness: 0.6, color: ink });
    const [lo, hi] = a.y < b.y ? [a.y, b.y] : [b.y, a.y];
    [[lo, 1], [hi, -1]].forEach(([y, sg]) => [-1, 1].forEach((v) => p.drawLine({ start: { x, y }, end: { x: x + v * 2.2, y: y + sg * 7 }, thickness: 0.6, color: ink })));
    K.text(p, d.text, x + 6, (a.y + b.y) / 2 - 3, 9, { bold: true });
  }
}

function drawFlatPage(K, info, pc, i, n, sum) {
  const p = K.page("FLAT PATTERN");
  const holes = pc.holes || [];
  const bends = pc.bendLines || [];
  const hasGreen = Object.values(pc.green || {}).some((g) => Number(g) > 0);
  titleRow(K, p, info, `${pc.name}${n > 1 ? ` (${i + 1} of ${n})` : ""} · ${info.grade} · ${info.thickness} mm`, [
    [pc.sym?.symmetric ? "SYMMETRICAL" : "NOT SYMMETRICAL · CHECK ORIENTATION", pc.sym?.symmetric ? "teal" : "red"],
    ...(bends.length ? [[`${bends.length} BEND${bends.length > 1 ? "S" : ""} · DIRECTIONS AS SEEN FROM THIS FACE`, "blue"]] : []),
    ...(holes.length ? [[`${holes.length} HOLE${holes.length > 1 ? "S" : ""}`, "amber"]] : []),
    ...((pc.etchLines || []).length ? [[`${pc.etchLines.length} ${pc.etchKind === "bend" ? "BEND" : "ETCH"} LINES · OUTSIDE FACE SHOWN`, "red"]] : []),
    ...(hasGreen ? [["GREEN ADDED", "teal"]] : []),
  ]);
  const card = { x: PM, y: 44, w: 760, h: PH - 140 - 44 };
  K.round(p, card.x, card.y, card.w, card.h, 12, COL.white, COL.line);
  const area = { x: card.x + 80, y: card.y + 80, w: card.w - 150, h: card.h - 150 };
  const b = pc.box;
  const scale = SCALES.find((s) => (pc.box.w / s) * MM <= area.w && (pc.box.h / s) * MM <= area.h) || 500;
  const k = MM / scale;
  const ox = area.x + (area.w - pc.box.w * k) / 2 - pc.box.minX * k;
  const oy = area.y + (area.h - pc.box.h * k) / 2 - pc.box.minY * k;
  const P = ([x, y]) => ({ x: ox + x * k, y: oy + y * k });
  const stroke = (edges, color, width, dash) =>
    edges.forEach((e) => {
      const pts = edgePoints(e, 2 / k);
      for (let j = 1; j < pts.length; j++) p.drawLine({ start: P(pts[j - 1]), end: P(pts[j]), color, thickness: width, dashArray: dash });
    });
  // light fill of the blank
  const outline = pc.cut.flatMap((e) => edgePoints(e, 2 / k));
  p.drawSvgPath(outline.map((q, j) => `${j ? "L" : "M"}${(P(q).x - ox).toFixed(2)},${(-(P(q).y - oy)).toFixed(2)}`).join(" ") + " Z", { x: ox, y: oy, color: rgb(0.93, 0.98, 0.96) });
  stroke(pc.cut, COL.ink, 1.2);
  holes.forEach((h) => {
    const pts = h.edges.flatMap((e) => edgePoints(e, 2 / k));
    p.drawSvgPath(pts.map((q, j) => `${j ? "L" : "M"}${(P(q).x - ox).toFixed(2)},${(-(P(q).y - oy)).toFixed(2)}`).join(" ") + " Z", { x: ox, y: oy, color: COL.white, borderColor: COL.ink, borderWidth: 0.9 });
  });
  if (hasGreen) stroke(pc.edges, COL.green, 0.8, [6, 3]);
  bends.forEach((b, j) => {
    p.drawLine({ start: P(b.a), end: P(b.b), color: COL.blue, thickness: 1, dashArray: [10, 3, 2, 3] });
    const up = /^UP/.test(b.label);
    const top = P(b.b);
    K.pill(p, `B${j + 1} ${up ? "UP" : "DOWN"} ${b.label.replace(/^(UP|DOWN) /, "")}`, top.x - 34, top.y + 16, "blue", 8);
    const ax = top.x;
    const ay = top.y + 34;
    p.drawLine({ start: { x: ax, y: ay }, end: { x: ax, y: ay + 16 }, color: COL.blue, thickness: 1.4 });
    const tip = up ? ay + 20 : ay - 4;
    const base = up ? ay + 13 : ay + 3;
    [-4, 4].forEach((dx) => p.drawLine({ start: { x: ax + dx, y: base }, end: { x: ax, y: tip }, color: COL.blue, thickness: 1.4 }));
  });
  const etch = pc.etchLines || [];
  etch.forEach((el, j) => {
    p.drawLine({ start: P(el.a), end: P(el.b), color: COL.red, thickness: 0.7, dashArray: [2, 2] });
    // label at the top end, alternating a little so neighbours don't collide
    const A = P(el.a);
    const B = P(el.b);
    const u = [(B.x - A.x) / (Math.hypot(B.x - A.x, B.y - A.y) || 1), (B.y - A.y) / (Math.hypot(B.x - A.x, B.y - A.y) || 1)];
    // stagger along the line (3 positions) so neighbouring labels never sit side by side
    const L = Math.hypot(B.x - A.x, B.y - A.y);
    const f = [0.12, 0.3, 0.48][j % 3];
    const at = { x: B.x - u[0] * L * f, y: B.y - u[1] * L * f };
    K.text(p, el.id, at.x + 2, at.y - 2, 5.5, { bold: true, color: COL.red });
  });
  // labels only on edges with green or a bevel
  pc.edges.forEach((e) => {
    const gr = Number(pc.green?.[e.id]) || 0;
    const bev = bevelText(info.bevels?.[e.id]);
    if (!gr && !bev) return;
    const pts = edgePoints(e, 10);
    const mid = P(pts[Math.floor(pts.length / 2)]);
    const cen = P([(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]);
    const v = [mid.x - cen.x, mid.y - cen.y];
    const vl = Math.hypot(...v) || 1;
    const lx = mid.x + (v[0] / vl) * 14;
    const ly = mid.y + (v[1] / vl) * 14 - 3;
    const s2 = `${e.label}${gr ? ` +${gr}` : ""}${bev ? " · BEVEL" : ""}`;
    const al = v[0] / vl < -0.35 ? "right" : v[0] / vl > 0.35 ? "left" : "center";
    const tw = K.width(s2, 8);
    const bx = al === "right" ? lx - tw : al === "center" ? lx - tw / 2 : lx;
    p.drawRectangle({ x: bx - 3, y: ly - 3, width: tw + 6, height: 13, color: COL.white });
    K.text(p, s2, lx, ly, 8, { bold: true, color: bev ? COL.red : COL.green, align: al });
  });
  // overall dimensions
  drawDim(K, p, P, { side: "below", off: holes.length ? 62 : 40, a: [b.minX, b.minY], b: [b.maxX, b.minY], text: n1(b.w) }, k);
  drawDim(K, p, P, { side: "right", off: 40 + (pc.edges.some((e) => Number(pc.green?.[e.id]) || bevelText(info.bevels?.[e.id])) ? 70 : 0), a: [b.maxX, b.minY], b: [b.maxX, b.maxY], text: n1(b.h) }, k);
  // hole ordinates from the 0,0 datum
  if (holes.length) {
    const nm = pc.nominal;
    const datum = P([nm.minX, nm.minY]);
    p.drawCircle({ x: datum.x, y: datum.y, size: 3.5, borderColor: COL.red, borderWidth: 1.2 });
    K.text(p, "0,0", datum.x - 20, datum.y - 12, 8, { bold: true, color: COL.red });
    const xs = [...new Set(holes.map((h) => Number(h.x)))].sort((a, c) => a - c);
    const ys = [...new Set(holes.map((h) => Number(h.y)))].sort((a, c) => a - c);
    const yLine = oy + b.minY * k - 22;
    xs.forEach((x, j) => {
      const px = P([nm.minX + x, 0]).x;
      p.drawLine({ start: { x: px, y: yLine }, end: { x: px, y: yLine + 9 }, color: COL.grey, thickness: 0.6 });
      K.text(p, n1(x), px, yLine - 10 - (j % 2) * 9, 7.5, { align: "center" });
    });
    const xLine = ox + b.minX * k - 44;
    ys.forEach((y) => {
      const py = P([0, nm.minY + y]).y;
      p.drawLine({ start: { x: xLine, y: py }, end: { x: xLine + 9, y: py }, color: COL.grey, thickness: 0.6 });
      K.text(p, n1(y), xLine - 3, py - 3, 7.5, { align: "right" });
    });
    holes.forEach((h) => {
      const c = P([nm.minX + Number(h.x), nm.minY + Number(h.y)]);
      const half = (h.kind === "rect" ? Number(h.length) / 2 : Number(h.d) / 2 + (h.kind === "slot" && !h.vertical ? Number(h.length) / 2 - Number(h.d) / 2 : 0)) * k;
      const halfY = (Number(h.d) / 2 + (h.kind === "slot" && h.vertical ? Number(h.length) / 2 - Number(h.d) / 2 : 0)) * k;
      K.text(p, h.id, c.x + half + 3, c.y + halfY * 0.6, 8.5, { bold: true, color: COL.red });
    });
  }
  K.text(p, `SCALE 1:${scale} ON A3`, card.x + card.w - 16, card.y + 14, 8, { bold: true, color: COL.slate, align: "right" });
  // legend
  const lg = [["Cut line", COL.ink, undefined], ...(hasGreen ? [["Nominal line (before green)", COL.green, [6, 3]]] : []), ...(bends.length ? [["Bend line", COL.blue, [10, 3, 2, 3]]] : []), ...(etch.length ? [[pc.etchKind === "bend" ? "Bend line (press here)" : "Etch line (press here)", COL.red, [2, 2]]] : [])];
  lg.forEach(([s, c, dash], j) => {
    const lx = card.x + 16 + j * 170;
    p.drawLine({ start: { x: lx, y: card.y + 18 }, end: { x: lx + 22, y: card.y + 18 }, thickness: 1.2, color: c, dashArray: dash });
    K.text(p, s, lx + 28, card.y + 15, 7.5, { color: COL.slate });
  });

  // right column tables
  const rx = card.x + card.w + 16;
  const rw = PW - PM - rx;
  let y = PH - 140;
  y = K.group(p, rx, y, rw, "FLAT PATTERN", [
    ["Blank size (with green)", `${n1(b.w)} × ${n1(b.h)}`, true],
    ...(hasGreen ? [["Before green", `${n1(pc.nominal.w)} × ${n1(pc.nominal.h)}`]] : []),
    ["Weight", `${n1(pc.weight)} kg each`, true],
    ["Area / cut length", `${(pc.area / 1e6).toFixed(3)} m² · ${(pc.cutLength / 1000).toFixed(2)} m`],
    ["Quantity", `${sum.qty} per assembly`],
  ], "teal");
  const edgeRows = pc.edges
    .map((e) => [e.label, Number(pc.green?.[e.id]) ? `+${pc.green[e.id]}` : "-", bevelText(info.bevels?.[e.id]).replace(/^BEVEL /, "") || "-"])
    .filter((r) => r[1] !== "-" || r[2] !== "-");
  if (edgeRows.length) y = K.grid(p, rx, y, rw, "EDGES: GREEN & WELD PREP", [["EDGE", 0], ["GREEN", 120, "left"], ["BEVEL", 175, "left"]], edgeRows, 8);
  if (bends.length) {
    let pos = 0;
    y = K.grid(p, rx, y, rw, "BENDS (from the left edge)", [["BEND", 0], ["DIRECTION", 45, "left"], ["ANGLE / RADIUS", 120, "left"], ["POSITION", rw - 24, "right"]], bends.map((bl, j) => {
      pos = bl.x - pc.box.minX;
      const up = /^UP/.test(bl.label);
      return [`B${j + 1}`, up ? "UP" : "DOWN", bl.label.replace(/^(UP|DOWN) /, ""), n1(pos)];
    }), 8);
  }
  // edge lengths of a tapered plate (top and bottom ends), so the operator can mark it out
  const edgeOf = (ids) => pc.edges.find((e) => e.kind === "line" && (ids.includes(e.id) || ids.includes(e.label)));
  [[edgeOf(["top", "Top edge"]), "above"], [edgeOf(["bottom", "Bottom edge"]), "below"]].forEach(([e, side]) => {
    if (!e || Math.abs(Math.abs(e.b[0] - e.a[0]) - b.w) < 0.5 || Math.abs(e.a[1] - e.b[1]) > 0.5) return;
    const [x1, x2] = [e.a[0], e.b[0]].sort((u, v) => u - v);
    drawDim(K, p, P, { side, off: side === "above" ? 22 : 18, a: [x1, e.a[1]], b: [x2, e.a[1]], text: n1(x2 - x1) }, k);
  });
  if (pc.edges.length > 4 && pc.edges.every((e) => e.kind === "line") && !etch.length) {
    const cs = pc.edges.map((e) => e.a);
    y = K.grid(p, rx, y, rw, "CORNERS (from 0,0)", [["POINT", 0], ["X", rw - 80, "right"], ["Y", rw - 24, "right"]], cs.map((q, j) => [`C${j + 1}`, n1(q[0] - b.minX), n1(q[1] - b.minY)]), Math.max(4, Math.floor((y - 70) / 15) - 3));
  }
  if (etch.length) {
    const rows = Math.max(4, Math.floor((y - 70) / 15) - 4);
    const list = etch.length > rows ? [...etch.slice(0, rows - 1)] : etch;
    y = K.grid(p, rx, y, rw, pc.etchKind === "bend" ? "BEND LINES · PRESS TOWARDS THE INSIDE" : "ETCH LINES · PRESS TOWARDS THE INSIDE", [["LINE", 0], ["BEND ANGLE", 60, "left"], ["LENGTH", rw - 24, "right"]], [...list.map((el) => [el.id, `${el.angle.toFixed(1)}°`, n1(el.length)]), ...(etch.length > list.length ? [[`+${etch.length - list.length} more`, "see DXF layer ETCH", ""]] : [])], rows + 1);
  }
  if (holes.length) y = K.grid(p, rx, y, rw, "HOLES (from 0,0)", [["HOLE", 0], ["SIZE", 45, "left"], ["X", rw - 80, "right"], ["Y", rw - 24, "right"]], holes.map((h) => [h.id, holeLabel(h), n1(h.x), n1(h.y)]), Math.max(4, Math.floor((y - 70) / 15) - 3));
}
