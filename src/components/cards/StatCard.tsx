import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn, prefersReducedMotion } from "@/lib/utils";
import { Card, Skeleton } from "@/components/ui/primitives";

/** Counts from the previous value to the new one. Reduced motion shows the final value immediately. */
export function useCountUp(target: number | null | undefined, ms = 900) {
  const [v, setV] = useState(target ?? 0);
  const from = useRef(0);
  useEffect(() => {
    if (target == null) return;
    if (prefersReducedMotion()) {
      setV(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      setV(Math.round(a + (target - a) * e));
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export function StatCard({
  label,
  value,
  icon,
  hint,
  tone = "neutral",
  loading,
  index = 0,
  footer,
}: {
  label: string;
  value: number | null | undefined;
  icon: ReactNode;
  hint?: ReactNode;
  tone?: "neutral" | "ok" | "warn" | "crit" | "accent" | "offline";
  loading?: boolean;
  index?: number;
  footer?: ReactNode;
}) {
  const n = useCountUp(value);
  const iconCls = {
    neutral: "bg-surface-2 text-ink-2",
    ok: "bg-ok-soft text-ok",
    warn: "bg-warn-soft text-warn-ink",
    crit: "bg-crit-soft text-crit-ink",
    accent: "bg-accent-soft text-accent-strong",
    offline: "bg-offline-soft text-offline-ink",
  }[tone];
  return (
    <Card className="rise-in relative overflow-hidden p-5" style={{ ["--i" as string]: index }}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-semibold text-ink-2">{label}</p>
        <span className={cn("grid size-9 place-items-center rounded-xl [&_svg]:size-[18px]", iconCls)}>{icon}</span>
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-9 w-16" />
      ) : (
        <p className="mt-2 text-[34px] font-extrabold leading-none tracking-[-0.03em] text-ink tabular">
          {value == null ? <span className="text-ink-3">—</span> : n}
        </p>
      )}
      {hint && <p className="mt-2 text-[12px] font-medium text-ink-3">{hint}</p>}
      {footer}
    </Card>
  );
}
