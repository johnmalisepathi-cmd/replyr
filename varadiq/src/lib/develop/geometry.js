// Flat-pattern (development) engine for plate work: concentric cones,
// cylinders/shells, flat plates and press-brake bent plates. Pure maths, no
// UI, so it can be checked on its own. All lengths in millimetres, angles in
// degrees at the boundary and radians inside.
//
// A flat piece is a closed loop of edges, counter-clockwise (inside on the
// left). Each edge has an id so the user can click it and add "green"
// (extra allowance) to just that edge; the cut outline is the loop offset
// outwards by each edge's green, and the nominal outline is kept for marking.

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

export function edgeStart(e) {
  return e.kind === "line" ? e.a : polar(e.c, e.r, e.start);
}
export function edgeEnd(e) {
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
  return e.kind === "line" ? dist(e.a, e.b) : e.r * sweep(e);
}
/** Points along an edge (for drawing, area and the 3D/PDF preview). */
export function edgePoints(e, step = 4) {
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
function meet(e1, e2, near) {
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

/** Flat plate. p: { length, width }. */
export function developPlate(p) {
  const L = Number(p.length);
  const W = Number(p.width);
  if (!(L > 0 && W > 0)) throw new Error("Enter the length and width.");
  return { kind: "plate", pieces: [{ name: "Plate", edges: rect(L, W, ["e1", "e2", "e3", "e4"], ["Edge 1", "Edge 2", "Edge 3", "Edge 4"]), bendLines: [] }], facts: [["Size", `${L} × ${W} mm`]], dims: { L, W } };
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
    dims: { flatLength, width, bends, flats, T, R },
  };
}

export function develop(part) {
  if (part.shape === "cone") return developCone(part);
  if (part.shape === "cylinder") return developCylinder(part);
  if (part.shape === "bent_plate") return developBent(part);
  return developPlate(part);
}

/** Cut outline, area, cut length and weight of each piece, with green applied. */
export function finish(dev, green = {}, thickness, density) {
  const t = Number(thickness) || 0;
  return dev.pieces.map((pc, i) => {
    const g = green[i] || {};
    const cut = offsetLoop(pc.edges, g);
    const area = loopArea(cut);
    return {
      ...pc,
      green: g,
      cut,
      area,
      cutLength: cut.reduce((s, e) => s + edgeLength(e), 0),
      box: bbox(cut),
      weight: (area / 1e6) * (t / 1000) * density,
    };
  });
}
