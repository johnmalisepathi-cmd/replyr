// Flat-pattern (development) engine for plate work: concentric cones,
// cylinders/shells, flat plates and press-brake bent plates. Pure maths, no
// UI, so it can be checked on its own. All lengths in millimetres, angles in
// degrees at the boundary and radians inside.
//
// A flat piece is a closed loop of edges, counter-clockwise (inside on the
// left). Each edge has an id so the user can click it and add "green"
// (extra allowance) to just that edge; the cut outline is the loop offset
// outwards by each edge's green, and the nominal outline is kept for marking.

import { developTransition } from "./transition.js";

const TAU = Math.PI * 2;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const len = (a) => Math.hypot(a[0], a[1]);
const dist = (a, b) => len(sub(a, b));
const polar = (c, r, t) => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];

// ---------- edges ----------
const line = (id, a, b, label) => ({ kind: "line", id, a, b, label });
const arc = (id, c, r, start, end, ccw, label) => ({ kind: "arc", id, c, r, start, end, ccw, label });
// A free curve as a polyline (triangulated developments: transitions, eccentric cones).
const poly = (id, pts, label) => ({ kind: "poly", id, pts, label });
export const lineEdge = line;
export const polyEdge = poly;

export function edgeStart(e) {
  if (e.kind === "poly") return e.pts[0];
  return e.kind === "line" ? e.a : polar(e.c, e.r, e.start);
}
export function edgeEnd(e) {
  if (e.kind === "poly") return e.pts[e.pts.length - 1];
  return e.kind === "line" ? e.b : polar(e.c, e.r, e.end);
}
/** Sweep of an arc in radians (always positive). */
export function sweep(e) {
  let s = e.ccw ? e.end - e.start : e.start - e.end;
  while (s <= 0) s += TAU;
  while (s > TAU + 1e-9) s -= TAU;
  return s;
}
export function edgeLength(e) {
  if (e.kind === "poly") return e.pts.reduce((s, q, i) => (i ? s + dist(q, e.pts[i - 1]) : 0), 0);
  return e.kind === "line" ? dist(e.a, e.b) : e.r * sweep(e);
}
/** Points along an edge (for drawing, area and the 3D/PDF preview). */
export function edgePoints(e, step = 4) {
  if (e.kind === "poly") return e.pts;
  if (e.kind === "line") return [e.a, e.b];
  const sw = sweep(e);
  const n = Math.max(8, Math.ceil((e.r * sw) / step));
  const dir = e.ccw ? 1 : -1;
  return Array.from({ length: n + 1 }, (_, i) => polar(e.c, e.r, e.start + (dir * sw * i) / n));
}
export function loopPoints(edges, step) {
  const pts = [];
  edges.forEach((e) => pts.push(...edgePoints(e, step).slice(0, -1)));
  return pts;
}
export function loopArea(edges) {
  const p = loopPoints(edges, 1);
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}
export function bbox(edges) {
  const p = loopPoints(edges, 2);
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const b = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  return { ...b, w: b.maxX - b.minX, h: b.maxY - b.minY };
}

// ---------- offsetting (green) ----------
// Outward normal of a line in a CCW loop is to its right.
function offsetEdge(e, g) {
  if (!g) return { ...e };
  if (e.kind === "poly") {
    // move each point out along the average of its neighbouring segment normals
    const P = e.pts;
    const nrm = (a, b) => {
      const d = sub(b, a);
      return mul([d[1], -d[0]], 1 / (len(d) || 1));
    };
    return {
      ...e,
      pts: P.map((q, i) => {
        const n1 = i > 0 ? nrm(P[i - 1], q) : null;
        const n2 = i < P.length - 1 ? nrm(q, P[i + 1]) : null;
        let n = n1 && n2 ? add(n1, n2) : n1 || n2;
        const l = len(n) || 1;
        n = mul(n, 1 / l);
        const c = n1 && n2 ? Math.max(0.5, n[0] * n1[0] + n[1] * n1[1]) : 1; // keep the offset distance on corners
        return add(q, mul(n, g / c));
      }),
    };
  }
  if (e.kind === "line") {
    const d = sub(e.b, e.a);
    const n = mul([d[1], -d[0]], 1 / len(d));
    return { ...e, a: add(e.a, mul(n, g)), b: add(e.b, mul(n, g)) };
  }
  // CCW arc: inside is toward the centre, so outward grows the radius.
  return { ...e, r: e.r + (e.ccw ? g : -g) };
}

