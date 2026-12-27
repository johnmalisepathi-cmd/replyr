import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { buildRfqLines } from "./develop/rfqPackage.js";
import { GREY, NAVY, TEAL_SOFT, YELLOW, ZEBRA, band, box, header } from "./rfqSheet.js";

// Material take-off for a job: one workbook and one PDF drawing set, both built
// from the parts exactly as they are on screen (green, splits, radius, thickness…),
// so a change made once shows in every output.
//
//   Summary · 1 Assemblies · 2 Flat cutting · 3 Forming (bending & rolling)
//   · 4 Section rolling · 5 Material order · 6 Finishing · 7 Bought-out items

const SHEETS = [2400 * 1200, 3000 * 1500, 6000 * 1800, 8000 * 2400];
const SHEET_NAMES = ["2400 × 1200", "3000 × 1500", "6000 × 1800", "8000 × 2400"];
const SHEET_DIMS = [[2400, 1200], [3000, 1500], [6000, 1800], [8000, 2400]];
const USE = 0.75; // typical nesting yield used for the sheet estimate
const n1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
const n3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
const KIND = { transition: "Transition", cone: "Cone", cylinder: "Rolled shell", bent: "Bent plate", plate: "Flat plate", section: "Rolled section" };
const PROCESS = { transition: "Press brake (etch lines)", cone: "Plate rolling", cylinder: "Plate rolling", bent: "Press brake" };

/** Parts with each quantity multiplied by its assembly quantity (qty is per assembly). */
export function perJob(list, assemblies) {
  return list.map((p) => {
    const a = Number(assemblies?.[p.assy || ""]?.qty) || 1;
    return { ...p, _perAssy: Number(p.qty) || 1, qty: (Number(p.qty) || 1) * a };
  });
}

/** Builds every line once (drawings included) for the workbook and the drawing set. */
export const takeoffLines = (parts, sections, assemblies) => buildRfqLines(perJob(parts, assemblies), perJob(sections, assemblies));

function table(ws, top, cols, rows, opts = {}) {
  cols.forEach(([, w], i) => (ws.getColumn(i + 1).width = Math.max(ws.getColumn(i + 1).width || 0, w)));
  header(ws, top, cols.map(([h]) => h));
  rows.forEach((vals, i) => {
    const row = ws.getRow(top + 1 + i);
    row.values = vals;
    for (let c = 1; c <= cols.length; c++) {
      const cell = row.getCell(c);
      cell.border = box;
      cell.alignment = { vertical: "middle", wrapText: true, horizontal: typeof vals[c - 1] === "number" ? "right" : "left" };
      if (i % 2) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA } };
      const fmt = cols[c - 1][2];
      if (fmt) cell.numFmt = fmt;
    }
    row.getCell(opts.bold ?? 2).font = { bold: true };
  });
  if (opts.totals && rows.length) {
    const r = top + 1 + rows.length;
    const row = ws.getRow(r);
    row.getCell(1).value = "Total";
    opts.totals.forEach((c) => {
      const L = ws.getColumn(c).letter;
      row.getCell(c).value = { formula: `SUM(${L}${top + 1}:${L}${r - 1})` };
      row.getCell(c).numFmt = cols[c - 1][2] || "#,##0.0";
    });
    for (let c = 1; c <= cols.length; c++) {
      row.getCell(c).font = { bold: true };
      row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL_SOFT } };
      row.getCell(c).border = box;
    }
  }
  ws.views = [{ state: "frozen", ySplit: top, xSplit: 2 }];
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  return top + 1 + rows.length + (opts.totals ? 1 : 0);
}

function sheet(wb, name, title, sub) {
  const ws = wb.addWorksheet(name);
  band(ws, 1, title, sub);
  return ws;
}

/**
 * job: { title, ref?, rev?, customer? }, assemblies: { [assyNo]: { qty, desc, notes } }, lines from takeoffLines().
 * Returns the .xlsx as an ArrayBuffer.
 */
