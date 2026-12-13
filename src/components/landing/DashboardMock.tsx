import { HeartPulse, Droplets, Fingerprint, PersonStanding, BellRing, AlertOctagon, Clock } from "lucide-react";

/**
 * A static, light "clinic" rendering of the app, shown inside the dark landing page.
 * Synthetic values; labelled as an interface preview.
 */
export function DashboardMock() {
  const hr = [74, 75, 73, 76, 78, 77, 75, 74, null, null, 76, 79, 81, 80, 78, 77, 76, 78, 79, 77, 76, 75, 77, 78];
  const W = 520;
  const H = 120;
  let d = "";
  let pen = false;
  hr.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    const x = (i / (hr.length - 1)) * W;
    const y = H - ((v - 66) / 20) * H;
    d += `${pen ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  });

  return (
    <div className="theme-clinic overflow-hidden rounded-[18px] border border-line bg-bg text-ink shadow-[0_40px_120px_-40px_rgb(0_0_0/0.8)]">
      {/* top bar */}
      <div className="flex items-center gap-3 border-b border-line bg-surface px-5 py-3">
        <span className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-line-strong" />
          <span className="size-2.5 rounded-full bg-line-strong" />
          <span className="size-2.5 rounded-full bg-line-strong" />
        </span>
        <span className="ml-2 hidden h-7 flex-1 items-center rounded-md bg-surface-2 px-3 text-[11px] text-ink-3 sm:flex">Search patients by name or ID</span>
        <span className="ml-auto rounded-full bg-warn-soft px-2.5 py-1 text-[11px] font-bold text-warn-ink">Demo mode</span>
      </div>
      <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-[1.35fr_1fr]">
        <div className="space-y-4">
          <div>
            <p className="text-[11px] font-semibold text-ink-3">Cardiology · A-104</p>
            <p className="text-[20px] font-extrabold tracking-[-0.02em]">Meera Iyer</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { t: "Heart rate", v: "76", u: "bpm", icon: <HeartPulse className="size-3.5" />, bar: "bg-ok" },
              { t: "SpO₂", v: "97", u: "%", icon: <Droplets className="size-3.5" />, bar: "bg-ok" },
            ].map((c) => (
              <div key={c.t} className="relative overflow-hidden rounded-xl border border-line bg-surface p-3.5 shadow-soft">
                <span className={`absolute inset-x-0 top-0 h-[3px] ${c.bar}`} />
                <p className="flex items-center gap-1.5 text-[11px] font-bold text-ink-2">
                  {c.icon}
                  {c.t}
                </p>
                <p className="mt-2 text-[34px] font-extrabold leading-none tracking-[-0.04em] tabular">
                  {c.v}
                  <span className="ml-1 text-[12px] font-bold text-ink-3">{c.u}</span>
                </p>
                <p className="mt-2 text-[10px] text-ink-3">14:32:05 · 6 s ago</p>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
            <p className="mb-2 text-[11px] font-bold text-ink-2">Heart rate · last hour</p>
            <svg viewBox={`0 0 ${W} ${H}`} className="h-24 w-full" preserveAspectRatio="none" aria-hidden>
              <rect x={(8 / 23) * W} y="0" width={(1 / 23) * W * 1.9} height={H} fill="var(--surface-2)" />
              <line x1="0" x2={W} y1={H * 0.3} y2={H * 0.3} stroke="var(--line-strong)" strokeDasharray="4 4" />
              <path d={d} fill="none" stroke="var(--accent-2)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
            <p className="mt-1 text-[10px] text-ink-3">Gap at 13:58 left as a gap. Never joined, never zero.</p>
          </div>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-line bg-surface p-3 shadow-soft">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-ink-2">
                <Fingerprint className="size-3.5" /> Contact
              </p>
              <p className="mt-2 inline-flex rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-bold text-ok">Good contact</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-3 shadow-soft">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-ink-2">
                <PersonStanding className="size-3.5" /> Fall
              </p>
              <p className="mt-2 inline-flex rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-bold text-ok">No fall</p>
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface shadow-soft">
            <p className="flex items-center gap-1.5 border-b border-line px-3 py-2.5 text-[11px] font-bold text-ink-2">
              <BellRing className="size-3.5" /> Active alerts
            </p>
            {[
              { t: "Vital outside range", p: "Arjun Nair · A-106", icon: <AlertOctagon className="size-3.5" />, cls: "bg-crit-soft text-crit-ink" },
              { t: "Fall event", p: "Lakshmi Menon · G-12", icon: <AlertOctagon className="size-3.5" />, cls: "bg-crit-soft text-crit-ink" },
              { t: "No recent reading", p: "Rahul Verma · S-03", icon: <Clock className="size-3.5" />, cls: "bg-warn-soft text-warn-ink" },
            ].map((a) => (
              <div key={a.t} className="flex items-center gap-2.5 border-b border-line px-3 py-2.5 last:border-0">
                <span className={`grid size-7 place-items-center rounded-lg ${a.cls}`}>{a.icon}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[12px] font-bold">{a.t}</span>
                  <span className="block truncate text-[10px] text-ink-3">{a.p}</span>
                </span>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-[color-mix(in_oklab,var(--warn)_30%,transparent)] bg-warn-soft p-3 text-[11px] text-warn-ink">
            <b>Stale, not live.</b> No reading from S-03 for 26 min.
          </div>
        </div>
      </div>
    </div>
  );
}
