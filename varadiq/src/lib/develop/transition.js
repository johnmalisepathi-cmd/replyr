// Triangulated developments: square / rectangle to round transitions and
// eccentric (offset) cones, with the top centre offset in any direction.
//
// The surface is a ring of "generators" (straight lines from the bottom edge
// to the top edge). Neighbouring generators bound a flat facet (a triangle or
// a planar quad), and the facets are unfolded one after another into the flat
// pattern. Lines where neighbouring facets meet at an angle are ETCH lines:
// the press-brake lines with the bend angle at each.
//
// Plan coordinates (px, py); 3D points are [px, height, py] like the rest of
// the 3D code. All sizes are on the mean (centre-of-plate) line.

import { lineEdge, polyEdge } from "./geometry.js";

const deg = (r) => (r * 180) / Math.PI;
const rad = (d) => (d * Math.PI) / 180;
const s3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const x3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit3 = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const same3 = (a, b) => d3(a, b) < 1e-6;
const s2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
const x2 = (a, b) => a[0] * b[1] - a[1] * b[0];
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Seam choices: the user decides. Rectangle: middle of a side or a corner; round: any angle. */
export const RECT_SEAMS = [
  ["side1", "Middle of side 1 (front)"],
  ["side2", "Middle of side 2 (right)"],
  ["side3", "Middle of side 3 (back)"],
  ["side4", "Middle of side 4 (left)"],
  ["corner1", "Corner 1 (front right)"],
  ["corner2", "Corner 2 (back right)"],
  ["corner3", "Corner 3 (back left)"],
  ["corner4", "Corner 4 (front left)"],
];

/** The point at distance dP from P and dQ from Q, on side s (+1 left of P→Q, −1 right). */
function place(P, Q, dP, dQ, s) {
  const d = d2(P, Q);
  const u = [(Q[0] - P[0]) / d, (Q[1] - P[1]) / d];
  const a = (dP * dP - dQ * dQ + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, dP * dP - a * a));
  return [P[0] + a * u[0] - s * h * u[1], P[1] + a * u[1] + s * h * u[0]];
}
const sideOf = (P, Q, X) => Math.sign(x2(s2(Q, P), s2(X, P))) || 1;

