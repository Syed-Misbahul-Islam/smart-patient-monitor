import { useRef, useState } from "react";
import { ecg, useCanvasLoop } from "@/lib/useCanvasLoop";
import { cn } from "@/lib/utils";
import { EcgTrace } from "./EcgTrace";

/*
 * Each illustration tells one small looping story. All are labelled "Illustration" so they never pass for data.
 * Canvas draws are batched into a few Path2D strokes per frame; loops pause off-screen (useCanvasLoop).
 */

function readVar(el: HTMLElement, name: string, fb: string) {
  return getComputedStyle(el).getPropertyValue(name).trim() || fb;
}

function useColors() {
  const cache = useRef<Record<string, string> | null>(null);
  return (el: HTMLElement) => {
    if (!cache.current)
      cache.current = {
        accent: readVar(el, "--accent", "#4ff0d2"),
        accent2: readVar(el, "--accent-2", "#6fb1ff"),
        warn: readVar(el, "--warn", "#ffb547"),
        crit: readVar(el, "--crit", "#ff5d6c"),
        line: readVar(el, "--line", "rgba(200,255,235,0.08)"),
        ink3: readVar(el, "--ink-3", "#7d8b86"),
      };
    return cache.current;
  };
}

function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number, color: string) {
  const g = new Path2D();
  for (let x = 0.5; x < w; x += 20) {
    g.moveTo(x, 0);
    g.lineTo(x, h);
  }
  for (let y = 0.5; y < h; y += 20) {
    g.moveTo(0, y);
    g.lineTo(w, y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke(g);
}

function glowStroke(ctx: CanvasRenderingContext2D, p: Path2D, color: string, width = 2) {
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.stroke(p);
  ctx.shadowBlur = 0;
}

/* Pleth (SpO2) waveform: scrolling, with dicrotic notch. */
function pleth(f: number) {
  const up = Math.exp(-Math.pow((f - 0.18) / 0.09, 2));
  const notch = 0.35 * Math.exp(-Math.pow((f - 0.45) / 0.08, 2));
  return up + notch;
}

export function PlethIllustration({ className }: { className?: string }) {
  const colors = useColors();
  const ref = useCanvasLoop(({ ctx, w, h, t }) => {
    const c = colors(ctx.canvas);
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h, c.line);
    const per = 150;
    const p = new Path2D();
    for (let x = 0; x <= w; x += 2) {
      const f = (((x + t * 90) % per) + per) % per / per;
      const y = h * 0.72 - pleth(f) * h * 0.42;
      if (x === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    }
    glowStroke(ctx, p, c.accent2);
  });
  return <canvas ref={ref} aria-hidden className={cn("block size-full", className)} />;
}

/* Contact story: a clean trace degrades into noise; the reading is flagged as not valid. */
export function ContactIllustration({ className, onPhase }: { className?: string; onPhase?: (poor: boolean) => void }) {
  const colors = useColors();
  const last = useRef<boolean | null>(null);
  const ref = useCanvasLoop(
    ({ ctx, w, h, t }) => {
      const c = colors(ctx.canvas);
      const cycle = 7;
      const ph = (t % cycle) / cycle;
      const poor = ph > 0.45 && ph < 0.9;
      if (poor !== last.current) {
        last.current = poor;
        onPhase?.(poor);
      }
      ctx.clearRect(0, 0, w, h);
      drawGrid(ctx, w, h, c.line);
      const noiseAmt = poor ? Math.min(1, (ph - 0.45) * 8) : ph >= 0.9 ? Math.max(0, 1 - (ph - 0.9) * 12) : 0;
      const trace = new Path2D();
      for (let x = 0; x <= w; x += 2) {
        const f = ((x / w) * 3 + t * 0.9) % 1;
        const clean = ecg(f);
        const jitter = (Math.sin(x * 0.21 + t * 9) * 0.5 + Math.sin(x * 0.53 - t * 6) * 0.35 + Math.sin(x * 0.06 + t * 2) * 0.7) * 0.5;
        const v = clean * (1 - noiseAmt * 0.8) + jitter * noiseAmt;
        const y = h * 0.62 - v * h * 0.34;
        if (x === 0) trace.moveTo(x, y);
        else trace.lineTo(x, y);
      }
      glowStroke(ctx, trace, noiseAmt > 0.3 ? c.warn : c.accent, noiseAmt > 0.3 ? 1.6 : 2);
    },
    { stillTime: 4.5 },
  );
  return <canvas ref={ref} aria-hidden className={cn("block size-full", className)} />;
}

/* Fall story: accelerometer magnitude ~1 g, a sharp spike, then lying still → alert raised. */
export function FallIllustration({ className, onPhase }: { className?: string; onPhase?: (fallen: boolean) => void }) {
  const colors = useColors();
  const last = useRef<boolean | null>(null);
  const ref = useCanvasLoop(
    ({ ctx, w, h, t }) => {
      const c = colors(ctx.canvas);
      const cycle = 6.5;
      const ph = (t % cycle) / cycle;
      const head = Math.min(1, ph / 0.8) * w;
      const spikeX = w * 0.52;
      const fallen = head > spikeX + 6 && ph < 0.97;
      if (fallen !== last.current) {
        last.current = fallen;
        onPhase?.(fallen);
      }
      ctx.clearRect(0, 0, w, h);
      drawGrid(ctx, w, h, c.line);
      const base = h * 0.58;
      const val = (x: number) => {
        const d = x - spikeX;
        const walk = Math.sin(x * 0.11) * 4 + Math.sin(x * 0.37) * 2.5;
        if (d < -4) return base + walk;
        if (d < 18) return base - h * 0.44 * Math.exp(-Math.pow((d - 4) / 5, 2)) + h * 0.18 * Math.exp(-Math.pow((d - 12) / 4, 2));
        return base + h * 0.14 + Math.sin(x * 0.5) * 0.6; // lying still: lower, flat
      };
      const before = new Path2D();
      const after = new Path2D();
      const split = spikeX - 4;
      before.moveTo(0, val(0));
      for (let x = 2; x <= Math.min(head, split); x += 2) before.lineTo(x, val(x));
      if (head > split) {
        after.moveTo(split, val(split));
        for (let x = split + 2; x <= head; x += 2) after.lineTo(x, val(x));
      }
      glowStroke(ctx, before, c.accent);
      glowStroke(ctx, after, fallen ? c.crit : c.accent);
      // threshold line
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = c.ink3;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(0, base - h * 0.3);
      ctx.lineTo(w, base - h * 0.3);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // head dot
      ctx.fillStyle = fallen ? c.crit : c.accent;
      ctx.beginPath();
      ctx.arc(head, val(head), 3, 0, Math.PI * 2);
      ctx.fill();
    },
    { stillTime: 5.4 },
  );
  return <canvas ref={ref} aria-hidden className={cn("block size-full", className)} />;
}

export function SignalCard({
  index,
  title,
  unit,
  readout,
  readoutTone = "ink",
  children,
  caption,
  status,
}: {
  index: string;
  title: string;
  unit?: string;
  readout: React.ReactNode;
  readoutTone?: "ink" | "warn" | "crit" | "dim";
  children: React.ReactNode;
  caption: string;
  status: React.ReactNode;
}) {
  return (
    <article className="liquid-glass-card group relative flex flex-col overflow-hidden rounded-3xl">
      <header className="flex items-center justify-between border-b border-white/10 px-6 py-3.5 bg-white/[0.02]">
        <span className="mono-label font-semibold text-amber-200/90">{index} · {title}</span>
        <span className="mono-label text-[10px] text-ink-3">Illustration</span>
      </header>
      <div className="relative h-44">{children}</div>
      <div className="flex items-end justify-between gap-3 border-t border-white/10 px-6 py-5 bg-white/[0.01]">
        <div>
          <p
            className={cn(
              "font-display text-[32px] font-extrabold leading-none tracking-[-0.03em] tabular wide sm:text-[40px]",
              readoutTone === "warn" ? "text-warn" : readoutTone === "crit" ? "text-crit" : readoutTone === "dim" ? "text-ink-3" : "text-ink",
            )}
          >
            {readout}
            {unit && <span className="ml-1.5 font-mono text-[13px] font-medium tracking-normal text-ink-3">{unit}</span>}
          </p>
          <p className="mt-2 max-w-[28ch] text-[13px] leading-snug text-ink-2">{caption}</p>
        </div>
        <div className="shrink-0">{status}</div>
      </div>
    </article>
  );
}

export function StatusTag({ tone, children }: { tone: "ok" | "warn" | "crit"; children: React.ReactNode }) {
  const cls = {
    ok: "border-emerald-500/40 text-emerald-400 bg-emerald-500/10",
    warn: "border-amber-500/40 text-amber-400 bg-amber-500/10",
    crit: "border-red-500/40 text-red-400 bg-red-500/10",
  }[tone];
  return (
    <span className={cn("mono-label inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] transition-colors duration-300", cls)}>
      <span className="size-1.5 rounded-full bg-current shadow-[0_0_6px_currentColor]" />
      {children}
    </span>
  );
}

export function VitalStories() {
  const [poor, setPoor] = useState(false);
  const [fallen, setFallen] = useState(false);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div data-reveal="fade" style={{ ["--d" as string]: 0 }}>
        <SignalCard
          index="01"
          title="Heart rate"
          unit="bpm"
          readout="72"
          caption="Shown with its unit and the time it was received. Never as live once it is stale."
          status={<StatusTag tone="ok">Live</StatusTag>}
        >
          <EcgTrace bpm={72} grid={false} amplitude={0.4} />
        </SignalCard>
      </div>
      <div data-reveal="fade" style={{ ["--d" as string]: 80 }}>
        <SignalCard
          index="02"
          title="SpO₂"
          unit="%"
          readout="97"
          caption="Oxygen saturation trends keep their gaps: missing data is drawn as missing."
          status={<StatusTag tone="ok">Live</StatusTag>}
        >
          <PlethIllustration />
        </SignalCard>
      </div>
      <div data-reveal="fade" style={{ ["--d" as string]: 160 }}>
        <SignalCard
          index="03"
          title="Contact quality"
          readout={poor ? "Not valid" : "Good"}
          readoutTone={poor ? "warn" : "ink"}
          caption="When the band loses skin contact, the reading is flagged and left out. It is not a measurement."
          status={<StatusTag tone={poor ? "warn" : "ok"}>{poor ? "Poor contact" : "Good contact"}</StatusTag>}
        >
          <ContactIllustration onPhase={setPoor} />
        </SignalCard>
      </div>
      <div data-reveal="fade" style={{ ["--d" as string]: 240 }}>
        <SignalCard
          index="04"
          title="Fall detection"
          readout={fallen ? "Fall" : "Upright"}
          readoutTone={fallen ? "crit" : "ink"}
          caption="A spike past the threshold, then stillness. The wearable reports it and an alert opens for staff."
          status={<StatusTag tone={fallen ? "crit" : "ok"}>{fallen ? "Alert raised" : "No fall"}</StatusTag>}
        >
          <FallIllustration onPhase={setFallen} />
        </SignalCard>
      </div>
    </div>
  );
}
