import { Link } from "react-router-dom";
import { EcgTrace } from "@/components/landing/EcgTrace";

export default function NotFoundPage() {
  return (
    <div className="theme-signal grid min-h-[70dvh] place-items-center rounded-2xl px-6 py-16 text-center">
      <div className="w-full max-w-lg">
        <div className="h-24 w-full overflow-hidden rounded-xl border border-line">
          <EcgTrace bpm={60} grid amplitude={0} />
        </div>
        <p className="mono-label mt-8 text-accent">Error 404 · no signal</p>
        <h1 className="wide mt-3 font-display text-[40px] font-extrabold tracking-[-0.03em] text-ink">Flatline.</h1>
        <p className="mt-2 text-ink-2">This page doesn’t exist. The rest of the system is fine.</p>
        <div className="mt-8 flex justify-center gap-3">
          <Link to="/" className="inline-flex h-11 items-center rounded-xl border border-line-strong px-4 font-semibold text-ink hover:bg-surface-2">
            Project website
          </Link>
          <Link to="/app" className="inline-flex h-11 items-center rounded-xl bg-accent px-4 font-bold text-accent-ink">
            Open dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
