// Holes and slots table: H1, H2… positioned from the bottom-left corner of the
// flat pattern (before green). The same numbers appear on the drawing.

const num = "input w-20 px-2";

export default function HolesEditor({ holes, onChange, note }) {
  const set = (i, patch) => onChange(holes.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  const renumber = (list) => list.map((h, j) => ({ ...h, id: `H${j + 1}` }));
  const add = (kind) => onChange(renumber([...holes, { kind, d: kind === "rect" ? 200 : 18, length: kind === "slot" ? 40 : kind === "rect" ? 300 : "", r: kind === "rect" ? 0 : "", vertical: false, x: kind === "rect" ? 300 : 50, y: kind === "rect" ? 200 : 50 }]));

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold">Holes, slots &amp; openings</p>
          <p className="text-xs text-slate-500">Centre position from the bottom-left corner (0,0) of the flat pattern, before green.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => add("round")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">+ Hole</button>
          <button onClick={() => add("slot")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">+ Slot</button>
          <button onClick={() => add("rect")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">+ Opening</button>
        </div>
      </div>
      {note && <p className="mt-2 text-xs text-amber-700">{note}</p>}
      {holes.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="pr-2 font-semibold">No.</th>
                <th className="pr-2 font-semibold">Ø / width / opening height (Y)</th>
                <th className="pr-2 font-semibold">Slot length / opening width (X)</th>
                <th className="pr-2 font-semibold">X</th>
                <th className="pr-2 font-semibold">Y</th>
                <th className="pr-2 font-semibold">Slot runs</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {holes.map((h, i) => (
                <tr key={h.id}>
                  <td className="pr-2 font-bold text-red-700">{h.id}</td>
                  <td className="py-1 pr-2"><input type="number" min="1" className={num} value={h.d} onChange={(e) => set(i, { d: e.target.value })} aria-label={`${h.id} diameter`} /></td>
                  <td className="pr-2">{h.kind === "slot" || h.kind === "rect" ? <input type="number" className={num} value={h.length} onChange={(e) => set(i, { length: e.target.value })} aria-label={`${h.id} ${h.kind === "rect" ? "opening width" : "slot length"}`} /> : <span className="text-slate-400">round</span>}</td>
                  <td className="pr-2"><input type="number" className={num} value={h.x} onChange={(e) => set(i, { x: e.target.value })} aria-label={`${h.id} X`} /></td>
                  <td className="pr-2"><input type="number" className={num} value={h.y} onChange={(e) => set(i, { y: e.target.value })} aria-label={`${h.id} Y`} /></td>
                  <td className="pr-2">
                    {h.kind === "rect" && (
                      <label className="text-xs text-slate-500">
                        corner R <input type="number" min="0" className="input ml-1 inline-block w-16 px-2" value={h.r || 0} onChange={(e) => set(i, { r: e.target.value })} aria-label={`${h.id} corner radius`} />
                      </label>
                    )}
                    {h.kind === "slot" && (
                      <select className="input w-32 px-2" value={h.vertical ? "v" : "h"} onChange={(e) => set(i, { vertical: e.target.value === "v" })} aria-label={`${h.id} slot direction`}>
                        <option value="h">Across (X)</option>
                        <option value="v">Up (Y)</option>
                      </select>
                    )}
                  </td>
                  <td><button onClick={() => onChange(renumber(holes.filter((_, j) => j !== i)))} className="text-slate-400 hover:text-red-600" aria-label={`Remove ${h.id}`}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
