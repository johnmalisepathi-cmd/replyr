import { fromDrawing } from "./develop/fromDrawing.js";
import { calcPart } from "./develop/partCalc.js";
import { developSection } from "./develop/sections.js";
import { TRUCKS } from "./develop/dispatch.js";
import { sectionFromDrawing } from "../components/SectionRolling.jsx";

// A short take-off for the job planner, from the drawings read off an email:
// part count, weight, paint area, what needs bending or rolling, and a truck.
// Develop has the full take-off; this is what the planner and the supplier
// quote requests need.

const PROFILE = 0.25; // m² of paint per metre of section, a typical small section

export function takeoffSummary(drawings) {
  const out = { parts: 0, kg: 0, paintM2: 0, flat: 0, bent: [], rolled: [], sections: [], other: 0, truck: "", stages: new Set() };
  (drawings || []).forEach((d) => {
    const data = d.data || {};
    (data.parts || []).forEach((p) => {
      const qty = Number(p.quantity) || 1;
      out.parts += qty;
      if (p.shape === "other") {
        out.other += qty;
        return;
      }
      try {
        const part = fromDrawing(p, data.assembly);
        const c = calcPart(part);
        out.kg += c.kgEach * qty;
        out.paintM2 += (2 * c.pieces.reduce((s, x) => s + x.area, 0) * qty) / 1e6;
        const label = `${qty} × ${p.part_mark || p.name || p.shape} (${part.thickness} mm)`;
        if (c.dev.flatCut || part.shape === "flat_plate") out.flat += qty;
        else if (part.shape === "bent_plate" || part.shape === "transition") out.bent.push(label);
        else out.rolled.push(label);
      } catch {
        out.other += qty;
      }
    });
    (data.rolled_sections || []).forEach((r) => {
      const qty = Number(r.quantity) || 1;
      out.parts += qty;
      try {
        const s = sectionFromDrawing(r, data.assembly);
        const dv = developSection(s);
        out.kg += dv.massFinished * qty;
        out.paintM2 += (PROFILE * dv.developed * qty) / 1000;
        out.sections.push(`${qty} × ${s.type} ${r.size || ""}`.trim());
      } catch {
        out.other += qty;
      }
    });
  });
  if (out.parts) out.stages.add("cutting");
  if (out.bent.length) out.stages.add("bending");
  if (out.rolled.length || out.sections.length) out.stages.add("rolling");
  out.truck = truckByWeight(out.kg);
  return {
    parts: out.parts,
    kg: Math.round(out.kg * 10) / 10,
    paintM2: Math.round(out.paintM2 * 10) / 10,
    flat: out.flat,
    bending: out.bent.join(", "),
    rolling: [...out.rolled, ...out.sections].join(", "),
    other: out.other,
    truck: out.truck,
    stages: [...out.stages],
  };
}

/** Smallest truck that carries this weight (with 5% spare), as a sentence. */
export function truckByWeight(kg) {
  if (!kg) return "";
  const truck = TRUCKS.filter((t) => t.id !== "drop" && t.id !== "ext").find((t) => t.payload >= kg * 1.05);
  return `${truck ? truck.name : "more than one truck"} (by weight; check sizes in Develop → Dispatch)`;
}
