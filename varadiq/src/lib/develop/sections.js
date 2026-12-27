// Section rolling: developed lengths, straight ends, splits and weights for
// rolled SHS, RHS, CHS, angles and flat bar.
//
// Lengths are developed on the neutral axis (the section's centroid line),
// which keeps its length when the section is rolled. Masses are calculated
// from the nominal dimensions at 7850 kg/m³ (hollow-section corners taken as
// outside radius 2t), so they can differ from a supplier's table by a few per cent.

export const STEEL = 7850;

export const TYPES = {
  SHS: { label: "SHS (square hollow)", stock: 8000 },
  RHS: { label: "RHS (rectangular hollow)", stock: 8000 },
  CHS: { label: "CHS (circular hollow / pipe)", stock: 6500 },
  EA: { label: "Equal angle", stock: 9000 },
  UA: { label: "Unequal angle", stock: 9000 },
  FB: { label: "Flat bar", stock: 6000 },
};

// Common Australian sizes: [d, b, t] in mm (CHS: [OD, t]; EA: [leg, t]; UA: [long, short, t]; FB: [width, t]).
const range = (dims, ts) => ts.map((t) => [...dims, t]);
export const SIZES = {
  SHS: [
    ...range([20, 20], [1.6, 2]), ...range([25, 25], [1.6, 2, 2.5, 3]), ...range([30, 30], [2, 3]), ...range([35, 35], [2, 3]),
    ...range([40, 40], [2, 2.5, 3, 4]), ...range([50, 50], [2, 2.5, 3, 4, 5, 6]), ...range([65, 65], [2.5, 3, 4, 5, 6]),
    ...range([75, 75], [2.5, 3, 3.5, 4, 5, 6]), ...range([89, 89], [3.5, 5, 6]), ...range([100, 100], [3, 4, 5, 6, 9]),
    ...range([125, 125], [4, 5, 6, 9]), ...range([150, 150], [5, 6, 9, 10]), ...range([200, 200], [5, 6, 9, 10, 12.5, 16]),
    ...range([250, 250], [6, 9, 10, 12.5, 16]), ...range([300, 300], [8, 10, 12.5, 16]),
  ],
  RHS: [
    ...range([50, 25], [1.6, 2, 2.5, 3]), ...range([65, 35], [2, 2.5, 3, 4]), ...range([75, 25], [1.6, 2, 2.5]),
    ...range([75, 50], [2, 2.5, 3, 4, 5, 6]), ...range([100, 50], [2, 2.5, 3, 3.5, 4, 5, 6]), ...range([125, 75], [3, 4, 5, 6]),
    ...range([150, 50], [3, 4, 5]), ...range([150, 100], [4, 5, 6, 9, 10]), ...range([200, 100], [4, 5, 6, 9, 10]),
    ...range([250, 150], [5, 6, 9, 10, 12.5, 16]), ...range([300, 200], [6, 8, 10, 12.5]),
  ],
  CHS: [
    ...range([26.9], [2.3, 2.6, 3.2]), ...range([33.7], [2, 2.6, 3.2, 4]), ...range([42.4], [2, 2.6, 3.2, 4]),
    ...range([48.3], [2.3, 2.9, 3.2, 4]), ...range([60.3], [2.3, 2.9, 3.6, 4.5]), ...range([76.1], [2.3, 3.2, 3.6, 4.5]),
    ...range([88.9], [2.6, 3.2, 4, 5, 5.5]), ...range([101.6], [3.2, 4, 5]), ...range([114.3], [3.2, 3.6, 4.5, 4.8, 5.4, 6]),
    ...range([139.7], [3, 3.5, 5.4, 6]), ...range([165.1], [3, 3.5, 5, 5.4, 6]), ...range([168.3], [6.4, 7.1]),
    ...range([219.1], [4.8, 6.4, 8.2]), ...range([273.1], [4.8, 6.4, 9.3]), ...range([323.9], [6.4, 9.5, 12.7]),
    ...range([355.6], [6.4, 9.5, 12.7]), ...range([406.4], [6.4, 9.5, 12.7]), ...range([457], [6.4, 9.5, 12.7]), ...range([508], [6.4, 9.5, 12.7]),
  ],
  EA: [
    ...range([25], [3, 5, 6]), ...range([30], [3, 5, 6]), ...range([40], [3, 5, 6]), ...range([45], [3, 5, 6]),
    ...range([50], [3, 5, 6, 8]), ...range([55], [5, 6]), ...range([65], [5, 6, 8, 10]), ...range([75], [5, 6, 8, 10]),
    ...range([90], [6, 7, 8, 10]), ...range([100], [6, 8, 10, 12]), ...range([125], [8, 10, 12, 16]),
    ...range([150], [10, 12, 16, 19]), ...range([200], [13, 16, 18, 20, 26]),
  ],
  UA: [
    ...range([65, 50], [5, 6, 8]), ...range([75, 50], [5, 6, 8]), ...range([100, 75], [6, 8, 10]),
    ...range([125, 75], [6, 8, 10, 12]), ...range([150, 90], [8, 10, 12, 16]), ...range([150, 100], [10, 12]),
  ],
  FB: [
    ...range([25], [3, 5, 6, 8, 10]), ...range([32], [5, 6, 8, 10]), ...range([40], [5, 6, 8, 10, 12]),
    ...range([50], [5, 6, 8, 10, 12, 16, 20, 25]), ...range([65], [6, 8, 10, 12, 16]), ...range([75], [6, 8, 10, 12, 16, 20, 25]),
    ...range([100], [6, 8, 10, 12, 16, 20, 25, 32]), ...range([130], [10, 12, 16, 20]), ...range([150], [6, 8, 10, 12, 16, 20, 25, 32]),
    ...range([200], [10, 12, 16, 20, 25]), ...range([250], [10, 12, 16, 20, 25]), ...range([300], [10, 12, 16, 20, 25]),
  ],
};

