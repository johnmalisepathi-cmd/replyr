import { edgePoints, holeEdges } from "./geometry.js";

// General-arrangement views of the finished part (third-angle projection, as
// AS 1100): front view, top view above it, right side view beside it, and an
// isometric view. Coordinates: x across, y up, z depth. Each view is a set of
// 2D polylines (solid, hidden, thin) plus a few overall dimensions.

const circle = (r, n = 96) => Array.from({ length: n + 1 }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const C30 = Math.cos(Math.PI / 6);
export const iso = ([x, y, z]) => [(x - z) * C30, y + (x + z) * 0.5];

/** Section of a bent plate: closed outline in (x, y) and the bend tangent points. */
export function bentProfile(dims) {
  const { flats, bends, T, R } = dims;
  const rc = R + T / 2;
  let x = 0;
  let y = 0;
  let dir = 0;
  const mid = [[0, 0]];
  const tan = [0];
  flats.forEach((f, i) => {
    x += Math.cos(dir) * f;
    y += Math.sin(dir) * f;
    mid.push([x, y]);
    tan.push(mid.length - 1);
    if (i >= bends.length) return;
    const sgn = bends[i].up ? 1 : -1;
    const cx = x - Math.sin(dir) * rc * sgn;
    const cy = y + Math.cos(dir) * rc * sgn;
    const a0 = dir - (sgn * Math.PI) / 2;
    for (let k = 1; k <= 12; k++) {
      const a = a0 + (sgn * bends[i].beta * k) / 12;
      mid.push([cx + Math.cos(a) * rc, cy + Math.sin(a) * rc]);
    }
    tan.push(mid.length - 1);
    dir += sgn * bends[i].beta;
    [x, y] = mid[mid.length - 1];
  });
  const side = (k) =>
    mid.map((p, i) => {
      const a = mid[Math.max(0, i - 1)];
      const b = mid[Math.min(mid.length - 1, i + 1)];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      return [p[0] - (dy / l) * k, p[1] + (dx / l) * k];
    });
  const left = side(T / 2);
  const right = side(-T / 2);
  const outline = [...left, ...[...right].reverse(), left[0]];
  const tangents = [...new Set(tan)].flatMap((i) => [left[i], right[i]]);
  return { outline, tangents, left, right };
}

const ext = (pls) => {
  const pts = pls.flat();
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
};
const view = (solid, hidden = [], thin = [], dims = []) => ({ solid, hidden, thin, dims, box: ext([...solid, ...hidden, ...thin]) });
const fmt = (n) => (Math.round(n * 10) / 10).toString();

/** Shell of revolution (cone or cylinder), mean radii r1 (bottom) and r2 (top). */
function shellViews(r1, r2, H, t, segments) {
  const [o1, o2, i1, i2] = [r1 + t / 2, r2 + t / 2, r1 - t / 2, r2 - t / 2];
  const front = view(
    [[[-o1, 0], [o1, 0], [o2, H], [-o2, H], [-o1, 0]]],
    [[[-i1, 0], [-i2, H]], [[i1, 0], [i2, H]]],
    [[[0, -10], [0, H + 10]]],
    [
      { a: [-o1, 0], b: [o1, 0], side: "below", text: `Ø${fmt(2 * o1)} OD` },
      ...(Math.abs(o1 - o2) > 0.1 ? [{ a: [-o2, H], b: [o2, H], side: "above", text: `Ø${fmt(2 * o2)} OD` }] : []),
      { a: [o1, 0], b: [o1, H], side: "right", text: fmt(H) },
    ],
  );
  const seams = Array.from({ length: segments > 1 ? segments : 0 }, (_, k) => {
    const a = Math.PI / 2 + (2 * Math.PI * k) / segments;
    return [[i2 * Math.cos(a), i2 * Math.sin(a)], [o1 * Math.cos(a), o1 * Math.sin(a)]];
  });
  const top = view([circle(o1), circle(o2), circle(i2)], Math.abs(i1 - i2) > 0.1 ? [circle(i1)] : [], seams, []);
  const side = view(front.solid, front.hidden, front.thin, [{ a: [o1, 0], b: [o1, H], side: "right", text: fmt(H) }]);
  const ring = (r, y) => circle(r, 72).map(([x, z]) => iso([x, y, z]));
  const b = ring(o1, 0);
  const tp = ring(o2, H);
  // Silhouette: the edges of the convex hull that join the two rings.
  const pts = [...b.map((p) => [...p, 0]), ...tp.map((p) => [...p, 1])].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const half = (list) => list.reduce((h, p) => {
    while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
    h.push(p);
    return h;
  }, []);
  const lower = half(pts);
  const upper = half([...pts].reverse());
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  const sil = hull.map((p, i) => [p, hull[(i + 1) % hull.length]]).filter(([p, q]) => p[2] !== q[2]).map(([p, q]) => [[p[0], p[1]], [q[0], q[1]]]);
  const isoV = view([b, tp, ring(i2, H), ...sil]);
  return { front, top, side, iso: isoV };
}

function plateViews(L, W, t, holes) {
  const holeLines = (holes || []).filter((h) => Number(h.d) > 0).map((h) => holeEdges(h, Number(h.x), Number(h.y)).flatMap((e) => edgePoints(e, 2)));
  const front = view([rect(0, 0, L, t)], [], [], [{ a: [0, 0], b: [L, 0], side: "below", text: fmt(L) }, { a: [L, 0], b: [L, t], side: "right", text: `${fmt(t)} THK` }]);
  const top = view([rect(0, 0, L, W), ...holeLines], [], [], [{ a: [L, 0], b: [L, W], side: "right", text: fmt(W) }]);
  const side = view([rect(0, 0, W, t)], [], [], [{ a: [0, 0], b: [W, 0], side: "below", text: fmt(W) }]);
  const box = [[0, 0, 0], [L, 0, 0], [L, 0, W], [0, 0, W], [0, t, 0], [L, t, 0], [L, t, W], [0, t, W]].map(iso);
  const e = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  return { front, top, side, iso: view(e.map(([a, b2]) => [box[a], box[b2]])) };
}

function bentViews(dims) {
  const { outline, tangents } = bentProfile(dims);
  const W = dims.width;
  const bx = ext([outline]);
  const xs = [...new Set(tangents.map((p) => Math.round(p[0] * 10) / 10))].filter((x) => x > bx.minX + 0.05 && x < bx.maxX - 0.05);
  const ys = [...new Set(tangents.map((p) => Math.round(p[1] * 10) / 10))].filter((y) => y > bx.minY + 0.05 && y < bx.maxY - 0.05);
  const front = view([outline], [], [], [
    { a: [bx.minX, bx.minY], b: [bx.maxX, bx.minY], side: "below", text: fmt(bx.maxX - bx.minX) },
    { a: [bx.maxX, bx.minY], b: [bx.maxX, bx.maxY], side: "right", text: fmt(bx.maxY - bx.minY) },
  ]);
  const top = view([rect(bx.minX, 0, bx.maxX, W)], [], xs.map((x) => [[x, 0], [x, W]]), [{ a: [bx.maxX, 0], b: [bx.maxX, W], side: "right", text: fmt(W) }]);
  const side = view([rect(0, bx.minY, W, bx.maxY)], [], ys.map((y) => [[0, y], [W, y]]), []);
  const isoV = view([
    outline.map(([x, y]) => iso([x, y, 0])),
    outline.map(([x, y]) => iso([x, y, W])),
    ...tangents.map(([x, y]) => [iso([x, y, 0]), iso([x, y, W])]),
  ]);
  return { front, top, side, iso: isoV };
}

/** All four views for a developed part. */
export function gaViews(kind, dims, t, { segments = 1, holes = [] } = {}) {
  if (kind === "cone") return shellViews(dims.r1, dims.r2, dims.H, t, segments);
  if (kind === "cylinder") return shellViews(dims.D / 2, dims.D / 2, dims.H, t, segments);
  if (kind === "bent") return bentViews(dims);
  return plateViews(dims.L, dims.W, t, holes);
}
