import ExcelJS from "exceljs";

// The request-for-quote spreadsheet a workshop downloads, prices in its own
// way and (optionally) uploads back. Sheets:
//   Quote             every line with a yellow unit-price column, totals by formula
//   Material take-off plate by grade and thickness, sections by size
//   Part details      areas, cut lengths, bends, holes, green, bevels, sizes
//   How to quote      the three ways to send a price
// No customer details are included.

export const NAVY = "FF0B1220";
export const TEAL = "FF10B981";
export const TEAL_SOFT = "FFE7F8F0";
export const ZEBRA = "FFF4F6F8";
export const YELLOW = "FFFFF4C2";
export const GREY = "FF64748B";
const LINE = "FFD7DEE6";
const thin = { style: "thin", color: { argb: LINE } };
export const box = { top: thin, left: thin, bottom: thin, right: thin };
const money = '"$"#,##0.00';
const KIND = { cone: "Cone", cylinder: "Rolled shell", bent: "Bent plate", plate: "Flat plate", section: "Rolled section" };

export const QUOTE_HEADER_ROW = 11;
const COLS = [
  ["Line", 6], ["Mark", 16], ["Description", 34], ["Process", 30], ["Material", 20], ["Grade", 20],
  ["Thk (mm)", 9], ["Qty", 7], ["Kg each", 10], ["Kg total", 11], ["Blank / cut size", 30],
  ["Unit price ex GST", 16], ["Line total ex GST", 17], ["Your note", 28], ["Part ID", 10],
];

export function band(ws, row, text, sub) {
  ws.mergeCells(row, 1, row, 14);
  const c = ws.getCell(row, 1);
  c.value = { richText: [{ text: "Varad", font: { bold: true, size: 18, color: { argb: "FFFFFFFF" } } }, { text: "IQ", font: { bold: true, size: 18, color: { argb: TEAL } } }, { text: `   ${text}`, font: { bold: true, size: 13, color: { argb: "FFFFFFFF" } } }] };
  c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  c.alignment = { vertical: "middle", indent: 1 };
  ws.getRow(row).height = 34;
  if (sub) {
    ws.mergeCells(row + 1, 1, row + 1, 14);
    const s = ws.getCell(row + 1, 1);
    s.value = sub;
    s.font = { italic: true, color: { argb: GREY } };
    s.alignment = { indent: 1 };
  }
}

export function header(ws, rowNo, labels) {
  const row = ws.getRow(rowNo);
  labels.forEach((l, i) => {
    const c = row.getCell(i + 1);
    c.value = l;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = box;
  });
  row.height = 30;
}