export function sizeLabel(type, s) {
  if (type === "CHS") return `${s[0]} x ${s[1]} CHS`;
  if (type === "EA") return `${s[0]} x ${s[0]} x ${s[1]} EA`;
  if (type === "FB") return `${s[0]} x ${s[1]} FB`;
  return `${s[0]} x ${s[1]} x ${s[2]} ${type}`;
}

/** Read a size typed or read off a drawing, e.g. "100x50x4 RHS", "75 x 6 EA". */
export function parseSize(type, text) {
  const n = String(text || "").match(/\d+(\.\d+)?/g)?.map(Number) || [];
  if (type === "CHS" || type === "FB") return n.length >= 2 ? [n[0], n[n.length - 1]] : null;
  if (type === "EA") return n.length >= 2 ? [n[0], n[n.length - 1]] : null;
  if (type === "SHS") return n.length >= 2 ? [n[0], n[0], n[n.length - 1]] : null;
  return n.length >= 3 ? [n[0], n[1], n[2]] : null;
}

/** Area (mm²) and the centroid / extent across the bend, for the chosen orientation. */
export function sectionProps(type, size, orient) {
  if (type === "CHS") {
    const [D, t] = size;
    return { area: Math.PI * (D - t) * t, depth: D, fromInside: D / 2, desc: `${D} OD` };
  }
  if (type === "FB") {
    const [w, t] = size;
    const depth = orient === "hard" ? w : t;
    return { area: w * t, depth, fromInside: depth / 2, desc: orient === "hard" ? "on edge (hard way)" : "flat (easy way)" };
  }
  if (type === "SHS" || type === "RHS") {
    const [d, b, t] = size;
    const ro = 2 * t;
    const ri = t;
    const area = 2 * t * (d + b - 2 * t) - (4 - Math.PI) * (ro * ro - ri * ri);
    const depth = type === "SHS" ? d : orient === "hard" ? Math.max(d, b) : Math.min(d, b);
    return { area, depth, fromInside: depth / 2, desc: type === "SHS" ? "" : orient === "hard" ? "hard way (long side across the bend)" : "easy way (short side across the bend)" };
  }
  // Angles. The leg lying in the plane of the curve is the radial leg; radius is
  // measured to the back of the other (axial) leg, the heel.
  const [a, b2, t] = type === "EA" ? [size[0], size[0], size[1]] : size;
  const radial = orient?.includes("short") ? Math.min(a, b2) : Math.max(a, b2);
  const axial = radial === Math.max(a, b2) ? Math.min(a, b2) : Math.max(a, b2);
  const area = t * (radial + axial - t);
  // centroid of the L measured along the radial leg from the heel
  const c = (radial * t * (radial / 2) + (axial - t) * t * (t / 2)) / area;
  const legIn = orient?.startsWith("in");
  // "Leg out": the radial leg points away from the centre, so the heel is on the inside.
  return { area, depth: radial, fromInside: legIn ? radial - c : c, centroid: c, desc: `${legIn ? "toe in (toe points to centre)" : "toe out (toe points away from centre)"}, ${radial} leg radial`, toe: legIn ? "TOE IN" : "TOE OUT" };
}