function lineLine(p, q) {
  const d1 = sub(p.b, p.a);
  const d2 = sub(q.b, q.a);
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((q.a[0] - p.a[0]) * d2[1] - (q.a[1] - p.a[1]) * d2[0]) / den;
  return add(p.a, mul(d1, t));
}
function lineCircle(l, c, r, near) {
  const d = sub(l.b, l.a);
  const f = sub(l.a, c);
  const A = d[0] ** 2 + d[1] ** 2;
  const B = 2 * (f[0] * d[0] + f[1] * d[1]);
  const C = f[0] ** 2 + f[1] ** 2 - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const pts = [(-B - s) / (2 * A), (-B + s) / (2 * A)].map((t) => add(l.a, mul(d, t)));
  return dist(pts[0], near) <= dist(pts[1], near) ? pts[0] : pts[1];
}
// The end segment of a polyline, as a line, for corner intersections.
const endLine = (e, atEnd) => (e.kind !== "poly" ? e : atEnd ? { kind: "line", a: e.pts[e.pts.length - 2], b: e.pts[e.pts.length - 1] } : { kind: "line", a: e.pts[0], b: e.pts[1] });
function meet(e1, e2, near) {
  if (e1.kind === "poly" || e2.kind === "poly") return meet(endLine(e1, true), endLine(e2, false), near);
  if (e1.kind === "line" && e2.kind === "line") return lineLine(e1, e2) || near;
  if (e1.kind === "line") return lineCircle(e1, e2.c, e2.r, near) || near;
  if (e2.kind === "line") return lineCircle(e2, e1.c, e1.r, near) || near;
  return near; // two arcs never meet at a corner in these shapes
}

/** The loop moved outwards by green[edge.id] on each edge (mm). */
export function offsetLoop(edges, green = {}) {
  const off = edges.map((e) => offsetEdge(e, Number(green[e.id]) || 0));
  const n = edges.length;
  const verts = off.map((e, i) => meet(off[(i - 1 + n) % n], e, edgeStart(edges[i])));
  return off.map((e, i) => {
    const a = verts[i];
    const b = verts[(i + 1) % n];
    if (e.kind === "line") return { ...e, a, b };
    if (e.kind === "poly") return { ...e, pts: [a, ...e.pts.slice(1, -1), b] };
    return { ...e, start: Math.atan2(a[1] - e.c[1], a[0] - e.c[0]), end: Math.atan2(b[1] - e.c[1], b[0] - e.c[0]) };
  });
}

// ---------- shapes ----------

/** Thickness measured across the axis for a wall at `alpha` from the axis. */
const horizontalT = (t, alpha) => t / Math.cos(alpha);

/** Converts a diameter to its mean (centre-of-plate) value. */
export function meanDiameter(d, basis, t, alpha = 0) {
  const th = horizontalT(t, alpha);
  if (basis === "inside") return d + th;
  if (basis === "outside") return d - th;
  return d;
}

/**
 * Concentric cone (frustum). p: { dLarge, dSmall, height, basis, thickness,
 * segments }. Developed on the mean diameters.
 */
