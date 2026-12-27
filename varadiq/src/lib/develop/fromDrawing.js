import { matchMaterial } from "./materials.js";

// Parts read off a drawing (or a STEP model) turned into editable parts for
// Develop. Shared by Develop and the job planner.

export const SHAPES = { cone: "Cone", transition: "Transition / eccentric cone", cylinder: "Cylinder / shell", flat_plate: "Flat plate", bent_plate: "Bent plate" };

let nextId = 1;

export function blankPart(shape = "cone") {
  return {
    id: nextId++,
    name: `P${nextId - 1}`,
    shape,
    qty: 1,
    family: "Mild / structural steel",
    grade: "AS/NZS 3678 Gr 250",
    thickness: 6,
    direction: "unknown",
    basis: "mean",
    dLarge: 1200,
    dSmall: 600,
    bottom: "rect",
    rectL: 1200,
    rectW: 1200,
    offsetX: 0,
    offsetY: 0,
    seam: "side1",
    seamDeg: 0,
    etchN: 6,
    height: 800,
    diameter: 1000,
    length: shape === "bent_plate" ? 1000 : 1200,
    width: 600,
    insideRadius: "",
    k: "",
    legs: [
      { leg_mm: 100, angle_deg: 90, leg_basis: "outside", up: true },
      { leg_mm: 150, angle_deg: null, leg_basis: "outside", up: true },
    ],
    segments: 1,
    green: {},
    greenAll: true,
    assy: "",
    desc: "",
    holes: [],
    bevels: {},
    notes: "",
    confidence: null,
  };
}

/** A part read off a drawing by the AI, turned into an editable part. */
export function fromDrawing(p, assy) {
  const shape = SHAPES[p.shape] ? p.shape : "flat_plate";
  const base = blankPart(shape);
  const mat = matchMaterial(p.material, p.grade);
  const legs = (p.bends || []).map((b) => ({ leg_mm: b.leg_mm, angle_deg: b.angle_deg, leg_basis: b.leg_basis === "inside" ? "inside" : "outside", up: b.up !== false }));
  const v = (x, d) => (x == null ? d : x);
  return {
    ...base,
    name: p.name || base.name,
    qty: p.quantity || 1,
    ...mat,
    thickness: v(p.thickness_mm, ""),
    basis: p.diameter_basis === "unknown" ? "mean" : p.diameter_basis,
    basisUnknown: p.diameter_basis === "unknown",
    dLarge: v(p.large_diameter_mm, ""),
    dSmall: v(p.small_diameter_mm, ""),
    height: v(p.height_mm, ""),
    diameter: v(p.diameter_mm, v(p.large_diameter_mm, "")),
    length: v(p.length_mm, ""),
    width: v(p.width_mm, ""),
    insideRadius: v(p.inside_radius_mm, ""),
    legs: legs.length >= 2 ? legs : base.legs,
    assy: assy || "",
    holes: (p.holes || []).map((h, i) => ({ id: `H${i + 1}`, kind: h.opening_width_mm ? "rect" : h.slot_length_mm ? "slot" : "round", d: h.diameter_mm, length: h.opening_width_mm || h.slot_length_mm || "", r: h.corner_r || 0, vertical: !!h.vertical, x: h.x_mm, y: h.y_mm })),
    outline: p.plate_outline || "rect",
    topLength: v(p.top_length_mm, ""),
    topOffset: v(p.top_offset_mm, 0),
    desc: p.description || "",
    points: p.corner_points || "",
    notes: p.notes || "",
    confidence: p.confidence,
    bomItems: p.bom_items || [],
    otherShape: p.shape === "other",
    ...(shape === "transition"
      ? {
          bottom: p.transition_type === "eccentric_cone" ? "round" : "rect",
          top: p.transition_type === "rect_to_rect" ? "rect" : "round",
          topL: v(p.top_rect_length_mm, ""),
          topW: v(p.top_rect_width_mm, ""),
          build: "plates",
          rectL: v(p.rect_length_mm, ""),
          rectW: v(p.rect_width_mm, v(p.rect_length_mm, "")),
          offsetX: v(p.offset_x_mm, 0),
          offsetY: v(p.offset_y_mm, 0),
          seamDeg: Math.round(((Math.atan2(-(p.offset_y_mm || 0), -(p.offset_x_mm || 0)) * 180) / Math.PI + 360) % 360),
        }
      : {}),
  };
}