/** Mean sizes and the ring of generators for the whole part (one loop, starting at the seam). */
export function transitionSurface(p) {
  const t = Number(p.thickness) || 0;
  const H = Number(p.height);
  const N = Math.max(2, Math.min(24, Math.round(Number(p.etchN) || 6)));
  const basis = p.basis || "mean";
  const adj = basis === "inside" ? t : basis === "outside" ? -t : 0;
  const d2m = Number(p.dSmall) + adj;
  const r = d2m / 2;
  const ox = Number(p.offsetX) || 0;
  const oy = Number(p.offsetY) || 0;
  const T = (phi) => [ox + r * Math.cos(phi), H, oy + r * Math.sin(phi)];
  if (!(H > 0 && (r > 0 || (p.top === "rect" && p.bottom !== "round")))) throw new Error(p.top === "rect" ? "Enter the height." : "Enter the round diameter and the height.");

  if (p.bottom === "round") {
    const D1 = Number(p.dLarge) + adj;
    if (!(D1 > 0)) throw new Error("Enter the bottom diameter.");
    const R = D1 / 2;
    const n = 4 * N;
    const seam = rad(Number(p.seamDeg) || 0);
    const gens = Array.from({ length: n }, (_, i) => {
      const phi = seam + (2 * Math.PI * i) / n;
      return [[R * Math.cos(phi), 0, R * Math.sin(phi)], T(phi)];
    });
    return { sub: "round", gens, H, D1, d2: d2m, ox, oy, N, seamLabel: `${Math.round(Number(p.seamDeg) || 0)}°` };
  }

  const L = Number(p.rectL) + adj;
  const W = Number(p.rectW) + adj;
  if (!(L > 0 && W > 0)) throw new Error("Enter the rectangle length and width.");
  if (p.top === "rect") return rectToRect(p, { L, W, H, adj, ox, oy, N });
  // Corners counter-clockwise from front-left; side k runs from corner k to k+1
  // and its flat triangle meets the circle where the circle faces that side.
  const C = [[-L / 2, 0, -W / 2], [L / 2, 0, -W / 2], [L / 2, 0, W / 2], [-L / 2, 0, W / 2]];
  const PHI = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
  const seam = p.seam || "side1";
  const sk = Number(seam.slice(-1)) - 1;
  const gens = [];
  for (let k = 0; k < 4; k++) {
    const a = C[k];
    const b = C[(k + 1) % 4];
    const apex = T(PHI[k]);
    gens.push({ g: [a, apex], seam: false });
    if (seam === `side${k + 1}`) gens.push({ g: [[(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2], apex], seam: true });
    gens.push({ g: [b, apex], seam: false });
    // corner fan at corner k+1 (between side k and side k+1)
    const fan = Array.from({ length: N - 1 }, (_, j) => PHI[k] + (Math.PI / 2) * ((j + 1) / N));
    if (seam === `corner${k + 1}` && N % 2) fan.splice(Math.floor(fan.length / 2) + 1, 0, PHI[k] + Math.PI / 4);
    fan.sort((x, y) => x - y).forEach((phi) => gens.push({ g: [b, T(phi)], seam: seam === `corner${k + 1}` && Math.abs(phi - (PHI[k] + Math.PI / 4)) < 1e-9 }));
  }
  // drop exact repeats (a fan's last line is the next side's first line)
  const ring = gens.filter((x, i) => {
    const y = gens[(i + 1) % gens.length];
    return !(same3(x.g[0], y.g[0]) && same3(x.g[1], y.g[1])) || x.seam;
  });
  let start = ring.findIndex((x) => x.seam);
  if (start < 0) start = 0;
  const rot = [...ring.slice(start), ...ring.slice(0, start)].map((x) => x.g);
  const name = RECT_SEAMS.find(([k]) => k === seam)?.[1] || seam;
  return { sub: L === W ? "square" : "rect", gens: rot, H, L, W, d2: d2m, ox, oy, N, seamLabel: name, sk };
}

/** Rectangle to rectangle (chutes, hoppers): corner lines plus mid-side lines, starting at the seam. */
function rectToRect(p, { L, W, H, adj, ox, oy, N }) {
  const l = Number(p.topL) + adj;
  const w = Number(p.topW) + adj;
  if (!(l > 0 && w > 0)) throw new Error("Enter the top length and width.");
  const C = [[-L / 2, 0, -W / 2], [L / 2, 0, -W / 2], [L / 2, 0, W / 2], [-L / 2, 0, W / 2]];
  const T = [[ox - l / 2, H, oy - w / 2], [ox + l / 2, H, oy - w / 2], [ox + l / 2, H, oy + w / 2], [ox - l / 2, H, oy + w / 2]];
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const seam = p.seam || "side1";
  const ring = [];
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    ring.push({ g: [C[k], T[k]], seam: seam === `corner${k === 0 ? 4 : k}` });
    // mid-side lines are flat (no bend); they let the part be split or seamed mid-side
    ring.push({ g: [mid(C[k], C[j]), mid(T[k], T[j])], seam: seam === `side${k + 1}` });
  }
  let start = ring.findIndex((x) => x.seam);
  if (start < 0) start = 1;
  const gens = [...ring.slice(start), ...ring.slice(0, start)].map((x) => x.g);
  const name = RECT_SEAMS.find(([k]) => k === seam)?.[1] || seam;
  const corners = C.map((c, k) => [c, T[k]]);
  return { sub: "rect2rect", gens, H, L, W, topL: l, topW: w, d2: null, ox, oy, N, seamLabel: name, corners };
}

const plane = (n, pt) => ({ n, d: dot3(n, pt) });
function meet3(a, b, c) {
  // point on three planes (Cramer's rule)
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const M = [a.n, b.n, c.n];
  const D = det(M);
  const col = (i) => M.map((r, k) => r.map((v, j) => (j === i ? [a.d, b.d, c.d][k] : v)));
  return [det(col(0)) / D, det(col(1)) / D, det(col(2)) / D];
}

export const FITUPS = [
  ["fb_between", "Front & back plates fit between the side plates"],
  ["sides_between", "Side plates fit between the front & back plates"],
  ["mitre", "Mitred corners (every plate to the outside corner)"],
];

/**
 * Four separate plates for a rectangle-to-rectangle transition, sized on the
 * OUTSIDE face. A plate that fits between its neighbours stops at their inside
 * face; a full plate runs to the outside corner.
 */
