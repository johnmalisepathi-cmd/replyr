import { lazy, Suspense, useEffect, useState } from "react";
import { go, useRoute } from "./lib/router.js";
import { useAppState } from "./lib/store.js";
import { setCurrentLocale } from "./lib/locale.js";
import { Footer, Nav, SampleBanner } from "./components/ui.jsx";
import Home from "./pages/Home.jsx";
import Onboarding from "./pages/Onboarding.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Goal from "./pages/Goal.jsx";
import Pipeline from "./pages/Pipeline.jsx";
import Privacy from "./pages/Privacy.jsx";
import Account from "./pages/Account.jsx";
import Market from "./pages/Market.jsx";
import Quote from "./pages/Quote.jsx";
import Suppliers from "./pages/Suppliers.jsx";
import Admin from "./pages/Admin.jsx";
import { isAdmin } from "./lib/market.js";
import { twoStepStatus } from "./lib/twoStep.js";
import { TwoStepGate } from "./components/TwoStep.jsx";
// The engineering tools load only when opened (3D and PDF libraries are large).
const Develop = lazy(() => import("./pages/Develop.jsx"));
const Planner = lazy(() => import("./pages/Planner.jsx"));
const MyQuotes = lazy(() => import("./pages/MyQuotes.jsx"));
const Jobs = lazy(() => import("./pages/Jobs.jsx"));

const NEEDS_PROFILE = ["/dashboard", "/pipeline", "/goal"];
// The manufacturing marketplace. The older goal-agent pages still open by
// their address but are no longer linked.
const MARKET = ["/", "/quote", "/suppliers", "/admin", "/account", "/privacy", "/develop", "/planner", "/my-quotes", "/jobs"];

export default function App() {
  const route = useRoute();
  const { profile, setProfile, pipeline, setStage, progress, goalActions, user, sync, signOut, authReady } = useAppState();
  // Signed in on a new device: wait for the account's goals before deciding where to go.
  const market = MARKET.includes(route);
  const waiting = !authReady || (!market && !!user && (sync === "idle" || sync === "loading"));
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (user) isAdmin().then(setAdmin).catch(() => setAdmin(false));
    else setAdmin(false);
  }, [user]);
  // Two-step sign-in: after the sign-in email, ask for the authenticator code.
  const [needsCode, setNeedsCode] = useState(false);
  useEffect(() => {
    if (!user) return setNeedsCode(false);
    twoStepStatus().then((s) => setNeedsCode(s.needsCode)).catch(() => setNeedsCode(false));
  }, [user]);
  const blocked = !waiting && !profile && NEEDS_PROFILE.some((p) => route.startsWith(p));
  setCurrentLocale(profile);

  // App screens need goals — send first-time visitors to add some.
  useEffect(() => {
    if (blocked) go("/onboarding");
  }, [blocked]);

  let page;
  if (needsCode && route !== "/privacy") page = <TwoStepGate onDone={() => { setNeedsCode(false); isAdmin().then(setAdmin); }} signOut={async () => { await signOut(); go("/"); }} />;
  else if (blocked) page = null;
  else if (waiting && route !== "/" && route !== "/privacy")
    page = <main className="section py-16 text-center text-slate-500" role="status">Loading…</main>;
  else if (route === "/quote") page = <Quote user={user} />;
  else if (route === "/suppliers") page = <Suppliers user={user} />;
  else if (route === "/admin") page = <Admin user={user} />;
  else if (route === "/my-quotes") page = <Suspense fallback={<main className="section py-16 text-center text-slate-500" role="status">Loading…</main>}><MyQuotes user={user} /></Suspense>;
  else if (route === "/jobs") page = <Suspense fallback={<main className="section py-16 text-center text-slate-500" role="status">Loading…</main>}><Jobs user={user} /></Suspense>;
  else if (route === "/planner") page = <Suspense fallback={<main className="section py-16 text-center text-slate-500" role="status">Loading…</main>}><Planner user={user} /></Suspense>;
  else if (route === "/develop") page = <Suspense fallback={<main className="section py-16 text-center text-slate-500" role="status">Loading…</main>}><Develop user={user} /></Suspense>;
  else if (route === "/onboarding") page = <Onboarding profile={profile} setProfile={setProfile} />;
  else if (route === "/dashboard") page = <Dashboard user={user} profile={profile} setProfile={setProfile} pipeline={pipeline} progress={progress} goalActions={goalActions} />;
  else if (route === "/pipeline") page = <Pipeline profile={profile} pipeline={pipeline} setStage={setStage} />;
  else if (route.startsWith("/goal/"))
    page = <Goal key={route} id={route.split("/")[2]} profile={profile} setProfile={setProfile} pipeline={pipeline} setStage={setStage} progress={progress} goalActions={goalActions} user={user} />;
  else if (route === "/privacy") page = <Privacy />;
  else if (route === "/account") page = <Account user={user} sync={sync} signOut={signOut} />;
  else if (route === "/goals") page = <Home hasProfile={!!profile} setProfile={setProfile} />;
  else page = <Market />;

  const inApp = !market && route !== "/goals";

  return (
    <div className="flex min-h-screen flex-col">
      <Nav route={route} hasProfile={!!profile} user={user} market={market || route === "/goals"} admin={admin} />
      {inApp && <SampleBanner />}
      <div className={`flex-1 ${route === "/" || route === "" || route === "/goals" ? "bg-navy-950 pb-16" : "pb-20"}`}>{page}</div>
      <Footer />
    </div>
  );
}
