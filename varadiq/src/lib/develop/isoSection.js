import { sectionOutline } from "./sections.js";
import { iso } from "./views.js";

/**
 * Shaded isometric of a rolled section: the cross-section swept along the
 * arc, as 2D polygons sorted back to front with a flat colour each.
 * Returns { polys: [{ pts, col, hole }], box }.
 */
export function isoPolys(it, r) {
  const sec = sectionOutline(it.type, it.size, it.orient);
  const thin = (pl) => (pl && pl.length > 20 ? pl.filter((_, i) => i % Math.ceil(pl.length / 18) === 0).concat([pl[0]]) : pl);
  const outer = thin(sec.outer);
  const inner = thin(sec.inner);
  const th = (r.angle * Math.PI) / 180;
  const full = r.angle >= 359.9;
  const n = Math.max(18, Math.min(72, Math.round(r.angle / 5)));
  const a0 = -th / 2;
  const X = ([u, v], a) => [(r.Rin + u) * Math.cos(a), v, (r.Rin + u) * Math.sin(a)];
  const stations = Array.from({ length: n + 1 }, (_, k) => a0 + (th * k) / n);
  const quads = [];
  [outer, inner].filter(Boolean).forEach((pl) => {
    for (let e = 1; e < pl.length; e++)
      for (let k = 1; k < stations.length; k++) quads.push([X(pl[e - 1], stations[k - 1]), X(pl[e], stations[k - 1]), X(pl[e], stations[k]), X(pl[e - 1], stations[k])]);
  });
  const caps = full ? [] : [a0, a0 + th].map((a) => ({ outer: outer.map((q) => X(q, a)), inner: inner?.map((q) => X(q, a)) }));
  const view = [-1, 1, -1].map((v) => v / Math.sqrt(3));
  const light = [-0.3, 0.9, -0.3];
  const ll = Math.hypot(...light);
  const depth = (pl) => pl.reduce((s, q) => s + q[0] * view[0] + q[1] * view[1] + q[2] * view[2], 0) / pl.length;
  const shade = (pl) => {
    const [a, b, c] = pl;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    return Math.abs((nn[0] * light[0] + nn[1] * light[1] + nn[2] * light[2]) / ((Math.hypot(...nn) || 1) * ll));
  };
  const polys = [
    ...quads.map((q) => ({ q, d: depth(q), s: shade(q) })),
    ...caps.map((c) => ({ q: c.outer, d: depth(c.outer) + 1e-6, cap: true, hole: c.inner })),
  ]
    .sort((a, c) => a.d - c.d)
    .map((pg) => {
      const f = 0.42 + 0.58 * (pg.s ?? 0.5);
      return { pts: pg.q.map(iso), hole: pg.hole?.map(iso), col: pg.cap ? [0.35, 0.4, 0.47] : [0.5 * f + 0.1, 0.6 * f + 0.1, 0.62 * f + 0.12] };
    });
  const all = polys.flatMap((p) => p.pts);
  const xs = all.map((q) => q[0]);
  const ys = all.map((q) => q[1]);
  // Radius pointer: an arrow along the radius at mid-arc, ending on the face the radius is measured to.
  const secDepth = Math.max(...sec.outer.map((q) => q[0]));
  const vTop = Math.max(...sec.outer.map((q) => q[1]));
  const ref = it.radiusTo === "outside" ? secDepth : it.radiusTo === "centre" ? secDepth / 2 : 0;
  const Rref = r.Rin + ref;
  const L = Math.min(Rref, Math.max(secDepth * 4, Rref * 0.35));
  const radius = { from: iso([Rref - L, vTop, 0]), to: iso([Rref, vTop, 0]), label: `R${Math.round(Number(it.radius) * 10) / 10} to ${it.radiusTo === "outside" ? "outside face" : it.radiusTo === "centre" ? "centreline" : "inside face"}` };
  const xs0 = [radius.from[0], radius.to[0]];
  const ys0 = [radius.from[1], radius.to[1]];
  return { polys, radius, box: { minX: Math.min(...xs, ...xs0), maxX: Math.max(...xs, ...xs0), minY: Math.min(...ys, ...ys0), maxY: Math.max(...ys, ...ys0) } };
}