/**
 * Critical (minimum) internal radius: the tightest inside radius the section
 * can usually be rolled to without the wall buckling, the section going oval
 * or the toe of an angle wrinkling. Workshop guideline based on slenderness;
 * a roller's own capacity chart overrides it.
 * Returns { inside, neutral, factor, rule }.
 */
export function criticalRadius(type, size, orient) {
  const p = sectionProps(type, size, orient);
  let factor;
  let rule;
  if (type === "CHS") {
    const dt = size[0] / size[1];
    factor = dt <= 20 ? 3 : dt <= 40 ? 5 : 8;
    rule = `${factor} × OD (D/t = ${dt.toFixed(0)})`;
  } else if (type === "SHS" || type === "RHS") {
    const ht = p.depth / size[2];
    factor = ht <= 15 ? 5 : ht <= 25 ? 8 : 12;
    rule = `${factor} × depth across bend (h/t = ${ht.toFixed(0)})`;
  } else if (type === "FB") {
    factor = orient === "hard" ? 8 : 5;
    rule = orient === "hard" ? "8 × width (on edge)" : "5 × thickness (flat)";
  } else {
    const legIn = orient?.startsWith("in");
    factor = legIn ? 8 : 5;
    rule = `${factor} × radial leg (${legIn ? "toe in: toe in compression" : "toe out: toe in tension"})`;
  }
  const neutral = factor * p.depth;
  return { neutral, inside: Math.max(0, neutral - p.fromInside), factor, rule };
}

/** Radius and angle of an arc from its chord and rise (both to the same face). */
export function fromChordRise(chord, rise) {
  const c = Number(chord);
  const h = Number(rise);
  if (!(c > 0 && h > 0)) return null;
  const R = (c * c) / (8 * h) + h / 2;
  const angle = (2 * Math.asin(Math.min(1, c / 2 / R)) * 180) / Math.PI;
  return { R, angle: h > R ? 360 - angle : angle };
}

/**
 * Develop one rolled-section item.
 * item: { type, size, orient, radius, radiusTo ("inside" | "centre" | "outside"), angle, tail, cutTails, stock, qty, ring }
 */