export function developCone(p) {
  const t = Number(p.thickness) || 0;
  const H = Number(p.height);
  const half = Math.atan2(Math.abs(p.dLarge - p.dSmall) / 2, H); // half-angle from the axis (approx. from given diameters)
  const D1 = meanDiameter(Number(p.dLarge), p.basis, t, half);
  const D2 = meanDiameter(Number(p.dSmall), p.basis, t, half);
  if (!(D1 > 0 && D2 >= 0 && H > 0)) throw new Error("Enter the large diameter, small diameter and height.");
  if (Math.abs(D1 - D2) < 1e-6) return developCylinder({ ...p, diameter: p.dLarge });
  const r1 = Math.max(D1, D2) / 2;
  const r2 = Math.min(D1, D2) / 2;
  const slant = Math.hypot(H, r1 - r2);
  const R1 = (slant * r1) / (r1 - r2);
  const R2 = R1 - slant;
  const theta = (TAU * r1) / R1;
  const n = Math.max(1, Math.round(Number(p.segments) || 1));
  const each = theta / n;
  const c = [0, 0];
  const pieces = Array.from({ length: n }, (_, i) => {
    const a0 = -each / 2;
    const a1 = each / 2; // every segment drawn the same, centred on the x axis
    const edges = [
      arc("large", c, R1, a0, a1, true, "Large end"),
      line("seamB", polar(c, R1, a1), polar(c, R2, a1), "Seam"),
      arc("small", c, R2, a1, a0, false, "Small end"),
      line("seamA", polar(c, R2, a0), polar(c, R1, a0), "Seam"),
    ];
    return { name: n > 1 ? `Segment ${i + 1} of ${n}` : "Cone", edges, bendLines: [] };
  });
  return {
    kind: "cone",
    pieces,
    facts: [
      ["Mean diameters", `Ø${D1.toFixed(1)} / Ø${D2.toFixed(1)}`],
      ["Slant height", `${slant.toFixed(1)} mm`],
      ["Outer radius R1", `${R1.toFixed(1)} mm`],
      ["Inner radius R2", `${R2.toFixed(1)} mm`],
      ["Total included angle", `${deg(theta).toFixed(3)}°`],
      ...(n > 1 ? [["Angle per segment", `${deg(each).toFixed(3)}°`]] : []),
      ["Chord (large end, per piece)", `${(2 * R1 * Math.sin(each / 2)).toFixed(1)} mm`],
      ["Chord (small end, per piece)", `${(2 * R2 * Math.sin(each / 2)).toFixed(1)} mm`],
    ],
    dims: { D1, D2, slant, R1, R2, theta, each, r1, r2, H, half },
  };
}

/** Cylinder / shell. p: { diameter, height, basis, thickness, segments }. */
export function developCylinder(p) {
  const t = Number(p.thickness) || 0;
  const D = meanDiameter(Number(p.diameter), p.basis, t);
  const H = Number(p.height);
  if (!(D > 0 && H > 0)) throw new Error("Enter the diameter and height.");
  const n = Math.max(1, Math.round(Number(p.segments) || 1));
  const w = (Math.PI * D) / n;
  const pieces = Array.from({ length: n }, (_, i) => ({ name: n > 1 ? `Segment ${i + 1} of ${n}` : "Shell", edges: rect(w, H, ["bottom", "seamB", "top", "seamA"]), bendLines: [] }));
  return {
    kind: "cylinder",
    pieces,
    facts: [
      ["Mean diameter", `Ø${D.toFixed(1)}`],
      ["Mean circumference", `${(Math.PI * D).toFixed(1)} mm`],
      ["Piece size (before green)", `${w.toFixed(1)} × ${H.toFixed(1)} mm`],
    ],
    dims: { D, H, w },
  };
}

function rect(w, h, ids, labels = ["Bottom", "Seam", "Top", "Seam"]) {
  const A = [0, 0];
  const B = [w, 0];
  const C = [w, h];
  const D = [0, h];
  return [line(ids[0], A, B, labels[0]), line(ids[1], B, C, labels[1]), line(ids[2], C, D, labels[2]), line(ids[3], D, A, labels[3])];
}

