import Anthropic from "@anthropic-ai/sdk";
import { allowAi } from "./_lib/aiGate.js";

// Reads a fabrication drawing (PDF) and returns the parts it shows, each as
// a shape the Develop tool can build: cone, cylinder/shell, flat plate or
// bent plate, with dimensions, material, thickness and quantity. The engineer
// checks every value before anything is made.

export const config = { maxDuration: 60 };

const client = new Anthropic({ timeout: 55_000, maxRetries: 0 });
const MODEL = process.env.DRAWING_MODEL || "claude-opus-5-6";
const MAX_PDF_BYTES = 3_000_000; // Vercel caps request bodies at about 4.5 MB (base64 adds a third)

const num = { type: ["number", "null"] };
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "assembly", "bom", "parts", "rolled_sections", "warnings"],
  properties: {
    bom: {
      type: "array",
      description: "Every row of the parts list / bill of materials table on the drawing, copied exactly as written (all rows, including bolts and bought-out items). Empty if the drawing has no parts list.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["item", "part_mark", "description", "quantity", "material", "thickness_mm", "mass_each_kg", "mass_total_kg"],
        properties: {
          item: { type: "string", description: "Item / line number as written, or empty" },
          part_mark: { type: "string", description: "Part mark / part number as written, e.g. CH-001-01, or empty" },
          description: { type: "string" },
          quantity: { type: ["number", "null"] },
          material: { type: "string", description: "Material / grade as written, or empty" },
          thickness_mm: num,
          mass_each_kg: { type: ["number", "null"], description: "Unit mass if the table gives one" },
          mass_total_kg: { type: ["number", "null"], description: "Total mass for the row if the table gives one" },
        },
      },
    },
    title: { type: "string", description: "Drawing title or job name, or an empty string" },
    assembly: { type: "string", description: "Assembly number / drawing number from the title block, or an empty string" },
    rolled_sections: {
      type: "array",
      description: "Curved (rolled) structural sections: SHS, RHS, CHS/pipe, equal or unequal angle, flat bar.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "bom_items", "section_type", "size", "quantity", "radius_mm", "radius_to", "arc_angle_deg", "chord_mm", "rise_mm", "orientation", "notes", "confidence"],
        properties: {
          name: { type: "string", description: "Part mark" },
          bom_items: { type: "array", items: { type: "string" }, description: "Part marks of the parts-list rows this section covers (usually its own mark); empty if there is no parts list" },
          section_type: { type: "string", enum: ["SHS", "RHS", "CHS", "EA", "UA", "FB"] },
          size: { type: "string", description: "Size as written, e.g. '100x50x4' or '75x75x6'" },
          quantity: { type: "integer" },
          radius_mm: { type: ["number", "null"] },
          radius_to: { type: "string", enum: ["inside", "centreline", "outside", "unknown"] },
          arc_angle_deg: { type: ["number", "null"], description: "360 for a full ring" },
          chord_mm: { type: ["number", "null"] },
          rise_mm: { type: ["number", "null"] },
          orientation: { type: "string", description: "e.g. 'hard way', 'easy way', 'toe in', 'toe out' (also written leg in / leg out), or empty" },
          notes: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
        },
      },
    },
    warnings: { type: "array", items: { type: "string" }, description: "Anything unclear, missing or contradictory on the drawing" },
    parts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "bom_items", "shape", "transition_type", "rect_length_mm", "rect_width_mm", "top_rect_length_mm", "top_rect_width_mm", "plate_outline", "top_length_mm", "corner_points", "offset_x_mm", "offset_y_mm", "quantity", "material", "grade", "thickness_mm", "diameter_basis", "large_diameter_mm", "small_diameter_mm", "height_mm", "diameter_mm", "length_mm", "width_mm", "inside_radius_mm", "bends", "holes", "notes", "confidence"],
        properties: {
          name: { type: "string", description: "Part mark or short name, e.g. 'P1 Cone' or 'Side plate'. Use the part mark from the parts list when there is one" },
          bom_items: { type: "array", items: { type: "string" }, description: "Part marks of every parts-list row this part covers. Usually just its own mark; a chute given as one rect_to_rect transition covers its front/back and side plate rows. Empty if there is no parts list" },
          shape: { type: "string", enum: ["cone", "transition", "cylinder", "flat_plate", "bent_plate", "other"], description: "cone = concentric (both centres on one axis); transition = square-to-round, rectangle-to-round, or an eccentric (offset) cone" },
          transition_type: { type: "string", enum: ["square_to_round", "rect_to_round", "rect_to_rect", "eccentric_cone", "none"], description: "For shape transition only; otherwise none. rect_to_rect = a rectangular chute or hopper (both ends rectangular)" },
          rect_length_mm: { ...num, description: "Transition: bottom square/rectangle end, X size" },
          rect_width_mm: { ...num, description: "Transition: bottom square/rectangle end, Y size" },
          top_rect_length_mm: { ...num, description: "rect_to_rect only: top rectangle X size" },
          top_rect_width_mm: { ...num, description: "rect_to_rect only: top rectangle Y size" },
          plate_outline: { type: "string", enum: ["rect", "trapezoid", "polygon"], description: "Flat plate outline. trapezoid: length_mm is the bottom edge, top_length_mm the top edge, width_mm the true height. polygon: give corner_points" },
          top_length_mm: { ...num, description: "Trapezoid plate: top edge length" },
          corner_points: { type: ["string", "null"], description: "Polygon plate: corners in order as 'x,y; x,y; …' in mm, else null" },
          offset_x_mm: { ...num, description: "Transition / eccentric cone: top (round) centre offset from the bottom centre, X (to the right in the front view). 0 if centred" },
          offset_y_mm: { ...num, description: "Same, Y (towards the back). 0 if centred" },
          quantity: { type: "integer", description: "Quantity per assembly; 1 if not stated" },
          material: { type: ["string", "null"], description: "Material family, e.g. Mild steel, Stainless steel, Hardox, Bisalloy, Strenx, Aluminium, Titanium" },
          grade: { type: ["string", "null"], description: "Grade as written, e.g. 'Hardox 450', 'Bis 80', '316', 'AS/NZS 3678 Gr 350'" },
          thickness_mm: num,
          diameter_basis: { type: "string", enum: ["inside", "outside", "mean", "unknown"], description: "Whether cone/cylinder diameters are inside, outside or mean" },
          large_diameter_mm: { ...num, description: "Cone: larger end diameter" },
          small_diameter_mm: { ...num, description: "Cone: smaller end diameter" },
          height_mm: { ...num, description: "Cone or cylinder: vertical height" },
          diameter_mm: { ...num, description: "Cylinder/shell diameter" },
          length_mm: { ...num, description: "Flat plate length, or bent plate length along the bend lines" },
          width_mm: { ...num, description: "Flat plate width" },
          inside_radius_mm: { ...num, description: "Bend inside radius if stated" },
          bends: {
            type: "array",
            description: "Bent plate only: the flat legs in order, each with the bend angle that follows it (last leg's angle is null). Leg lengths as dimensioned on the drawing.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["leg_mm", "angle_deg", "leg_basis"],
              properties: {
                leg_mm: { type: "number" },
                angle_deg: num,
                leg_basis: { type: "string", enum: ["outside", "inside", "unknown"], description: "Whether the leg is dimensioned to the outside or inside of the bend" },
              },
            },
          },
          holes: {
            type: "array",
            description: "Holes and slots in this part, positioned from the bottom-left corner of its flat shape. Empty if none or not dimensioned.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["diameter_mm", "slot_length_mm", "opening_width_mm", "x_mm", "y_mm"],
              properties: {
                diameter_mm: { type: "number", description: "Round hole or slot width; for a rectangular opening its height (Y)" },
                slot_length_mm: { type: ["number", "null"], description: "Overall slot length, or null for a round hole" },
                opening_width_mm: { type: ["number", "null"], description: "Rectangular opening only: its width (X); null otherwise. x_mm / y_mm are its centre" },
                x_mm: { type: "number" },
                y_mm: { type: "number" },
              },
            },
          },
          notes: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
        },
      },
    },
  },
};

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const SKETCH_RULES = `This is a photo or scan of a hand sketch or marked-up picture, not a CAD drawing.
- Read handwritten dimensions carefully. Sketches are often not to scale: use the written numbers, never measure the picture.
- If a dimension is missing, use null and say exactly which one in warnings (e.g. "P1: thickness not given").
- If a number is hard to read, give your best reading, set confidence to "low" and say so in warnings.
- Name parts P1, P2… unless the sketch names them.`;

