import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Lenis from "lenis";
import { motion, useInView, useScroll, useTransform, useReducedMotion } from "motion/react";
import { ArrowRight, ArrowUpRight, ShieldAlert } from "lucide-react";
import { ParticleField } from "@/components/landing/ParticleField";
import { HERO_BPM } from "@/components/landing/cardiacCycle";
import { Preloader } from "@/components/landing/Preloader";
import { SignalPath } from "@/components/landing/SignalPath";
import { VitalStories } from "@/components/landing/SignalIllustrations";
import { DashboardMock } from "@/components/landing/DashboardMock";
import { EcgTrace } from "@/components/landing/EcgTrace";
import { useCountUp } from "@/components/cards/StatCard";
import { usePrefs } from "@/lib/store";
import { prefersReducedMotion, supportsWebGL } from "@/lib/utils";

const AnatomicalHeartCanvas = lazy(() =>
  import("@/components/landing/AnatomicalHeart").then((m) => ({ default: m.AnatomicalHeartCanvas })),
);

/** The anatomical heart: its own structure, separate from the page-wide particle field. */
function HeroHeart({ onBeat, onReady }: { onBeat: (b: number) => void; onReady: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "100px" });
  const [webgl] = useState(() => supportsWebGL());
  const [reduced] = useState(() => prefersReducedMotion());
  useEffect(() => {
    if (!webgl) onReady();
  }, [webgl, onReady]);
  return (
    <div ref={ref} className="absolute inset-0">
      <div aria-hidden className="absolute left-1/2 top-1/2 size-[70%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(255_90_90/0.16),rgb(255_90_90/0.04)_55%,transparent)]" />
      {webgl && (
        <Suspense fallback={null}>
          <AnatomicalHeartCanvas active={inView} reduced={reduced} onBeat={onBeat} onReady={onReady} />
        </Suspense>
      )}
    </div>
  );
}

/* ---------- Reveal observer: adds .is-in; clip variants observe their parent (Chrome IO + clip-path). ---------- */
function useReveal(root: React.RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !root.current) return;
    const els = Array.from(root.current.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (prefersReducedMotion()) {
      els.forEach((e) => e.classList.add("is-in"));
      return;
    }
    const map = new Map<Element, HTMLElement[]>();
    els.forEach((el) => {
      const v = el.dataset.reveal;
      const target = v === "clip" || v === "wipe" ? (el.parentElement ?? el) : el;
      map.set(target, [...(map.get(target) ?? []), el]);
    });
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          map.get(e.target)?.forEach((el) => el.classList.add("is-in"));
          io.unobserve(e.target);
        });
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.05 },
    );
    map.forEach((_, t) => io.observe(t));
    return () => io.disconnect();
  }, [root, enabled]);
}