export async function takeoffWorkbook(job, assemblies, lines) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VaradIQ";
  wb.created = new Date();
  const flat = lines.filter((l) => l.kind === "plate");
  const form = lines.filter((l) => ["bent", "cone", "cylinder", "transition"].includes(l.kind));
  const rolled = lines.filter((l) => l.kind === "section");
  const kg = (l) => (Number(l.kg_each) || 0) * (Number(l.qty) || 1);
  const sum = (arr, f) => arr.reduce((s, l) => s + f(l), 0);
  const assyNos = [...new Set(lines.map((l) => l.assy || ""))].sort();
  const stamp = new Date().toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const name = `${job.title || "Job"}${job.rev ? ` · Rev ${job.rev}` : ""}`;

  // ---------- Summary ----------
  const su = sheet(wb, "Summary", `Material take-off · ${name}`, `Made by VaradIQ ${stamp}. Quantities are for the whole job (per-assembly quantity × number of assemblies).`);
  su.getColumn(1).width = 34;
  su.getColumn(2).width = 14;
  su.getColumn(3).width = 14;
  su.getColumn(4).width = 16;
  const cats = [
    ["1 Assemblies", assyNos.length, sum(lines, kg)],
    ["2 Flat cutting (laser / plasma, no bending)", flat.length, sum(flat, kg)],
    ["3 Forming (press brake and plate rolling)", form.length, sum(form, kg)],
    ["4 Section rolling", rolled.length, sum(rolled, kg)],
  ];
  const end = table(su, 4, [["Sheet", 46], ["Lines", 10, "0"], ["Pieces", 10, "#,##0"], ["Weight (kg)", 14, "#,##0.0"]], cats.map(([n, c, w], i) => [n, c, i === 0 ? sum(lines, (l) => (Number(l.qty) || 1) * (Number(l.details?.pieces) || 1)) : sum([flat, form, rolled][i - 1], (l) => Number(l.qty) || 1), n1(w)]), { bold: 1 });
  const kpi = [
    ["Total weight", `${Math.round(sum(lines, kg)).toLocaleString("en-AU")} kg`],
    ["Plate area (net, one side)", `${n3(sum(lines.filter((l) => l.kind !== "section"), (l) => (l.details?.area_m2 || 0) * (Number(l.qty) || 1)))} m²`],
    ["Cut length", `${n1(sum(lines.filter((l) => l.kind !== "section"), (l) => (l.details?.cut_m || 0) * (Number(l.qty) || 1)))} m`],
    ["Not symmetrical (mark orientation)", lines.filter((l) => l.details?.symmetric === false).map((l) => l.mark).join(", ") || "none"],
    ["Tight radius (check with roller)", lines.filter((l) => l.details?.critical_ok === false).map((l) => l.mark).join(", ") || "none"],
  ];
  kpi.forEach(([k, v], i) => {
    const r = end + 2 + i;
    su.getCell(r, 1).value = k;
    su.getCell(r, 1).font = { bold: true, color: { argb: GREY } };
    su.mergeCells(r, 2, r, 4);
    su.getCell(r, 2).value = v;
  });

  // ---------- 1 Assemblies ----------
  const as = sheet(wb, "1 Assemblies", "1 · Assemblies", "Number of each assembly and its instructions. Part quantities in the other sheets already include these numbers.");
  table(as, 4, [["Assy No.", 14], ["Description", 32], ["No. off", 9, "0"], ["Lines", 8, "0"], ["Weight each (kg)", 14, "#,##0.0"], ["Total weight (kg)", 15, "#,##0.0"], ["Instructions / notes", 60]],
    assyNos.map((a) => {
      const ls = lines.filter((l) => (l.assy || "") === a);
      const qty = Number(assemblies?.[a]?.qty) || 1;
      const each = sum(ls, (l) => (Number(l.kg_each) || 0) * (Number(l.qty_per_assy) || 1));
      return [a || "(no assy no.)", assemblies?.[a]?.desc || "", qty, ls.length, n1(each), n1(each * qty), assemblies?.[a]?.notes || ""];
    }), { bold: 1, totals: [6] });

  // ---------- 2 Flat cutting ----------
  const fc = sheet(wb, "2 Flat cutting", "2 · Flat cutting parts", "Laser / plasma cut, no bending. Blank size includes green. One PDF and one DXF per part (same name as the mark).");
  table(fc, 4, [["Assy", 10], ["Mark", 16], ["Material / grade", 24], ["Thk (mm)", 9, "0.0"], ["Qty / assy", 9, "0"], ["Total qty", 9, "0"], ["Blank size (mm)", 22], ["Area each (m²)", 12, "0.000"], ["Cut length each (m)", 12, "0.00"], ["Holes", 7, "0"], ["Green", 7], ["Weld bevels", 18], ["Symmetrical", 11], ["Kg each", 10, "#,##0.0"], ["Kg total", 11, "#,##0.0"], ["Notes", 30]],
    flat.map((l) => { const d = l.details || {}; return [l.assy, l.mark, l.grade, l.thickness_mm, l.qty_per_assy, l.qty, l.blank, d.area_m2, d.cut_m, d.holes, d.green ? "Yes" : "-", d.bevels_text || "-", d.symmetric === false ? "NO: see mark" : "Yes", n1(l.kg_each), n1(kg(l)), d.notes]; }),
    { totals: [6, 15] });

  // ---------- 3 Forming ----------
  const fm = sheet(wb, "3 Forming", "3 · Forming parts (press brake and plate rolling)", "Flat pattern sizes include bend allowance (K-factor) and green. Bend lines are marked UP / DOWN on the PDF and DXF.");
  table(fm, 4, [["Assy", 10], ["Mark", 16], ["Type", 13], ["Process", 13], ["Material / grade", 22], ["Thk (mm)", 9, "0.0"], ["Qty / assy", 9, "0"], ["Total qty", 9, "0"], ["Finished size", 30], ["Flat pattern (mm)", 24], ["Segments", 9, "0"], ["Bends / etch lines", 9, "0"], ["Inside R (mm)", 10], ["K", 7], ["Bend lines", 34], ["Weld bevels", 18], ["Symmetrical", 11], ["Kg each", 10, "#,##0.0"], ["Kg total", 11, "#,##0.0"], ["Notes", 30]],
    form.map((l) => { const d = l.details || {}; return [l.assy, l.mark, KIND[l.kind], PROCESS[l.kind], l.grade, l.thickness_mm, l.qty_per_assy, l.qty, d.form, l.blank, d.pieces, d.etch_lines || d.bends, d.radius_in ?? "-", d.k ?? "-", (d.bend_lines || []).join("; ") || "-", d.bevels_text || "-", d.symmetric === false ? "NO: see mark" : "Yes", n1(l.kg_each), n1(kg(l)), d.notes]; }),
    { totals: [8, 19] });

  // ---------- 4 Section rolling ----------
  const sr = sheet(wb, "4 Section rolling", "4 · Section rolling", "Curved SHS, RHS, CHS, PFC, angles and flat bar. Toe in / toe out as shown on the rolling sheet.");
  table(sr, 4, [["Assy", 10], ["Mark", 16], ["Section", 22], ["Grade", 12], ["Qty / assy", 9, "0"], ["Total pieces", 10, "0"], ["Radius", 18], ["Arc", 9], ["Orientation", 26], ["Developed length each (mm)", 16, "#,##0"], ["Stock bars", 10, "0"], ["Radius check", 14], ["Kg each", 10, "#,##0.0"], ["Kg total", 11, "#,##0.0"], ["Notes", 30]],
    rolled.map((l) => { const d = l.details || {}; return [l.assy, l.mark, d.section, l.grade, l.qty_per_assy, l.qty, d.radius, d.arc, d.toe, d.developed_mm, d.stock_bars, d.critical_ok === false ? "TIGHT: check" : "OK", n1(l.kg_each), n1(kg(l)), d.notes]; }),
    { totals: [6, 11, 14] });

  // ---------- 5 Material order ----------
  const mo = sheet(wb, "5 Material order", "5 · Material order", `Plate sheets are an estimate at ${Math.round(USE * 100)}% nesting yield: confirm with your nesting software. Sections in stock lengths.`);
  const plates = new Map();
  lines.filter((l) => l.kind !== "section").forEach((l) => {
    const k = `${l.grade}|${l.thickness_mm}`;
    const g = plates.get(k) || { grade: l.grade, t: l.thickness_mm, area: 0, kg: 0, pcs: 0, maxW: 0, maxH: 0, marks: [] };
    const q = Number(l.qty) || 1;
    g.area += (l.details?.area_m2 || 0) * q;
    g.kg += kg(l);
    g.pcs += q * (Number(l.details?.pieces) || 1);
    const [w, h] = String(l.blank).split("×").map((x) => Number(x.replace(/[^\d.]/g, "")) || 0);
    g.maxW = Math.max(g.maxW, Math.max(w, h));
    g.maxH = Math.max(g.maxH, Math.min(w, h));
    g.marks.push(l.mark);
    plates.set(k, g);
  });
  let r = table(mo, 4, [["Grade", 24], ["Thk (mm)", 9, "0.0"], ["Pieces", 9, "0"], ["Net area (m²)", 12, "0.000"], ["Net weight (kg)", 13, "#,##0.0"], ["Sheet size (mm)", 16], ["Sheets (est.)", 11, "0"], ["Marks", 50]],
    [...plates.values()].sort((a, b) => String(a.grade).localeCompare(String(b.grade)) || a.t - b.t).map((g) => {
      let i = SHEET_DIMS.findIndex(([L, W]) => g.maxW <= L && g.maxH <= W);
      if (i < 0) i = SHEETS.length - 1;
      return [g.grade, g.t, g.pcs, n3(g.area), n1(g.kg), SHEET_NAMES[i], Math.max(1, Math.ceil((g.area * 1e6) / (SHEETS[i] * USE))), g.marks.join(", ")];
    }), { bold: 1, totals: [5, 7] });
  const bars = new Map();
  rolled.forEach((l) => {
    const k = `${l.details?.section}|${l.grade}|${l.details?.stock_mm}`;
    const g = bars.get(k) || { section: l.details?.section, grade: l.grade, stock: l.details?.stock_mm, bars: 0, kg: 0, marks: [] };
    g.bars += Number(l.details?.stock_bars) || 0; // already for the whole job
    g.kg += kg(l);
    g.marks.push(l.mark);
    bars.set(k, g);
  });
  if (bars.size) {
    table(mo, r + 2, [["Section", 24], ["Grade", 9], ["Stock length (mm)", 9, "#,##0"], ["Bars", 12, "0"], ["Net weight (kg)", 13, "#,##0.0"], ["", 16], ["", 11], ["Marks", 50]],
      [...bars.values()].map((g) => [g.section, g.grade, g.stock, Math.ceil(g.bars), n1(g.kg), "", "", g.marks.join(", ")]), { bold: 1, totals: [4, 5] });
    mo.views = [{ state: "frozen", ySplit: 4, xSplit: 1 }];
  }

  // ---------- 6 Finishing ----------
  const fi = sheet(wb, "6 Finishing", "6 · Finishing (paint / galvanising)", "Paint area counts both faces of plate and the outside of sections (edges and holes not deducted). Galvanising is priced by weight.");
  table(fi, 4, [["Assy", 10], ["Mark", 16], ["Type", 14], ["Total qty", 9, "0"], ["Paint area each (m²)", 14, "0.000"], ["Paint area total (m²)", 14, "0.000"], ["Galv weight (kg)", 14, "#,##0.0"]],
    lines.map((l) => {
      const d = l.details || {};
      const each = l.kind === "section" ? ((d.perimeter_mm || 0) * (d.developed_mm || 0)) / 1e6 : 2 * (d.area_m2 || 0);
      return [l.assy, l.mark, KIND[l.kind], l.qty, n3(each), n3(each * (Number(l.qty) || 1)), n1(kg(l))];
    }), { totals: [6, 7] });

  // ---------- 7 Bought-out items ----------
  const bo = sheet(wb, "7 Bought-out items", "7 · Bought-out items", "Bolts, nuts, washers, flanges, gaskets, grating, fittings… Fill in the yellow rows.");
  const boRows = Array.from({ length: 15 }, () => ["", "", "", "", "", ""]);
  table(bo, 4, [["Assy", 10], ["Item", 36], ["Size / spec", 24], ["Finish", 14], ["Qty", 8, "0"], ["Notes", 36]], [["", "e.g. Hex bolt + nut + 2 washers", "M16 × 50 Gr 8.8", "Hot-dip galv", 48, "Example: replace with your items"], ...boRows], { bold: 2 });
  for (let i = 0; i < boRows.length; i++) for (let c = 1; c <= 6; c++) bo.getCell(6 + i, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: YELLOW } };
  bo.getRow(5).font = { italic: true, color: { argb: GREY } };

  // ---------- 8 Parts list check ----------
  if (job.bomCheck?.groups?.length) {
    const bc = sheet(wb, "8 Parts list check", "8 · Parts list check", "The parts list read off the drawing next to the weights VaradIQ worked out (per assembly). Within 3% counts as a match.");
    const label = { ok: "Matches", check: "Check", bad: "Different", missing: "Not made", bought: "Bought-out" };
    const rowsX = job.bomCheck.groups.flatMap((g) => g.rows.map((r, j) => [r.assy || "", r.item, r.part_mark, r.description, r.quantity ?? "", j === 0 ? g.bomKg ?? "" : "", j === 0 ? g.appKg ?? "" : "", j === 0 ? label[g.status] : "", j === 0 ? g.note : ""]));
    table(bc, 4, [["Assy", 10], ["Item", 7], ["Part mark", 16], ["Description", 34], ["Qty", 7, "0"], ["Drawing kg", 11, "#,##0.0"], ["VaradIQ kg", 11, "#,##0.0"], ["Result", 12], ["Note", 40]], rowsX, { bold: 3 });
    rowsX.forEach((v, i) => {
      const tone = { Matches: "FFE6F6EF", Check: "FFFFF4D6", Different: "FFFDE2E2", "Not made": "FFEEF1F5" }[v[7]];
      if (tone) bc.getCell(5 + i, 8).fill = { type: "pattern", pattern: "solid", fgColor: { argb: tone } };
    });
  }

  return wb.xlsx.writeBuffer();
}

