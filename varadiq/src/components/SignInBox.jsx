import { useState } from "react";
import { cloudEnabled, sendMagicLink } from "../lib/cloud.js";

// Email sign-in (no password). After tapping the link in the email, the
// person comes back to `next`.
export default function SignInBox({ title, text, next }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState("");

  if (!cloudEnabled) return <p className="card p-6 text-slate-600">Sign-in is not available right now. Please email hello@varadiq.com.</p>;

  return (
    <div className="card mx-auto max-w-md p-6">
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{text}</p>
      {sent ? (
        <p className="mt-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800" role="status">
          📧 Check your email for a sign-in link from VaradIQ, and open it on this device. It works once and expires in 1 hour.
        </p>
      ) : (
        <form
          className="mt-5 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setNote("");
            const { error } = await sendMagicLink(email, next);
            setBusy(false);
            if (!error) return setSent(true);
            setNote(/load failed|failed to fetch|network/i.test(error) ? "We couldn't reach the sign-in service just now. Please try again in a minute." : error);
          }}
        >
          <label htmlFor="si-email" className="label">Email</label>
          <input id="si-email" type="email" required autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com.au" />
          <button type="submit" disabled={busy} className="btn-dark w-full py-3">{busy ? "Sending…" : "Email me a sign-in link"}</button>
          {note && <p className="text-sm text-red-700" role="alert">{note}</p>}
          <p className="pt-1 text-xs text-slate-500">No password needed. We'll only use your email for your quotes and account.</p>
        </form>
      )}
    </div>
  );
}
