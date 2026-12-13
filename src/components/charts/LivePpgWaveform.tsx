import { useEffect, useRef, useState } from "react";
import type { LiveWaveformData } from "@/types";
import { cn } from "@/lib/utils";

interface LivePpgWaveformProps {
  waveform: LiveWaveformData | null | undefined;
  hr?: number | null;
  className?: string;
  /** Render only the trace (no frame/header), for embedding in a monitor panel. */
  bare?: boolean;
  /** Trace height in px. */
  height?: number;
  /** Sensor detached: draw a flat line with "SENSOR OFF". */
  noContact?: boolean;
}

/** Display runs at 100 Hz (device samples at 50 Hz are interpolated ×2). */
const FS = 100;
const WINDOW_SEC = 6;
const SLOTS = FS * WINDOW_SEC;
const ERASE_GAP = Math.round(FS * 0.12);
const DEFAULT_HR = 72;
const TRACE = "#22d3ee";

/**
 * Pulse shape as a function of time since beat onset. Systolic upstroke and peak timing are largely
 * fixed in seconds (they do not stretch with the beat), while diastolic run-off fills the rest of the
 * interval — this is what makes real pleth traces look different at 60 vs 120 bpm.
 */
function pulseShape(tb: number, period: number): number {
  const sys = Math.exp(-Math.pow((tb - 0.17) / 0.075, 2));
  const tidal = 0.28 * Math.exp(-Math.pow((tb - 0.28) / 0.07, 2));
  const notchT = Math.min(0.42, period * 0.48);
  const notch = 0.12 * Math.exp(-Math.pow((tb - notchT) / 0.03, 2));
  const dicrotic = 0.3 * Math.exp(-Math.pow((tb - (notchT + 0.07)) / 0.08, 2));
  const tail = tb > 0.2 ? 0.42 * Math.exp(-(tb - 0.2) / (period * 0.38)) : 0;
  let y = sys + tidal - notch + dicrotic + tail * (1 - Math.exp(-Math.pow((tb - 0.2) / 0.06, 2)));
  // Smooth foot
  if (tb < 0.09) {
    const r = tb / 0.09;
    y *= r * r * (3 - 2 * r);
  }
  return Math.max(0, y);
}

/** Stateful generator: beat-to-beat variability, respiratory amplitude/baseline modulation, sensor noise. */
function createModel() {
  let t = 0;
  let beatStart = 0;
  let prevTail = 0;
  let period = 60 / DEFAULT_HR;
  let amp = 1;
  return (hr: number, noContact: boolean): number => {
    t += 1 / FS;
    const noise = (Math.random() - 0.5) * 0.012;
    if (noContact || hr <= 0) return noise * 0.5;

    const base = 60 / Math.min(220, Math.max(30, hr));
    if (t - beatStart >= period) {
      // carry over the last beat's diastolic decay into the next one so there is no step
      prevTail = pulseShape(period, period) * amp;
      beatStart += period;
      const resp = Math.sin(2 * Math.PI * 0.25 * beatStart);
      period = base * (1 + 0.035 * resp + (Math.random() - 0.5) * 0.03);
      amp = 1 + 0.06 * resp + (Math.random() - 0.5) * 0.04;
    }
    const tb = t - beatStart;
    const carry = prevTail * Math.exp(-tb / 0.12);
    const wander = 0.05 * Math.sin(2 * Math.PI * 0.25 * t) + 0.015 * Math.sin(2 * Math.PI * 0.07 * t);
    return pulseShape(tb, period) * amp + carry + wander + noise;
  };
}

function bandpassFromRaw(raw: number[]): number[] {
  if (!raw.length) return [];
  const w = Math.min(40, Math.floor(raw.length / 2));
  return raw.map((_, i) => {
    const s = Math.max(0, i - w);
    const e = Math.min(raw.length, i + w);
    let sum = 0;
    for (let j = s; j < e; j++) sum += raw[j];
    return raw[i] - sum / (e - s);
  });
}

function hasDeviceSamples(w: LiveWaveformData | null | undefined): boolean {
  return Boolean(
    w &&
      w.status !== "no_signal" &&
      ((w.filtered_samples && w.filtered_samples.length > 0) || (w.raw_samples && w.raw_samples.length > 0)),
  );
}