const DESCRIPTION_RULES = `There is no drawing: the customer has described the parts in words.
- Turn the description into parts with the dimensions given. Words like "a cone 1500 at the bottom, 400 at the top, 900 high, 8 mm Hardox" are enough.
- Use null for anything not stated and list it in warnings so the customer can fill it in. Never invent dimensions.
- Name parts P1, P2… unless the description names them.`;

const PROMPT = `You are reading a steel/plate fabrication drawing for a workshop. List every part that is a cone (concentric frustum), a transition (square-to-round, rectangle-to-round, or an eccentric/offset cone where the top centre is not over the bottom centre), a cylinder/shell, a flat plate, or a bent plate (press-brake folded), with the dimensions needed to make it. For a rectangular chute or hopper (both ends rectangular) use transition with transition_type rect_to_rect and give both rectangles (bottom = rect_*, top = top_rect_*), the height and the offset; list its flanges as separate flat plates with the opening as a rectangular hole. If the drawing lists the chute as separate side plates (trapezoids), still give one rect_to_rect transition and say so in notes. For a transition with a round end, the round end is the top (small_diameter_mm); give the square/rectangle sizes or, for an eccentric cone, the bottom diameter (large_diameter_mm), plus the height and the offset of the top centre. Put curved (rolled) SHS, RHS, CHS, angles and flat bars in rolled_sections, not in parts. Use "other" for anything else (straight sections, machined parts, fasteners) and describe it in notes.

Rules:
- Read only what the drawing shows. Use null for any value that is not on the drawing; never guess numbers.
- All lengths in millimetres. Convert if the drawing uses other units, and say so in warnings.
- For cones and cylinders, say whether the diameters are inside, outside or mean if the drawing makes it clear, otherwise "unknown".
- For bent plates, list the legs in order with the bend angle after each leg (the included bend angle as drawn, e.g. 90).
- Put anything unclear, missing or contradictory in warnings, and set confidence accordingly.
- Parts list / BOM: if the drawing has one, copy every row into bom exactly as written (do not correct it). Name each part with its part mark, use the parts-list quantity, and list in bom_items every row it covers. Bolts, nuts and other bought-out rows stay only in bom. If the parts list and the views disagree (size, quantity or mass), say so in warnings.`;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST" });
  }
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: "ai_not_configured" });
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ error: "Not allowed" });

  // One of: a PDF drawing, a photo/scan of a sketch, a typed description, or an image plus a description.
  const b64 = (v) => (typeof v === "string" ? v.replace(/^data:[^;]+;base64,/, "") : "");
  const pdf = b64(req.body?.pdf);
  const image = b64(req.body?.image);
  const imageType = IMAGE_TYPES.includes(req.body?.imageType) ? req.body.imageType : "image/jpeg";
  const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 4000) : "";
  const ok64 = (v) => /^[A-Za-z0-9+/=]+$/.test(v.slice(0, 200));
  if (!pdf && !image && description.length < 10) return res.status(400).json({ error: "nothing_to_read" });
  if ((pdf && !ok64(pdf)) || (image && !ok64(image))) return res.status(400).json({ error: "bad_file" });
  if (((pdf || image).length * 3) / 4 > MAX_PDF_BYTES) return res.status(413).json({ error: "too_large" });
  if (!(await allowAi(req, res, "drawing"))) return;
  const content = [];
  if (pdf) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf } });
  if (image) content.push({ type: "image", source: { type: "base64", media_type: imageType, data: image } });
  content.push({ type: "text", text: pdf ? PROMPT : image ? `${PROMPT}\n\n${SKETCH_RULES}` : `${PROMPT}\n\n${DESCRIPTION_RULES}` });
  if (description) content.push({ type: "text", text: `The customer's description${pdf || image ? " (read it together with the drawing)" : ""}:\n<description>\n${description}\n</description>` });

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: [
        {
          role: "user",
          content,
        },
      ],
    });
    if (response.stop_reason === "refusal") return res.status(200).json({ error: "refused" });
    if (response.stop_reason !== "end_turn") {
      console.error("read-drawing: stopped early", response.stop_reason);
      return res.status(502).json({ error: response.stop_reason === "max_tokens" ? "too_many_parts" : "unreadable" });
    }
    const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return res.status(200).json(JSON.parse(text));
  } catch (error) {
    console.error("read-drawing failed:", error?.status ?? "", error?.message ?? error);
    if (error instanceof Anthropic.APIConnectionTimeoutError) return res.status(504).json({ error: "timeout" });
    if (error instanceof Anthropic.RateLimitError) return res.status(429).json({ error: "busy" });
    if (error instanceof Anthropic.APIError) return res.status(502).json({ error: `upstream_${error.status}` });
    return res.status(500).json({ error: "server_error" });
  }
}