/** "x,y; x,y; …" → [[x, y], …] (semicolons or new lines between points). */
export function parsePoints(text) {
  return String(text || "")
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.split(/[,\s]+/).map(Number))
    .filter((q) => q.length >= 2 && q.every((v) => Number.isFinite(v)))
    .map((q) => [q[0], q[1]]);
}

/** Outline of a flat plate: rectangle, trapezoid or any polygon, counter-clockwise, touching x = 0 and y = 0. */
export function plateOutline(p) {
  const kind = p.outline || "rect";
  if (kind === "trapezoid") {
    const B = Number(p.length);
    const T = Number(p.topLength);
    const H = Number(p.width);
    const off = Number(p.topOffset) || 0;
    if (!(B > 0 && T > 0 && H > 0)) throw new Error("Enter the bottom width, top width and height.");
    const x0 = (B - T) / 2 + off;
    const pts = [[0, 0], [B, 0], [x0 + T, H], [x0, H]];
    const minX = Math.min(...pts.map((q) => q[0]));
    return pts.map(([x, y]) => [x - minX, y]);
  }
  if (kind === "polygon") {
    let pts = parsePoints(p.points);
    pts = pts.filter((q, i) => i === 0 || dist(q, pts[i - 1]) > 1e-6);
    if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 1e-6) pts.pop();
    if (pts.length < 3) throw new Error("Enter at least 3 corner points, e.g. 0,0; 800,0; 600,900; 200,900");
    const a = pts.reduce((s, q, i) => s + q[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * q[1], 0);
    if (a < 0) pts.reverse();
    const minX = Math.min(...pts.map((q) => q[0]));
    const minY = Math.min(...pts.map((q) => q[1]));
    return pts.map(([x, y]) => [x - minX, y - minY]);
  }
  const L = Number(p.length);
  const W = Number(p.width);
  if (!(L > 0 && W > 0)) throw new Error("Enter the length and width.");
  return [[0, 0], [L, 0], [L, W], [0, W]];
}

const RECT_EDGE_NAMES = ["Bottom edge", "Right edge", "Top edge", "Left edge"];

/** Flat plate. p: { outline: rect | trapezoid | polygon, length, width, topLength, topOffset, points }. */
export function developPlate(p) {
  const pts = plateOutline(p);
  const n = pts.length;
  const names = n === 4 ? RECT_EDGE_NAMES : null;
  const edges = pts.map((a, i) => line(`e${i + 1}`, a, pts[(i + 1) % n], names ? names[i] : `Edge ${i + 1}`));
  const L = Math.max(...pts.map((q) => q[0]));
  const W = Math.max(...pts.map((q) => q[1]));
  const kind = p.outline || "rect";
  const r1 = (v) => Math.round(v * 10) / 10;
  const size = kind === "trapezoid" ? `${p.length} / ${p.topLength} × ${p.width} mm (trapezoid)` : kind === "polygon" ? `${n} sides, ${r1(L)} × ${r1(W)} mm overall` : `${L} × ${W} mm`;
  return { kind: "plate", pieces: [{ name: "Plate", edges, bendLines: [] }], facts: [["Size", size]], dims: { L, W, outline: pts } };
}

/** K-factor rule of thumb from the inside radius to thickness ratio (editable by the user). */
export function defaultK(R, t) {
  const q = R / t;
  if (q < 1) return 0.33;
  if (q < 3) return 0.4;
  return 0.45;
}

/**
 * Press-brake bent plate. p: { legs: [{ leg_mm, angle_deg, leg_basis }],
 * length (along the bend lines), thickness, insideRadius, k }.
 * angle_deg is the included angle as drawn (90 for a right angle).
 */
