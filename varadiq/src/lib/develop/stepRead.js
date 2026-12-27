// Reads a STEP model (3D CAD) and sorts each solid into a part VaradIQ can
// make: flat plate (outline, holes, slots, openings), bent plate (legs, bend
// angles, inside radius), cone or cylinder shell. Sizes come straight from the
// model, so there is nothing to misread. Identical solids become one part with
// a quantity. Everything runs in the browser: the file is never uploaded.
//
// The STEP file is meshed by occt-import-js (OpenCascade, LGPL-2.1), loaded
// only when a STEP file is opened.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => mul(a, 1 / (len(a) || 1));
const r1 = (v) => Math.round(v * 10) / 10;
const r05 = (v) => Math.round(v * 2) / 2;
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Load the STEP reader (browser) and mesh the file. */
export async function meshStep(bytes) {
  const [{ default: occtimportjs }, { default: wasmUrl }] = await Promise.all([import("occt-import-js"), import("occt-import-js/dist/occt-import-js.wasm?url")]);
  const occt = await occtimportjs({ locateFile: () => wasmUrl });
  return meshWith(occt, bytes);
}

export function meshWith(occt, bytes) {
  const r = occt.ReadStepFile(bytes, { linearUnit: "millimeter", linearDeflectionType: "absolute_value", linearDeflection: 0.1, angularDeflection: 0.1 });
  if (!r || !r.success) throw new Error("That STEP file couldn't be opened. Export it again as STEP AP214 or AP242.");
  return r;
}

// ---------- mesh helpers ----------
function faceData(m) {
  const P = m.attributes.position.array;
  const I = m.index.array;
  const v = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
  const tris = [];
  for (let k = 0; k < I.length; k += 3) {
    const a = v(I[k]);
    const b = v(I[k + 1]);
    const c = v(I[k + 2]);
    const n = cross(sub(b, a), sub(c, a));
    tris.push({ a, b, c, n: unit(n), area: len(n) / 2, ia: I[k], ib: I[k + 1], ic: I[k + 2] });
  }
  const groups = (m.brep_faces && m.brep_faces.length ? m.brep_faces : [{ first: 0, last: tris.length - 1 }]).map((f) => tris.slice(f.first, f.last + 1));
  const raw = groups.map((ts) => {
    const area = ts.reduce((s, t) => s + t.area, 0);
    const n = unit(ts.reduce((s, t) => add(s, mul(t.n, t.area)), [0, 0, 0]));
    const planar = ts.length > 0 && ts.every((t) => dot(t.n, n) > 0.9995);
    return { tris: ts, area, n, planar, p0: ts[0]?.a || [0, 0, 0] };
  });
  // CAD often splits one flat face into several (after a union): join faces on the same plane
  const faces = [];
  raw.forEach((f) => {
    const g = f.planar && faces.find((h) => h.planar && dot(h.n, f.n) > 0.99999 && Math.abs(dot(sub(f.p0, h.p0), h.n)) < 0.01);
    if (g) {
      g.tris = g.tris.concat(f.tris);
      g.area += f.area;
    } else faces.push({ ...f });
  });
  const volume = Math.abs(tris.reduce((s, t) => s + dot(t.a, cross(t.b, t.c)), 0) / 6);
  return { tris, faces, volume, P, v };
}

/** Boundary loops of a set of triangles (edges used once), in 2D via the basis (u, w) about origin o. */
function boundaryLoops(tris, o, u, w) {
  const key = (p) => p.map((x) => Math.round(x * 1000)).join(",");
  const count = new Map();
  const pts = new Map();
  tris.forEach((t) =>
    [[t.a, t.b], [t.b, t.c], [t.c, t.a]].forEach(([p, q]) => {
      const kp = key(p);
      const kq = key(q);
      pts.set(kp, p);
      pts.set(kq, q);
      const k = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
      const e = count.get(k);
      if (e) e.n++;
      else count.set(k, { n: 1, from: kp, to: kq });
    }),
  );
  const next = new Map();
  count.forEach((e) => e.n === 1 && next.set(e.from, e.to));
  const loops = [];
  const seen = new Set();
  next.forEach((_, start) => {
    if (seen.has(start)) return;
    const loop = [];
    let k = start;
    while (k && !seen.has(k)) {
      seen.add(k);
      const p = sub(pts.get(k), o);
      loop.push([dot(p, u), dot(p, w)]);
      k = next.get(k);
    }
    if (loop.length >= 3) loops.push(loop);
  });
  return loops;
}

