import { ecg, useCanvasLoop } from "@/lib/useCanvasLoop";
import { cn } from "@/lib/utils";

/**
 * Oscilloscope sweep: a bright write-head travels left→right, erasing the old trace just ahead of it,
 * exactly like a bedside monitor. Drawn as a few batched Path2D strokes per frame.
 */
export function EcgTrace({
  className,
  bpm = 72,
  color = "var(--accent)",
  grid = true,
  amplitude = 0.36,
  label,
}: {
  className?: string;
  bpm?: number;
  color?: string;
  grid?: boolean;
  amplitude?: number;
  label?: string;
}) {
  const ref = useCanvasLoop(({ ctx, w, h, t }) => {
    const css = getComputedStyle(ctx.canvas);
    const stroke = color.startsWith("var(") ? css.getPropertyValue(color.slice(4, -1)).trim() || "#4ff0d2" : color;
    const lineCol = css.getPropertyValue("--line").trim() || "rgba(200,255,235,0.08)";
    ctx.clearRect(0, 0, w, h);

    if (grid) {
      const g = new Path2D();
      const step = 24;
      for (let x = (w % step) / 2; x < w; x += step) {
        g.moveTo(x, 0);
        g.lineTo(x, h);
      }
      for (let y = (h % step) / 2; y < h; y += step) {
        g.moveTo(0, y);
        g.lineTo(w, y);
      }
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 1;
      ctx.stroke(g);
    }

    const beatsAcross = Math.max(2, Math.round(w / 260));
    const sweepSec = (beatsAcross * 60) / bpm;
    const head = ((t % sweepSec) / sweepSec) * w;
    const mid = h * 0.58;
    const amp = h * amplitude;
    const gap = 26;

    const y = (x: number) => {
      const f = ((x / w) * beatsAcross) % 1;
      return mid - ecg(f) * amp;
    };

    // Older trace (dim) and fresh trace (bright) as two batched paths.
    const old = new Path2D();
    const fresh = new Path2D();
    let started = false;
    for (let x = head + gap; x <= w; x += 2) {
      if (!started) {
        old.moveTo(x, y(x));
        started = true;
      } else old.lineTo(x, y(x));
    }
    fresh.moveTo(0, y(0));
    for (let x = 2; x <= head; x += 2) fresh.lineTo(x, y(x));

    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = stroke;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.5;
    ctx.stroke(old);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.shadowColor = stroke;
    ctx.shadowBlur = 12;
    ctx.stroke(fresh);
    ctx.shadowBlur = 0;

    // write head
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.arc(head, y(head), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.arc(head, y(head), 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });

  return <canvas ref={ref} aria-label={label} aria-hidden={!label} role={label ? "img" : undefined} className={cn("block size-full", className)} />;
}
