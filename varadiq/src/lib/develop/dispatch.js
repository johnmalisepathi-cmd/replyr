// Dispatch planner: weights, sizes, bundles and truck suggestions.
//
// Every value here is typical for Australia and can be changed in the app.
// Oversize rules are indicative (NHVR general limits); check the state rules
// and the permit conditions for the actual route.

export const LEGAL = { width: 2500, height: 4300 }; // mm, general access limits

export const TRUCKS = [
  { id: "ute", name: "Ute / 1 T tray", payload: 1000, deckL: 2400, deckW: 1800, deckH: 900 },
  { id: "t4", name: "4 T tray", payload: 4000, deckL: 4800, deckW: 2200, deckH: 1000 },
  { id: "t6", name: "6 T tray", payload: 6000, deckL: 6000, deckW: 2400, deckH: 1100 },
  { id: "t8", name: "8 T tray", payload: 8000, deckL: 7200, deckW: 2400, deckH: 1150 },
  { id: "t13", name: "13 T rigid tray", payload: 13000, deckL: 8600, deckW: 2450, deckH: 1200 },
  { id: "semi", name: "22 T semi (flat top)", payload: 22000, deckL: 13700, deckW: 2450, deckH: 1500 },
  { id: "drop", name: "Drop-deck semi", payload: 20000, deckL: 13700, deckW: 2450, deckH: 950 },
  { id: "ext", name: "Extendable semi", payload: 18000, deckL: 21000, deckW: 2450, deckH: 1500 },
  { id: "float", name: "Low loader / float", payload: 30000, deckL: 10000, deckW: 2500, deckH: 500 },
];

/** Oversize class for a load width and total height (mm). Indicative. */
export function oversize(width, totalH) {
  const notes = [];
  let level = 0;
  if (width > 5500) {
    level = 4;
    notes.push("Over 5.5 m wide: 2 pilot vehicles and a police escort, route permit");
  } else if (width > 4500) {
    level = 3;
    notes.push("4.5–5.5 m wide: 2 pilot vehicles, route permit");
  } else if (width > 3500) {
    level = 2;
    notes.push("3.5–4.5 m wide: 1 pilot vehicle, oversize permit");
  } else if (width > LEGAL.width) {
    level = 1;
    notes.push("2.5–3.5 m wide: oversize notice or permit, OVERSIZE signs, flags and warning lights; no pilot needed in most states");
  }
  if (totalH > 4600) {
    level = Math.max(level, 2);
    notes.push(`Total height ${(totalH / 1000).toFixed(2)} m: route survey and pilot for overhead wires and bridges`);
  } else if (totalH > LEGAL.height) {
    level = Math.max(level, 1);
    notes.push(`Total height ${(totalH / 1000).toFixed(2)} m: over the 4.3 m limit, permit and route check`);
  }
  const pilots = level >= 3 ? 2 : level === 2 ? 1 : 0;
  return { level, pilots, police: level >= 4, notes };
}

/**
 * Turn the list of items into loadable units. Identical long items (sections,
 * flat plates) of quantity > 1 are bundled: a square-ish bundle of rows × columns.
 * A bundle heavier than `maxBundle` is split into equal smaller bundles.
 * item: { id, mark, desc, L, W, H, kg (each), qty, bundle (bool) }
 */
export function makeUnits(items, { maxBundle = 22000 } = {}) {
  const units = [];
  items.forEach((it) => {
    const qty = Math.max(1, Math.round(Number(it.qty) || 1));
    const kg = Number(it.kg) || 0;
    const d = [Number(it.L) || 0, Number(it.W) || 0, Number(it.H) || 0].sort((a, b) => b - a); // l ≥ w ≥ h
    if (!(d[0] > 0) || !(kg > 0)) return;
    const canBundle = it.bundle !== false && qty > 1 && d[1] <= 1200;
    if (!canBundle) {
      for (let i = 0; i < qty; i++) units.push({ key: `${it.id}-${i}`, item: it, count: 1, dims: d, kg, label: qty > 1 ? `${it.mark} (${i + 1}/${qty})` : it.mark });
      return;
    }
    const nB = Math.max(1, Math.ceil((qty * kg) / maxBundle));
    let left = qty;
    for (let b = 0; b < nB; b++) {
      const n = Math.ceil(left / (nB - b));
      left -= n;
      // columns across, rows up; keep the bundle within 2.4 m wide
      let cols = Math.max(1, Math.ceil(Math.sqrt((n * d[2]) / Math.max(d[1], 1))));
      cols = Math.min(cols, Math.max(1, Math.floor(2400 / Math.max(d[1], 1))), n);
      const rows = Math.ceil(n / cols);
      const dims = [d[0], cols * d[1], rows * d[2]].sort((a, c) => c - a);
      units.push({ key: `${it.id}-b${b}`, item: it, count: n, dims, kg: n * kg, bundle: true, rows, cols, label: `${it.mark} bundle${nB > 1 ? ` ${b + 1}/${nB}` : ""} (${n} pcs)` });
    }
  });
  return units;
}

