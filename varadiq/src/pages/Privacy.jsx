import { go } from "../lib/router.js";

export default function Privacy() {
  return (
    <main className="section max-w-3xl py-12">
      <button onClick={() => go("/")} className="text-sm text-slate-500 hover:text-slate-900">← Home</button>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">Privacy & how it works</h1>
      <div className="mt-6 space-y-6 text-slate-700">
        <section>
          <h2 className="text-lg font-semibold text-slate-900">Quote requests, drawings and workshops</h2>
          <p className="mt-2">
            <strong>Quote requests.</strong> When you request a quote, we store your email, name, phone (if given), job details and
            the files you upload, in private storage (Supabase). Only you and the VaradIQ team can open them. To get prices, we share
            the drawings and details of each part only with the workshops we ask to quote that part. We don't sell your designs or use
            them for anything else.
          </p>
          <p className="mt-2">
            <strong>Workshops.</strong> When a workshop joins, we store its business and contact details and capabilities. We use them
            to check the workshop and to send it requests for quotes. Customers see the finished quote from VaradIQ, not your
            contact details, unless you agree otherwise.
          </p>
          <p className="mt-2">
            <strong>AI reading.</strong> When you ask VaradIQ to read a drawing, sketch, description or email (Develop and the job
            planner's Rollie), that file or text is sent to our AI provider (Anthropic) only to read it, and the result comes back to
            you. It is not used to train AI models. Reading needs a free account, and each account has a daily limit.
          </p>
          <p className="mt-2">
            <strong>Job planner.</strong> Signed in, your planner jobs and suppliers are saved privately in your account. Signed out,
            they stay in this browser only; use <em>Clear this browser</em> on the planner on a shared computer.
          </p>
          <p className="mt-2">
            <strong>Security.</strong> Each person can only see their own requests, quotes and jobs. You can turn on two-step sign-in
            (a 6-digit code from Google Authenticator) on your Account page; VaradIQ admins must use it.
          </p>
          <p className="mt-2">
            <strong>Emails.</strong> We email you about your quotes or your workshop profile (sent through Resend). To have your
            requests, files or workshop details removed, email hello@varadiq.com.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-slate-900">What we collect on this website</h2>
          <p className="mt-2">
            If you join early access, we receive your first name, email, where you live, the first goal you'd like watched and any
            note you add. We use it only to contact you about early access. We don't sell it or share it for marketing.
          </p>
          <p className="mt-2">
            The app keeps your goals, plan and location in your own browser (local storage). They are not sent to us. When you use the AI
            features, your words and goals are sent to the AI service to produce the answer.
          </p>
          <p className="mt-2">
            <strong>Your account.</strong> If you sign in, we store your email and your goals, plans and saved finds in our
            database (Supabase) so they appear on every device and so your agent can watch them. Only you can read them. You can
            delete them at any time from your Account page.
          </p>
          <p className="mt-2">
            <strong>Daily watch and alert emails.</strong> If you turn on "Watch daily" for a goal, each morning our server sends
            that goal (and your suburb or city, country and currency) to the AI service to search the web again, saves what it
            finds in your account, and emails you when something is cheaper or better. You can stop watching a goal at any time,
            and every alert email has a link to stop alert emails. Emails are sent through Resend.
          </p>
          <p className="mt-2">
            <strong>Your location.</strong> If you tap "Use my current location", your browser asks your permission first. Your
            location is used to measure distances and to search near you. It is saved in your browser and, if you sign in, with
            your goals in your account. To show your
            suburb's name, or when you type a suburb or postcode, that place is looked up with OpenStreetMap's free Nominatim
            service.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-slate-900">Where suggestions come from</h2>
          <p className="mt-2">
            At launch, VaradIQ will use licensed travel, retail, property and restaurant data, plus official sources for things
            like interest rates and grants, and will link back to each source. In early access, some places and prices shown are examples; live web search results link to the real provider.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-slate-900">AI limitations</h2>
          <p className="mt-2">
            AI suggestions help you decide where to look. They aren't professional, financial or legal advice. Check prices, terms
            and availability with the provider before you book or buy. VaradIQ never books, buys or pays on your behalf.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-slate-900">Your rights</h2>
          <p className="mt-2">
            You can ask us to access, correct or delete your details at any time by replying to any email from us. We handle
            personal information in line with the Australian Privacy Principles.
          </p>
        </section>
        <p className="text-sm text-slate-500">This is a pre-launch summary and will be replaced by a full privacy policy before paid plans open.</p>
      </div>
    </main>
  );
}