function rectPlates(p) {
  const t = Number(p.thickness) || 0;
  const basis = p.basis || "outside";
  const grow = basis === "inside" ? 2 * t : basis === "mean" ? t : 0;
  const L = Number(p.rectL) + grow;
  const W = Number(p.rectW) + grow;
  const l = Number(p.topL) + grow;
  const w = Number(p.topW) + grow;
  const H = Number(p.height);
  const ox = Number(p.offsetX) || 0;
  const oy = Number(p.offsetY) || 0;
  if (!(L > 0 && W > 0 && l > 0 && w > 0 && H > 0)) throw new Error("Enter both rectangle sizes and the height.");
  const C = [[-L / 2, 0, -W / 2], [L / 2, 0, -W / 2], [L / 2, 0, W / 2], [-L / 2, 0, W / 2]];
  const T = [[ox - l / 2, H, oy - w / 2], [ox + l / 2, H, oy - w / 2], [ox + l / 2, H, oy + w / 2], [ox - l / 2, H, oy + w / 2]];
  const centre = [ox / 2, H / 2, oy / 2];
  const outer = C.map((c, k) => {
    const j = (k + 1) % 4;
    let n = unit3(x3(s3(C[j], c), s3(T[k], c)));
    if (dot3(n, s3(c, centre)) < 0) n = [-n[0], -n[1], -n[2]];
    return plane(n, c);
  });
  const inner = outer.map((pl) => ({ n: pl.n, d: pl.d - t }));
  const fit = p.fitup || "fb_between";
  const between = (k) => (fit === "fb_between" ? k % 2 === 0 : fit === "sides_between" ? k % 2 === 1 : false);
  const floor = plane([0, 1, 0], [0, 0, 0]);
  const roof = plane([0, 1, 0], [0, H, 0]);
  const NAMES = ["Front plate (side 1)", "Right plate (side 2)", "Back plate (side 3)", "Left plate (side 4)"];
  const pieces = [0, 1, 2, 3].map((k) => {
    const prev = (k + 3) % 4;
    const next = (k + 1) % 4;
    const leftPl = between(k) ? inner[prev] : outer[prev];
    const rightPl = between(k) ? inner[next] : outer[next];
    const BL = meet3(outer[k], leftPl, floor);
    const BR = meet3(outer[k], rightPl, floor);
    const TR = meet3(outer[k], rightPl, roof);
    const TL = meet3(outer[k], leftPl, roof);
    const u = unit3(s3(BR, BL));
    const q = s3(TL, BL);
    const v = unit3(s3(q, u.map((x) => x * dot3(q, u))));
    const flat = (P) => [dot3(s3(P, BL), u), dot3(s3(P, BL), v)];
    let pts = [BL, BR, TR, TL].map(flat);
    const minX = Math.min(...pts.map((z) => z[0]));
    pts = pts.map(([x, y]) => [x - minX, y]);
    const cornerNo = (i) => (i === 0 ? 4 : i);
    return {
      name: NAMES[k],
      edges: [
        lineEdge("bottom", pts[0], pts[1], "Bottom end"),
        lineEdge("seamB", pts[1], pts[2], `Corner ${cornerNo(next)}`),
        lineEdge("top", pts[2], pts[3], "Top end"),
        lineEdge("seamA", pts[3], pts[0], `Corner ${cornerNo(k)}`),
      ],
      bendLines: [],
      etchLines: [],
      fit: between(k) ? "between" : "full",
    };
  });
  const slant = pieces.map((pc) => Math.max(...pc.edges.map((e) => Math.max(e.a?.[1] || 0, e.b?.[1] || 0))));
  const fitName = FITUPS.find(([k]) => k === fit)?.[1] || fit;
  return {
    kind: "transition",
    flatCut: true,
    pieces,
    facts: [
      ["Shape (outside sizes)", `${L.toFixed(0)} × ${W.toFixed(0)} → ${l.toFixed(0)} × ${w.toFixed(0)}`],
      ["Height", `${H} mm`],
      ["Top centre offset", `X ${ox} · Y ${oy} mm`],
      ["Made as", "4 separate plates, welded at the corners"],
      ["Corner fit-up", fitName],
      ["True length of each plate", slant.map((s) => s.toFixed(1)).join(" / ")],
    ],
    dims: { sub: "rect2rect", gens: C.map((c, k) => [c, T[k]]), corners: C.map((c, k) => [c, T[k]]), H, L: L - t, W: W - t, topL: l - t, topW: w - t, d2: null, ox, oy, segments: 4, cutGens: [], outside: true },
  };
}

/** Unit normal of the facet between generators g and h (pointing out of the part). */
function facetNormal(g, h, centre) {
  const pts = [g[0], h[0], h[1], g[1]].filter((q, i, a) => !same3(q, a[(i + 1) % a.length]));
  let n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
  }
  n = unit3(n);
  const mid = pts.reduce((s, q) => [s[0] + q[0] / pts.length, s[1] + q[1] / pts.length, s[2] + q[2] / pts.length], [0, 0, 0]);
  return dot3(n, s3(mid, centre)) < 0 ? [-n[0], -n[1], -n[2]] : n;
}