export function developBent(p) {
  const T = Number(p.thickness);
  const R = Number(p.insideRadius);
  const K = Number(p.k);
  const width = Number(p.length);
  const legs = (p.legs || []).map((l) => ({ ...l, leg_mm: Number(l.leg_mm) }));
  if (!(T > 0 && R >= 0 && K > 0 && width > 0 && legs.length >= 2 && legs.every((l) => l.leg_mm > 0))) throw new Error("Enter at least two legs, the length, thickness, inside radius and K-factor.");
  const bends = legs.slice(0, -1).map((l) => {
    const included = l.angle_deg == null || l.angle_deg === "" ? 90 : Number(l.angle_deg);
    const beta = rad(180 - included); // how far the plate is bent
    const ba = beta * (R + K * T);
    const ossb = l.leg_basis === "inside" ? Math.tan(beta / 2) * R : Math.tan(beta / 2) * (R + T);
    return { included, beta, ba, ossb, up: l.up !== false };
  });
  const flats = legs.map((l, i) => l.leg_mm - (i > 0 ? bends[i - 1].ossb : 0) - (i < bends.length ? bends[i].ossb : 0));
  if (flats.some((f) => f <= 0)) throw new Error("A leg is too short for this radius and thickness.");
  let x = 0;
  const bendLines = [];
  flats.forEach((f, i) => {
    x += f;
    if (i < bends.length) {
      bendLines.push({ x: x + bends[i].ba / 2, label: `${bends[i].up ? "UP" : "DOWN"} ${(180 - deg(bends[i].beta)).toFixed(0)}° R${R}` });
      x += bends[i].ba;
    }
  });
  const flatLength = x;
  const edges = rect(flatLength, width, ["e1", "e2", "e3", "e4"], ["Edge 1", "End", "Edge 2", "End"]);
  return {
    kind: "bent",
    pieces: [{ name: "Flat pattern", edges, bendLines: bendLines.map((b) => ({ ...b, a: [b.x, 0], b: [b.x, width] })) }],
    facts: [
      ["Flat size (before green)", `${flatLength.toFixed(1)} × ${width.toFixed(1)} mm`],
      ["Bends", `${bends.length} × R${R} (K ${K})`],
      ...bends.map((b, i) => [`Bend ${i + 1}`, `${(180 - deg(b.beta)).toFixed(0)}° · allowance ${b.ba.toFixed(2)} mm`]),
    ],
    dims: { flatLength, width, bends, flats, T, R, legs },
  };
}

export function develop(part) {
  if (part.shape === "transition") return developTransition(part);
  if (part.shape === "cone") return developCone(part);
  if (part.shape === "cylinder") return developCylinder(part);
  if (part.shape === "bent_plate") return developBent(part);
  return developPlate(part);
}

// ---------- holes and slots ----------
// A hole is { id: "H1", kind: "round" | "slot", d, length (slot overall), vertical (slot direction), x, y },
// with x, y measured from the bottom-left corner of the flat pattern (before green).

