import { useRef, useState } from "react";
import { motion, useMotionValueEvent, useScroll, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";

const NODES = [
  { id: "sensor", name: "Sensor", detail: "Optical pulse and motion sensing at the wrist", status: "Prototype hardware", tone: "dim" },
  { id: "stm32", name: "STM32", detail: "Samples and pre-processes the signals", status: "Prototype hardware", tone: "dim" },
  { id: "esp32", name: "ESP32", detail: "Packages a JSON reading and sends it over Wi-Fi", status: "Prototype hardware", tone: "dim" },
  { id: "api", name: "Express API", detail: "POST /api/readings receives and stores each reading", status: "Tested · simulated JSON", tone: "ok" },
  { id: "db", name: "Firestore", detail: "patients/{id}/readings, plus each patient’s latest values", status: "Tested · simulated JSON", tone: "ok" },
  { id: "ui", name: "Dashboard", detail: "Live vitals, alerts and nurse contact", status: "Working · demo data", tone: "ok" },
] as const;

/* PCB-style route through six pads: straight runs with 45° doglegs. viewBox 1200×220. */
const PADS = [80, 296, 512, 728, 944, 1160];
const ROUTE =
  "M80 110 H150 L180 80 H260 L296 110 H360 L390 140 H476 L512 110 H580 L610 80 H692 L728 110 H800 L830 140 H908 L944 110 H1010 L1040 80 H1124 L1160 110";

export function SignalPath() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.55"] });
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30, mass: 0.4 });
  const [lit, setLit] = useState(0);
  useMotionValueEvent(progress, "change", (v) => setLit(Math.round(v * (NODES.length - 1) + 0.25)));
  const vline = useTransform(progress, [0, 1], [0, 1]);

  return (
    <div ref={ref}>
      {/* Desktop: horizontal circuit trace */}
      <div className="relative hidden lg:block">
        <svg viewBox="0 0 1200 220" className="w-full" aria-hidden>
          <path d={ROUTE} fill="none" stroke="var(--line-strong)" strokeWidth="2" />
          <motion.path
            d={ROUTE}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.5"
            strokeLinejoin="round"
            style={{ pathLength: progress, filter: "drop-shadow(0 0 6px var(--accent))" }}
          />
          {PADS.map((x, i) => (
            <g key={x}>
              <rect
                x={x - 16}
                y={94}
                width={32}
                height={32}
                rx={6}
                fill="var(--bg)"
                stroke={i <= lit ? "var(--accent)" : "var(--line-strong)"}
                strokeWidth="2"
                style={{ transition: "stroke 400ms" }}
              />
              <circle cx={x} cy={110} r={5} fill={i <= lit ? "var(--accent)" : "var(--ink-3)"} style={{ transition: "fill 400ms" }} />
            </g>
          ))}
          {/* vias */}
          {[180, 390, 610, 830, 1040].map((x, i) => (
            <circle key={x} cx={x} cy={i % 2 ? 140 : 80} r={3.5} fill="none" stroke="var(--ink-3)" strokeWidth="1.2" />
          ))}
        </svg>
        <ol className="mt-4 grid grid-cols-6 gap-4">
          {NODES.map((n, i) => (
            <li key={n.id} className={cn("liquid-glass-subtle rounded-2xl p-4 transition-all duration-500", i <= lit ? "opacity-100 border-amber-500/40 shadow-[0_8px_24px_rgba(245,158,11,0.08)]" : "opacity-45")}>
              <p className="mono-label font-bold text-amber-400">0{i + 1}</p>
              <p className="mt-2 text-[17px] font-bold text-ink">{n.name}</p>
              <p className="mt-1 text-[13px] leading-snug text-ink-2">{n.detail}</p>
              <Status tone={n.tone}>{n.status}</Status>
            </li>
          ))}
        </ol>
      </div>

      {/* Mobile / tablet: vertical trace */}
      <ol className="relative space-y-8 pl-10 lg:hidden">
        <span aria-hidden className="absolute bottom-2 left-[11px] top-2 w-[2px] bg-line-strong" />
        <motion.span
          aria-hidden
          className="absolute left-[11px] top-2 w-[2px] origin-top bg-accent"
          style={{ scaleY: vline, height: "calc(100% - 16px)" }}
        />
        {NODES.map((n, i) => (
          <li key={n.id} className={cn("liquid-glass-subtle rounded-2xl p-4 transition-all duration-500", i <= lit ? "opacity-100 border-amber-500/40" : "opacity-50")}>
            <span
              aria-hidden
              className={cn(
                "absolute -left-10 top-4 grid size-6 place-items-center rounded-md border-2 bg-bg transition-colors duration-500",
                i <= lit ? "border-accent" : "border-line-strong",
              )}
            >
              <span className={cn("size-2 rounded-full transition-colors duration-500", i <= lit ? "bg-accent" : "bg-ink-3")} />
            </span>
            <p className="mono-label font-bold text-amber-400">0{i + 1}</p>
            <p className="mt-1 text-[17px] font-bold text-ink">{n.name}</p>
            <p className="mt-1 text-[14px] text-ink-2">{n.detail}</p>
            <Status tone={n.tone}>{n.status}</Status>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Status({ tone, children }: { tone: "dim" | "ok" | "warn"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "mono-label mt-3 inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px]",
        tone === "ok" && "border-[color-mix(in_oklab,var(--accent)_40%,transparent)] text-accent",
        tone === "warn" && "border-[color-mix(in_oklab,var(--warn)_45%,transparent)] text-warn",
        tone === "dim" && "border-line-strong text-ink-2",
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}
