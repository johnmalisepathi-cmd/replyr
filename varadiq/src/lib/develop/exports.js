import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { edgePoints, holeLabel, sweep } from "./geometry.js";
import { gaViews } from "./views.js";

// Production files for flat patterns: DXF (R12, millimetres) for the cutting
// machine and a scaled A3 PDF drawing for the workshop.
//
// DXF layers:  CUT      outline to cut (green included) and holes / slots
//              NOMINAL  outline without green (for marking / checking), green colour
//              BEND     bend lines (centre of the bend), blue
//              TEXT     Assy No., Part No., material, thickness, quantity, bend notes
//
// info: { assy, part, desc, grade, thickness, qty, bevels: { edgeId: { angle, land, side } } }

const GAP = 60; // mm between pieces in the DXF

function shift(e, dx, dy) {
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
export const mark = (info) => [info.assy, info.part].filter(Boolean).join("-") || "PART";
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
  put(0, "TABLE", 2, "LAYER", 70, 4);
  [["CUT", 7, "CONTINUOUS"], ["NOMINAL", 3, "DASHED"], ["BEND", 5, "DASHED"], ["TEXT", 2, "CONTINUOUS"]].forEach(([n, c, lt]) => put(0, "LAYER", 2, n, 70, 0, 62, c, 6, lt));
  put(0, "ENDTAB", 0, "ENDSEC");
  put(0, "SECTION", 2, "ENTITIES");

  const edge = (e, layer) => {
    if (e.kind === "line") return put(0, "LINE", 8, layer, 10, f(e.a[0]), 20, f(e.a[1]), 11, f(e.b[0]), 21, f(e.b[1]));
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
const A3 = [1190.55, 841.89];
const MM = 72 / 25.4;
const SCALES = [1, 2, 5, 10, 20, 25, 50, 100, 200];
const clean = (s) => String(s ?? "").replace(/[^\x20-\x7E°Ø×±²]/g, "-");

/**
 * A3 landscape PDF, one page per piece, at a standard scale. Holes are
 * labelled H1, H2… with ordinate dimensions from the bottom-left datum and a
 * hole table at the side, so the drawing itself stays uncluttered.
 */
export async function toPDF(pieces, info, facts) {
  const doc = await PDFDocument.create();
  doc.setTitle(`${mark(info)} flat pattern`);
  doc.setCreator("VaradIQ");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.06, 0.09, 0.16);
  const green = rgb(0.05, 0.6, 0.3);
  const blue = rgb(0.15, 0.35, 0.85);
  const grey = rgb(0.45, 0.5, 0.58);
  const red = rgb(0.75, 0.1, 0.1);

  const pageCount = pieces.length + (info.ga ? 1 : 0);
  if (info.ga) drawGA(doc.addPage(A3), info, pieces, { font, bold, black, grey, blue, green }, pageCount);

  for (const [i, pc] of pieces.entries()) {
    const page = doc.addPage(A3);
    const [W, H] = A3;
    const m = 28;
    const holes = pc.holes || [];
    const side = holes.length ? 230 : 0; // hole table column on the right
    page.drawRectangle({ x: m, y: m, width: W - 2 * m, height: H - 2 * m, borderColor: black, borderWidth: 1 });
    const area = { x: m + 70, y: m + 190, w: W - 2 * m - 140 - side, h: H - 2 * m - 250 };
    const scale = SCALES.find((s) => (pc.box.w / s) * MM <= area.w && (pc.box.h / s) * MM <= area.h) || 500;
    const k = MM / scale;
    const ox = area.x + (area.w - pc.box.w * k) / 2 - pc.box.minX * k;
    const oy = area.y + (area.h - pc.box.h * k) / 2 - pc.box.minY * k;
    const P = ([x, y]) => ({ x: ox + x * k, y: oy + y * k });
    const stroke = (edges, color, width, dash) =>
      edges.forEach((e) => {
        const pts = edgePoints(e, 2 / k);
        for (let j = 1; j < pts.length; j++) page.drawLine({ start: P(pts[j - 1]), end: P(pts[j]), color, thickness: width, dashArray: dash });
      });
    stroke(pc.cut, black, 1.1);
    holes.forEach((h) => stroke(h.edges, black, 0.9));
    const hasGreen = Object.values(pc.green || {}).some((g) => Number(g) > 0);
    if (hasGreen) stroke(pc.edges, green, 0.8, [6, 3]);

    // Bend lines with a big UP / DOWN and an arrow, so the press operator can't miss it.
    (pc.bendLines || []).forEach((b) => {
      page.drawLine({ start: P(b.a), end: P(b.b), color: blue, thickness: 0.9, dashArray: [10, 3, 2, 3] });
      const up = /^UP/.test(b.label);
      const top = P(b.b);
      page.drawText(up ? "UP" : "DOWN", { x: top.x - 10, y: top.y + 14, size: 13, font: bold, color: blue });
      const ax = top.x;
      const ay = top.y + 34;
      page.drawLine({ start: { x: ax, y: ay }, end: { x: ax, y: ay + 14 }, color: blue, thickness: 1.2 });
      const tip = up ? ay + 18 : ay - 4;
      const base = up ? ay + 12 : ay + 2;
      page.drawLine({ start: { x: ax - 4, y: base }, end: { x: ax, y: tip }, color: blue, thickness: 1.2 });
      page.drawLine({ start: { x: ax + 4, y: base }, end: { x: ax, y: tip }, color: blue, thickness: 1.2 });
      page.drawText(clean(b.label.replace(/^(UP|DOWN) /, "")), { x: P(b.a).x + 3, y: P(b.a).y - 12, size: 8, font, color: blue });
    });

    // Edge labels: green and bevel only where there is some, to keep it clean.
    pc.edges.forEach((e) => {
      const g = Number(pc.green?.[e.id]) || 0;
      const bev = bevelText(info.bevels?.[e.id]);
      if (!g && !bev) return;
      const pts = edgePoints(e, 10);
      const mid = P(pts[Math.floor(pts.length / 2)]);
      const parts = [g ? `+${g} GREEN` : "", bev].filter(Boolean).join("  ");
      page.drawText(clean(`${e.label}: ${parts}`), { x: mid.x + 4, y: mid.y + 4, size: 8, font: bold, color: bev ? red : green });
    });

    // Overall dimensions.
    const b = pc.box;
    const y0 = oy + b.minY * k - 24;
    page.drawLine({ start: { x: ox + b.minX * k, y: y0 }, end: { x: ox + b.maxX * k, y: y0 }, color: black, thickness: 0.6 });
    page.drawText(`${b.w.toFixed(1)}`, { x: ox + ((b.minX + b.maxX) / 2) * k - 15, y: y0 - 12, size: 10, font: bold, color: black });
    const x1 = ox + b.maxX * k + 46;
    page.drawLine({ start: { x: x1, y: oy + b.minY * k }, end: { x: x1, y: oy + b.maxY * k }, color: black, thickness: 0.6 });
    page.drawText(`${b.h.toFixed(1)}`, { x: x1 + 4, y: oy + ((b.minY + b.maxY) / 2) * k, size: 10, font: bold, color: black });

    // Holes: labels at the holes, ordinate dimensions from the datum, table at the side.
    if (holes.length) {
      const n = pc.nominal;
      const datum = P([n.minX, n.minY]);
      page.drawCircle({ x: datum.x, y: datum.y, size: 3, borderColor: red, borderWidth: 1 });
      page.drawText("0,0", { x: datum.x - 18, y: datum.y - 12, size: 8, font: bold, color: red });
      const xs = [...new Set(holes.map((h) => Number(h.x)))].sort((a, c) => a - c);
      const ys = [...new Set(holes.map((h) => Number(h.y)))].sort((a, c) => a - c);
      const yLine = oy + b.minY * k - 48;
      xs.forEach((x, j) => {
        const px = P([n.minX + x, 0]).x;
        page.drawLine({ start: { x: px, y: yLine }, end: { x: px, y: yLine + 8 }, color: grey, thickness: 0.6 });
        page.drawText(`${x}`, { x: px - 8, y: yLine - 10 - (j % 2) * 9, size: 7.5, font, color: black });
      });
      const xLine = ox + b.minX * k - 40;
      ys.forEach((y) => {
        const py = P([0, n.minY + y]).y;
        page.drawLine({ start: { x: xLine, y: py }, end: { x: xLine + 8, y: py }, color: grey, thickness: 0.6 });
        page.drawText(`${y}`, { x: xLine - 26, y: py - 3, size: 7.5, font, color: black });
      });
      holes.forEach((h) => {
        const c = P([n.minX + Number(h.x), n.minY + Number(h.y)]);
        page.drawText(h.id, { x: c.x + 5, y: c.y + 5, size: 8, font: bold, color: red });
      });
      const tx = W - m - side + 10;
      let ty = H - m - 70;
      page.drawText("HOLE TABLE (from 0,0)", { x: tx, y: ty, size: 9, font: bold, color: black });
      ty -= 16;
      ["HOLE", "SIZE", "X", "Y"].forEach((hd, j) => page.drawText(hd, { x: tx + [0, 40, 130, 170][j], y: ty, size: 8, font: bold, color: grey }));
      holes.slice(0, 40).forEach((h) => {
        ty -= 13;
        [h.id, holeLabel(h), `${h.x}`, `${h.y}`].forEach((v, j) => page.drawText(clean(v), { x: tx + [0, 40, 130, 170][j], y: ty, size: 8, font: j ? font : bold, color: j ? black : red }));
      });
    }

    // Symmetry banner.
    const sym = pc.sym || { symmetric: true };
    const symText = sym.symmetric ? "SYMMETRICAL" : "NOT SYMMETRICAL - CHECK ORIENTATION BEFORE CUTTING / BENDING";
    const sw = bold.widthOfTextAtSize(symText, 11) + 16;
    page.drawRectangle({ x: m + 10, y: H - m - 30, width: sw, height: 20, color: sym.symmetric ? rgb(0.9, 0.97, 0.93) : rgb(1, 0.92, 0.92), borderColor: sym.symmetric ? green : red, borderWidth: 1 });
    page.drawText(symText, { x: m + 18, y: H - m - 24, size: 11, font: bold, color: sym.symmetric ? green : red });
    if ((pc.bendLines || []).length) page.drawText("BEND DIRECTIONS AS SEEN FROM THIS FACE", { x: m + 18 + sw, y: H - m - 24, size: 9, font: bold, color: blue });

    // Title block.
    const tb = { x: W - m - 520, y: m, w: 520, h: 150 };
    page.drawRectangle({ x: tb.x, y: tb.y, width: tb.w, height: tb.h, borderColor: black, borderWidth: 1 });
    const rows = [
      ["ASSY No.", info.assy || "-"],
      ["PART No.", `${info.part || "-"}  ${pc.name}${info.desc ? `  (${info.desc})` : ""}`],
      ["MATERIAL", `${info.grade}  ${info.thickness} mm`],
      ["QTY", `${info.qty} per assy`],
      ["FLAT SIZE", `${b.w.toFixed(1)} x ${b.h.toFixed(1)} mm (incl. green)`],
      ["WEIGHT", `${pc.weight.toFixed(1)} kg each   AREA ${(pc.area / 1e6).toFixed(3)} m²   CUT ${(pc.cutLength / 1000).toFixed(2)} m`],
      ["SCALE", `1:${scale} on A3   ${new Date().toLocaleDateString("en-AU")}`],
    ];
    rows.forEach(([kk, v], r) => {
      page.drawText(kk, { x: tb.x + 10, y: tb.y + tb.h - 18 - r * 19, size: 8, font: bold, color: grey });
      page.drawText(clean(v), { x: tb.x + 90, y: tb.y + tb.h - 18 - r * 19, size: 10, font: r < 2 ? bold : font, color: black });
    });
    page.drawText("VaradIQ", { x: tb.x + tb.w - 70, y: tb.y + 10, size: 12, font: bold, color: rgb(0.05, 0.6, 0.55) });
    facts.slice(0, 10).forEach(([kk, v], r) => page.drawText(clean(`${kk}: ${v}`), { x: m + 12, y: m + 132 - r * 11, size: 8, font, color: black }));
    page.drawText(clean(`Page ${i + 1 + (info.ga ? 1 : 0)} of ${pageCount}.  Black: cut line.  Green dashed: nominal line (before green).  Blue: bend line. Check dimensions before cutting.`), { x: m + 12, y: m + 8, size: 7, font, color: grey });
  }
  return doc.save();
}

// ---------- general arrangement page ----------
function titleBlock(page, info, rows, f) {
  const [W] = A3;
  const m = 28;
  const tb = { x: W - m - 520, y: m, w: 520, h: 150 };
  page.drawRectangle({ x: tb.x, y: tb.y, width: tb.w, height: tb.h, borderColor: f.black, borderWidth: 1 });
  rows.forEach(([kk, v], r) => {
    page.drawText(kk, { x: tb.x + 10, y: tb.y + tb.h - 18 - r * 19, size: 8, font: f.bold, color: f.grey });
    page.drawText(clean(v), { x: tb.x + 90, y: tb.y + tb.h - 18 - r * 19, size: 10, font: r < 2 ? f.bold : f.font, color: f.black });
  });
  page.drawText("VaradIQ", { x: tb.x + tb.w - 70, y: tb.y + 10, size: 12, font: f.bold, color: rgb(0.05, 0.6, 0.55) });
}

/** Page 1: front, top and side views (third angle) plus an isometric view of the finished part. */
function drawGA(page, info, pieces, f, pageCount) {
  const [W, H] = A3;
  const m = 28;
  const g = info.ga;
  const v = gaViews(g.kind, g.dims, g.t, g);
  page.drawRectangle({ x: m, y: m, width: W - 2 * m, height: H - 2 * m, borderColor: f.black, borderWidth: 1 });
  const area = { x: m + 30, y: m + 175, w: W - 2 * m - 60, h: H - 2 * m - 205 };
  const ortho = area.w * 0.62;
  const gap = 90;
  const fw = v.front.box.maxX - v.front.box.minX;
  const fh = v.front.box.maxY - v.front.box.minY;
  const sw = v.side.box.maxX - v.side.box.minX;
  const th = v.top.box.maxY - v.top.box.minY;
  const kFit = Math.min((ortho - 3 * gap) / (fw + sw), (area.h - 3 * gap) / (fh + th));
  const scale = SCALES.find((s) => MM / s <= kFit) || 500;
  const k = MM / scale;
  const fx = area.x + gap;
  const fy = area.y + gap;
  const place = (vw, ox, oy, kk = k) => (p) => ({ x: ox + (p[0] - vw.box.minX) * kk, y: oy + (p[1] - vw.box.minY) * kk });
  const draw = (vw, P, label) => {
    const line = (pl, color, w, dash) => {
      for (let j = 1; j < pl.length; j++) page.drawLine({ start: P(pl[j - 1]), end: P(pl[j]), color, thickness: w, dashArray: dash });
    };
    vw.solid.forEach((pl) => line(pl, f.black, 1));
    vw.hidden.forEach((pl) => line(pl, f.grey, 0.6, [4, 3]));
    vw.thin.forEach((pl) => line(pl, f.grey, 0.5, [12, 3, 2, 3]));
    vw.dims.forEach((d) => {
      const a = P(d.a);
      const b = P(d.b);
      const off = 18;
      if (d.side === "below" || d.side === "above") {
        const y = d.side === "below" ? Math.min(a.y, b.y) - off : Math.max(a.y, b.y) + off;
        page.drawLine({ start: { x: a.x, y }, end: { x: b.x, y }, color: f.black, thickness: 0.5 });
        [a.x, b.x].forEach((x) => page.drawLine({ start: { x, y: y - 4 }, end: { x, y: y + 4 }, color: f.black, thickness: 0.5 }));
        const tw = f.bold.widthOfTextAtSize(clean(d.text), 9);
        page.drawText(clean(d.text), { x: (a.x + b.x) / 2 - tw / 2, y: y + (d.side === "below" ? -12 : 4), size: 9, font: f.bold, color: f.black });
      } else {
        const x = Math.max(a.x, b.x) + off;
        page.drawLine({ start: { x, y: a.y }, end: { x, y: b.y }, color: f.black, thickness: 0.5 });
        [a.y, b.y].forEach((y) => page.drawLine({ start: { x: x - 4, y }, end: { x: x + 4, y }, color: f.black, thickness: 0.5 }));
        page.drawText(clean(d.text), { x: x + 5, y: (a.y + b.y) / 2 - 3, size: 9, font: f.bold, color: f.black });
      }
    });
    const lb = P([vw.box.minX, vw.box.minY]);
    page.drawText(label, { x: lb.x, y: lb.y - 40, size: 9, font: f.bold, color: f.blue });
  };
  draw(v.front, place(v.front, fx, fy), "FRONT VIEW");
  draw(v.top, place(v.top, fx + (v.top.box.minX - v.front.box.minX) * k, fy + fh * k + gap), "TOP VIEW");
  draw(v.side, place(v.side, fx + fw * k + gap, fy), "RIGHT SIDE VIEW");
  // isometric, its own scale, in the right-hand part
  const iw = v.iso.box.maxX - v.iso.box.minX;
  const ih = v.iso.box.maxY - v.iso.box.minY;
  const ik = Math.min((area.w - ortho - 40) / iw, (area.h - 80) / ih);
  const ix = area.x + ortho + 20 + (area.w - ortho - 40 - iw * ik) / 2;
  const iy = area.y + 40 + (area.h - 80 - ih * ik) / 2;
  draw(v.iso, place(v.iso, ix, iy, ik), "ISOMETRIC VIEW (NOT TO SCALE)");

  const wt = pieces.reduce((s, p) => s + p.weight, 0);
  titleBlock(page, info, [
    ["ASSY No.", info.assy || "-"],
    ["PART No.", `${info.part || "-"}${info.desc ? `  (${info.desc})` : ""}`],
    ["MATERIAL", `${info.grade}  ${info.thickness} mm`],
    ["QTY", `${info.qty} per assy`],
    ["WEIGHT", `${wt.toFixed(1)} kg each (${pieces.length} piece${pieces.length > 1 ? "s" : ""})`],
    ["SHEET", `General arrangement. Flat patterns follow.`],
    ["SCALE", `1:${scale} on A3 (iso not to scale)   ${new Date().toLocaleDateString("en-AU")}`],
  ], f);
  page.drawText("THIRD ANGLE PROJECTION", { x: m + 12, y: m + 60, size: 9, font: f.bold, color: f.black });
  page.drawText(clean(`Page 1 of ${pageCount}.  Dimensions in mm. Solid: visible edges. Dashed: hidden edges. Chain: bend tangent lines / seams.`), { x: m + 12, y: m + 8, size: 7, font: f.font, color: f.grey });
}
