/* Static fallbacks for the 3D scenes: shown while loading, without WebGL, or if a scene fails. */
import { cn } from "@/lib/utils";

export function BodyFallback({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 320" className={cn("absolute inset-0 size-full", className)} aria-hidden>
      <defs>
        <linearGradient id="bf-skin" x1="0" x2="1">
          <stop offset="0" stopColor="#d4dde8" />
          <stop offset="0.45" stopColor="#eef2f7" />
          <stop offset="1" stopColor="#cfd8e4" />
        </linearGradient>
      </defs>
      <g fill="url(#bf-skin)">
        <ellipse cx="150" cy="62" rx="30" ry="36" />
        <rect x="136" y="92" width="28" height="22" rx="10" />
        <path d="M86 128c0-14 22-22 64-22s64 8 64 22l6 150c0 18-30 30-70 30s-70-12-70-30z" />
        <path d="M80 126c-14 4-20 16-20 30l-4 120c0 8 16 8 18 0l14-110z" />
        <path d="M220 126c14 4 20 16 20 30l4 120c0 8-16 8-18 0l-14-110z" />
      </g>
      <rect x="54" y="246" width="24" height="12" rx="5" fill="#16a6a1" />
      <circle cx="132" cy="150" r="6" fill="#d94b55" />
      <circle cx="132" cy="150" r="12" fill="none" stroke="#d94b55" strokeOpacity="0.4" strokeWidth="2" />
    </svg>
  );
}

export function ModuleFallback({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 240" className={cn("absolute inset-0 size-full", className)} aria-hidden>
      <g transform="translate(160 130) skewX(-18) scale(1 0.62)">
        <rect x="-130" y="-90" width="260" height="170" rx="10" fill="#172b4d" />
        {Array.from({ length: 8 }).map((_, i) => (
          <rect key={i} x={-100 + (i % 3) * 8} y={-70 + i * 18} width={140 - (i % 4) * 18} height="2.5" fill="#c9a85a" />
        ))}
        <rect x="20" y="-60" width="90" height="80" rx="4" fill="#d6dde6" />
        <rect x="-90" y="10" width="50" height="50" rx="3" fill="#111a2a" />
        <circle cx="-95" cy="-55" r="9" fill="#ff5d6c" />
      </g>
    </svg>
  );
}
