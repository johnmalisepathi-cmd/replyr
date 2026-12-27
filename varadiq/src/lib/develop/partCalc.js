import { defaultK, develop, finish } from "./geometry.js";
import { findGrade, minRadius } from "./materials.js";
import { envelope } from "./exports.js";

/** Develop a plate part the same way the editor does, for weights and sizes elsewhere (dispatch). */
export function calcPart(part) {
  const t = Number(part.thickness) || 0;
  const { density } = findGrade(part.family, part.grade);
  const minR = part.shape === "bent_plate" && t > 0 ? minRadius(part.family, part.grade, t, part.direction) : null;
  const R = part.insideRadius === "" ? minR?.radius ?? t : Number(part.insideRadius);
  const K = part.k === "" ? defaultK(R || 1, t || 1) : Number(part.k);
  const dev = develop({ ...part, insideRadius: R, k: K });
  const green = part.greenAll ? Object.fromEntries(dev.pieces.map((_, i) => [i, part.green[0] || {}])) : part.green;
  const pieces = finish(dev, green, t, density, ["cone", "transition"].includes(part.shape) ? [] : part.holes);
  return { dev, pieces, t, R, K, kgEach: pieces.reduce((s, p) => s + p.weight, 0), env: envelope(dev.kind, dev.dims, t) };
}
