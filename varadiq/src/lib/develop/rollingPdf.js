import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { sizeLabel } from "./sections.js";

// Rolling sheet: page 1 is the cut list for all rolled sections; then one
// page per item with a simple arc sketch and the numbers the roller needs.

const A4L = [841.89, 595.28];
const clean = (s) => String(s ?? "").replace(/[^\x20-\x7E°Ø×±²]/g, "-");

export async function rollingPDF(items, results) {
  const doc = await PDFDocument.create();
  doc.setTitle("Rolling sheet");
  doc.setCreator("VaradIQ");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.06, 0.09, 0.16);
  const grey = rgb(0.45, 0.5, 0.58);
  const red = rgb(0.75, 0.1, 0.1);
  const blue = rgb(0.15, 0.35, 0.85);
  const [W, H] = A4L;
  const m = 28;
  const mark = (x) => [x.assy, x.name].filter(Boolean).join("-");

  // ---- page 1: cut list
  let page = doc.addPage(A4L);
  page.drawText("ROLLING SHEET - CUT LIST", { x: m, y: H - m - 14, size: 14, font: bold, color: black });
  page.drawText(new Date().toLocaleDateString("en-AU"), { x: W - m - 60, y: H - m - 14, size: 9, font, color: grey });
  const cols = [["MARK", 0], ["SECTION", 70], ["GRADE", 200], ["ROLLED", 255], ["RADIUS", 380], ["ARC", 450], ["DEV. LENGTH", 495], ["PCS", 570], ["CUT EACH", 605], ["QTY", 665], ["KG", 700], ["STOCK", 745]];
  let y = H - m - 44;
  cols.forEach(([h, x]) => page.drawText(h, { x: m + x, y, size: 7.5, font: bold, color: grey }));
  let total = 0;
  items.forEach((it, i) => {
    const r = results[i];
    y -= 16;
    if (y < m + 30) {
      page = doc.addPage(A4L);
      y = H - m - 30;
    }
    if (r.error) {
      page.drawText(clean(`${mark(it)}  ${r.error}`), { x: m, y, size: 8.5, font, color: red });
      return;
    }
    total += r.totalMass;
    const ref = it.radiusTo === "outside" ? "OS" : it.radiusTo === "centre" ? "CL" : "IS";
    const vals = [mark(it), sizeLabel(it.type, it.size), it.grade, r.p.desc ? r.p.desc.split(",")[0] : "-", `R${Number(it.radius).toFixed(0)} ${ref}`, `${r.angle}°`, r.developed.toFixed(0), `${r.pieces}`, r.cutEach.toFixed(0), `${r.pieces * it.qty}`, r.totalMass.toFixed(1), `${r.stockBars} x ${(it.stock / 1000).toFixed(1)}m`];
    vals.forEach((v, j) => page.drawText(clean(v).slice(0, j === 3 ? 26 : 22), { x: m + cols[j][1], y, size: 8.5, font: j === 0 ? bold : font, color: j === 7 && r.pieces > 1 ? red : black }));
  });
  y -= 22;
  page.drawText(`TOTAL ${total.toFixed(1)} kg`, { x: m + 650, y, size: 10, font: bold, color: black });
  page.drawText("IS / CL / OS: radius to inside face / centreline / outside face. Lengths on the neutral axis. Red PCS: split into pieces (stock too short).", { x: m, y: m, size: 7, font, color: grey });

  // ---- one page per item
  items.forEach((it, i) => {
    const r = results[i];
    if (r.error) return;
    const p = doc.addPage(A4L);
    p.drawText(clean(`${mark(it)}   ${sizeLabel(it.type, it.size)}   ${it.grade}`), { x: m, y: H - m - 14, size: 14, font: bold, color: black });
    if (r.p.desc) p.drawText(clean(`Rolled ${r.p.desc}`), { x: m, y: H - m - 32, size: 10, font, color: blue });
    // arc sketch: inside and outside arcs of one piece, scaled to fit the left half
    const th = ((r.angle / r.pieces) * Math.PI) / 180;
    const box = { x: m + 20, y: m + 60, w: W / 2 - 40, h: H - 2 * m - 140 };
    const R = r.Rout;
    const pts = (rad) => Array.from({ length: 61 }, (_, k) => {
      const a = Math.PI / 2 - th / 2 + (th * k) / 60;
      return [rad * Math.cos(a), rad * Math.sin(a)];
    });
    const all = [...pts(R), ...pts(r.Rin), [0, R * Math.cos(Math.min(th, Math.PI) / 2) * 0 + r.Rin * Math.cos(th / 2)]];
    const xs = all.map((q) => q[0]);
    const ys = all.map((q) => q[1]);
    const sx = box.w / (Math.max(...xs) - Math.min(...xs) || 1);
    const sy = box.h / (Math.max(...ys) - Math.min(...ys) || 1);
    const k = Math.min(sx, sy);
    const ox = box.x + box.w / 2;
    const oy = box.y - Math.min(...ys) * k + (box.h - (Math.max(...ys) - Math.min(...ys)) * k) / 2;
    const P = (q) => ({ x: ox + q[0] * k, y: oy + q[1] * k });
    [[pts(R), 1.2, undefined], [pts(r.Rin), 1.2, undefined], [pts(r.Rn), 0.6, [8, 3, 2, 3]]].forEach(([pl, w, dash]) => {
      for (let j = 1; j < pl.length; j++) p.drawLine({ start: P(pl[j - 1]), end: P(pl[j]), thickness: w, color: dash ? blue : black, dashArray: dash });
    });
    [pts(R)[0], pts(R)[60]].forEach((q, j) => p.drawLine({ start: P(pts(r.Rin)[j * 60]), end: P(q), thickness: 1.2, color: black }));
    p.drawText("neutral axis", { ...P(pts(r.Rn)[30]), y: P(pts(r.Rn)[30]).y - 12, size: 8, font, color: blue });
    // numbers
    const rows = [
      ["Radius given", `R${it.radius} to ${it.radiusTo === "outside" ? "outside face" : it.radiusTo === "centre" ? "centreline" : "inside face"}`],
      ["Inside / neutral / outside R", `${r.Rin.toFixed(1)} / ${r.Rn.toFixed(1)} / ${r.Rout.toFixed(1)} mm`],
      ["Arc", `${r.angle}°${it.ring ? " (full ring)" : ""}`],
      ["Developed length", `${r.developed.toFixed(1)} mm (neutral axis)`],
      ["Pieces", r.pieces > 1 ? `${r.pieces} pieces of ${(r.angle / r.pieces).toFixed(2)}°, ${r.joints} joint(s)` : "1 piece, no joint"],
      ["Arc each piece", `${r.arcEach.toFixed(1)} mm`],
      ["Straight ends", it.cutTails ? `${r.tail} mm each end, cut off after rolling` : "none"],
      ["Cut length each", `${r.cutEach.toFixed(0)} mm`],
      ["Quantity", `${r.pieces * it.qty} cuts (${it.qty} off)`],
      ["Outside chord / rise", r.chordOut ? `${r.chordOut.toFixed(1)} / ${r.riseOut.toFixed(1)} mm (whole arc)` : "-"],
      ["Weight", `${r.massPerM.toFixed(2)} kg/m, ${r.massEach.toFixed(1)} kg each cut, ${r.totalMass.toFixed(1)} kg total`],
      ["Stock", `${r.stockBars} x ${(it.stock / 1000).toFixed(1)} m (${r.perStock} cut(s) per length)`],
    ];
    rows.forEach(([kk, v], j) => {
      p.drawText(kk.toUpperCase(), { x: W / 2 + 10, y: H - m - 80 - j * 24, size: 8, font: bold, color: grey });
      p.drawText(clean(v), { x: W / 2 + 10, y: H - m - 92 - j * 24, size: 11, font: j === 4 && r.pieces > 1 ? bold : font, color: j === 4 && r.pieces > 1 ? red : black });
    });
    if (r.tight) p.drawText("TIGHT RADIUS (< 5 x depth): CONFIRM WITH ROLLER", { x: W / 2 + 10, y: m + 40, size: 10, font: bold, color: red });
    p.drawText("Check dimensions before cutting. Weights calculated from nominal dimensions.", { x: m, y: m, size: 7, font, color: grey });
  });
  return doc.save();
}
