// Plate materials: density and minimum bend radius (as a multiple of
// thickness, R/t) for 90° press-brake bending, by thickness band, across
// (transverse) and along (longitudinal) the rolling direction.
//
// IMPORTANT: these are starting values, not guarantees. Each row says where
// it came from and how sure we are:
//   "maker"     - the steel maker's published bending table (SSAB), read from
//                 excerpts of their PDFs; check the current PDF before relying on it
//   "standard"  - a published standard (ASTM B265 titanium)
//   "guideline" - a general industry rule of thumb
//   "proxy"     - no published figure found; borrowed from a similar grade
// Companies can override any value in their settings. When the rolling
// direction is not known, the larger (longitudinal) value is used.

const SSAB_HARDOX = "SSAB 'Bending of Hardox wear plate' (2024)";
const SSAB_STRENX = "SSAB 'Bending of Strenx' (2026)";

// bands: [maxThicknessExclusive, transverse R/t, longitudinal R/t]
export const MATERIALS = [
  {
    family: "Mild / structural steel",
    density: 7850,
    grades: [
      { name: "AS/NZS 3678 Gr 250", bands: [[Infinity, 1.5, 1.5]], basis: "guideline", source: "General guideline (about 1–1.5t); AS/NZS 3678 Appendix C has the official values" },
      { name: "AS/NZS 3678 Gr 350", bands: [[Infinity, 1.5, 2]], basis: "guideline", source: "General guideline; check AS/NZS 3678 Appendix C" },
      { name: "AS/NZS 1594 HA250 / HA300", bands: [[Infinity, 1, 1.5]], basis: "guideline", source: "General guideline for sheet and coil" },
    ],
  },
  {
    family: "Hardox (SSAB)",
    density: 7850,
    grades: [
      { name: "Hardox 400", bands: [[8, 2.5, 3], [20, 3, 4], [Infinity, 4, 5]], basis: "maker", source: SSAB_HARDOX },
      { name: "Hardox 450", bands: [[8, 3, 3.5], [20, 3.5, 4.5], [Infinity, 4.5, 5]], basis: "maker", source: SSAB_HARDOX },
      { name: "Hardox 500", bands: [[8, 3.5, 4.5], [15, 4, 4.5], [20, 4.5, 5], [Infinity, 5.5, 6]], basis: "maker", source: SSAB_HARDOX },
      { name: "Hardox 550", bands: [], basis: "none", source: "SSAB doesn't publish a bending radius: ask SSAB technical support" },
      { name: "Hardox 600", bands: [], basis: "none", source: "SSAB doesn't publish a bending radius: ask SSAB technical support" },
    ],
  },
  {
    family: "Strenx (SSAB)",
    density: 7850,
    grades: [
      { name: "Strenx 700", bands: [[15, 1.5, 2], [Infinity, 2, 2.5]], basis: "maker", source: SSAB_STRENX },
      { name: "Strenx 900", bands: [[8, 2.8, 3], [20, 2.8, 3.2], [Infinity, 3, 3.5]], basis: "maker", source: SSAB_STRENX },
      { name: "Strenx 960", bands: [[8, 2.8, 3], [20, 2.8, 3.2], [Infinity, 3, 3.5]], basis: "maker", source: SSAB_STRENX },
      { name: "Strenx 1100", bands: [[8, 3, 3.5]], basis: "maker", source: "SSAB Strenx brochure (about 2019); thicker plate: ask SSAB" },
      { name: "Strenx 1300", bands: [[8, 3.5, 4], [15, 4, 4.5]], basis: "maker", source: SSAB_STRENX },
    ],
  },
  {
    family: "Bisalloy",
    density: 7850,
    grades: [
      { name: "Bisalloy Structural 60 (Bis 60)", bands: [[15, 1.5, 2], [Infinity, 2, 2.5]], basis: "proxy", source: "Proxy from Strenx 700: check Bisalloy Technical Guide Table 8.a" },
      { name: "Bisalloy Structural 70 (Bis 70)", bands: [[15, 1.5, 2], [Infinity, 2, 2.5]], basis: "proxy", source: "Proxy from Strenx 700: check Bisalloy Technical Guide Table 8.a" },
      { name: "Bisalloy Structural 80 (Bis 80)", bands: [[15, 1.5, 2], [Infinity, 2, 2.5]], basis: "proxy", source: "Proxy from Strenx 700: check Bisalloy Technical Guide Table 8.a" },
      { name: "Bisalloy Wear 320", bands: [[8, 2.5, 3], [20, 3, 4], [Infinity, 4, 5]], basis: "proxy", source: "Proxy (as Wear 400): check Bisalloy Technical Guide Table 8.a" },
      { name: "Bisalloy Wear 400 (Bis 400)", bands: [[8, 2.5, 3], [20, 3, 4], [Infinity, 4, 5]], basis: "proxy", source: "Proxy from Hardox 400: check Bisalloy Technical Guide Table 8.a" },
      { name: "Bisalloy Wear 450 (Bis 450)", bands: [[8, 3, 3.5], [20, 3.5, 4.5], [Infinity, 4.5, 5]], basis: "proxy", source: "Proxy from Hardox 450: check Bisalloy Technical Guide Table 8.a" },
      { name: "Bisalloy Wear 500 (Bis 500)", bands: [[8, 3.5, 4.5], [15, 4, 4.5], [20, 4.5, 5], [Infinity, 5.5, 6]], basis: "proxy", source: "Proxy from Hardox 500: check Bisalloy Technical Guide Table 8.a. Bisalloy: bend across the rolling direction only at 16 mm and over" },
    ],
  },
  {
    family: "Stainless steel",
    density: 7900,
    grades: [
      { name: "304 / 304L", bands: [[Infinity, 1, 1]], basis: "guideline", source: "General guideline (about 1t)" },
      { name: "316 / 316L", density: 8000, bands: [[Infinity, 1, 1]], basis: "guideline", source: "General guideline (about 1t)" },
      { name: "2205 Duplex", density: 7800, bands: [[Infinity, 2, 2]], basis: "guideline", source: "Rolled Alloys 2205 fabrication guide (2t)" },
    ],
  },
  {
    family: "Aluminium",
    density: 2700,
    grades: [
      { name: "5052-H32", density: 2680, bands: [[1.6, 1, 1], [Infinity, 1.5, 1.5]], basis: "guideline", source: "BlueScope Distribution 5052 data sheet" },
      { name: "5083-H321", density: 2660, bands: [[Infinity, 2, 2]], basis: "guideline", source: "General guideline (about 1.5–2t), unverified" },
      { name: "6061-T6", bands: [[3.2, 2.5, 2.5], [Infinity, 4, 4]], basis: "guideline", source: "Alcoa data (secondary sources): 6061-T6 cracks easily, use generous radii" },
    ],
  },
  {
    family: "Titanium",
    density: 4510,
    grades: [
      { name: "Grade 2", bands: [[1.8, 4, 4], [4.75, 5, 5]], basis: "standard", source: "ASTM B265 (sheet up to 4.75 mm; thicker plate: ask the supplier)" },
      { name: "Grade 5 (Ti-6Al-4V)", density: 4430, bands: [[1.8, 4.5, 4.5], [4.75, 5, 5]], basis: "standard", source: "ASTM B265 (sheet up to 4.75 mm; usually hot-formed when thicker)" },
    ],
  },
];