/** One PDF: a cover page with the drawing index, then every part drawing and rolling sheet. */
export async function drawingSet(job, assemblies, lines) {
  const out = await PDFDocument.create();
  out.setTitle(`${job.title || "Job"} drawing set`);
  out.setProducer("VaradIQ");
  const font = await out.embedFont(StandardFonts.Helvetica);
  const bold = await out.embedFont(StandardFonts.HelveticaBold);
  const clean = (s) => String(s ?? "").replace(/[^\x20-\x7E°±×²]/g, "").replace(/→/g, "->");
  const W = 842, H = 595;
  const navy = rgb(0.043, 0.071, 0.125), teal = rgb(0.063, 0.725, 0.506), grey = rgb(0.39, 0.45, 0.55);
  const pdfs = lines.flatMap((l) => (l.blobs || []).filter((b) => b.type === "application/pdf").map((b) => ({ l, b })));
  const perPage = 26;
  const coverPages = Math.max(1, Math.ceil(pdfs.length / perPage));
  // page numbers: count pages of each drawing first
  const docs = [];
  let pageNo = coverPages + 1;
  for (const { l, b } of pdfs) {
    const d = await PDFDocument.load(b.data);
    docs.push({ l, b, d, start: pageNo });
    pageNo += d.getPageCount();
  }
  for (let c = 0; c < coverPages; c++) {
    const pg = out.addPage([W, H]);
    pg.drawRectangle({ x: 0, y: H - 70, width: W, height: 70, color: navy });
    pg.drawText("Varad", { x: 30, y: H - 45, size: 24, font: bold, color: rgb(1, 1, 1) });
    pg.drawText("IQ", { x: 30 + bold.widthOfTextAtSize("Varad", 24), y: H - 45, size: 24, font: bold, color: teal });
    pg.drawText(clean(`Drawing set · ${job.title || "Job"}${job.rev ? ` · Rev ${job.rev}` : ""}`), { x: 150, y: H - 43, size: 15, font: bold, color: rgb(1, 1, 1) });
    if (c === 0) {
      const kg = lines.reduce((s, l) => s + (Number(l.kg_each) || 0) * (Number(l.qty) || 1), 0);
      const tiles = [["Drawings", String(pdfs.length)], ["Lines", String(lines.length)], ["Total weight", `${Math.round(kg).toLocaleString("en-AU")} kg`], ["Assemblies", Object.keys(assemblies || {}).length ? Object.entries(assemblies).map(([a, v]) => `${a || "-"} x${v.qty || 1}`).join("  ") : "-"]];
      tiles.forEach(([k, v], i) => {
        const x = 30 + i * 196;
        pg.drawRectangle({ x, y: H - 130, width: 186, height: 46, color: rgb(0.906, 0.973, 0.941) });
        pg.drawText(k.toUpperCase(), { x: x + 10, y: H - 100, size: 7.5, font: bold, color: grey });
        pg.drawText(clean(v).slice(0, 34), { x: x + 10, y: H - 120, size: 13, font: bold, color: navy });
      });
    }
    const top = c === 0 ? H - 160 : H - 100;
    const cols = [["PAGE", 30], ["MARK", 80], ["DRAWING", 200], ["TYPE", 420], ["MATERIAL", 520], ["QTY", 700], ["KG EACH", 750]];
    cols.forEach(([h, x]) => pg.drawText(h, { x, y: top, size: 8, font: bold, color: grey }));
    pg.drawLine({ start: { x: 30, y: top - 5 }, end: { x: W - 30, y: top - 5 }, thickness: 0.8, color: navy });
    docs.slice(c * perPage, (c + 1) * perPage).forEach(({ l, b, start }, i) => {
      const y = top - 20 - i * 15;
      if (i % 2) pg.drawRectangle({ x: 28, y: y - 4, width: W - 56, height: 15, color: rgb(0.957, 0.965, 0.973) });
      const vals = [String(start), l.mark, b.name, KIND[l.kind] || l.kind, [l.grade, l.thickness_mm ? `${l.thickness_mm} mm` : ""].filter(Boolean).join(" "), String(l.qty), String(l.kg_each)];
      vals.forEach((v, j) => pg.drawText(clean(v).slice(0, j === 2 ? 44 : 30), { x: cols[j][1], y, size: 8.5, font: j === 1 ? bold : font, color: navy }));
    });
    pg.drawText(clean(`Made by VaradIQ ${new Date().toLocaleDateString("en-AU")} · page ${c + 1} of ${pageNo - 1}`), { x: 30, y: 20, size: 7.5, font, color: grey });
  }
  for (const { d } of docs) {
    const pages = await out.copyPages(d, d.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  return out.save();
}
