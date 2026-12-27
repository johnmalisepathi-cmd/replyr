import { edgePoints } from "../lib/develop/geometry.js";

// The flat pattern as a drawing. Black: the cut line (with green). Green
// dashed: the nominal line. Blue: bend lines. Click an edge to add green to it.

const path = (edges, k) =>
  edges
    .map((e, i) => {
      const pts = edgePoints(e, 3 / k);
      return pts.map((p, j) => `${i === 0 && j === 0 ? "M" : "L"}${p[0].toFixed(2)} ${(-p[1]).toFixed(2)}`).join(" ");
    })
    .join(" ") + " Z";

export default function FlatPattern({ piece, selected, onPick, height = 340 }) {
  const b = piece.box;
  const pad = Math.max(b.w, b.h) * 0.12;
  const vb = [b.minX - pad, -b.maxY - pad, b.w + 2 * pad, b.h + 2 * pad];
  const k = 600 / Math.max(vb[2], vb[3]); // rough px per mm, for line weights and point spacing
  const px = (n) => n / k;
  const hasGreen = Object.values(piece.green || {}).some((g) => Number(g) > 0);

  return (
    <svg viewBox={vb.join(" ")} className="w-full rounded-2xl bg-white ring-1 ring-slate-200" style={{ height }} role="img" aria-label={`Flat pattern: ${piece.name}`}>
      <path d={path(piece.cut, k)} fill="rgba(16,185,129,0.06)" stroke="#0f172a" strokeWidth={px(2)} pointerEvents="none" />
      {hasGreen && <path pointerEvents="none" d={path(piece.edges, k)} fill="none" stroke="#059669" strokeWidth={px(1.5)} strokeDasharray={`${px(8)} ${px(5)}`} />}
      {(piece.bendLines || []).map((bl, i) => (
        <g key={i} pointerEvents="none">
          <line x1={bl.a[0]} y1={-bl.a[1]} x2={bl.b[0]} y2={-bl.b[1]} stroke="#2563eb" strokeWidth={px(1.5)} strokeDasharray={`${px(10)} ${px(4)} ${px(2)} ${px(4)}`} />
          <text x={bl.b[0] + px(4)} y={-bl.b[1] + px(14)} fontSize={px(12)} fill="#2563eb">{bl.label}</text>
        </g>
      ))}
      {(piece.etchLines || []).map((el, i) => (
        <g key={`e${i}`} pointerEvents="none">
          <line x1={el.a[0]} y1={-el.a[1]} x2={el.b[0]} y2={-el.b[1]} stroke="#dc2626" strokeWidth={px(1)} strokeDasharray={`${px(3)} ${px(3)}`} />
          <text x={el.b[0]} y={-el.b[1] - px(4)} fontSize={px(10)} fill="#b91c1c" textAnchor="middle">{el.id}</text>
        </g>
      ))}
      {(piece.holes || []).map((h) => {
        const pts = h.edges.flatMap((e) => edgePoints(e, 2 / k));
        if (!pts.length) return null;
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        return (
          <g key={h.id} pointerEvents="none">
            <path d={pts.map((p, j) => `${j ? "L" : "M"}${p[0]} ${-p[1]}`).join(" ") + " Z"} fill="#fff" stroke="#0f172a" strokeWidth={px(1.5)} />
            <text x={Math.max(...xs) + px(3)} y={-Math.max(...ys) - px(2)} fontSize={px(12)} fontWeight="700" fill="#b91c1c">{h.id}</text>
          </g>
        );
      })}
      {piece.edges.map((e) => {
        const pts = edgePoints(e, 3 / k);
        const mid = pts[Math.floor(pts.length / 2)];
        const g = Number(piece.green?.[e.id]) || 0;
        const on = selected === e.id;
        const d = pts.map((p, j) => `${j ? "L" : "M"}${p[0]} ${-p[1]}`).join(" ");
        return (
          <g key={e.id} onClick={() => onPick(e.id)} className="cursor-pointer" role="button" aria-label={`${e.label}: green ${g} mm. Click to change.`}>
            <path d={d} fill="none" stroke="transparent" strokeWidth={px(22)} />
            <path d={d} fill="none" stroke={on ? "#f59e0b" : g ? "#10b981" : "transparent"} strokeWidth={px(on ? 6 : 4)} strokeLinecap="round" />
            <text x={mid[0]} y={-mid[1]} dx={px(6)} dy={px(-6)} fontSize={px(13)} fontWeight="600" fill={g ? "#047857" : "#64748b"}>
              {e.label}{g ? ` +${g}` : ""}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