/** Unfolds generators g[0..m] (open strip) into flat bottom and top points. */
function unfold(gs, centre) {
  const b = [[0, 0]];
  const t = [[0, d3(gs[0][0], gs[0][1])]];
  let old = null;
  for (let i = 0; i < gs.length - 1; i++) {
    const [B0, T0] = gs[i];
    const [B1, T1] = gs[i + 1];
    const bi = b[i];
    const ti = t[i];
    const far = (P, Q) => (old ? -sideOf(P, Q, old) : 1);
    if (same3(B0, B1)) {
      t.push(place(bi, ti, d3(B0, T1), d3(T0, T1), far(bi, ti)));
      b.push(bi);
      old = ti;
    } else if (same3(T0, T1)) {
      b.push(place(bi, ti, d3(B0, B1), d3(T0, B1), far(bi, ti)));
      t.push(ti);
      old = bi;
    } else if (d3(B0, T1) <= d3(B1, T0)) {
      const tn = place(bi, ti, d3(B0, T1), d3(T0, T1), far(bi, ti));
      const bn = place(bi, tn, d3(B0, B1), d3(T1, B1), -sideOf(bi, tn, ti));
      t.push(tn);
      b.push(bn);
      old = bi;
    } else {
      const bn = place(bi, ti, d3(B0, B1), d3(T0, B1), far(bi, ti));
      const tn = place(bn, ti, d3(B1, T1), d3(T0, T1), -sideOf(bn, ti, bi));
      t.push(tn);
      b.push(bn);
      old = ti;
    }
  }
  // Make the drawing show the OUTSIDE face: compare the first facet's turn in 3D and 2D.
  const k = gs.findIndex((g, i) => i < gs.length - 1 && !(same3(g[0], gs[i + 1][0]) && same3(g[1], gs[i + 1][1])));
  const [B0, T0] = gs[k];
  const X3 = same3(gs[k][0], gs[k + 1][0]) ? gs[k + 1][1] : gs[k + 1][0];
  const X2 = same3(gs[k][0], gs[k + 1][0]) ? t[k + 1] : b[k + 1];
  const n3 = x3(s3(T0, B0), s3(X3, B0));
  const outward = dot3(n3, s3(B0, centre)) > 0;
  const ccw = x2(s2(t[k], b[k]), s2(X2, b[k])) > 0;
  if (outward !== ccw) {
    b.forEach((q) => (q[0] = -q[0]));
    t.forEach((q) => (q[0] = -q[0]));
  }
  return { b, t };
}

/** Turns a flat piece so the line joining its two seam ends (bottom) is level, top edge up. */
function level({ b, t }) {
  let v = s2(b[b.length - 1], b[0]);
  if (Math.hypot(...v) < 1) v = s2(t[t.length - 1], t[0]);
  let ang = -Math.atan2(v[1], v[0]);
  const rot = (q, a) => [q[0] * Math.cos(a) - q[1] * Math.sin(a), q[0] * Math.sin(a) + q[1] * Math.cos(a)];
  let B = b.map((q) => rot(q, ang));
  let T = t.map((q) => rot(q, ang));
  const my = (pts) => pts.reduce((s, q) => s + q[1], 0) / pts.length;
  if (my(T) < my(B)) {
    // half a turn keeps the outside face up and puts the top edge above
    B = B.map((q) => [-q[0], -q[1]]);
    T = T.map((q) => [-q[0], -q[1]]);
  }
  return { b: B, t: T };
}

const dedupe = (pts) => pts.filter((q, i) => i === 0 || d2(q, pts[i - 1]) > 1e-6);

