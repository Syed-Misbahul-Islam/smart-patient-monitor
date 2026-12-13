import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "./utils";

export interface LoopCtx {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  dpr: number;
  t: number;
  dt: number;
}

/**
 * Canvas loop that sizes to its box, caps DPR at 2, pauses off-screen and when the tab is hidden,
 * skips zero-size frames (hidden routes resize to 0×0), and draws a single still frame under
 * reduced motion.
 */
export function useCanvasLoop(draw: (c: LoopCtx) => void, opts: { stillTime?: number } = {}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = prefersReducedMotion();
    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let visible = false;
    let start = performance.now();
    let last = start;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.round(r.width);
      h = Math.round(r.height);
      if (w > 0 && h > 0) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      if (reduced) still();
    };

    const frame = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (w > 0 && h > 0) drawRef.current({ ctx, w, h, dpr, t: (now - start) / 1000, dt });
      raf = requestAnimationFrame(frame);
    };

    const still = () => {
      if (w > 0 && h > 0) drawRef.current({ ctx, w, h, dpr, t: opts.stillTime ?? 2.4, dt: 0 });
    };

    const play = () => {
      if (reduced) return still();
      if (!raf && visible && !document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) play();
    });
    io.observe(canvas);
    const onVis = () => !document.hidden && play();
    document.addEventListener("visibilitychange", onVis);
    resize();
    start = performance.now();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [opts.stillTime]);

  return ref;
}

/** Normalised ECG (PQRST) waveform for phase f in [0,1). Returns roughly −0.25…1. */
export function ecg(f: number) {
  const g = (c: number, w: number, a: number) => a * Math.exp(-Math.pow((f - c) / w, 2));
  return g(0.18, 0.035, 0.12) + g(0.37, 0.009, -0.14) + g(0.4, 0.012, 1) + g(0.43, 0.01, -0.25) + g(0.66, 0.05, 0.26);
}
