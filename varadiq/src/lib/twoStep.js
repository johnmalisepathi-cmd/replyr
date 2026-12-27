import { supabase } from "./cloud.js";

// Two-step sign-in with an authenticator app (Google Authenticator, Microsoft
// Authenticator, Authy, 1Password...). Uses Supabase's built-in TOTP codes:
// the secret is created and kept by Supabase, never by our servers.

const fail = (error) => {
  if (error) throw new Error(error.message || "Something went wrong. Please try again.");
};

/** { on, factor, needsCode } for the signed-in person. */
export async function twoStepStatus() {
  if (!supabase) return { on: false, factor: null, needsCode: false };
  const { data, error } = await supabase.auth.mfa.listFactors();
  fail(error);
  const factor = (data?.totp || []).find((f) => f.status === "verified") || null;
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return { on: !!factor, factor, needsCode: aal?.currentLevel === "aal1" && aal?.nextLevel === "aal2" };
}

/** Starts setting up: returns the QR code picture, the typed key and the factor id. */
export async function startTwoStep() {
  const { data: list } = await supabase.auth.mfa.listFactors();
  // Clear any half-finished setup first.
  for (const f of (list?.all || []).filter((x) => x.status !== "verified")) await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "VaradIQ", friendlyName: `Authenticator app ${new Date().toISOString().slice(0, 10)}` });
  fail(error);
  return { id: data.id, qr: qrPicture(data.totp.qr_code), secret: data.totp.secret };
}

/** A safe picture address for the QR code (Supabase sends the SVG unescaped, and a "#" in it would cut it short). */
function qrPicture(qr) {
  let svg = String(qr || "").replace(/^data:image\/svg\+xml[^,]*,/, "");
  if (!svg.trim().startsWith("<")) {
    try {
      svg = decodeURIComponent(svg);
    } catch {
      /* keep as is */
    }
  }
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

/** Checks a 6-digit code (finishes setup, or passes the sign-in step). */
export async function checkCode(factorId, code) {
  const clean = String(code).replace(/\D/g, "");
  if (clean.length !== 6) throw new Error("Enter the 6-digit code from the app.");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean });
  if (error) throw new Error(/invalid|expired/i.test(error.message) ? "That code didn't match. Check the time on your phone is set automatically, and use the newest code." : error.message);
}

/** Cancels a half-finished setup. */
export async function cancelTwoStep(factorId) {
  if (factorId) await supabase.auth.mfa.unenroll({ factorId });
}

/** Turns two-step sign-in off (needs a sign-in that passed the code). */
export async function turnOffTwoStep(factorId) {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  fail(error);
  await supabase.auth.refreshSession();
}