const area2 = (loop) => loop.reduce((s, p, i) => s + p[0] * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * p[1], 0) / 2;

/** Drop points where the outline carries straight on (within tol degrees). */
function simplify(loop, tolDeg = 0.3) {
  let pts = loop.filter((p, i) => d2(p, loop[(i + 1) % loop.length]) > 1e-4);
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length];
      const b = pts[i];
      const c = pts[(i + 1) % pts.length];
      const t1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const t2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
      let dt = Math.abs(t2 - t1);
      if (dt > Math.PI) dt = 2 * Math.PI - dt;
      if ((dt * 180) / Math.PI < tolDeg) {
        pts.splice(i, 1);
        changed = true;
        i--;
      }
    }
  }
  return pts;
}

function circleOf(loop) {
  const c = [loop.reduce((s, p) => s + p[0], 0) / loop.length, loop.reduce((s, p) => s + p[1], 0) / loop.length];
  const rs = loop.map((p) => d2(p, c));
  const mean = rs.reduce((s, r) => s + r, 0) / rs.length;
  return { c, r: mean, round: loop.length >= 8 && (Math.max(...rs) - Math.min(...rs)) / mean < 0.01 };
}

// ---------- flat plate ----------
function flatPlate(fd, t, F) {
  const n = F.n;
  const any = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  let u = unit(cross(n, any));
  let w = cross(n, u);
  let loops = boundaryLoops(F.tris, F.p0, u, w);
  if (!loops.length) return null;
  loops.sort((a, b) => Math.abs(area2(b)) - Math.abs(area2(a)));
  let outer = simplify(loops[0]);
  if (area2(outer) < 0) outer.reverse();
  // lay the plate on the edge that gives the smallest box (the longer edge on a tie),
  // so a trapezoid sits on its base and a rectangle runs along X
  let best = Infinity;
  let bi = 0;
  outer.forEach((p, i) => {
    const q = outer[(i + 1) % outer.length];
    const l = d2(p, q);
    if (l < 1) return;
    const ux = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    const xs = outer.map((z) => z[0] * ux[0] + z[1] * ux[1]);
    const ys = outer.map((z) => -z[0] * ux[1] + z[1] * ux[0]);
    const score = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * (1 - 1e-4 * Math.min(1, l / 1e4)) - l * 1e-6;
    if (score < best - 1e-3) {
      best = score;
      bi = i;
    }
  });
  const A = outer[bi];
  const B = outer[(bi + 1) % outer.length];
  const ang = Math.atan2(B[1] - A[1], B[0] - A[0]);
  const rot = ([x, y]) => [Math.cos(-ang) * (x - A[0]) - Math.sin(-ang) * (y - A[1]), Math.sin(-ang) * (x - A[0]) + Math.cos(-ang) * (y - A[1])];
  let all = loops.map((l) => l.map(rot));
  outer = simplify(all[0]);
  if (area2(outer) < 0) outer.reverse();
  const minX = Math.min(...outer.map((p) => p[0]));
  const minY = Math.min(...outer.map((p) => p[1]));
  const sh = ([x, y]) => [x - minX, y - minY];
  outer = outer.map(sh);
  all = all.map((l) => l.map(sh));
  const L = Math.max(...outer.map((p) => p[0]));
  const W = Math.max(...outer.map((p) => p[1]));
  if (t > 0.3 * Math.min(L, W)) return null; // a thick ring or block, not a plate
  // the plate should sit above its base edge
  if (outer.filter((p) => Math.abs(p[1]) < 0.05).length < 2) {
    const flipY = ([x, y]) => [x, W - y];
    outer = outer.map(flipY).reverse();
    all = all.map((l) => l.map(flipY));
  }
  // start the outline at the bottom-left corner of its base edge
  const s0 = outer.reduce((bi2, p, i) => (Math.abs(p[1]) < 0.05 && (bi2 < 0 || p[0] < outer[bi2][0]) ? i : bi2), -1);
  if (s0 > 0) outer = [...outer.slice(s0), ...outer.slice(0, s0)];
  const warn = [];
  const holes = all.slice(1).map((l) => {
    const c = circleOf(l);
    if (c.round) return { diameter_mm: r1(2 * c.r), slot_length_mm: null, opening_width_mm: null, x_mm: r1(c.c[0]), y_mm: r1(c.c[1]) };
    const xs = l.map((p) => p[0]);
    const ys = l.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs);
    const bh = Math.max(...ys) - Math.min(...ys);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    const a = Math.abs(area2(l));
    const s = simplify(l, 0.3);
    if (s.length === 4 && Math.abs(a - bw * bh) / (bw * bh) < 0.01) return { diameter_mm: r1(bh), slot_length_mm: null, opening_width_mm: r1(bw), x_mm: r1(cx), y_mm: r1(cy) };
    const r = Math.min(bw, bh) / 2;
    const Ls = Math.max(bw, bh);
    if (Math.abs(a - (Math.PI * r * r + 2 * r * (Ls - 2 * r))) / a < 0.01) return { diameter_mm: r1(2 * r), slot_length_mm: r1(Ls), opening_width_mm: null, x_mm: r1(cx), y_mm: r1(cy), vertical: bh > bw };
    // rectangle with rounded corners
    for (const cr of [Math.min(bw, bh) / 2]) {
      const k = (bw * bh - a) / (4 - Math.PI);
      if (k > 0 && Math.sqrt(k) < cr) return { diameter_mm: r1(bh), slot_length_mm: null, opening_width_mm: r1(bw), corner_r: r05(Math.sqrt(k)), x_mm: r1(cx), y_mm: r1(cy) };
    }
    warn.push(`a cut-out at ${r1(cx)}, ${r1(cy)} is not a hole, slot or rectangle; it is shown as a ${r1(bw)} × ${r1(bh)} opening, so check it`);
    return { diameter_mm: r1(bh), slot_length_mm: null, opening_width_mm: r1(bw), x_mm: r1(cx), y_mm: r1(cy) };
  });
  const right = (i) => {
    const a = outer[(i - 1 + 4) % 4];
    const b = outer[i];
    const c = outer[(i + 1) % 4];
    const v1 = [a[0] - b[0], a[1] - b[1]];
    const v2 = [c[0] - b[0], c[1] - b[1]];
    return Math.abs(v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2)) < 0.002;
  };
  let shape;
  if (outer.length === 4 && [0, 1, 2, 3].every(right)) shape = { plate_outline: "rect", length_mm: r1(L), width_mm: r1(W) };
  else if (outer.length === 4 && Math.abs(outer[0][1]) < 0.05 && Math.abs(outer[1][1]) < 0.05 && Math.abs(outer[2][1] - outer[3][1]) < 0.05) {
    const B0 = outer[1][0] - outer[0][0];
    const T0 = outer[2][0] - outer[3][0];
    shape = { plate_outline: "trapezoid", length_mm: r1(B0), top_length_mm: r1(T0), width_mm: r1(W), top_offset_mm: r1(outer[3][0] - outer[0][0] - (B0 - T0) / 2) };
    // plateOutline shifts the bottom-left to x = 0, so holes must move with it
    const shift = Math.min(0, outer[3][0]) - Math.min(...outer.map((p) => p[0]));
    if (shift) holes.forEach((h) => (h.x_mm = r1(h.x_mm - shift)));
  } else shape = { plate_outline: "polygon", corner_points: outer.map((p) => `${r1(p[0])},${r1(p[1])}`).join("; "), length_mm: r1(L), width_mm: r1(W) };
  return { shape: "flat_plate", thickness_mm: t, ...shape, holes, warn };
}

