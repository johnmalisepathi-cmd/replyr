import { sectionOutline } from "./sections.js";
import { iso } from "./views.js";
import { shadePolys } from "./shade.js";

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
  const shaded = shadePolys([...quads.map((q) => ({ pts: q })), ...caps.map((c) => ({ pts: c.outer, cap: true, hole: c.inner }))]);
  const polys = shaded.polys;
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
