// Two-step sign-in (Google Authenticator) for server code that uses the
// Supabase secret key, which skips the database's own checks.

/** The claims inside a sign-in token. Only use after Supabase has verified the token (auth.getUser). */
function claims(token) {
  try {
    const part = String(token).split(".")[1] || "";
    return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  } catch {
    return {};
  }
}

/**
 * True when the person hasn't turned on two-step sign-in, or when this sign-in
 * passed the 6-digit code ("aal2"). `user` is from auth.getUser(token).
 */
export function passedTwoStep(user, token) {
  return !twoStepOn(user) || claims(token).aal === "aal2";
}

/** True when the person has turned on two-step sign-in. */
export function twoStepOn(user) {
  return (user?.factors || []).some((f) => f.status === "verified");
}
