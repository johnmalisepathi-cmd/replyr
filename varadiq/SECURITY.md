# VaradIQ security checklist (for developers)

## Already in the code

- **Secret keys stay on the server.** `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `CRON_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `ANTHROPIC_API_KEY` are Vercel variables of type **Secret**. Never prefix them with `VITE_` (anything starting `VITE_` is sent to every browser).
- **Row-level security** on every table: each person sees only their own rows (see `supabase/*.sql`).
- **Stripe webhook signature** is checked (`api/stripe-webhook.js`).
- **AI readers need sign-in and have daily limits** (`api/_lib/aiGate.js` → `use_ai()` in `supabase/security.sql`). If the limits can't be checked, the read is refused, so a database outage can't cause a surprise bill.
- **Two-step sign-in (TOTP: Google Authenticator and similar apps)**: people turn it on in Account. Once it's on:
  - the website asks for the code after the sign-in email (`src/components/TwoStep.jsx`);
  - the database refuses a sign-in without the code (restrictive policies using `mfa_ok()` in `supabase/security.sql`, storage included);
  - server code that uses the secret key checks it too (`api/_lib/twoStep.js` in `api/rfq.js` and `api/notify.js`).
- **Admins must have two-step sign-in on**: the admin page and the admin-only actions (`quotefile`, `invite`, `release`) are refused without it.
- **Security headers** in `vercel.json`: content rules (no outside or injected scripts, no framing), HTTPS only, no sniffing. `'unsafe-eval'` is allowed only because the STEP 3D reader (occt-import-js) needs it. If you add a new outside service (analytics, chat widget, maps), add its host to the right line of `Content-Security-Policy` or it will be blocked.

## To do when finishing the backend

1. Restore the Supabase project, then run in SQL Editor, in order: `schema.sql`, `market.sql`, `rfq.sql`, `orders.sql`, `planner.sql`, `limits.sql`, `security.sql`.
2. Supabase → Authentication → Multi-Factor: check **TOTP** is enabled (it is by default).
3. Turn on two-step sign-in for every admin account (Account page), and for the Supabase, Vercel, Stripe, Resend, GitHub and domain-registrar logins themselves.
4. Make the GitHub repository **private** (Settings → General → Danger Zone → Change visibility).
5. Supabase Pro plan (no pausing, daily backups). Test a restore once.
6. Lost-phone process: check the person's identity (sign-in email plus a detail only they know), then remove their factor in Supabase → Authentication → Users → the user → Multi-Factor. Record who did it and when.
7. Rotate any key that was ever pasted into chat, email or a screenshot.
8. Review AI limits in Table Editor → `app_settings` once real usage is known. Set a monthly spend limit in the Anthropic Console as a last guard.
9. Before launch: run an independent security test (pen test) on sign-in, quotes, payments and file downloads.
