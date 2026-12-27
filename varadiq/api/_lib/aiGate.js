// Who may use the AI readers, and how often (supabase/security.sql).
// Every AI read needs a signed-in person, their 6-digit code if they turned on
// two-step sign-in, and room under today's limits. Uses the public Supabase
// settings; the person's own sign-in token proves who they are.
// If the limits can't be checked, the read is refused (so no surprise bills).

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "";
const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || "";

const REFUSE = {
  signin: [401, "signin"],
  mfa: [401, "mfa_required"],
  person: [429, "daily_limit"],
  total: [429, "busy_today"],
  kind: [400, "bad_kind"],
};

/**
 * Counts one AI read of this kind ('drawing' | 'email' | 'chat') for the
 * signed-in person. Returns true when allowed; otherwise sends the refusal
 * and returns false.
 */
export async function allowAi(req, res, kind) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error("AI limits are not set up: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY missing.");
    res.status(503).json({ error: "limits_unavailable" });
    return false;
  }
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) {
    res.status(401).json({ error: "signin" });
    return false;
  }
  let q;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/use_ai`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ kind }),
    });
    if (r.status === 401 || r.status === 403) q = { ok: false, reason: "signin" };
    else if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    else q = await r.json();
  } catch (error) {
    console.error("AI limits check failed:", error.message);
    res.status(503).json({ error: "limits_unavailable" });
    return false;
  }
  if (q?.ok) {
    res.setHeader("X-AI-Left", String(Math.max(0, (q.limit ?? 0) - (q.used ?? 0))));
    return true;
  }
  const [code, error] = REFUSE[q?.reason] || [429, "busy_today"];
  res.status(code).json({ error, limit: q?.limit });
  return false;
}