export function LivePpgWaveform({ waveform, hr = DEFAULT_HR, className, bare, height = 160, noContact = false }: LivePpgWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [source, setSource] = useState<"device" | "model">("model");
  const activeHr = hr == null ? DEFAULT_HR : hr;

  const st = useRef({
    slots: new Float32Array(SLOTS).fill(NaN),
    write: 0,
    model: createModel(),
    pending: [] as number[], // device samples waiting to be swept in
    lastSeq: null as number | null,
    lastTick: performance.now(),
    acc: 0,
    lo: -0.1,
    hi: 1.2,
  });

  // Ingest device packets into a queue; the sweep consumes them at display rate.
  useEffect(() => {
    if (!waveform || !hasDeviceSamples(waveform)) return;
    const s = st.current;
    const seq = waveform.last_sequence ?? null;
    if (seq === s.lastSeq) return;
    s.lastSeq = seq;
    setSource("device");
    const filtered =
      waveform.filtered_samples && waveform.filtered_samples.length > 0
        ? waveform.filtered_samples.map((v) => (typeof v === "number" ? v : 0))
        : bandpassFromRaw((waveform.raw_samples ?? []).map((v) => (typeof v === "number" ? v : 0)));
    for (let i = 0; i < filtered.length; i++) {
      const a = filtered[i];
      const b = filtered[i + 1] ?? a;
      s.pending.push(a, (a + b) / 2); // 50 → 100 Hz
    }
    if (s.pending.length > SLOTS) s.pending.splice(0, s.pending.length - SLOTS);
  }, [waveform]);

  useEffect(() => {
    let id: number;
    const device = hasDeviceSamples(waveform);
    if (!device) setSource("model");

    const tick = (now: number) => {
      const s = st.current;
      s.acc += Math.min(0.25, (now - s.lastTick) / 1000) * FS;
      s.lastTick = now;
      let n = Math.floor(s.acc);
      s.acc -= n;
      while (n-- > 0) {
        let v: number;
        if (device && s.pending.length) v = s.pending.shift()!;
        else if (device && s.lastSeq != null) break; // wait for next packet rather than inventing data
        else v = s.model(activeHr, noContact);
        s.slots[s.write] = v;
        s.write = (s.write + 1) % SLOTS;
        for (let g = 0; g < ERASE_GAP; g++) s.slots[(s.write + g) % SLOTS] = NaN;
      }
      if (canvasRef.current) draw(canvasRef.current, s, noContact);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [activeHr, waveform, noContact]);

  const trace = (
    <div
      className={cn("relative w-full overflow-hidden", !bare && "rounded-xl border border-white/10 bg-[#070b12]")}
      style={{ height }}
    >
      <canvas ref={canvasRef} className="size-full" aria-label="Plethysmograph waveform" role="img" />
      <div className="pointer-events-none absolute left-3 top-2 flex items-center gap-2 font-mono text-[10px] font-semibold tracking-[0.14em] text-cyan-300/90">
        PLETH
        <span className="text-slate-500">25 mm/s</span>
      </div>
      <div className="pointer-events-none absolute right-3 top-2 flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-slate-400">
        <span className={cn("size-1.5 rounded-full", source === "device" ? "bg-emerald-400" : "bg-amber-400")} />
        {source === "device" ? "DEVICE SIGNAL" : "SIMULATED TRACE"}
      </div>
      {noContact && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rounded bg-amber-400/90 px-2.5 py-1 font-mono text-[11px] font-bold tracking-widest text-slate-950">SENSOR OFF</span>
        </div>
      )}
    </div>
  );

  if (bare) return <div className={className}>{trace}</div>;

  return (
    <div className={cn("rounded-2xl border border-line bg-surface-2/60 p-4", className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[13px] font-bold text-ink">Pulse waveform (PPG)</h4>
          <p className="text-[11px] text-ink-3">Filtered 0.5–5 Hz · 6 s sweep</p>
        </div>
        <span className="font-mono text-[11px] text-ink-3">{activeHr ? `${Math.round(activeHr)} bpm` : "—"}</span>
      </div>
      {trace}
    </div>
  );
}

function draw(
  canvas: HTMLCanvasElement,
  s: { slots: Float32Array; write: number; lo: number; hi: number },
  flat: boolean,
) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Graticule
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.05)";
  ctx.beginPath();
  for (let x = 0; x < w; x += 10) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
  for (let y = 0; y < h; y += 10) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
  ctx.stroke();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.1)";
  ctx.beginPath();
  for (let x = 0; x < w; x += 50) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
  for (let y = 0; y < h; y += 50) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
  ctx.stroke();

  // Slowly adapting auto-gain (like a monitor's pleth auto-scale) — no frame-to-frame jumping.
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < SLOTS; i++) {
    const v = s.slots[i];
    if (Number.isNaN(v)) continue;
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  if (Number.isFinite(mn)) {
    const span = Math.max(mx - mn, flat ? 1 : 1e-6);
    const tLo = flat ? -0.5 : mn - span * 0.08;
    const tHi = flat ? 0.5 : mx + span * 0.08;
    s.lo += (tLo - s.lo) * 0.04;
    s.hi += (tHi - s.hi) * 0.04;
  }
  const top = 24, bottom = 10;
  const plotH = h - top - bottom;
  const range = s.hi - s.lo || 1;
  const xOf = (i: number) => (i / (SLOTS - 1)) * w;
  const yOf = (v: number) => top + plotH - ((v - s.lo) / range) * plotH;

  ctx.strokeStyle = TRACE;
  ctx.lineWidth = 1.8;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(34, 211, 238, 0.5)";
  ctx.shadowBlur = 4;
  ctx.beginPath();
  let pen = false;
  for (let i = 0; i < SLOTS; i++) {
    const v = s.slots[i];
    if (Number.isNaN(v)) { pen = false; continue; }
    const x = xOf(i), y = yOf(v);
    if (!pen) { ctx.moveTo(x, y); pen = true; } else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Write head
  const head = (s.write - 1 + SLOTS) % SLOTS;
  const hv = s.slots[head];
  if (!Number.isNaN(hv)) {
    ctx.shadowBlur = 8;
    ctx.fillStyle = "#e0faff";
    ctx.beginPath();
    ctx.arc(xOf(head), yOf(hv), 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}
