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
  const segs = [];
  const arcs = [];
  flats.forEach((f, i) => {
    const a = [x, y];
    x += Math.cos(dir) * f;
    y += Math.sin(dir) * f;
    mid.push([x, y]);
    segs.push({ a, b: [x, y], dir });
    tan.push(mid.length - 1);
    if (i >= bends.length) return;
    const sgn = bends[i].up ? 1 : -1;
    const cx = x - Math.sin(dir) * rc * sgn;
    const cy = y + Math.cos(dir) * rc * sgn;
    const a0 = dir - (sgn * Math.PI) / 2;
    arcs.push({ c: [cx, cy], sgn, beta: bends[i].beta, mid: [cx + Math.cos(a0 + (sgn * bends[i].beta) / 2) * rc, cy + Math.sin(a0 + (sgn * bends[i].beta) / 2) * rc] });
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
  return { outline, tangents, left, right, segs, arcs };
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

function plateViews(L, W, t, holes, outline) {
  const ol = outline || [[0, 0], [L, 0], [L, W], [0, W]];
  const hs = (holes || []).filter((h) => Number(h.d) > 0);
  const holeLines = hs.map((h) => holeEdges(h, Number(h.x), Number(h.y)).flatMap((e) => edgePoints(e, 2)));
  const front = view([rect(0, 0, L, t)], [], [], [{ a: [0, 0], b: [L, 0], side: "below", text: fmt(L) }, { a: [L, 0], b: [L, t], side: "right", text: `${fmt(t)} THK` }]);
  const note = (h) => {
    const k = h.kind === "rect" ? 0.6 : 0.7;
    const dx = h.kind === "rect" ? Number(h.length) / 2 : Number(h.d) * k;
    return { kind: "note", at: [Number(h.x) + dx + 4, Number(h.y) + Number(h.d) * k], text: h.id, tone: "red" };
  };
  const top = view([[...ol, ol[0]], ...holeLines], [], [], [{ a: [L, 0], b: [L, W], side: "right", text: fmt(W) }, ...hs.map(note)]);
  const side = view([rect(0, 0, W, t)], [], [], [{ a: [0, 0], b: [W, 0], side: "below", text: fmt(W) }]);
  const lo = ol.map(([x, y]) => iso([x, 0, y]));
  const hi = ol.map(([x, y]) => iso([x, t, y]));
  return { front, top, side, iso: view([[...lo, lo[0]], [...hi, hi[0]], ...ol.map((_, i) => [lo[i], hi[i]])]) };
}

/** Leg dimensions (to the outside mould lines), bend angles and radius for a bent profile. */
function bentDims(dims, prof, size) {
  const { T, R, bends, legs } = dims;
  const { segs, arcs } = prof;
  const nL = (d) => [-Math.sin(d), Math.cos(d)];
  const add = (p, v, k = 1) => [p[0] + v[0] * k, p[1] + v[1] * k];
  const sharp = (j) => {
    const off = -arcs[j].sgn * (T / 2);
    const p1 = add(segs[j].a, nL(segs[j].dir), off);
    const p2 = add(segs[j + 1].a, nL(segs[j + 1].dir), off);
    const d1 = [Math.cos(segs[j].dir), Math.sin(segs[j].dir)];
    const d2 = [Math.cos(segs[j + 1].dir), Math.sin(segs[j + 1].dir)];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < 1e-6) return add(segs[j].b, nL(segs[j].dir), off);
    const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den;
    return add(p1, d1, t);
  };
  const gap = Math.max(12, size * 0.09);
  const out = [];
  segs.forEach((sg, i) => {
    const k = i < arcs.length ? i : i - 1;
    const off = -arcs[k].sgn * (T / 2);
    const n = nL(sg.dir);
    const S = i === 0 ? add(sg.a, n, off) : sharp(i - 1);
    const Eend = i === segs.length - 1 ? add(sg.b, n, off) : sharp(i);
    const d = [Math.cos(sg.dir), Math.sin(sg.dir)];
    const len = (Eend[0] - S[0]) * d[0] + (Eend[1] - S[1]) * d[1];
    const outN = [n[0] * Math.sign(off), n[1] * Math.sign(off)];
    out.push({ kind: "aligned", a: S, b: Eend, dir: d, n: outN, gap: gap * (1 + (i % 2) * 0.0), text: fmt(len) });
  });
  arcs.forEach((ac, j) => {
    const inc = 180 - (bends[j].beta * 180) / Math.PI;
    const toMid = [ac.mid[0] - ac.c[0], ac.mid[1] - ac.c[1]];
    const l = Math.hypot(...toMid) || 1;
    const u = [toMid[0] / l, toMid[1] / l];
    const r0 = R + T + gap * 0.5;
    const at = [ac.c[0] + u[0] * r0, ac.c[1] + u[1] * r0];
    out.push({ kind: "note", at, dir: u, text: `${fmt(inc)}°${j === 0 ? ` · R${fmt(R)} INSIDE` : ""}` });
  });
  return out;
}

/** Holes of a bent part, mapped from the flat pattern onto the flat they sit on. */
function bentHoles(dims, prof, holes) {
  const top = [];
  const side = [];
  const notes = { top: [], side: [] };
  let start = 0;
  const spans = dims.flats.map((f, i) => {
    const sp = { s0: start, s1: start + f, seg: prof.segs[i] };
    start += f + (dims.bends[i]?.ba || 0);
    return sp;
  });
  (holes || []).filter((h) => Number(h.d) > 0).forEach((h) => {
    const sp = spans.find((q) => Number(h.x) >= q.s0 - 1e-6 && Number(h.x) <= q.s1 + 1e-6);
    if (!sp) return;
    const d = [Math.cos(sp.seg.dir), Math.sin(sp.seg.dir)];
    const pts = holeEdges(h, Number(h.x), Number(h.y)).flatMap((e) => edgePoints(e, 2)).map(([fx, fy]) => {
      const sLoc = fx - sp.s0;
      return [sp.seg.a[0] + d[0] * sLoc, sp.seg.a[1] + d[1] * sLoc, fy];
    });
    const c = [sp.seg.a[0] + d[0] * (Number(h.x) - sp.s0), sp.seg.a[1] + d[1] * (Number(h.x) - sp.s0), Number(h.y)];
    if (Math.abs(d[0]) > 0.2) {
      top.push(pts.map((p) => [p[0], p[2]]));
      notes.top.push({ kind: "note", at: [c[0] + Number(h.d) * 0.7, c[2] + Number(h.d) * 0.7], text: h.id, tone: "red" });
    }
    if (Math.abs(d[1]) > 0.2) {
      side.push(pts.map((p) => [p[2], p[1]]));
      notes.side.push({ kind: "note", at: [c[2] + Number(h.d) * 0.7, c[1] + Number(h.d) * 0.7], text: h.id, tone: "red" });
    }
  });
  return { top, side, notes };
}

function bentViews(dims, holes) {
  const prof = bentProfile(dims);
  const { outline, tangents } = prof;
  const W = dims.width;
  const bx = ext([outline]);
  const size = Math.max(bx.maxX - bx.minX, bx.maxY - bx.minY);
  const xs = [...new Set(tangents.map((p) => Math.round(p[0] * 10) / 10))].filter((x) => x > bx.minX + 0.05 && x < bx.maxX - 0.05);
  const ys = [...new Set(tangents.map((p) => Math.round(p[1] * 10) / 10))].filter((y) => y > bx.minY + 0.05 && y < bx.maxY - 0.05);
  const hv = bentHoles(dims, prof, holes);
  const front = view([outline], [], [], bentDims(dims, prof, size));
  const top = view([rect(bx.minX, 0, bx.maxX, W), ...hv.top], [], xs.map((x) => [[x, 0], [x, W]]), [{ a: [bx.maxX, 0], b: [bx.maxX, W], side: "right", text: fmt(W) }, ...hv.notes.top]);
  const side = view([rect(0, bx.minY, W, bx.maxY), ...hv.side], [], ys.map((y) => [[0, y], [W, y]]), [{ a: [0, bx.minY], b: [W, bx.minY], side: "below", text: fmt(W) }, ...hv.notes.side]);
  const isoV = view([
    outline.map(([x, y]) => iso([x, y, 0])),
    outline.map(([x, y]) => iso([x, y, W])),
    ...tangents.map(([x, y]) => [iso([x, y, 0]), iso([x, y, W])]),
  ]);
  return { front, top, side, iso: isoV };
}

/** 2D convex hull (for silhouettes). */
function hull2(points) {
  const pts = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const half = (list) => list.reduce((h, p) => {
    while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
    h.push(p);
    return h;
  }, []);
  const lo = half(pts);
  const up = half([...pts].reverse());
  const h = [...lo.slice(0, -1), ...up.slice(0, -1)];
  return [...h, h[0]];
}

/** Transition or eccentric cone. 3D points are [x, height, plan y]; plan y < 0 is the FRONT. */
function transitionViews(dims, t) {
  const gens = dims.gens;
  const loopOf = (k) => gens.map((g) => g[k]).filter((q, i, a) => i === 0 || Math.hypot(q[0] - a[i - 1][0], q[2] - a[i - 1][2]) > 1e-6);
  const bot = loopOf(0);
  const top = loopOf(1);
  const close = (pl) => [...pl, pl[0]];
  const F = (q) => [q[0], q[1]]; // front: x across, height up
  const T = (q) => [q[0], q[2]]; // top: x across, front at the bottom
  const S = (q) => [q[2], q[1]]; // right side: front on the left
  const H = dims.H;
  const xs = bot.map((q) => q[0]);
  const ys = bot.map((q) => q[2]);
  const bx = [Math.min(...xs), Math.max(...xs)];
  const by = [Math.min(...ys), Math.max(...ys)];
  const corner = dims.corners || gens.filter((g, i) => g[0] === gens[(i + 1) % gens.length][0] || dims.sub === "round").filter((_, i, a) => dims.sub !== "round" || i % Math.max(1, Math.round(a.length / 16)) === 0);
  const topX = top.map((q) => q[0]);
  const topLbl = dims.topL ? `${fmt(dims.topL + t)} OUTSIDE` : `Ø${fmt(dims.d2 + t)} OD`;
  const roundLbl = (d) => `Ø${fmt(d + t)} OD`;
  const front = view(
    [hull2([...bot, ...top].map(F))],
    [],
    corner.map((g) => [F(g[0]), F(g[1])]),
    [
      { a: [bx[0], 0], b: [bx[1], 0], side: "below", text: dims.sub === "round" ? roundLbl(dims.D1) : `${fmt(dims.L + t)} OUTSIDE` },
      { a: [Math.min(...topX), H], b: [Math.max(...topX), H], side: "above", text: topLbl },
      { a: [bx[1], 0], b: [bx[1], H], side: "right", text: fmt(H) },
    ],
  );
  const topV = view(
    [close(bot.map(T)), close(top.map(T))],
    [],
    [...corner.map((g) => [T(g[0]), T(g[1])]), ...(dims.cutGens || []).map((g) => [T(g[0]), T(g[1])])],
    [
      { a: [bx[1], by[0]], b: [bx[1], by[1]], side: "right", text: dims.sub === "round" ? roundLbl(dims.D1) : `${fmt(dims.W + t)} OUTSIDE` },
      ...(dims.ox || dims.oy ? [{ kind: "note", at: [bx[0], by[1] + (by[1] - by[0]) * 0.1], text: `OFFSET X${fmt(dims.ox)} Y${fmt(dims.oy)}` }] : []),
    ],
  );
  const side = view([hull2([...bot, ...top].map(S))], [], corner.map((g) => [S(g[0]), S(g[1])]), [{ a: [by[1], 0], b: [by[1], H], side: "right", text: fmt(H) }]);
  const I = (q) => iso(q);
  const isoV = view([close(bot.map(I)), close(top.map(I)), ...corner.map((g) => [I(g[0]), I(g[1])])]);
  return { front, top: topV, side, iso: isoV };
}

/** All four views for a developed part. */
export function gaViews(kind, dims, t, { segments = 1, holes = [] } = {}) {
  if (kind === "cone") return shellViews(dims.r1, dims.r2, dims.H, t, segments);
  if (kind === "cylinder") return shellViews(dims.D / 2, dims.D / 2, dims.H, t, segments);
  if (kind === "bent") return bentViews(dims, holes);
  if (kind === "transition") return transitionViews(dims, t);
  return plateViews(dims.L, dims.W, t, holes, dims.outline);
}