// ---------- extruded bent plate ----------
function bentPlate(fd, t) {
  const planes = fd.faces.filter((f) => f.planar && f.area > 1);
  for (let i = 0; i < planes.length; i++) {
    for (let j = i + 1; j < planes.length; j++) {
      const a = planes[i];
      const b = planes[j];
      if (dot(a.n, b.n) > -0.9999 || Math.abs(a.area - b.area) / a.area > 0.01) continue;
      const Lx = Math.abs(dot(sub(b.p0, a.p0), a.n));
      if (Lx < 1) continue;
      const ratio = fd.volume / (a.area * Lx);
      if (ratio < 0.85 || ratio > 1.01) continue;
      const d = a.n;
      // leg faces: planar, parallel to the extrusion; each projects to a line in the section
      const any = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      const u = unit(cross(d, any));
      const w = cross(d, u);
      const P2 = (p) => [dot(sub(p, a.p0), u), dot(sub(p, a.p0), w)];
      const side = fd.faces
        .filter((f) => f.planar && Math.abs(dot(f.n, d)) < 1e-3)
        .map((f) => {
          const n2 = [dot(f.n, u), dot(f.n, w)];
          const dir = [-n2[1], n2[0]];
          const ps = f.tris.flatMap((tt) => [tt.a, tt.b, tt.c]).map(P2);
          const s = ps.map((p) => p[0] * dir[0] + p[1] * dir[1]);
          const off = ps[0][0] * n2[0] + ps[0][1] * n2[1];
          return { n2, dir, off, s0: Math.min(...s), s1: Math.max(...s), width: Math.max(...s) - Math.min(...s) };
        });
      // pair opposite faces a thickness apart: each pair is one flat leg
      const used = new Set();
      const legs = [];
      let T = null;
      side.forEach((f, k) => {
        if (used.has(k)) return;
        const m = side.findIndex((g, q) => q !== k && !used.has(q) && g.n2[0] * f.n2[0] + g.n2[1] * f.n2[1] < -0.9999 && Math.abs(-g.off - f.off) > 0.3 && Math.abs(Math.abs(g.off + f.off) - (T ?? Math.abs(g.off + f.off))) < 0.05);
        if (m < 0) return;
        const g = side[m];
        const th = Math.abs(g.off + f.off);
        if (f.width < th * 0.8 && g.width < th * 0.8) return;
        T = T ?? th;
        used.add(k);
        used.add(m);
        // mid-plane line of the leg
        const mid = (f.off - th / 2) * 1;
        const n2 = f.n2;
        const o = [n2[0] * mid, n2[1] * mid];
        const s0 = Math.min(f.s0, -g.s1);
        const s1 = Math.max(f.s1, -g.s0);
        legs.push({ n2, dir: f.dir, o, faces: [f, g], ends: [[o[0] + f.dir[0] * f.s0, o[1] + f.dir[1] * f.s0], [o[0] + f.dir[0] * f.s1, o[1] + f.dir[1] * f.s1]], s: [s0, s1] });
      });
      if (legs.length < 2 || !T) continue;
      // chain the legs: consecutive legs have the closest ends
      const order = [0];
      const flip = [false];
      const left = new Set(legs.map((_, k) => k).slice(1));
      const endOf = (k, f, which) => legs[k].ends[f ? 1 - which : which];
      // find a free end: start from the leg whose end 0 or 1 is farthest from all others
      const nearest = (p, skip) => Math.min(...legs.flatMap((l, k) => (k === skip ? [] : l.ends.map((e) => d2(e, p)))));
      let start = 0;
      let startEnd = 0;
      let far = -1;
      legs.forEach((l, k) => l.ends.forEach((e, q) => { const dd = nearest(e, k); if (dd > far) { far = dd; start = k; startEnd = q; } }));
      order[0] = start;
      flip[0] = startEnd === 1;
      left.clear();
      legs.forEach((_, k) => k !== start && left.add(k));
      while (left.size) {
        const tail = endOf(order[order.length - 1], flip[flip.length - 1], 1);
        let bk = -1;
        let bq = 0;
        let bd = Infinity;
        left.forEach((k) => legs[k].ends.forEach((e, q) => { const dd = d2(e, tail); if (dd < bd) { bd = dd; bk = k; bq = q; } }));
        order.push(bk);
        flip.push(bq === 1);
        left.delete(bk);
      }
      const L2 = order.map((k, q) => {
        const l = legs[k];
        const dir = flip[q] ? [-l.dir[0], -l.dir[1]] : l.dir;
        const [e0, e1] = flip[q] ? [l.ends[1], l.ends[0]] : l.ends;
        return { dir, e0, e1, n2: l.n2, mid: l.o };
      });
      // bends between consecutive legs
      const bends = [];
      for (let q = 0; q < L2.length - 1; q++) {
        const A = L2[q];
        const B = L2[q + 1];
        const crs = A.dir[0] * B.dir[1] - A.dir[1] * B.dir[0];
        const beta = Math.acos(Math.max(-1, Math.min(1, A.dir[0] * B.dir[0] + A.dir[1] * B.dir[1])));
        const up = crs > 0;
        // inside radius from the gap between the legs' mid-lines: chord between ends = 2 (R + T/2) sin(beta/2)
        const chord = d2(A.e1, B.e0);
        const Rm = chord / (2 * Math.sin(beta / 2));
        bends.push({ beta, up, R: Math.max(0, Rm - T / 2) });
      }
      const R = r05(bends.reduce((s, b) => s + b.R, 0) / bends.length);
      // outside leg lengths: flat length + outside set-back at each bend
      const ossb = (b) => Math.tan(b.beta / 2) * (R + T);
      const legsOut = L2.map((l, q) => {
        const flat = d2(l.e0, l.e1);
        const before = q > 0 ? ossb(bends[q - 1]) : 0;
        const after = q < bends.length ? ossb(bends[q]) : 0;
        return r1(flat + before + after);
      });
      return {
        shape: "bent_plate",
        thickness_mm: r1(T),
        length_mm: r1(Lx),
        inside_radius_mm: R,
        bends: legsOut.map((lo, q) => ({ leg_mm: lo, angle_deg: q < bends.length ? Math.round(180 - (bends[q].beta * 180) / Math.PI) : null, leg_basis: "outside", up: q < bends.length ? bends[q].up : true })),
        holes: [],
        warn: ratio < 0.995 ? ["it has holes or cut-outs in the legs, which are not read yet: add them by hand"] : [],
      };
    }
  }
  return null;
}