export function developTransition(p) {
  if (p.bottom !== "round" && p.top === "rect" && p.build === "plates") return rectPlates(p);
  const s = transitionSurface(p);
  const { gens, H } = s;
  const n = gens.length;
  const centre = [s.ox / 2, H / 2, s.oy / 2];
  // Bend (etch) angle at each generator: the angle between the facets either side of it.
  const normals = gens.map((g, i) => facetNormal(g, gens[(i + 1) % n], centre));
  const bendAt = gens.map((_, i) => deg(Math.acos(Math.max(-1, Math.min(1, dot3(normals[(i - 1 + n) % n], normals[i]))))));

  // Split into segments at the generator nearest each equal share of the girth.
  const segs = Math.max(1, Math.min(8, Math.round(Number(p.segments) || 1)));
  const girth = gens.map((g, i) => {
    const h = gens[(i + 1) % n];
    return (d3(g[0], h[0]) + d3(g[1], h[1])) / 2;
  });
  const total = girth.reduce((a, b) => a + b, 0);
  const cuts = [0];
  for (let k = 1; k < segs; k++) {
    let acc = 0;
    let best = 0;
    let bestErr = Infinity;
    for (let i = 0; i < n; i++) {
      const err = Math.abs(acc - (total * k) / segs);
      if (err < bestErr && i > cuts[cuts.length - 1]) {
        bestErr = err;
        best = i;
      }
      acc += girth[i];
    }
    cuts.push(best);
  }
  cuts.push(n);

  const roundEnd = s.sub === "round" ? "Large end" : s.sub === "square" ? "Square end" : s.sub === "rect2rect" ? "Bottom end" : "Rectangle end";
  let etchNo = 0;
  const pieces = cuts.slice(0, -1).map((c0, k) => {
    const c1 = cuts[k + 1];
    const strip = Array.from({ length: c1 - c0 + 1 }, (_, j) => gens[(c0 + j) % n]);
    const { b, t } = level(unfold(strip, centre));
    // CCW loop: bottom → seam B → top (back) → seam A
    const area = (pts) => pts.reduce((a, q, i) => a + x2(q, pts[(i + 1) % pts.length]), 0) / 2;
    const fwd = area([...b, ...[...t].reverse()]) > 0;
    const B = dedupe(fwd ? b : [...b].reverse());
    const Tt = dedupe(fwd ? [...t].reverse() : t);
    const edges = [
      polyEdge("bottom", B, roundEnd),
      lineEdge("seamB", B[B.length - 1], Tt[0], "Seam"),
      polyEdge("top", Tt, s.sub === "rect2rect" ? "Top end" : "Round end"),
      lineEdge("seamA", Tt[Tt.length - 1], B[0], "Seam"),
    ];
    const etch = [];
    for (let j = 1; j < strip.length - 1; j++) {
      const ang = bendAt[(c0 + j) % n];
      if (ang < 0.05) continue;
      etchNo += 1;
      etch.push({ id: `E${etchNo}`, a: b[j], b: t[j], angle: ang, length: d2(b[j], t[j]), label: `E${etchNo} ${ang.toFixed(1)}°` });
    }
    return { name: segs > 1 ? `Segment ${k + 1} of ${segs}` : s.sub === "round" ? "Eccentric cone" : "Transition", edges, bendLines: [], etchLines: etch, etchKind: s.sub === "rect2rect" ? "bend" : "etch" };
  });

  const maxBend = Math.max(...pieces.flatMap((pc) => pc.etchLines.map((e) => e.angle)), 0);
  const what = s.sub === "round" ? `Ø${(+s.D1).toFixed(0)} → Ø${(+s.d2).toFixed(0)}` : s.sub === "rect2rect" ? `${(+s.L).toFixed(0)} × ${(+s.W).toFixed(0)} → ${(+s.topL).toFixed(0)} × ${(+s.topW).toFixed(0)}` : `${(+s.L).toFixed(0)} × ${(+s.W).toFixed(0)} → Ø${(+s.d2).toFixed(0)}`;
  return {
    kind: "transition",
    pieces,
    facts: [
      ["Shape (mean sizes)", what],
      ["Height", `${H} mm`],
      ["Top centre offset", `X ${s.ox} · Y ${s.oy} mm`],
      ["Seam", s.seamLabel],
      ...(s.sub === "rect2rect" ? [["Bend allowance", "Developed on the mean line (sharp corners); check against your press brake tooling"]] : []),
      s.sub === "rect2rect" ? ["Corner bends", `${pieces.reduce((a, pc) => a + pc.etchLines.length, 0)} (press brake)`] : ["Etch lines", `${pieces.reduce((a, pc) => a + pc.etchLines.length, 0)} (${s.N} per ${s.sub === "round" ? "quarter" : "corner"})`],
      ["Largest bend at an etch line", `${maxBend.toFixed(1)}°`],
    ],
    dims: { ...s, segments: segs, cutGens: cuts.slice(0, -1).map((c) => gens[c % n]) },
  };
}

/** Finished outside size of a transition (for dispatch and the GA). */
export function transitionEnvelope(dims, t) {
  const pts = dims.gens.flat();
  const xs = pts.map((q) => q[0]);
  const zs = pts.map((q) => q[2]);
  const add = dims.outside ? 0 : t;
  return { L: Math.max(...xs) - Math.min(...xs) + add, W: Math.max(...zs) - Math.min(...zs) + add, H: dims.H };
}