/** job: { ref, title, assy, needed_by, quote_due, delivery_suburb, delivery_state, total_kg, notes }, parts: rfq_parts rows */
export async function quoteWorkbook(job, parts) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VaradIQ";
  wb.created = new Date();
  const kgTotal = parts.reduce((s, p) => s + (Number(p.kg_each) || 0) * (Number(p.qty) || 1), 0);

  // ---------- Quote ----------
  const ws = wb.addWorksheet("Quote", { views: [{ state: "frozen", ySplit: QUOTE_HEADER_ROW, xSplit: 2 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  COLS.forEach(([, w], i) => (ws.getColumn(i + 1).width = w));
  band(ws, 1, `Request for quote ${job.ref}`, "Fill the yellow cells, save, and upload this file on varadiq.com → Jobs. Or price it in your own software and upload your quote PDF.");
  const info = [
    ["Job", `${job.ref} · ${job.title}`],
    ["Assembly", job.assy || "-"],
    ["Needed by", job.needed_by || "not given"],
    ["Quotes due", job.quote_due || "as soon as you can"],
    ["Deliver to", [job.delivery_suburb, job.delivery_state].filter(Boolean).join(" ") || "-"],
    ["Total weight", `${Math.round(kgTotal).toLocaleString("en-AU")} kg · ${parts.length} lines`],
  ];
  info.forEach(([k, v], i) => {
    const r = 4 + i;
    ws.getCell(r, 1).value = k;
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).font = { bold: true, color: { argb: GREY } };
    ws.mergeCells(r, 3, r, 6);
    ws.getCell(r, 3).value = v;
    ws.getCell(r, 3).font = { bold: i === 0 };
  });
  const inputs = [
    ["Your lead time (working days)", "LeadDays", "0"],
    ["Quote valid until", "ValidUntil", "dd/mm/yyyy"],
    ["Your quote reference", "YourRef", "@"],
    ["Notes / exclusions", "QuoteNotes", "@"],
  ];
  inputs.forEach(([k, name, fmt], i) => {
    const r = 4 + i;
    ws.mergeCells(r, 9, r, 11);
    ws.getCell(r, 9).value = k;
    ws.getCell(r, 9).font = { bold: true };
    ws.getCell(r, 9).alignment = { horizontal: "right" };
    ws.mergeCells(r, 12, r, 14);
    const c = ws.getCell(r, 12);
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: YELLOW } };
    c.border = box;
    c.numFmt = fmt;
    c.name = name;
  });
  ws.getCell(4, 12).dataValidation = { type: "whole", operator: "between", allowBlank: true, formulae: [1, 365], showErrorMessage: true, errorTitle: "Lead time", error: "Enter whole working days, 1 to 365." };
  if (job.notes) {
    ws.mergeCells(10, 1, 10, 14);
    ws.getCell(10, 1).value = `Notes: ${job.notes}`;
    ws.getCell(10, 1).font = { italic: true };
    ws.getCell(10, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL_SOFT } };
  }

  header(ws, QUOTE_HEADER_ROW, COLS.map(([h]) => h));
  const first = QUOTE_HEADER_ROW + 1;
  parts.forEach((p, i) => {
    const r = first + i;
    const row = ws.getRow(r);
    row.values = [
      p.line, p.mark, p.description, (p.processes || []).join(", "), p.material || "", p.grade || "",
      p.thickness_mm ?? "", Number(p.qty) || 1, Number(p.kg_each) || 0, { formula: `H${r}*I${r}` }, p.blank || "",
      null, { formula: `IF(L${r}="","",H${r}*L${r})` }, null, p.id,
    ];
    row.eachCell({ includeEmpty: true }, (c, col) => {
      if (col > COLS.length) return;
      c.border = box;
      c.alignment = { vertical: "middle", wrapText: col === 3 || col === 4 || col === 11 || col === 14 };
      if (i % 2) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA } };
    });
    row.getCell(2).font = { bold: true };
    [7, 8, 9, 10].forEach((c) => (row.getCell(c).alignment = { horizontal: "right", vertical: "middle" }));
    row.getCell(9).numFmt = "#,##0.0";
    row.getCell(10).numFmt = "#,##0.0";
    const price = row.getCell(12);
    price.fill = { type: "pattern", pattern: "solid", fgColor: { argb: YELLOW } };
    price.numFmt = money;
    price.dataValidation = { type: "decimal", operator: "greaterThanOrEqual", allowBlank: true, formulae: [0], showErrorMessage: true, errorTitle: "Price", error: "Enter a price in dollars (ex GST), e.g. 125.50" };
    row.getCell(13).numFmt = money;
    row.getCell(13).font = { bold: true };
    row.getCell(14).fill = { type: "pattern", pattern: "solid", fgColor: { argb: YELLOW } };
    row.getCell(15).font = { color: { argb: "FFB0B8C4" }, size: 8 };
  });
  const last = first + parts.length - 1;
  const tot = ws.getRow(last + 1);
  tot.getCell(2).value = "TOTAL";
  tot.getCell(8).value = { formula: `SUM(H${first}:H${last})` };
  tot.getCell(10).value = { formula: `SUM(J${first}:J${last})` };
  tot.getCell(10).numFmt = "#,##0.0";
  tot.getCell(13).value = { formula: `SUM(M${first}:M${last})` };
  tot.getCell(13).numFmt = money;
  for (let c = 1; c <= 14; c++) {
    const cell = tot.getCell(c);
    cell.font = { bold: true, size: 12 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL_SOFT } };
    cell.border = { top: { style: "medium", color: { argb: TEAL } }, bottom: { style: "medium", color: { argb: TEAL } } };
  }
  tot.height = 22;
  ws.autoFilter = { from: { row: QUOTE_HEADER_ROW, column: 1 }, to: { row: last, column: 14 } };
  ws.getColumn(15).hidden = true;

  // ---------- Material take-off ----------
  const mt = wb.addWorksheet("Material take-off", { views: [{ state: "frozen", ySplit: 4 }] });
  [22, 24, 11, 12, 14, 14, 40].forEach((w, i) => (mt.getColumn(i + 1).width = w));
  band(mt, 1, `Material take-off ${job.ref}`, "Plate by grade and thickness, sections by size. Areas and weights are net (holes removed), before nesting.");
  header(mt, 4, ["Material", "Grade", "Thk (mm)", "Pieces", "Net area (m²)", "Weight (kg)", "Marks"]);
  const plate = new Map();
  const secs = new Map();
  parts.forEach((p) => {
    const q = Number(p.qty) || 1;
    if (p.kind === "section") {
      const k = `${p.details?.section || p.material}|${p.grade}`;
      const g = secs.get(k) || { section: p.details?.section || p.material, grade: p.grade, pcs: 0, bars: 0, stock: p.details?.stock_mm, kg: 0, marks: [] };
      g.pcs += q;
      g.bars += Number(p.details?.stock_bars) || 0;
      g.kg += q * (Number(p.kg_each) || 0);
      g.marks.push(p.mark);
      secs.set(k, g);
    } else {
      const k = `${p.material}|${p.grade}|${p.thickness_mm}`;
      const g = plate.get(k) || { material: p.material, grade: p.grade, t: p.thickness_mm, pcs: 0, area: 0, kg: 0, marks: [] };
      g.pcs += q * (Number(p.details?.pieces) || 1);
      g.area += q * (Number(p.details?.area_m2) || 0);
      g.kg += q * (Number(p.kg_each) || 0);
      g.marks.push(p.mark);
      plate.set(k, g);
    }
  });
  let r = 5;
  const styleRow = (row, i, n) => {
    for (let c = 1; c <= n; c++) {
      const cell = row.getCell(c);
      cell.border = box;
      if (i % 2) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA } };
    }
  };
  [...plate.values()].sort((a, b) => String(a.grade).localeCompare(String(b.grade)) || a.t - b.t).forEach((g, i) => {
    const row = mt.getRow(r++);
    row.values = [g.material, g.grade, g.t, g.pcs, Math.round(g.area * 1000) / 1000, Math.round(g.kg * 10) / 10, g.marks.join(", ")];
    row.getCell(5).numFmt = "0.000";
    row.getCell(6).numFmt = "#,##0.0";
    styleRow(row, i, 7);
  });
  if (plate.size) {
    const row = mt.getRow(r++);
    row.values = ["Plate total", "", "", { formula: `SUM(D5:D${r - 2})` }, { formula: `SUM(E5:E${r - 2})` }, { formula: `SUM(F5:F${r - 2})` }];
    row.font = { bold: true };
    row.getCell(5).numFmt = "0.000";
    row.getCell(6).numFmt = "#,##0.0";
    for (let c = 1; c <= 7; c++) row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL_SOFT } };
    r += 1;
  }
  if (secs.size) {
    header(mt, r++, ["Section", "Grade", "Stock (mm)", "Pieces", "Stock lengths", "Weight (kg)", "Marks"]);
    const s0 = r;
    [...secs.values()].forEach((g, i) => {
      const row = mt.getRow(r++);
      row.values = [g.section, g.grade, g.stock || "", g.pcs, g.bars, Math.round(g.kg * 10) / 10, g.marks.join(", ")];
      row.getCell(6).numFmt = "#,##0.0";
      styleRow(row, i, 7);
    });
    const row = mt.getRow(r++);
    row.values = ["Sections total", "", "", { formula: `SUM(D${s0}:D${r - 2})` }, { formula: `SUM(E${s0}:E${r - 2})` }, { formula: `SUM(F${s0}:F${r - 2})` }];
    row.font = { bold: true };
    row.getCell(6).numFmt = "#,##0.0";
    for (let c = 1; c <= 7; c++) row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL_SOFT } };
  }

  // ---------- Part details ----------
  const pd = wb.addWorksheet("Part details", { views: [{ state: "frozen", ySplit: 4, xSplit: 2 }] });
  const dcols = [["Line", 6], ["Mark", 16], ["Type", 15], ["Pieces", 8], ["Net area (m²)", 12], ["Cut length (m)", 12], ["Bends", 8], ["Holes", 8], ["Green", 8], ["Weld bevels", 11], ["Symmetrical", 12], ["Finished size L × W × H (mm)", 26], ["Radius / notes", 26], ["Files", 46]];
  dcols.forEach(([, w], i) => (pd.getColumn(i + 1).width = w));
  band(pd, 1, `Part details ${job.ref}`, "One PDF drawing and one DXF per plate part; one rolling sheet per section. Assembly and part numbers match the file names.");
  header(pd, 4, dcols.map(([h]) => h));
  parts.forEach((p, i) => {
    const d = p.details || {};
    const row = pd.getRow(5 + i);
    const yes = (v) => (v ? "Yes" : "-");
    row.values = [p.line, p.mark, KIND[p.kind] || p.kind, d.pieces ?? d.pieces_per_item ?? 1, d.area_m2 ?? "", d.cut_m ?? "", d.bends ?? "", d.holes ?? "", yes(d.green), yes(d.bevels), d.symmetric === undefined ? "-" : d.symmetric ? "Yes" : "NO", d.envelope || "", d.radius ? `${d.radius}${d.critical_ok === false ? " (TIGHT: check)" : ""}` : "", (p.files || []).map((f) => f.name).join(", ")];
    styleRow(row, i, dcols.length);
    row.getCell(2).font = { bold: true };
    if (d.symmetric === false) row.getCell(11).font = { bold: true, color: { argb: "FFCC2222" } };
    row.alignment = { vertical: "middle", wrapText: true };
  });

  // ---------- How to quote ----------
  const hq = wb.addWorksheet("How to quote");
  hq.getColumn(1).width = 4;
  hq.getColumn(2).width = 110;
  band(hq, 1, "How to send your price", null);
  const steps = [
    "1.  Quote in VaradIQ: open the job on varadiq.com → Jobs and type a unit price for each line.",
    "2.  Fill in this spreadsheet: enter a unit price ex GST in each yellow cell (column L), your lead time and validity at the top, save, and upload the file on the job page. Prices are read in automatically.",
    "3.  Use your own software: price it your way and upload your own quote PDF on the job page with the total and lead time.",
    "",
    "Prices are in Australian dollars, excluding GST, delivered to the address region shown unless you note otherwise.",
    "VaradIQ manages the job: the customer's details stay with VaradIQ, and questions about the drawings go through VaradIQ.",
    "Do not change the Part ID column (hidden) or the line order: they link your prices to the parts.",
  ];
  steps.forEach((s, i) => {
    const c = hq.getCell(3 + i, 2);
    c.value = s;
    c.alignment = { wrapText: true, vertical: "top" };
    if (i < 3) c.font = { size: 12 };
    hq.getRow(3 + i).height = s.length > 100 ? 32 : 18;
  });

  return wb.xlsx.writeBuffer();
}