// ---------- shells of revolution ----------
function eig3(M) {
  // Jacobi eigen-decomposition of a symmetric 3×3 matrix
  const a = M.map((r) => r.slice());
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 50; it++) {
    let p = 0;
    let q = 1;
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) if (Math.abs(a[i][j]) > Math.abs(a[p][q])) [p, q] = [i, j];
    if (Math.abs(a[p][q]) < 1e-12) break;
    const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const c = Math.cos(th);
    const s = Math.sin(th);
    for (let k = 0; k < 3; k++) {
      const akp = a[k][p];
      const akq = a[k][q];
      a[k][p] = c * akp - s * akq;
      a[k][q] = s * akp + c * akq;
    }
    for (let k = 0; k < 3; k++) {
      const apk = a[p][k];
      const aqk = a[q][k];
      a[p][k] = c * apk - s * aqk;
      a[q][k] = s * apk + c * aqk;
    }
    for (let k = 0; k < 3; k++) {
      const vkp = V[k][p];
      const vkq = V[k][q];
      V[k][p] = c * vkp - s * vkq;
      V[k][q] = s * vkp + c * vkq;
    }
  }
  return [0, 1, 2].map((i) => ({ val: a[i][i], vec: [V[0][i], V[1][i], V[2][i]] }));
}