export const BASIS_LABEL = {
  maker: "Steel maker's table: check the current PDF",
  standard: "Published standard",
  guideline: "General guideline: confirm with your supplier",
  proxy: "No published figure found: borrowed from a similar grade. Verify with the supplier",
  none: "No published figure: ask the steel maker",
};

export function findGrade(family, gradeName) {
  const fam = MATERIALS.find((m) => m.family === family) || MATERIALS[0];
  const grade = fam.grades.find((g) => g.name === gradeName) || fam.grades[0];
  return { fam, grade, density: grade.density || fam.density };
}

/**
 * Safe minimum inside radius for a grade at a thickness.
 * direction: "transverse" | "longitudinal" | "unknown" (unknown uses the larger value).
 * Returns { radius, ratio, basis, source } or { radius: null, ... } when nothing is published.
 */
export function minRadius(family, gradeName, t, direction = "unknown") {
  const { grade } = findGrade(family, gradeName);
  const band = grade.bands.find(([max]) => Number(t) < max);
  if (!band) return { radius: null, ratio: null, basis: grade.basis === "none" ? "none" : "out_of_range", source: grade.bands.length ? `${grade.source} (no value for ${t} mm)` : grade.source };
  const ratio = direction === "transverse" ? band[1] : direction === "longitudinal" ? band[2] : Math.max(band[1], band[2]);
  return { radius: Math.ceil(ratio * Number(t) * 2) / 2, ratio, basis: grade.basis, source: grade.source };
}

/** Best guess at a family and grade from text read off a drawing, e.g. "HARDOX 450" or "Bis80". */
export function matchMaterial(material, grade) {
  const text = `${material || ""} ${grade || ""}`.toLowerCase().replace(/\s+/g, " ");
  for (const fam of MATERIALS) {
    for (const g of fam.grades) {
      const key = g.name.toLowerCase();
      const short = key.match(/(hardox|strenx|bis)\w*\s*(\d{2,4})/);
      if (text.includes(key) || (short && new RegExp(`${short[1].slice(0, 3)}\\w*\\s*-?${short[2]}\\b`).test(text))) return { family: fam.family, grade: g.name };
    }
  }
  if (/316/.test(text)) return { family: "Stainless steel", grade: "316 / 316L" };
  if (/2205|duplex/.test(text)) return { family: "Stainless steel", grade: "2205 Duplex" };
  if (/stainless|304|\bss\b/.test(text)) return { family: "Stainless steel", grade: "304 / 304L" };
  if (/5083/.test(text)) return { family: "Aluminium", grade: "5083-H321" };
  if (/6061/.test(text)) return { family: "Aluminium", grade: "6061-T6" };
  if (/alu/.test(text)) return { family: "Aluminium", grade: "5052-H32" };
  if (/ti.*(gr|grade)\s*5|6al/.test(text)) return { family: "Titanium", grade: "Grade 5 (Ti-6Al-4V)" };
  if (/titan/.test(text)) return { family: "Titanium", grade: "Grade 2" };
  if (/350/.test(text)) return { family: "Mild / structural steel", grade: "AS/NZS 3678 Gr 350" };
  return { family: "Mild / structural steel", grade: "AS/NZS 3678 Gr 250" };
}
