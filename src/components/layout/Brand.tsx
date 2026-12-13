import { cn } from "@/lib/utils";

/** Pulse mark: an ECG complex inside a rounded square. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <rect width="32" height="32" rx="9" fill="var(--navy, #172b4d)" />
      <path
        d="M4 17h6l2.5-6 4 12 3-9 2 3H28"
        fill="none"
        stroke="var(--accent, #16a6a1)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandLockup({ collapsed, className }: { collapsed?: boolean; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <BrandMark className="shrink-0" />
      {!collapsed && (
        <span className="leading-none">
          <span className="block text-[15px] font-extrabold tracking-[-0.02em] text-ink">Smart Patient</span>
          <span className="mono-label mt-1 block text-[10px] text-ink-3">Monitor · prototype</span>
        </span>
      )}
    </span>
  );
}