function shell(fd) {
  // area-weighted centre and spread of the surface
  let A = 0;
  let c = [0, 0, 0];
  fd.tris.forEach((t) => {
    const m = mul(add(add(t.a, t.b), t.c), 1 / 3);
    c = add(c, mul(m, t.area));
    A += t.area;
  });
  c = mul(c, 1 / A);
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  fd.tris.forEach((t) => {
    const m = sub(mul(add(add(t.a, t.b), t.c), 1 / 3), c);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i][j] += m[i] * m[j] * t.area;
  });
  const e = eig3(M).sort((x, y) => x.val - y.val);
  const pairs = [[0, 1, 2], [1, 2, 0]];
  for (const [i, j, k] of pairs) {
    if (Math.abs(e[i].val - e[j].val) / Math.max(e[i].val, e[j].val) > 0.02) continue;
    let ax = unit(e[k].vec);
    // the flat end rings give the exact axis and centre
    const cap = fd.faces.filter((f) => f.planar && Math.abs(dot(f.n, ax)) > 0.999).sort((a, b) => b.area - a.area)[0];
    if (cap) {
      ax = dot(cap.n, ax) > 0 ? cap.n : mul(cap.n, -1);
      const vs = cap.tris.flatMap((t) => [t.a, t.b, t.c]);
      const key = new Map(vs.map((p) => [p.map((x) => x.toFixed(3)).join(","), p]));
      const uniq = [...key.values()];
      const far = Math.max(...uniq.map((p) => len(sub(sub(p, c), mul(ax, dot(sub(p, c), ax))))));
      const rim = uniq.filter((p) => len(sub(sub(p, c), mul(ax, dot(sub(p, c), ax)))) > far - 0.5);
      const cc = mul(rim.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / rim.length);
      c = add(cc, mul(ax, dot(sub(c, cc), ax)));
    }
    const pts = [];
    for (let q = 0; q < fd.P.length; q += 3) pts.push([fd.P[q], fd.P[q + 1], fd.P[q + 2]]);
    const hr = pts.map((p) => {
      const v = sub(p, c);
      const h = dot(v, ax);
      return [h, len(sub(v, mul(ax, h)))];
    });
    const h0 = Math.min(...hr.map((x) => x[0]));
    const h1 = Math.max(...hr.map((x) => x[0]));
    const H = h1 - h0;
    if (H < 1) continue;
    const near = (h) => hr.filter((x) => Math.abs(x[0] - h) < H * 0.002 + 0.05).map((x) => x[1]);
    const lo = near(h0);
    const hi = near(h1);
    if (!lo.length || !hi.length) continue;
    const ro0 = Math.max(...lo);
    const ri0 = Math.min(...lo);
    const ro1 = Math.max(...hi);
    const ri1 = Math.min(...hi);
    const alpha = Math.atan((ro0 - ro1) / H);
    const T = ((ro0 - ri0 + (ro1 - ri1)) / 2) * Math.cos(alpha);
    if (!(T > 0.5)) continue;
    // check: every point is on the outer or inner cone surface
    const ok = hr.every(([h, r]) => {
      const ro = ro0 + ((ro1 - ro0) * (h - h0)) / H;
      const ri = ri0 + ((ri1 - ri0) * (h - h0)) / H;
      return Math.abs(r - ro) < 0.6 || Math.abs(r - ri) < 0.6 || (r < ro + 0.6 && r > ri - 0.6 && (Math.abs(h - h0) < 0.6 || Math.abs(h - h1) < 0.6));
    });
    if (!ok) continue;
    const big = Math.max(ro0, ro1);
    const small = Math.min(ro0, ro1);
    if (Math.abs(ro0 - ro1) < 0.3) return { shape: "cylinder", thickness_mm: r1(T), diameter_basis: "outside", diameter_mm: r1(2 * ro0), height_mm: r1(H), holes: [], warn: [] };
    return { shape: "cone", thickness_mm: r1(T), diameter_basis: "outside", large_diameter_mm: r1(2 * big), small_diameter_mm: r1(2 * small), height_mm: r1(H), holes: [], warn: [] };
  }
  return null;
}

