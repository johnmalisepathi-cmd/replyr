import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { edgePoints, sweep } from "./geometry.js";

// Production files for flat patterns: DXF (R12, millimetres) for the cutting
// machine and a scaled PDF drawing for the workshop.
//
// DXF layers:  CUT      the outline to cut, green included
//              NOMINAL  the outline without green (for marking / checking), green colour
//              BEND     bend lines (centre of the bend), blue
//              TEXT     part mark, material, thickness, quantity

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
    // DXF arcs run counter-clockwise from the start angle to the end angle.
    const [s, t] = e.ccw ? [e.start, e.end] : [e.end, e.start];
    if (sweep(e) > 2 * Math.PI - 1e-6) return put(0, "CIRCLE", 8, layer, 10, f(e.c[0]), 20, f(e.c[1]), 40, f(e.r));
    put(0, "ARC", 8, layer, 10, f(e.c[0]), 20, f(e.c[1]), 40, f(e.r), 50, f(toDeg(s)), 51, f(toDeg(t)));
  };
  const text = (x, y, h, s) => put(0, "TEXT", 8, "TEXT", 10, f(x), 20, f(y), 40, f(h), 1, s.replace(/[^\x20-\x7E]/g, ""));

  let x0 = 0;
  pieces.forEach((pc) => {
    const dx = x0 - pc.box.minX;
    const dy = -pc.box.minY;
    pc.cut.forEach((e) => edge(shift(e, dx, dy), "CUT"));
    if (Object.values(pc.green || {}).some((g) => Number(g) > 0)) pc.edges.forEach((e) => edge(shift(e, dx, dy), "NOMINAL"));
    (pc.bendLines || []).forEach((b) => {
      put(0, "LINE", 8, "BEND", 10, f(b.a[0] + dx), 20, f(b.a[1] + dy), 11, f(b.b[0] + dx), 21, f(b.b[1] + dy));
      text(b.a[0] + dx + 3, b.a[1] + dy + 10, Math.max(4, Math.min(20, pc.box.h / 30)), b.label);
    });
    const h = Math.max(5, Math.min(30, Math.min(pc.box.w, pc.box.h) / 15));
    const cx = x0 + pc.box.w * 0.15;
    const cy = pc.box.h * 0.45;
    text(cx, cy, h, `${info.mark || "PART"} ${pc.name}`);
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

/** A3 landscape PDF, one page per piece, to a standard scale, with a title block. */
export async function toPDF(pieces, info, facts) {
  const doc = await PDFDocument.create();
  doc.setTitle(`${info.mark || "Part"} flat pattern`);
  doc.setCreator("VaradIQ");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.06, 0.09, 0.16);
  const green = rgb(0.05, 0.6, 0.3);
  const blue = rgb(0.15, 0.35, 0.85);
  const grey = rgb(0.45, 0.5, 0.58);

  for (const [i, pc] of pieces.entries()) {
    const page = doc.addPage(A3);
    const [W, H] = A3;
    const m = 28;
    page.drawRectangle({ x: m, y: m, width: W - 2 * m, height: H - 2 * m, borderColor: black, borderWidth: 1 });
    // drawing area: everything above the title block, minus a margin for dimensions
    const area = { x: m + 50, y: m + 150, w: W - 2 * m - 100, h: H - 2 * m - 200 };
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
    const hasGreen = Object.values(pc.green || {}).some((g) => Number(g) > 0);
    if (hasGreen) stroke(pc.edges, green, 0.8, [6, 3]);
    (pc.bendLines || []).forEach((b) => {
      page.drawLine({ start: P(b.a), end: P(b.b), color: blue, thickness: 0.8, dashArray: [10, 3, 2, 3] });
      page.drawText(clean(b.label), { ...P(b.b), x: P(b.b).x + 3, y: P(b.b).y - 12, size: 8, font, color: blue });
    });
    // edge labels with their green
    pc.edges.forEach((e) => {
      const pts = edgePoints(e, 10);
      const mid = pts[Math.floor(pts.length / 2)];
      const g = Number(pc.green?.[e.id]) || 0;
      const label = `${e.label}${g ? `  +${g} green` : ""}`;
      page.drawText(clean(label), { x: P(mid).x + 4, y: P(mid).y + 4, size: 8, font: g ? bold : font, color: g ? green : grey });
    });
    // overall dimensions
    const b = pc.box;
    const y0 = oy + b.minY * k - 22;
    page.drawLine({ start: { x: ox + b.minX * k, y: y0 }, end: { x: ox + b.maxX * k, y: y0 }, color: black, thickness: 0.6 });
    page.drawText(`${b.w.toFixed(1)}`, { x: ox + ((b.minX + b.maxX) / 2) * k - 15, y: y0 - 12, size: 10, font: bold, color: black });
    const x1 = ox + b.maxX * k + 22;
    page.drawLine({ start: { x: x1, y: oy + b.minY * k }, end: { x: x1, y: oy + b.maxY * k }, color: black, thickness: 0.6 });
    page.drawText(`${b.h.toFixed(1)}`, { x: x1 + 4, y: oy + ((b.minY + b.maxY) / 2) * k, size: 10, font: bold, color: black });

    // title block
    const tb = { x: W - m - 520, y: m, w: 520, h: 130 };
    page.drawRectangle({ x: tb.x, y: tb.y, width: tb.w, height: tb.h, borderColor: black, borderWidth: 1 });
    const rows = [
      ["PART", `${info.mark || "-"}  ${pc.name}`],
      ["MATERIAL", `${info.grade}  ${info.thickness} mm`],
      ["QTY", `${info.qty} per set`],
      ["FLAT SIZE", `${b.w.toFixed(1)} x ${b.h.toFixed(1)} mm (incl. green)`],
      ["WEIGHT", `${pc.weight.toFixed(1)} kg each   AREA ${(pc.area / 1e6).toFixed(3)} m²   CUT ${(pc.cutLength / 1000).toFixed(2)} m`],
      ["SCALE", `1:${scale} on A3   ${new Date().toLocaleDateString("en-AU")}`],
    ];
    rows.forEach(([kk, v], r) => {
      page.drawText(kk, { x: tb.x + 10, y: tb.y + tb.h - 18 - r * 19, size: 8, font: bold, color: grey });
      page.drawText(clean(v), { x: tb.x + 90, y: tb.y + tb.h - 18 - r * 19, size: 10, font, color: black });
    });
    page.drawText("VaradIQ", { x: tb.x + tb.w - 70, y: tb.y + 10, size: 12, font: bold, color: rgb(0.05, 0.6, 0.55) });
    // development facts
    facts.slice(0, 9).forEach(([kk, v], r) => {
      page.drawText(clean(`${kk}: ${v}`), { x: m + 12, y: m + 112 - r * 11, size: 8, font, color: black });
    });
    page.drawText(clean(`Page ${i + 1} of ${pieces.length}.  Black: cut line.  Green dashed: nominal line (before green).  Blue: bend line. Check dimensions before cutting.`), { x: m + 12, y: m + 8, size: 7, font, color: grey });
  }
  return doc.save();
}
