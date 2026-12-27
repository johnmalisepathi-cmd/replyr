import { calcPart } from "./develop/partCalc.js";
import { developSection } from "./develop/sections.js";

// Compares the parts list (BOM) read off the drawing with what VaradIQ made:
// every BOM row should be covered by a part, and the weights and quantities
// should agree. One part can cover several BOM rows (a chute made as one part
// covers its front and side plates), so rows are checked in groups.

const norm = (s) => String(s || "").toUpperCase().replace(/[\s_]+/g, "");
const r1 = (v) => Math.round(v * 10) / 10;

/** Weight of one item (per assembly), or null if it can't be worked out yet. */
function itemKg(it) {
  try {
    if (it.section) {
      const d = developSection(it);
      return d.massFinished * (Number(it.qty) || 1);
    }
    return calcPart(it).kgEach * (Number(it.qty) || 1);
  } catch {
    return null;
  }
}

/**
 * bom: rows from the drawing { item, part_mark, description, quantity, material, thickness_mm, mass_each_kg, mass_total_kg }
 * parts, sections: the Develop lists (quantities per assembly).
 * Returns { groups, extra, counts }.
 */
export function bomCheck(bom, parts, sections) {
  const items = [...parts.map((p) => ({ ...p, key: `p${p.id}` })), ...sections.map((s) => ({ ...s, section: true, key: `s${s.id}` }))];
  const covers = (it, row) => {
    const m = norm(row.part_mark);
    if (!m) return false;
    if ((it.bomItems || []).some((b) => norm(b) === m)) return true;
    const names = [it.name, [it.assy, it.name].filter(Boolean).join("-")].map(norm);
    return names.includes(m) || (m.length > 3 && names.some((n) => n.endsWith(`-${m}`) || n.startsWith(`${m}-`) || n.startsWith(`${m} `)));
  };
  const rows = (bom || []).filter((r) => r.part_mark || r.description);
  const groups = new Map();
  rows.forEach((row) => {
    const its = items.filter((it) => covers(it, row));
    const key = its.map((i) => i.key).sort().join("|") || `none:${row.item || row.part_mark}`;
    if (!groups.has(key)) groups.set(key, { key, rows: [], items: its });
    groups.get(key).rows.push(row);
  });
  const used = new Set([...groups.values()].flatMap((g) => g.items.map((i) => i.key)));
  const out = [...groups.values()].map((g) => {
    const rowKg = (r) => (r.mass_total_kg != null ? Number(r.mass_total_kg) : r.mass_each_kg != null ? Number(r.mass_each_kg) * (Number(r.quantity) || 1) : null);
    const bomKgs = g.rows.map(rowKg);
    const bomKg = bomKgs.every((v) => v != null) ? bomKgs.reduce((s, v) => s + v, 0) : null;
    if (!g.items.length) {
      const bought = g.rows.every((r) => !r.thickness_mm && /bolt|nut|washer|screw|stud|gasket|grating|pin|fitting|anchor|rivet/i.test(r.description || "") || !r.part_mark);
      return { ...g, status: bought ? "bought" : "missing", bomKg, appKg: null, note: bought ? "Bought-out item (not made)" : "Not made in VaradIQ yet" };
    }
    const kgs = g.items.map(itemKg);
    const appKg = kgs.every((v) => v != null) ? kgs.reduce((s, v) => s + v, 0) : null;
    const notes = [];
    let status = "ok";
    if (g.rows.length === 1 && g.items.length === 1) {
      const bq = Number(g.rows[0].quantity) || 1;
      const aq = Number(g.items[0].qty) || 1;
      if (bq !== aq) {
        status = "check";
        notes.push(`Qty: drawing ${bq}, VaradIQ ${aq}`);
      }
    }
    if (appKg == null) {
      status = "check";
      notes.push("Values missing in VaradIQ");
    } else if (bomKg == null) {
      notes.push("No weight on the drawing");
    } else {
      const diff = appKg - bomKg;
      const pct = bomKg ? (diff / bomKg) * 100 : 0;
      if (Math.abs(diff) > Math.max(0.2, bomKg * 0.03)) {
        status = Math.abs(pct) > 10 ? "bad" : "check";
        notes.push(`${diff > 0 ? "+" : ""}${r1(diff)} kg (${diff > 0 ? "+" : ""}${Math.round(pct)}%)`);
      }
    }
    return { ...g, status, bomKg: bomKg == null ? null : r1(bomKg), appKg: appKg == null ? null : r1(appKg), note: notes.join(" · ") || "Matches" };
  });
  const extra = items.filter((it) => !used.has(it.key));
  const counts = { ok: out.filter((g) => g.status === "ok").length, check: out.filter((g) => g.status === "check").length, bad: out.filter((g) => g.status === "bad").length, missing: out.filter((g) => g.status === "missing").length, bought: out.filter((g) => g.status === "bought").length, extra: extra.length };
  return { groups: out, extra, counts };
}