/** Sort one solid. Returns a part in the same form the drawing reader gives, or { other } with its weight. */
export function analyseSolid(m) {
  const fd = faceData(m);
  if (!(fd.volume > 0)) return { other: true, volume: 0 };
  const planes = fd.faces.filter((f) => f.planar).sort((a, b) => b.area - a.area);
  const F = planes[0];
  if (F) {
    const G = planes.find((g) => g !== F && dot(g.n, F.n) < -0.9999 && Math.abs(g.area - F.area) / F.area < 0.005);
    if (G) {
      const t = Math.abs(dot(sub(G.p0, F.p0), F.n));
      if (t > 0.2 && Math.abs(fd.volume - F.area * t) / fd.volume < 0.01) {
        const res = flatPlate(fd, r1(t), F);
        if (res) return res;
      }
    }
  }
  return bentPlate(fd, null) || shell(fd) || { other: true, volume: fd.volume };
}

const splitName = (s) => {
  const name = String(s || "").replace(/[:;]\d+$/, "").trim();
  const m = name.match(/^([A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)+|[A-Za-z]+\d+[A-Za-z0-9]*)\s+(.+)$/);
  return m && /\d/.test(m[1]) ? { mark: m[1], desc: m[2] } : { mark: name, desc: "" };
};

/**
 * Whole STEP result → { title, assembly, parts, warnings } in the drawing
 * reader's format, so the same review screen is used for both.
 */
