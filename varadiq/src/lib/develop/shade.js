import { iso } from "./views.js";
import { bentProfile } from "./views.js";
import { edgePoints, holeEdges } from "./geometry.js";

// Shaded isometric rendering for drawings: 3D polygons are lit, sorted back
// to front (painter's algorithm) and projected. Used by the plate drawings,
// the rolling sheet and the screen previews.

const VIEW = [-1, 1, -1].map((v) => v / Math.sqrt(3)); // towards the viewer
const LIGHT = [-0.3, 0.9, -0.3];
const LL = Math.hypot(...LIGHT);

/** polys: [{ pts: [[x,y,z]...], cap?, hole?: [[x,y,z]...] }] → { polys: [{ pts, hole, col }], box } in 2D. */
export function shadePolys(polys3d, tint = [0.5, 0.6, 0.62]) {
  const depth = (pl) => pl.reduce((s, q) => s + q[0] * VIEW[0] + q[1] * VIEW[1] + q[2] * VIEW[2], 0) / pl.length;
  const lit = (pl) => {
    const [a, b, c] = [pl[0], pl[1], pl[Math.min(2, pl.length - 1)]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    return Math.abs((n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / ((Math.hypot(...n) || 1) * LL));
  };
  const polys = polys3d
    .map((p) => ({ ...p, d: depth(p.pts) + (p.cap ? 1e-6 : 0), s: p.cap ? 0.5 : lit(p.pts) }))
    .sort((a, b) => (a.last ? 1 : 0) - (b.last ? 1 : 0) || a.d - b.d)
    .map((p) => {
      const f = 0.42 + 0.58 * p.s;
      const col = p.cap ? [tint[0] * 0.7, tint[1] * 0.67, tint[2] * 0.76] : [tint[0] * f + 0.1, tint[1] * f + 0.1, tint[2] * f + 0.12];
      return { pts: p.pts.map(iso), hole: p.hole?.map(iso), col };
    });
  const all = polys.flatMap((p) => p.pts);
  const xs = all.map((q) => q[0]);
  const ys = all.map((q) => q[1]);
  return { polys, box: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) } };
}

const quad = (a, b, c, d) => ({ pts: [a, b, c, d] });

/** 3D polygons of a finished plate part: cone, cylinder, bent plate or flat plate. */
export function partPolys(kind, dims, t, holes = []) {
  const out = [];
  if (kind === "cone" || kind === "cylinder") {
    const [r1, r2, H] = kind === "cone" ? [dims.r1, dims.r2, dims.H] : [dims.D / 2, dims.D / 2, dims.H];
    const n = 64;
    const ring = (r, y) => Array.from({ length: n + 1 }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), y, r * Math.sin((2 * Math.PI * i) / n)]);
    const [o1, o2, i1, i2] = [ring(r1 + t / 2, 0), ring(r2 + t / 2, H), ring(r1 - t / 2, 0), ring(r2 - t / 2, H)];
    for (let i = 0; i < n; i++) {
      out.push(quad(o1[i], o1[i + 1], o2[i + 1], o2[i]));
      out.push(quad(i1[i], i1[i + 1], i2[i + 1], i2[i]));
      out.push({ ...quad(o2[i], o2[i + 1], i2[i + 1], i2[i]), cap: true });
      out.push({ ...quad(o1[i], o1[i + 1], i1[i + 1], i1[i]), cap: true });
    }
    return out;
  }
  if (kind === "transition") {
    const g = dims.gens;
    for (let i = 0; i < g.length; i++) {
      const h = g[(i + 1) % g.length];
      out.push({ pts: [g[i][0], h[0], h[1], g[i][1]].filter((q, j, a) => j === 0 || q !== a[j - 1]) });
    }
    return out;
  }
  if (kind === "bent") {
    const { outline } = bentProfile(dims);
    const W = dims.width;
    for (let i = 1; i < outline.length; i++) {
      const [a, b] = [outline[i - 1], outline[i]];
      out.push(quad([a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], W], [a[0], a[1], W]));
    }
    out.push({ pts: outline.map(([x, y]) => [x, y, 0]), cap: true });
    out.push({ pts: outline.map(([x, y]) => [x, y, W]), cap: true });
    return out;
  }
  const { L, W } = dims;
  const P = (x, y, z) => [x, y, z];
  out.push(quad(P(0, 0, 0), P(L, 0, 0), P(L, t, 0), P(0, t, 0)));
  out.push(quad(P(0, 0, W), P(L, 0, W), P(L, t, W), P(0, t, W)));
  out.push(quad(P(0, 0, 0), P(0, 0, W), P(0, t, W), P(0, t, 0)));
  out.push(quad(P(L, 0, 0), P(L, 0, W), P(L, t, W), P(L, t, 0)));
  out.push(quad(P(0, 0, 0), P(L, 0, 0), P(L, 0, W), P(0, 0, W)));
  out.push(quad(P(0, t, 0), P(L, t, 0), P(L, t, W), P(0, t, W)));
  // holes: dark discs on the top face
  (holes || []).filter((h) => Number(h.d) > 0).forEach((h) => {
    const pts = holeEdges(h, Number(h.x), Number(h.y)).flatMap((e) => edgePoints(e, 3)).map(([x, z]) => [x, t + 0.01, z]);
    out.push({ pts, cap: true, last: true });
  });
  return out;
}