export function developSection(item) {
  const p = sectionProps(item.type, item.size, item.orient);
  const R = Number(item.radius);
  const ang = item.ring ? 360 : Number(item.angle);
  if (!(R > 0)) throw new Error("Enter the radius.");
  if (!(ang > 0 && ang <= 360)) throw new Error("Enter an arc angle between 0 and 360°.");
  const toInside = item.radiusTo === "outside" ? R - p.depth : item.radiusTo === "centre" ? R - p.depth / 2 : R;
  if (toInside <= 0) throw new Error("The radius is smaller than the section depth.");
  const Rn = toInside + p.fromInside;
  const th = (ang * Math.PI) / 180;
  const developed = Rn * th;
  const tail = Number(item.tail) || 0;
  const usable = (Number(item.stock) || 0) - (item.cutTails ? 2 * tail : 0);
  if (usable <= 0) throw new Error("The stock length is shorter than the two straight ends.");
  const pieces = Math.max(1, Math.ceil(developed / usable - 1e-9));
  const arcEach = developed / pieces;
  const cutEach = arcEach + (item.cutTails ? 2 * tail : 0);
  const massPerM = (p.area / 1e6) * STEEL;
  const qty = Number(item.qty) || 1;
  const perStock = Math.max(1, Math.floor((Number(item.stock) || cutEach) / cutEach));
  const totalPieces = pieces * qty;
  const Ro = toInside + p.depth;
  const chord = (r) => 2 * r * Math.sin(Math.min(th, Math.PI) / 2);
  const rise = (r) => r * (1 - Math.cos(Math.min(th, 2 * Math.PI) / 2));
  return {
    p,
    Rin: toInside,
    Rn,
    Rout: Ro,
    angle: ang,
    developed,
    tail,
    pieces,
    arcEach,
    cutEach,
    joints: item.ring ? pieces : pieces - 1,
    massPerM,
    massEach: (massPerM * cutEach) / 1000,
    massFinished: (massPerM * developed) / 1000,
    totalMass: ((massPerM * cutEach) / 1000) * totalPieces,
    stockBars: Math.ceil(totalPieces / perStock),
    perStock,
    chordOut: ang < 360 ? chord(Ro) : null,
    riseOut: ang < 360 ? rise(Ro) : null,
    crit: (() => {
      const c = criticalRadius(item.type, item.size, item.orient);
      return { ...c, margin: toInside / (c.inside || 1), ok: toInside >= c.inside };
    })(),
  };
}

/** A sensible default straight end (unrollable flat) for each end, in mm. */
export function defaultTail(depth) {
  return Math.max(100, Math.ceil((1.5 * depth) / 10) * 10);
}

/**
 * Cross-section outline for drawing: u is measured outward from the inside
 * face of the roll (0 … depth), v across the section (centred on 0).
 * Returns { outer, inner } closed polygons (inner may be null).
 */
export function sectionOutline(type, size, orient) {
  const p = sectionProps(type, size, orient);
  const rect = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [u0, v0]];
  const circ = (cu, r, n = 40) => Array.from({ length: n + 1 }, (_, i) => [cu + r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
  if (type === "CHS") return { outer: circ(size[0] / 2, size[0] / 2), inner: circ(size[0] / 2, size[0] / 2 - size[1]) };
  if (type === "FB") {
    const across = orient === "hard" ? size[1] : size[0];
    return { outer: rect(0, p.depth, -across / 2, across / 2), inner: null };
  }
  if (type === "SHS" || type === "RHS") {
    const across = type === "SHS" ? size[1] : p.depth === Math.max(size[0], size[1]) ? Math.min(size[0], size[1]) : Math.max(size[0], size[1]);
    const t = size[2];
    return { outer: rect(0, p.depth, -across / 2, across / 2), inner: rect(t, p.depth - t, -across / 2 + t, across / 2 - t) };
  }
  const legs = type === "EA" ? [size[0], size[0]] : [size[0], size[1]];
  const t = type === "EA" ? size[1] : size[2];
  const R = p.depth;
  const A = R === Math.max(...legs) ? Math.min(...legs) : Math.max(...legs);
  const legIn = orient?.startsWith("in");
  const h = A / 2;
  // heel at u = 0 (toe out) or u = R (toe in); the axial leg sits at the heel.
  const pts = legIn
    ? [[0, -h], [R, -h], [R, h], [R - t, h], [R - t, -h + t], [0, -h + t], [0, -h]]
    : [[0, -h], [R, -h], [R, -h + t], [t, -h + t], [t, h], [0, h], [0, -h]];
  return { outer: pts, inner: null };
}