export function stepToParts(result, fileName = "") {
  const kids = result.root?.children || [];
  const top = kids.length === 1 && kids[0].children?.length ? kids[0] : null;
  const assembly = top?.name && !/^(assembly|root|part)\d*$/i.test(top.name) ? top.name : "";
  const groups = new Map();
  const warnings = [];
  result.meshes.forEach((m, k) => {
    const nm = splitName(m.name || `Solid ${k + 1}`);
    let res;
    try {
      res = analyseSolid(m);
    } catch {
      res = { other: true, volume: 0 };
    }
    if (res.other) {
      const kg = r1((res.volume / 1e9) * 7850);
      warnings.push(`${nm.mark}${nm.desc ? ` (${nm.desc})` : ""}: shape not recognised (about ${kg} kg in steel). Add it by hand if it is made from plate.`);
      return;
    }
    const sig = JSON.stringify({ ...res, warn: undefined, mark: nm.mark });
    if (groups.has(sig)) groups.get(sig).quantity++;
    else groups.set(sig, { ...res, name: nm.mark, description: nm.desc, quantity: 1 });
  });
  const parts = [...groups.values()].map((g) => {
    (g.warn || []).forEach((w) => warnings.push(`${g.name}: ${w}`));
    return {
      name: g.name,
      description: g.description,
      bom_items: [],
      transition_type: "none",
      material: null,
      grade: null,
      notes: "From the STEP model",
      confidence: "high",
      diameter_basis: g.diameter_basis || "outside",
      ...g,
      holes: (g.holes || []).map((h) => ({ ...h })),
      warn: undefined,
    };
  });
  if (parts.length) warnings.push("Sizes are taken from the 3D model. Material and grade are not in a STEP file: set them on each part.");
  return { title: fileName.replace(/\.(step|stp)$/i, ""), assembly, parts, rolled_sections: [], bom: [], warnings };
}