/** Reads prices back from a filled-in quote spreadsheet. Returns { lines: [{ part_id, unit_price, note }], lead_days, valid_until, ref, notes, total }. */
export async function readQuoteWorkbook(buffer, parts) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet("Quote");
  if (!ws) throw new Error("This isn't the VaradIQ quote spreadsheet (no Quote sheet).");
  const val = (c) => {
    const v = c.value;
    if (v && typeof v === "object" && "result" in v) return v.result;
    if (v && typeof v === "object" && "richText" in v) return v.richText.map((t) => t.text).join("");
    return v;
  };
  let headerRow = QUOTE_HEADER_ROW;
  for (let r = 1; r <= 30; r++) if (String(val(ws.getCell(r, 15)) || "").trim() === "Part ID") headerRow = r;
  const byId = new Map(parts.map((p) => [p.id, p]));
  const lines = [];
  for (let r = headerRow + 1; r <= headerRow + 2000; r++) {
    const id = String(val(ws.getCell(r, 15)) || "").trim();
    if (!id) break;
    const p = byId.get(id);
    if (!p) continue;
    const raw = val(ws.getCell(r, 12));
    const price = raw === null || raw === undefined || raw === "" ? null : Number(String(raw).replace(/[$,\s]/g, ""));
    if (price !== null && !(price >= 0)) throw new Error(`Line ${val(ws.getCell(r, 1))}: the unit price "${raw}" isn't a number.`);
    lines.push({ part_id: id, unit_price: price, note: String(val(ws.getCell(r, 14)) || "").trim() });
  }
  if (!lines.length) throw new Error("No lines were found. Use the spreadsheet downloaded for this job.");
  const lead = Number(val(ws.getCell(4, 12)));
  const vu = val(ws.getCell(5, 12));
  const valid = vu instanceof Date ? vu.toISOString().slice(0, 10) : typeof vu === "string" && /^\d{4}-\d{2}-\d{2}/.test(vu) ? vu.slice(0, 10) : null;
  const total = lines.reduce((s, l) => s + (l.unit_price || 0) * (Number(byId.get(l.part_id)?.qty) || 1), 0);
  return { lines, lead_days: lead > 0 ? Math.round(lead) : null, valid_until: valid, ref: String(val(ws.getCell(6, 12)) || "").trim(), notes: String(val(ws.getCell(7, 12)) || "").trim(), total: Math.round(total * 100) / 100, missing: lines.filter((l) => l.unit_price === null).length };
}
