import { supabase } from "./cloud.js";

// Calls one of VaradIQ's AI readers as the signed-in person. The server checks
// the sign-in, the two-step code (if turned on) and today's limits.

/** Friendly words for the refusals every AI reader can give. */
export const AI_LIMIT_ERR = {
  signin: "Please sign in first (it's free). Reading drawings and emails needs an account.",
  mfa_required: "Enter your 6-digit code from Google Authenticator first.",
  daily_limit: "You've used today's AI reads. They reset each day at 8am Perth time.",
  busy_today: "VaradIQ's AI has reached today's limit for everyone. Try again tomorrow, or enter the sizes by hand.",
  limits_unavailable: "The AI reader is resting right now. Please try again in a few minutes.",
};

/** POSTs JSON with the person's sign-in. Returns { res, data }. */
export async function aiPost(url, body) {
  const headers = { "Content-Type": "application/json" };
  const token = supabase ? (await supabase.auth.getSession()).data?.session?.access_token : null;
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}