function useLenis(enabled: boolean) {
  const lenis = useRef<Lenis | null>(null);
  useEffect(() => {
    if (!enabled || prefersReducedMotion()) return;
    const l = new Lenis({ lerp: 0.11, smoothWheel: true });
    lenis.current = l;
    let raf = 0;
    const loop = (t: number) => {
      l.raf(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      l.destroy();
      lenis.current = null;
    };
  }, [enabled]);
  return lenis;
}

/* ---------- Small pieces ---------- */

function BeatCounter({ beatRef }: { beatRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div className="relative grid size-[68px] place-items-center rounded-full border border-line-strong sm:size-[104px]">
      <div ref={beatRef} className="absolute inset-0 rounded-full border border-accent opacity-0" />
      <div className="text-center">
        <p className="wide font-display text-[22px] font-extrabold leading-none text-ink tabular sm:text-[34px]">{HERO_BPM}</p>
        <p className="mono-label mt-1 text-[9px] text-ink-3">BPM</p>
      </div>
    </div>
  );
}

function SectionHead({ n, kicker, title, body }: { n: string; kicker: string; title: React.ReactNode; body?: React.ReactNode }) {
  return (
    <div className="mb-12 grid gap-6 md:mb-16 lg:grid-cols-[1fr_1fr] lg:items-end">
      <div>
        <p className="mono-label flex items-center gap-3 text-ink-3" data-reveal="fade">
          <span className="font-bold text-amber-400">{n}</span>
          <span className="h-px w-10 bg-gradient-to-r from-amber-400 to-red-500" />
          <span className="text-amber-200/90">{kicker}</span>
        </p>
        <div className="overflow-hidden">
          <h2
            data-reveal="clip"
            className="wide mt-5 font-display text-[clamp(34px,5.2vw,72px)] font-extrabold leading-[0.95] tracking-[-0.035em] text-ink"
          >
            {title}
          </h2>
        </div>
      </div>
      {body && (
        <p data-reveal="fade" style={{ ["--d" as string]: 120 }} className="max-w-xl text-[16px] leading-relaxed text-ink-2 lg:justify-self-end">
          {body}
        </p>
      )}
    </div>
  );
}

function Stat({ value, suffix, label }: { value: number; suffix?: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setOn(true), { threshold: 0.4 });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const n = useCountUp(on ? value : 0, 1400);
  return (
    <div ref={ref} className="liquid-glass-card rounded-2xl p-7 border border-white/10">
      <p className="wide font-display text-[clamp(44px,6.5vw,84px)] font-extrabold leading-none tracking-[-0.04em] text-ink tabular">
        {n}
        {suffix && <span className="bg-gradient-to-r from-amber-400 to-red-500 bg-clip-text text-transparent">{suffix}</span>}
      </p>
      <p className="mt-3 max-w-[22ch] text-[14px] text-ink-2 leading-snug">{label}</p>
    </div>
  );
}

const SAFETY = [
  { k: "Stale is never live.", d: "A reading older than the freshness window is labelled stale with its timestamp. It does not keep glowing green." },
  { k: "Missing is never zero.", d: "No value means “Unavailable” or “No recent reading”. Trends show gaps instead of joining across them." },
  { k: "Poor contact isn’t a reading.", d: "When the band reports poor skin contact, its numbers are flagged and left out of every trend." },
  { k: "Out of range, not a diagnosis.", d: "Neutral wording only. Ranges are placeholders until qualified clinicians define and review them." },
];

const ROLES = [
  { r: "Nurse", items: ["Assigned patients and the live monitoring wall", "Active alerts and acknowledgement", "Device and sensor-contact status"] },
  { r: "Doctor", items: ["Assigned patients with vital trends", "Alert history per patient", "Reports over a chosen period"] },
  { r: "Administrator", items: ["Patients, devices and staff in one place", "Reports, uptime and missing-reading summaries", "Settings and the API connection"] },
];

/* ---------- Page ---------- */

export default function LandingPage() {
  const root = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const beatRing = useRef<HTMLDivElement>(null);
  const [heartReady, setHeartReady] = useState(false);
  const [stage, setStage] = useState(false);
  const reduce = useReducedMotion();
  const signedIn = usePrefs((p) => p.signedInAs);
  const appHref = signedIn ? "/app" : "/login";
  const lenis = useLenis(stage);

  useEffect(() => {
    document.title = "Smart Patient Monitor — every heartbeat, accounted for";
    document.documentElement.classList.add("theme-signal");
    document.body.style.background = "#050807";
    return () => {
      document.documentElement.classList.remove("theme-signal", "stage-ready");
      document.body.style.background = "";
    };
  }, []);

  // If WebGL is slow to initialise, don't hold the preloader hostage.
  useEffect(() => {
    const t = setTimeout(() => setHeartReady(true), 2500);
    return () => clearTimeout(t);
  }, []);

  const onStage = useCallback(() => {
    setStage(true);
    document.documentElement.classList.add("stage-ready");
  }, []);

  useReveal(root, stage);

  const { scrollYProgress } = useScroll({ target: hero, offset: ["start start", "end start"] });
  const heartOpacity = useTransform(scrollYProgress, [0, 0.85], [1, 0]);
  const heartScale = useTransform(scrollYProgress, [0, 1], [1, reduce ? 1 : 0.82]);
  const heroUiY = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : -80]);

  const onHeartReady = useCallback(() => setHeartReady(true), []);

  const onBeat = useCallback((b: number) => {
    const el = beatRing.current;
    if (!el) return;
    el.style.opacity = String(Math.min(1, b) * 0.9);
    el.style.transform = `scale(${1 + b * 0.14})`;
  }, []);

  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    if (lenis.current) lenis.current.scrollTo(el, { offset: -20 });
    else el.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <div ref={root} className="theme-signal relative min-h-dvh overflow-x-clip bg-bg font-sans text-ink">
      <ParticleField className="pointer-events-none fixed inset-0 z-0" variant="rbc" />
      <Preloader ready={heartReady} onDone={onStage} />

      {/* Nav */}
      <header className="fixed inset-x-0 top-0 z-50">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[linear-gradient(var(--bg)_20%,transparent)] opacity-90" />
        <div className="relative mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:h-20 sm:px-8">
          <Link to="/" className="flex items-center gap-2.5" aria-label="Smart Patient Monitor home">
            <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
              <path d="M2 17h7l2.5-6 4 12 3-9 2 3H30" fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="mono-label whitespace-nowrap text-[11px] text-ink sm:text-[12px]">Smart Patient Monitor</span>
          </Link>
          <nav aria-label="Sections" className="hidden items-center gap-1 rounded-full liquid-glass-pill p-1 md:flex">
            {[
              ["system", "System"],
              ["signals", "Signals"],
              ["product", "Product"],
              ["safety", "Safety"],
              ["roles", "Roles"],
            ].map(([id, l]) => (
              <a key={id} href={`#${id}`} onClick={go(id!)} className="mono-label rounded-full px-3.5 py-2 text-[11px] text-ink-2 transition-all hover:bg-white/10 hover:text-ink">
                {l}
              </a>
            ))}
          </nav>
          <Link
            to={appHref}
            className="group inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-accent pl-4 pr-3 text-[13px] font-bold text-accent-ink transition-transform hover:-translate-y-0.5"
          >
            <span className="sm:hidden">Dashboard</span>
            <span className="hidden sm:inline">Open dashboard</span>
            <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </Link>
        </div>
      </header>

      <main className="relative z-10">
        {/* ---------------- Hero ---------------- */}
        <section ref={hero} className="relative h-[100svh] min-h-[640px] overflow-hidden">
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(60%_55%_at_50%_45%,rgb(79_240_210/0.07),transparent_70%)]" />
          <motion.div
            className="absolute inset-x-0 top-[13%] h-[42%] md:inset-x-auto md:right-[4%] md:top-[11%] md:h-[60%] md:w-[44%]"
            style={{ opacity: heartOpacity, scale: heartScale }}
            role="img"
            aria-label="Three-dimensional anatomical human heart, beating"
          >
            <HeroHeart onBeat={onBeat} onReady={onHeartReady} />
          </motion.div>

          <motion.div className="pointer-events-none absolute inset-0" style={{ y: heroUiY }}>
            {/* tag chips, left */}
            <ul className="absolute left-4 top-24 hidden space-y-2 sm:left-8 sm:top-32 md:block" data-reveal="fade">
              {["Heart rate", "SpO₂", "Contact quality", "Fall detection"].map((t, i) => (
                <li key={t} className="mono-label flex items-center gap-3 text-[11px] text-ink-2">
                  <span className="text-ink-3">0{i + 1}</span>
                  <span className="rounded-full border border-line-strong bg-[color-mix(in_oklab,var(--bg)_55%,transparent)] px-3 py-1.5 backdrop-blur-sm">{t}</span>
                </li>
              ))}
            </ul>
            {/* counter, right */}
            <div className="absolute right-4 top-20 flex flex-col items-end gap-2 sm:right-8 sm:top-28" data-reveal="fade">
              <BeatCounter beatRef={beatRing} />
              <p className="mono-label text-[9px] text-ink-3">Illustration · not patient data</p>
            </div>

            {/* headline + copy */}
            <div className="absolute inset-x-0 bottom-0 px-4 pb-8 sm:px-8 sm:pb-12">
              <div className="mx-auto grid max-w-[1440px] items-end gap-8 lg:grid-cols-[1.5fr_1fr]">
                <h1 className="ultrawide font-display text-[clamp(40px,7.6vw,124px)] font-extrabold uppercase leading-[0.86] tracking-[-0.045em] text-ink">
                  <span className="hero-line">
                    <span style={{ ["--d" as string]: 0 }}>Every</span>
                  </span>
                  <span className="hero-line">
                    <span style={{ ["--d" as string]: 90 }}>heartbeat,</span>
                  </span>
                  <span className="hero-line">
                    <span style={{ ["--d" as string]: 180, color: "#facc15" }} className="text-yellow-400">accounted for.</span>
                  </span>
                </h1>
                <div className="pointer-events-auto max-w-md lg:justify-self-end lg:pb-3" data-reveal="fade" style={{ ["--d" as string]: 300 }}>
                  <p className="text-[15px] leading-relaxed text-ink-2 sm:text-[16px]">
                    A wrist wearable streams heart rate, SpO₂, sensor contact and fall status into a calm dashboard for nurses,
                    doctors and administrators.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link to={appHref} className="group inline-flex h-12 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-bold text-bg transition-transform hover:-translate-y-0.5">
                      See the dashboard <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                    </Link>
                    <a href="#system" onClick={go("system")} className="inline-flex h-12 items-center rounded-full border border-line-strong px-5 text-[14px] font-semibold text-ink hover:bg-surface-2">
                      How it works
                    </a>
                  </div>
                  <p className="mono-label mt-5 flex items-center gap-2 text-[10px] text-ink-3">
                    <ShieldAlert className="size-3.5" /> Academic prototype · not a medical device
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
          <div aria-hidden className="absolute bottom-6 left-1/2 hidden h-12 w-px -translate-x-1/2 overflow-hidden bg-line lg:block">
            <span className="scroll-cue block h-full w-full bg-accent" />
          </div>
        </section>

        {/* ---------------- Project Sections (2nd page onwards): Liquid Glass & Yellow/Red Palette ---------------- */}
        <div className="project-theme relative">
          {/* ---------------- Marquee ---------------- */}
          <div className="liquid-glass-section border-y border-white/10 py-4" aria-hidden>
            <div className="loop is-live flex overflow-hidden">
              <div className="marquee-track flex shrink-0 gap-10 pr-10">
                {Array.from({ length: 2 }).flatMap((_, k) =>
                  ["Heart rate", "SpO₂", "Contact quality", "Fall detection", "STM32", "ESP32", "Express API", "Firestore", "Polling, not push", "Synthetic demo data"].map((w, idx) => (
                    <span key={`${k}-${w}`} className="mono-label flex items-center gap-10 whitespace-nowrap text-[12px] text-ink-2">
                      {w}
                      <span className={`size-1.5 rounded-full ${idx % 2 === 0 ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]" : "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.8)]"}`} />
                    </span>
                  )),
                )}
              </div>
            </div>
          </div>

          {/* ---------------- 01 System ---------------- */}
          <section id="system" className="liquid-glass-section relative scroll-mt-20 border-b border-white/8 py-24 md:py-36">
            <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
            <SectionHead
              n="01"
              kicker="The signal path"
              title={
                <>
                  From wrist
                  <br />
                  to ward screen.
                </>
              }
              body="Each reading travels through six stages. The API and database are tested with simulated JSON. The full path from sensor to screen is not yet proven end to end, and the page says so."
            />
            <SignalPath />
            </div>
          </section>

          {/* ---------------- 02 Signals ---------------- */}
          <section id="signals" className="liquid-glass-section relative scroll-mt-20 border-b border-white/8 py-24 sm:py-36 overflow-hidden">
            <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
              <SectionHead
                n="02"
                kicker="What it watches"
                title={
                  <>
                    Five signals.
                    <br />
                    One clear picture.
                  </>
                }
                body="Every value comes with its unit and timestamp, and anything missing or unreliable is said so."
              />
              <VitalStories />
            </div>
          </section>

          {/* ---------------- 03 Product ---------------- */}
          <ProductSection />

          {/* ---------------- 04 Safety ---------------- */}
          <section id="safety" className="liquid-glass-section relative scroll-mt-20 border-b border-white/8 py-24 md:py-36">
            <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
            <SectionHead
              n="04"
              kicker="Rules the interface keeps"
              title={
                <>
                  Calm, because
                  <br />
                  it’s careful.
                </>
              }
            />
            <ol className="space-y-4">
              {SAFETY.map((s, i) => (
                <li
                  key={s.k}
                  className="liquid-glass-card group grid gap-3 rounded-2xl p-6 sm:p-8 md:grid-cols-[90px_1.3fr_1fr] md:items-baseline md:gap-8"
                >
                  <span className="mono-label font-bold text-amber-400 flex items-center gap-2" data-reveal="fade">
                    <span className="size-1.5 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]" />
                    R.0{i + 1}
                  </span>
                  <div className="overflow-hidden">
                    <p
                      data-reveal="clip"
                      style={{ ["--d" as string]: i * 60 }}
                      className="wide font-display text-[clamp(24px,3.2vw,46px)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink transition-colors group-hover:text-amber-300"
                    >
                      {s.k}
                    </p>
                  </div>
                  <p data-reveal="fade" style={{ ["--d" as string]: 100 + i * 60 }} className="max-w-md text-[15px] leading-relaxed text-ink-2">
                    {s.d}
                  </p>
                </li>
              ))}
            </ol>
            </div>
          </section>

          {/* ---------------- 05 Roles ---------------- */}
          <section id="roles" className="liquid-glass-section relative scroll-mt-20 border-b border-white/8 py-24 sm:py-36">
            <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
              <SectionHead
                n="05"
                kicker="Built for three roles"
                title={
                  <>
                    One system,
                    <br />
                    three views.
                  </>
                }
                body="Navigation adapts to the person using it. Real access control will live on the server; the interface never pretends otherwise."
              />
              <div className="grid gap-5 md:grid-cols-3">
                {ROLES.map((r, i) => (
                  <article
                    key={r.r}
                    data-reveal="fade"
                    style={{ ["--d" as string]: i * 90 }}
                    className="liquid-glass-card group relative overflow-hidden rounded-3xl p-8"
                  >
                    <div aria-hidden className="absolute -top-12 -right-12 size-36 rounded-full bg-gradient-to-br from-amber-500/10 to-red-500/10 blur-xl pointer-events-none" />
                    <div className="relative">
                      <span className="mono-label inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        Role 0{i + 1}
                      </span>
                      <h3 className="wide mt-5 font-display text-[34px] font-extrabold tracking-[-0.03em] text-ink">{r.r}</h3>
                      <ul className="mt-6 space-y-3.5">
                        {r.items.map((it) => (
                          <li key={it} className="flex gap-3 text-[14px] leading-relaxed text-ink-2">
                            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-gradient-to-r from-amber-400 to-red-500 shadow-[0_0_8px_rgba(239,68,68,0.7)]" />
                            {it}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* ---------------- Numbers ---------------- */}
          <section className="liquid-glass-section relative border-b border-white/8 py-24 md:py-36" aria-label="Project in numbers">
            <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                <Stat value={4} label="Signals monitored per patient" />
                <Stat value={2} label="Backend routes implemented and tested" />
                <Stat value={9} label="Screens in the working frontend" />
                <Stat value={0} label="Missing values ever drawn as zero" />
              </div>
            </div>
          </section>

          {/* ---------------- CTA ---------------- */}
          <section className="liquid-glass-section relative overflow-hidden py-24 sm:py-36">
            <div className="absolute inset-x-0 top-1/2 h-52 -translate-y-1/2 opacity-25 pointer-events-none" aria-hidden>
              <EcgTrace bpm={58} grid={false} amplitude={0.42} color="#ef4444" />
            </div>
            <div aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_70%_50%,rgba(239,68,68,0.12),rgba(245,158,11,0.06)_40%,transparent_70%)] pointer-events-none" />
            <div className="relative mx-auto flex max-w-[1440px] flex-col items-start gap-10 px-4 sm:px-8 lg:flex-row lg:items-end lg:justify-between">
              <div className="overflow-hidden">
                <h2 data-reveal="clip" className="ultrawide font-display text-[clamp(44px,8vw,128px)] font-extrabold uppercase leading-[0.86] tracking-[-0.045em] text-ink">
                  See it
                  <br />
                  <span className="bg-gradient-to-r from-amber-400 via-rose-500 to-red-500 bg-clip-text text-transparent">working.</span>
                </h2>
              </div>
              <div data-reveal="fade" className="max-w-md liquid-glass p-8 rounded-3xl border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                <p className="text-[16px] leading-relaxed text-ink-2">
                  Explore the full dashboard with synthetic patients: live tiles, trends with honest gaps, alerts, devices and reports.
                </p>
                <Link
                  to={appHref}
                  className="group mt-6 inline-flex h-14 items-center gap-3 rounded-full bg-gradient-to-r from-amber-500 via-rose-500 to-red-600 pl-6 pr-4 text-[15px] font-bold text-white shadow-[0_4px_24px_rgba(239,68,68,0.45)] transition-all hover:scale-[1.02] hover:shadow-[0_6px_32px_rgba(245,158,11,0.55)]"
                >
                  Open the dashboard
                  <span className="grid size-8 place-items-center rounded-full bg-black/25 text-white transition-transform group-hover:rotate-[-45deg]">
                    <ArrowRight className="size-4" />
                  </span>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/10 liquid-glass-subtle">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-10 sm:px-8 md:flex-row md:items-center md:justify-between">
          <p className="mono-label text-[11px] text-amber-200/80">Smart Patient Monitor · academic prototype</p>
          <div className="max-w-2xl space-y-2 text-[13px] leading-relaxed text-ink-3">
            <p>Not a certified medical device. It does not diagnose or replace clinical judgement. All patient data on this site is synthetic.</p>
            <p className="text-[12px]">
              Heart model derived from{" "}
              <a href="https://dbarchive.biosciencedbc.jp/en/bodyparts3d/" className="underline decoration-white/20 underline-offset-2 hover:text-ink-2">
                BodyParts3D
              </a>
              , © The Database Center for Life Science, licensed under CC BY-SA 2.1 JP.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

function ProductSection() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "center center"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : 20, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [reduce ? 1 : 0.9, 1]);
  const y = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : 50, 0]);

  return (
    <section id="product" ref={ref} className="liquid-glass-section relative scroll-mt-20 overflow-hidden border-b border-white/8 py-24 sm:py-36">
      <div aria-hidden className="absolute inset-x-0 top-1/3 mx-auto h-[65%] max-w-5xl rounded-full bg-[radial-gradient(closest-side,rgba(245,158,11,0.12),rgba(239,68,68,0.06)_55%,transparent)] blur-3xl pointer-events-none" />
      <div className="relative mx-auto max-w-[1440px] px-4 sm:px-8">
        <SectionHead
          n="03"
          kicker="The dashboard"
          title={
            <>
              Dark outside.
              <br />
              <span className="bg-gradient-to-r from-amber-400 to-red-400 bg-clip-text text-transparent">Light where it matters.</span>
            </>
          }
          body="The working interface switches to a calm, light clinical palette: clear hierarchy, values with units and timestamps, and status that never relies on colour alone."
        />
        <div className="[perspective:1600px]">
          <motion.div style={{ rotateX, scale, y, transformOrigin: "50% 0%" }} className="mx-auto max-w-5xl liquid-glass p-3 sm:p-5 rounded-[26px] border border-white/15 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.7)]">
            <DashboardMock />
          </motion.div>
        </div>
        <p className="mono-label mt-6 text-center text-[10px] text-ink-3">Interface preview · synthetic data</p>
      </div>
    </section>
  );
}