/** Best way to put a unit on a truck: length along, then the narrowest width with a height that fits. */
function orient(u, t) {
  const [a, b, c] = u.dims;
  const maxH = LEGAL.height - t.deckH;
  const opts = [
    [a, b, c],
    [a, c, b],
    [b, c, a],
  ].filter(([l, , h]) => l <= t.deckL);
  if (!opts.length) return null;
  opts.sort((p, q) => (p[2] <= maxH ? 0 : 1) - (q[2] <= maxH ? 0 : 1) || Math.max(0, p[1] - LEGAL.width) - Math.max(0, q[1] - LEGAL.width) || p[2] - q[2]);
  const [l, w, h] = opts[0];
  return { l, w, h };
}

/** Pack units onto as many trucks of one type as needed (shelf packing + payload). */
export function packTrucks(units, t) {
  const trucks = [];
  const cannot = [];
  const order = [...units].sort((p, q) => q.dims[0] - p.dims[0] || q.kg - p.kg);
  const tryPlace = (tr, u, o) => {
    if (tr.kg + u.kg > t.payload) return false;
    const deckW = Math.max(t.deckW, LEGAL.width);
    if (o.w > deckW) {
      // oversize load: only on its own row, centred
      if (tr.usedL + o.l > t.deckL) return false;
      tr.rows.push({ y: tr.usedL, depth: o.l, used: o.w, items: [{ u, o, x: (t.deckW - o.w) / 2 }] , full: true });
      tr.usedL += o.l;
      tr.kg += u.kg;
      return true;
    }
    for (const r of tr.rows) {
      if (!r.full && o.l <= r.depth && r.used + o.w <= deckW) {
        r.items.push({ u, o, x: r.used });
        r.used += o.w;
        tr.kg += u.kg;
        return true;
      }
    }
    if (tr.usedL + o.l <= t.deckL) {
      tr.rows.push({ y: tr.usedL, depth: o.l, used: o.w, items: [{ u, o, x: 0 }] });
      tr.usedL += o.l;
      tr.kg += u.kg;
      return true;
    }
    return false;
  };
  order.forEach((u) => {
    const o = orient(u, t);
    if (!o) return cannot.push({ u, why: `${(u.dims[0] / 1000).toFixed(1)} m long: longer than the ${(t.deckL / 1000).toFixed(1)} m deck` });
    if (u.kg > t.payload) return cannot.push({ u, why: `${(u.kg / 1000).toFixed(2)} t: heavier than the ${(t.payload / 1000).toFixed(0)} t payload` });
    for (const tr of trucks) if (tryPlace(tr, u, o)) return;
    const tr = { rows: [], usedL: 0, kg: 0 };
    trucks.push(tr);
    if (!tryPlace(tr, u, o)) cannot.push({ u, why: "does not fit on the deck" });
  });
  trucks.forEach((tr) => {
    const placed = tr.rows.flatMap((r) => r.items);
    tr.width = Math.max(t.deckW, ...placed.map((p) => p.o.w));
    tr.maxH = Math.max(0, ...placed.map((p) => p.o.h));
    tr.totalH = t.deckH + tr.maxH;
    tr.over = oversize(Math.max(0, ...placed.map((p) => p.o.w)), tr.totalH);
    tr.deckUse = placed.reduce((s, p) => s + p.o.l * p.o.w, 0) / (t.deckL * t.deckW);
    tr.placed = placed;
  });
  return { truck: t, trucks, cannot };
}

/**
 * Plan with the available trucks: try each type alone, and recommend the one
 * that carries everything in the fewest trucks, then the smallest truck,
 * then the fewest pilots.
 */
