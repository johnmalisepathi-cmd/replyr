import { useEffect, useState } from "react";
import { cancelTwoStep, checkCode, startTwoStep, turnOffTwoStep, twoStepStatus } from "../lib/twoStep.js";

// Two-step sign-in screens: the 6-digit code step after signing in, and the
// on/off card on the Account page.

function CodeInput({ value, onChange, onEnter, autoFocus }) {
  return (
    <input
      className="input mt-2 w-44 text-center font-mono text-2xl tracking-[0.3em]"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={7}
      placeholder="123456"
      aria-label="6-digit code"
      autoFocus={autoFocus}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/[^\d ]/g, ""))}
      onKeyDown={(e) => e.key === "Enter" && onEnter()}
    />
  );
}

/** Shown after signing in, when two-step sign-in is on and the code hasn't been entered yet. */
export function TwoStepGate({ onDone, signOut }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const verify = async () => {
    setBusy(true);
    setErr("");
    try {
      const { factor } = await twoStepStatus();
      if (!factor) return onDone();
      await checkCode(factor.id, code);
      onDone();
    } catch (e) {
      setErr(e.message);
      setCode("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="section max-w-md py-12">
      <div className="card p-6">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-700">Two-step sign-in</p>
        <h1 className="mt-1 text-2xl font-bold">Enter your 6-digit code</h1>
        <p className="mt-2 text-sm text-slate-600">Open Google Authenticator (or the authenticator app you used) and type the code shown for <b>VaradIQ</b>.</p>
        <CodeInput value={code} onChange={setCode} onEnter={verify} autoFocus />
        {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-primary" onClick={verify} disabled={busy}>{busy ? "Checking…" : "Continue"}</button>
          <button className="btn-ghost" onClick={signOut}>Sign out</button>
        </div>
        <p className="mt-5 text-xs text-slate-500">Lost your phone? Email hello@varadiq.com from your account email and we'll check it's you before turning two-step sign-in off.</p>
      </div>
    </main>
  );
}

/** The Account page card: turn two-step sign-in on or off. */
export function TwoStepCard() {
  const [st, setSt] = useState(null); // { on, factor }
  const [setup, setSetup] = useState(null); // { id, qr, secret }
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  const load = () => twoStepStatus().then(setSt).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);

  const begin = async () => {
    setBusy(true);
    setErr("");
    setDone("");
    try {
      setSetup(await startTwoStep());
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  const confirm = async () => {
    setBusy(true);
    setErr("");
    try {
      await checkCode(setup.id, code);
      setSetup(null);
      setCode("");
      setDone("Two-step sign-in is on. Next time you sign in, VaradIQ will ask for a code from the app.");
      await load();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  const cancel = async () => {
    await cancelTwoStep(setup?.id).catch(() => {});
    setSetup(null);
    setCode("");
    setErr("");
  };
  const off = async () => {
    if (!window.confirm("Turn off two-step sign-in? Your account will only be protected by the sign-in email.")) return;
    setBusy(true);
    setErr("");
    try {
      await turnOffTwoStep(st.factor.id);
      setDone("Two-step sign-in is off.");
      await load();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  return (
    <div className="card mt-6 p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">Two-step sign-in</p>
          <p className="mt-1 text-sm text-slate-600">After the sign-in email, VaradIQ also asks for a 6-digit code from an app on your phone. Someone who gets into your email still can't get into VaradIQ.</p>
        </div>
        {st && <span className={`chip shrink-0 ${st.on ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{st.on ? "On" : "Off"}</span>}
      </div>

      {st && !st.on && !setup && (
        <button className="btn-primary mt-4" onClick={begin} disabled={busy}>{busy ? "Starting…" : "Turn on with Google Authenticator"}</button>
      )}

      {setup && (
        <ol className="mt-4 space-y-4 text-sm">
          <li>
            <b>1. Get the app.</b> Install <b>Google Authenticator</b> from the App Store or Google Play. (Microsoft Authenticator, Authy or 1Password work too.)
          </li>
          <li>
            <b>2. Scan this code.</b> In the app tap <b>+</b> → <b>Scan a QR code</b>.
            <div className="mt-2 inline-block rounded-xl border border-slate-200 bg-white p-2">
              <img src={setup.qr} alt="QR code to add VaradIQ to your authenticator app" width={176} height={176} />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Can't scan? Choose <b>Enter a setup key</b> and type: <span className="select-all break-all font-mono text-slate-800">{setup.secret.match(/.{1,4}/g).join(" ")}</span>
            </p>
          </li>
          <li>
            <b>3. Type the 6-digit code</b> the app now shows for VaradIQ.
            <div>
              <CodeInput value={code} onChange={setCode} onEnter={confirm} />
            </div>
            <div className="mt-3 flex gap-2">
              <button className="btn-primary" onClick={confirm} disabled={busy}>{busy ? "Checking…" : "Turn on"}</button>
              <button className="btn-ghost" onClick={cancel}>Cancel</button>
            </div>
          </li>
        </ol>
      )}

      {st?.on && !setup && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-600">On since {new Date(st.factor.created_at).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}.</p>
          <button className="btn-ghost text-sm" onClick={off} disabled={busy}>Turn off</button>
        </div>
      )}

      {done && <p className="mt-3 text-sm text-emerald-700" role="status">{done}</p>}
      {err && <p className="mt-3 text-sm text-red-700" role="alert">{err}</p>}
    </div>
  );
}