/** The closed outline of a hole or slot, centred at (cx, cy). */
export function holeEdges(h, cx, cy) {
  const r = Number(h.d) / 2;
  if (!(r > 0)) return [];
  if (h.kind === "rect") {
    // rectangular opening: length across (X), d up (Y), optional corner radius r
    const hw = (Number(h.length) || 0) / 2;
    const hh = r;
    if (!(hw > 0)) return [];
    const cr = Math.max(0, Math.min(Number(h.r) || 0, hw, hh));
    const A = [cx - hw, cy - hh];
    const B = [cx + hw, cy - hh];
    const C = [cx + hw, cy + hh];
    const D = [cx - hw, cy + hh];
    if (!cr) return [line(h.id, A, B, h.id), line(h.id, B, C, h.id), line(h.id, C, D, h.id), line(h.id, D, A, h.id)];
    return [
      line(h.id, [A[0] + cr, A[1]], [B[0] - cr, B[1]], h.id),
      arc(h.id, [B[0] - cr, B[1] + cr], cr, -Math.PI / 2, 0, true, h.id),
      line(h.id, [B[0], B[1] + cr], [C[0], C[1] - cr], h.id),
      arc(h.id, [C[0] - cr, C[1] - cr], cr, 0, Math.PI / 2, true, h.id),
      line(h.id, [C[0] - cr, C[1]], [D[0] + cr, D[1]], h.id),
      arc(h.id, [D[0] + cr, D[1] - cr], cr, Math.PI / 2, Math.PI, true, h.id),
      line(h.id, [D[0], D[1] - cr], [A[0], A[1] + cr], h.id),
      arc(h.id, [A[0] + cr, A[1] + cr], cr, Math.PI, (3 * Math.PI) / 2, true, h.id),
    ];
  }
  const L = Number(h.length) || 0;
  if (h.kind !== "slot" || L <= 2 * r) return [arc(h.id, [cx, cy], r, 0, TAU, true, h.id)];
  const half = (L - 2 * r) / 2;
  const u = h.vertical ? [0, 1] : [1, 0];
  const n = [-u[1], u[0]];
  const c1 = [cx - u[0] * half, cy - u[1] * half];
  const c2 = [cx + u[0] * half, cy + u[1] * half];
  const a = Math.atan2(u[1], u[0]);
  return [
    line(h.id, add(c1, mul(n, -r)), add(c2, mul(n, -r)), h.id),
    arc(h.id, c2, r, a - Math.PI / 2, a + Math.PI / 2, true, h.id),
    line(h.id, add(c2, mul(n, r)), add(c1, mul(n, r)), h.id),
    arc(h.id, c1, r, a + Math.PI / 2, a + (3 * Math.PI) / 2, true, h.id),
  ];
}
export function holeArea(h) {
  const r = Number(h.d) / 2;
  const L = Number(h.length) || 0;
  if (h.kind === "rect") {
    const cr = Math.max(0, Math.min(Number(h.r) || 0, L / 2, r));
    return L * 2 * r - (4 - Math.PI) * cr * cr;
  }
  return h.kind === "slot" && L > 2 * r ? Math.PI * r * r + 2 * r * (L - 2 * r) : Math.PI * r * r;
}
export const holeLabel = (h) => h.kind === "rect" ? `${h.length} x ${h.d} opening${Number(h.r) ? ` R${h.r}` : ""}` : (h.kind === "slot" && Number(h.length) > Number(h.d) ? `${h.d} x ${h.length} slot${h.vertical ? " (vert.)" : ""}` : `Ø${h.d}`);

// ---------- symmetry ----------
const near = (a, b, tol = 0.5) => Math.abs(Number(a) - Number(b)) <= tol;

/**
 * Whether a flat piece looks the same when turned over, so the operator can't
 * load it the wrong way. Checks the green on opposite edges, the holes and
 * the bend-line positions about the vertical and horizontal centre lines.
 * Returns { symmetric, about: "vertical" | "horizontal" | "both" | null }.
 */