export function planDispatch(items, available = TRUCKS.map((t) => t.id), catalogue = TRUCKS) {
  const fleet = catalogue.filter((t) => available.includes(t.id));
  const maxPayload = Math.max(0, ...fleet.map((t) => t.payload));
  const units = makeUnits(items, { maxBundle: maxPayload || 22000 });
  const totalKg = units.reduce((s, u) => s + u.kg, 0);
  const options = fleet.map((t) => {
    const r = packTrucks(units, t);
    const pilots = r.trucks.reduce((s, tr) => s + tr.over.pilots, 0);
    return { ...r, count: r.trucks.length, ok: r.cannot.length === 0 && r.trucks.length > 0, pilots, oversize: r.trucks.some((tr) => tr.over.level > 0) };
  });
  // Mixed fleet: take the fewest-truck plan, then give each truckload the smallest truck that carries it.
  const base = options.filter((o) => o.ok).sort((a, b) => a.count - b.count || b.truck.payload - a.truck.payload)[0];
  if (base && fleet.length > 1) {
    const picks = base.trucks.map((tr) => {
      const us = tr.placed.map((q) => q.u);
      for (const t of [...fleet].sort((a, b) => a.payload - b.payload)) {
        const r = packTrucks(us, t);
        if (!r.cannot.length && r.trucks.length === 1) return { truck: t, tr: r.trucks[0] };
      }
      return { truck: base.truck, tr };
    });
    if (new Set(picks.map((x) => x.truck.id)).size > 1) {
      const names = picks.map((x) => x.truck.name.split(" (")[0]);
      options.push({
        truck: { id: "mixed", name: `Mixed: ${names.join(" + ")}`, payload: picks.reduce((s2, x) => s2 + x.truck.payload, 0), deckL: Math.max(...picks.map((x) => x.truck.deckL)), deckW: 2450 },
        trucks: picks.map((x) => ({ ...x.tr, truck: x.truck })),
        cannot: [],
        count: picks.length,
        ok: true,
        mixed: true,
        pilots: picks.reduce((s2, x) => s2 + x.tr.over.pilots, 0),
        oversize: picks.some((x) => x.tr.over.level > 0),
      });
    }
  }
  const cap = (o) => (o.mixed ? o.truck.payload : o.truck.payload * o.count);
  const good = options.filter((o) => o.ok).sort((a, b) => a.count - b.count || a.pilots - b.pilots || cap(a) - cap(b));
  const best = good[0] || null;
  // advice
  const advice = [];
  const heaviest = [...units].sort((a, b) => b.kg - a.kg)[0];
  units.filter((u) => u.bundle).forEach((u) => {
    const fits = fleet.filter((t) => t.payload >= u.kg).sort((a, b) => a.payload - b.payload);
    const small = fleet.filter((t) => t.payload < u.kg).sort((a, b) => b.payload - a.payload)[0];
    if (small && fits[0]) advice.push({ tone: "amber", text: `${u.label} weighs ${(u.kg / 1000).toFixed(2)} t, more than ${/^[8aeiou]/i.test(small.name) ? "an" : "a"} ${small.name} carries (${(small.payload / 1000).toFixed(0)} t). Use ${/^[8aeiou]/i.test(fits[0].name) ? "an" : "a"} ${fits[0].name} or bigger.` });
  });
  const wide = units.map((u) => ({ u, w: u.dims[1] })).filter((x) => x.w > LEGAL.width);
  wide.forEach(({ u, w }) => {
    const ov = oversize(w, 0);
    advice.push({ tone: ov.pilots ? "red" : "amber", text: `${u.label} is ${(w / 1000).toFixed(2)} m wide at its narrowest: ${ov.notes[0]}.` });
  });
  if (!best && fleet.length) advice.push({ tone: "red", text: "None of the selected trucks can take everything. Tick a bigger truck, or split the items." });
  return { units, totalKg, options, best, advice, heaviest };
}

/** Finished envelope of one rolled section piece (chord × rise, section width up), for dispatch. */
export function rolledEnvelope(r, across) {
  const th = Math.min((r.angle * Math.PI) / 180 / r.pieces, 2 * Math.PI);
  const Ro = r.Rout;
  const chord = th >= Math.PI ? 2 * Ro : 2 * Ro * Math.sin(th / 2);
  const rise = th >= Math.PI ? Ro * (1 - Math.cos(th / 2)) : Ro * (1 - Math.cos(th / 2)) + (Ro - r.Rin);
  return { L: chord, W: Math.max(rise, Ro - r.Rin), H: across };
}
