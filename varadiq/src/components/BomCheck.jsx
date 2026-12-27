import { useMemo } from "react";
import { bomCheck } from "../lib/bomCheck.js";
import { mark } from "../lib/develop/exports.js";

// Parts list (BOM) from the drawing next to what VaradIQ made: weights and
// quantities side by side, so mistakes on either side show up before cutting.

const TONE = {
  ok: ["✓ Matches", "bg-brand-50 text-brand-700"],
  check: ["⚠ Check", "bg-amber-50 text-amber-800"],
  bad: ["✗ Different", "bg-red-50 text-red-700"],
  missing: ["✗ Not made", "bg-slate-100 text-slate-600"],
  bought: ["Bought-out", "bg-blue-50 text-blue-700"],
};

export function useBomCheck(bom, parts, sections) {
  return useMemo(() => (bom.length ? bomCheck(bom, parts, sections) : null), [bom, parts, sections]);
}

export function BomSummary({ check, onOpen }) {
  if (!check) return null;
  const c = check.counts;
  return (
    <button onClick={onOpen} className="card w-full p-4 text-left text-sm hover:border-brand-400">
      <p className="font-semibold">Parts list check</p>
      <p className="mt-1 text-slate-600">
        <span className="text-brand-700">{c.ok} match</span>
        {c.check + c.bad > 0 && <span className="text-amber-700"> · {c.check + c.bad} to check</span>}
        {c.missing > 0 && <span className="text-slate-500"> · {c.missing} not made</span>}
      </p>
      <p className="mt-1 text-xs font-semibold text-brand-700">See the table →</p>
    </button>
  );
}

export default function BomCheck({ check, parts, sections, onLink, onClear }) {
  if (!check) return null;
  const items = [...parts.map((p) => ({ key: `p${p.id}`, label: mark({ assy: p.assy, part: p.name }) })), ...sections.map((s) => ({ key: `s${s.id}`, label: mark({ assy: s.assy, part: s.name }) }))];
  const c = check.counts;
  return (
    <div className="card p-5" id="bom-check">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Parts list check</p>
          <p className="text-xs text-slate-500">The parts list (BOM) read off the drawing, next to the weights VaradIQ worked out. Weights within 3% count as a match.</p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
          <span className="rounded-full bg-brand-50 px-2 py-1 text-brand-700">{c.ok} match</span>
          {c.check + c.bad > 0 && <span className="rounded-full bg-amber-50 px-2 py-1 text-amber-800">{c.check + c.bad} to check</span>}
          {c.missing > 0 && <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-600">{c.missing} not made</span>}
          {c.bought > 0 && <span className="rounded-full bg-blue-50 px-2 py-1 text-blue-700">{c.bought} bought-out</span>}
          <button onClick={onClear} className="rounded-full px-2 py-1 text-slate-400 hover:text-red-600">Clear</button>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-1.5 pr-2 font-semibold">Item</th>
              <th className="pr-2 font-semibold">Part mark</th>
              <th className="pr-2 font-semibold">Description</th>
              <th className="pr-2 text-right font-semibold">Qty</th>
              <th className="pr-2 text-right font-semibold">Drawing kg</th>
              <th className="pr-2 text-right font-semibold">VaradIQ kg</th>
              <th className="font-semibold">Result</th>
            </tr>
          </thead>
          <tbody>
            {check.groups.map((g) =>
              g.rows.map((r, j) => (
                <tr key={`${g.key}-${j}`} className={`${j === 0 ? "border-t border-slate-100" : ""} align-top`}>
                  <td className="py-1.5 pr-2 text-slate-500">{r.item}</td>
                  <td className="pr-2 font-semibold">{r.part_mark || "-"}</td>
                  <td className="pr-2">{r.description}{r.thickness_mm ? <span className="text-slate-400"> · {r.thickness_mm} mm</span> : null}</td>
                  <td className="pr-2 text-right">{r.quantity ?? "-"}</td>
                  {j === 0 && (
                    <>
                      <td rowSpan={g.rows.length} className="pr-2 text-right">{g.bomKg ?? "-"}</td>
                      <td rowSpan={g.rows.length} className="pr-2 text-right font-semibold">{g.appKg ?? "-"}</td>
                      <td rowSpan={g.rows.length} className="py-1">
                        <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${TONE[g.status][1]}`}>{TONE[g.status][0]}</span>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {g.items.length ? `${g.items.map((i) => mark({ assy: i.assy, part: i.name })).join(", ")} · ` : ""}
                          {g.note}
                        </p>
                        {g.status === "missing" && r.part_mark && items.length > 0 && (
                          <select className="input mt-1 w-48 px-2 py-1 text-xs" value="" onChange={(e) => e.target.value && onLink(r.part_mark, e.target.value)} aria-label={`Link ${r.part_mark} to a part`}>
                            <option value="">Covered by…</option>
                            {items.map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}
                          </select>
                        )}
                      </td>
                    </>
                  )}
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      {check.extra.length > 0 && (
        <p className="mt-3 text-xs text-amber-800">In VaradIQ but not in the parts list: {check.extra.map((i) => mark({ assy: i.assy, part: i.name })).join(", ")}</p>
      )}
    </div>
  );
}
