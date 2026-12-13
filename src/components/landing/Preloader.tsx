import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/utils";

/**
 * Power-on preloader: a flat trace draws across, catches its first beat, the counter reaches 100
 * and the curtain lifts. Shown once per session; skipped under reduced motion.
 */
export function Preloader({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [skip] = useState(() => {
    try {
      return prefersReducedMotion() || sessionStorage.getItem("spm.booted") === "1";
    } catch {
      return prefersReducedMotion();
    }
  });
  const [count, setCount] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(skip);
  const done = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (skip) {
      onDoneRef.current();
      return;
    }

    let raf = 0;
    let currentVal = 0;
    let lastTime = performance.now();
    const startTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      // Smooth progress curve: fast initial advance, silky approach to 100
      let target = 0;
      if (elapsed < 1.1) {
        // First 1.1 seconds smoothly approaches 88-92%
        const t = elapsed / 1.1;
        const eased = 1 - Math.pow(1 - t, 2.8);
        target = eased * (ready ? 100 : 90);
      } else if (ready) {
        // When ready, glide seamlessly to 100
        target = 100;
      } else {
        // If still waiting on 3D scene/assets, gently hover near 94
        target = Math.min(94, 90 + (elapsed - 1.1) * 3);
      }

      // Continuous exponential lerp for stutter-free numbers
      const lerpSpeed = ready && currentVal > 85 ? 7.0 : 5.5;
      currentVal += (target - currentVal) * Math.min(1, dt * lerpSpeed);

      const rounded = Math.min(100, Math.floor(currentVal));
      setCount((prev) => (rounded > prev ? rounded : prev));

      if (currentVal < 99.5 || !ready) {
        raf = requestAnimationFrame(tick);
      } else {
        setCount(100);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [skip, ready]);

  useEffect(() => {
    if (skip || done.current || count < 100) return;
    done.current = true;
    try {
      sessionStorage.setItem("spm.booted", "1");
    } catch {
      /* ignore */
    }
    // Brief satisfied hold at 100% before smooth cinematic dissolve
    const a = setTimeout(() => {
      setLeaving(true);
      onDoneRef.current();
    }, 280);
    const b = setTimeout(() => setGone(true), 1200);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [count, skip]);

  if (gone) return null;

  return (
    <div
      aria-hidden
      className="theme-signal fixed inset-0 z-[100] flex flex-col justify-between bg-bg p-6 sm:p-10"
      style={{
        opacity: leaving ? 0 : 1,
        transform: leaving ? "scale(1.03) translateY(-14px)" : "scale(1) translateY(0)",
        filter: leaving ? "blur(8px)" : "none",
        pointerEvents: leaving ? "none" : "auto",
        transition:
          "opacity 850ms cubic-bezier(0.16, 1, 0.3, 1), transform 900ms cubic-bezier(0.16, 1, 0.3, 1), filter 850ms cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      <div className="flex justify-between">
        <span className="mono-label text-ink-3">Smart Patient Monitor</span>
        <span className="mono-label text-ink-3">Power on</span>
      </div>
      <div>
        <svg viewBox="0 0 1000 120" className="h-20 w-full sm:h-28" preserveAspectRatio="none">
          <path
            d="M0 70 H420 L440 70 L452 58 L462 70 L478 70 L488 82 L500 8 L512 104 L522 70 L560 70 Q585 48 610 70 H1000"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.4"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            className="boot-trace"
            pathLength={1}
          />
        </svg>
      </div>
      <div className="flex items-end justify-between">
        <span className="mono-label text-ink-3">{count < 100 ? "Acquiring signal" : "Signal acquired"}</span>
        <span className="wide font-display text-[64px] font-extrabold leading-none text-ink tabular sm:text-[96px]">
          {String(count).padStart(3, "0")}
        </span>
      </div>
    </div>
  );
}