export function symmetry(piece, kind) {
  const g = (id) => Number(piece.green?.[id]) || 0;
  const ids = piece.edges.map((e) => e.id);
  const W = piece.nominal.w;
  const H = piece.nominal.h;
  const holes = piece.holes || [];
  const sameHoles = (mirror) => holes.every((h) => holes.some((o) => near(o.d, h.d) && near(o.length || 0, h.length || 0) && !!o.vertical === !!h.vertical && o.kind === h.kind && mirror(h, o)));
  const bendsMirror = (piece.bendLines || []).every((b) => (piece.bendLines || []).some((o) => near(o.x, W - b.x)));
  let vertical;
  let horizontal;
  if (kind === "transition") {
    // Turned over about the vertical centre line, the outline must land on itself.
    const pts = loopPoints(piece.edges, 20);
    const cx = (piece.nominal.minX + piece.nominal.maxX) / 2;
    const segDist = (q, a, b) => {
      const d = sub(b, a);
      const l2 = d[0] ** 2 + d[1] ** 2 || 1;
      const k = Math.max(0, Math.min(1, ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l2));
      return dist(q, add(a, mul(d, k)));
    };
    const onLoop = (q) => pts.some((a, i) => segDist(q, a, pts[(i + 1) % pts.length]) < 1);
    const fits = pts.every(([x, y]) => onLoop([2 * cx - x, y]));
    vertical = fits && near(g("seamA"), g("seamB")) && holes.length === 0;
    horizontal = false;
  } else if (kind === "cone") {
    // A cone segment can only be turned over about its centre radial line.
    vertical = near(g("seamA"), g("seamB")) && holes.length === 0;
    horizontal = false;
  } else if (kind === "plate") {
    // Any outline: turned over about a centre line, the outline, the green and the holes must land on themselves.
    const b = piece.nominal;
    const mids = piece.edges.map((e) => {
      const q = edgePoints(e, 4);
      return [(q[0][0] + q[q.length - 1][0]) / 2, (q[0][1] + q[q.length - 1][1]) / 2];
    });
    const pts = loopPoints(piece.edges, 8);
    const segDist = (q, a, c) => {
      const d = sub(c, a);
      const l2 = d[0] ** 2 + d[1] ** 2 || 1;
      const k = Math.max(0, Math.min(1, ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l2));
      return dist(q, add(a, mul(d, k)));
    };
    const onLoop = (q) => pts.some((a, i) => segDist(q, a, pts[(i + 1) % pts.length]) < 1);
    const mirrorOk = (m) =>
      pts.every((q) => onLoop(m(q))) &&
      piece.edges.every((e, i) => {
        const j = mids.findIndex((q) => dist(q, m(mids[i])) < 1);
        return j >= 0 && near(g(e.id), g(piece.edges[j].id));
      });
    vertical = mirrorOk((q) => [b.minX + b.maxX - q[0], q[1]]) && sameHoles((h, o) => near(o.x, W - h.x) && near(o.y, h.y));
    horizontal = mirrorOk((q) => [q[0], b.minY + b.maxY - q[1]]) && sameHoles((h, o) => near(o.y, H - h.y) && near(o.x, h.x));
  } else {
    const [bottom, right, top, left] = ids;
    vertical = near(g(left), g(right)) && bendsMirror && sameHoles((h, o) => near(o.x, W - h.x) && near(o.y, h.y));
    horizontal = near(g(top), g(bottom)) && sameHoles((h, o) => near(o.y, H - h.y) && near(o.x, h.x));
  }
  return { symmetric: vertical || horizontal, about: vertical && horizontal ? "both" : vertical ? "vertical" : horizontal ? "horizontal" : null };
}

/**
 * Cut outline, holes, area, cut length and weight of each piece, with green
 * applied. holes apply to single-piece parts (flat, bent, one-piece shell).
 */
export function finish(dev, green = {}, thickness, density, holes = []) {
  const t = Number(thickness) || 0;
  return dev.pieces.map((pc, i) => {
    const g = green[i] || {};
    const cut = offsetLoop(pc.edges, g);
    const nominal = bbox(pc.edges);
    const hs = dev.pieces.length === 1 ? holes.filter((h) => Number(h.d) > 0) : [];
    const holeCuts = hs.map((h) => ({ ...h, edges: holeEdges(h, nominal.minX + Number(h.x), nominal.minY + Number(h.y)) }));
    const area = loopArea(cut) - hs.reduce((s, h) => s + holeArea(h), 0);
    const piece = {
      ...pc,
      green: g,
      cut,
      nominal,
      holes: holeCuts,
      area,
      cutLength: cut.reduce((s, e) => s + edgeLength(e), 0) + holeCuts.reduce((s, h) => s + h.edges.reduce((q, e) => q + edgeLength(e), 0), 0),
      box: bbox(cut),
      weight: (area / 1e6) * (t / 1000) * density,
    };
    return { ...piece, sym: symmetry(piece, dev.kind) };
  });
}
