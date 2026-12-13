import type { ReactNode } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  CircleSlash,
  Clock,
  FlaskConical,
  Info,
  RefreshCw,
  WifiOff,
  Wifi,
  HelpCircle,
  Fingerprint,
  Inbox,
  Radio,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AlertSeverity, AlertStatus, ConnectionStatus, ContactQuality } from "@/types";
import type { RangeState, VitalState } from "@/utils/vitals";
import { STATE_LABEL } from "@/utils/vitals";
import { CONTACT_LABEL } from "@/utils/format";
import { Button, Tooltip } from "@/components/ui/primitives";
import type { Source } from "@/services/data";

type Tone = "ok" | "warn" | "crit" | "offline" | "info" | "neutral" | "accent";

const toneCls: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok border-[color-mix(in_oklab,var(--ok)_22%,transparent)]",
  warn: "bg-warn-soft text-warn-ink border-[color-mix(in_oklab,var(--warn)_30%,transparent)]",
  crit: "bg-crit-soft text-crit-ink border-[color-mix(in_oklab,var(--crit)_26%,transparent)]",
  offline: "bg-offline-soft text-offline-ink border-[color-mix(in_oklab,var(--offline)_30%,transparent)]",
  info: "bg-info-soft text-info-ink border-[color-mix(in_oklab,var(--info)_22%,transparent)]",
  neutral: "bg-surface-2 text-ink-2 border-line",
  accent: "bg-accent-soft text-accent-strong border-[color-mix(in_oklab,var(--accent)_26%,transparent)]",
};

/** Status is always icon + text, never colour alone. */
export function Pill({
  tone,
  icon,
  children,
  className,
}: {
  tone: Tone;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 text-[12px] font-semibold leading-none [&_svg]:size-3.5",
        toneCls[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: AlertSeverity }) {
  if (severity === "critical")
    return (
      <Pill tone="crit" icon={<AlertOctagon />}>
        Critical
      </Pill>
    );
  if (severity === "warning")
    return (
      <Pill tone="warn" icon={<AlertTriangle />}>
        Warning
      </Pill>
    );
  return (
    <Pill tone="info" icon={<Info />}>
      Info
    </Pill>
  );
}

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  if (status === "active") return <Pill tone="crit" icon={<span className="live-dot block size-1.5 rounded-full bg-current" />}>Active</Pill>;
  if (status === "acknowledged") return <Pill tone="info" icon={<CheckCircle2 />}>Acknowledged</Pill>;
  return <Pill tone="neutral" icon={<CheckCircle2 />}>Resolved</Pill>;
}

export function VitalStateBadge({ state }: { state: VitalState }) {
  const map: Record<VitalState, [Tone, ReactNode]> = {
    live: ["ok", <span key="d" className="live-dot block size-1.5 rounded-full bg-current" />],
    stale: ["warn", <Clock key="i" />],
    offline: ["offline", <WifiOff key="i" />],
    poor_contact: ["warn", <Fingerprint key="i" />],
    no_contact: ["warn", <CircleSlash key="i" />],
    unavailable: ["offline", <CircleDashed key="i" />],
  };
  const [tone, icon] = map[state];
  return (
    <Pill tone={tone} icon={icon}>
      {STATE_LABEL[state]}
    </Pill>
  );
}

export function RangeBadge({ range }: { range: RangeState }) {
  if (range === "critical")
    return (
      <Pill tone="crit" icon={<AlertOctagon />}>
        Outside range
      </Pill>
    );
  if (range === "warning")
    return (
      <Pill tone="warn" icon={<AlertTriangle />}>
        Outside range
      </Pill>
    );
  if (range === "in_range")
    return (
      <Pill tone="ok" icon={<CheckCircle2 />}>
        Within range
      </Pill>
    );
  return null;
}

export function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  if (status === "online") return <Pill tone="ok" icon={<Wifi />}>Online</Pill>;
  if (status === "offline") return <Pill tone="offline" icon={<WifiOff />}>Offline</Pill>;
  return <Pill tone="neutral" icon={<HelpCircle />}>Unknown</Pill>;
}

export function ContactBadge({ quality }: { quality: ContactQuality }) {
  const tone: Tone = quality === "good" ? "ok" : quality === "unknown" ? "neutral" : "warn";
  const icon = quality === "good" ? <Fingerprint /> : quality === "no_contact" ? <CircleSlash /> : quality === "unknown" ? <HelpCircle /> : <Fingerprint />;
  return (
    <Pill tone={tone} icon={icon}>
      {CONTACT_LABEL[quality]}
    </Pill>
  );
}

export function FallBadge({ fall, valid = true }: { fall: boolean | null; valid?: boolean }) {
  if (fall == null || !valid) return <Pill tone="neutral" icon={<HelpCircle />}>Unknown</Pill>;
  return fall ? (
    <Pill tone="crit" icon={<AlertOctagon />}>
      Fall detected
    </Pill>
  ) : (
    <Pill tone="ok" icon={<CheckCircle2 />}>
      No fall
    </Pill>
  );
}

export function DemoBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400",
        className
      )}
    >
      <FlaskConical className="size-3" /> DEMO
    </span>
  );
}

export function LiveBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400",
        className
      )}
    >
      <Radio className="size-3" /> LIVE
    </span>
  );
}

export function SourceBadge({ source, className }: { source: Source; className?: string }) {
  return source === "demo" ? (
    <Tooltip content="Synthetic data. Clearly preserved for demonstration purposes.">
      <span className={cn("inline-flex", className)}>
        <Pill tone="warn" icon={<FlaskConical />}>
          Demo data
        </Pill>
      </span>
    </Tooltip>
  ) : (
    <Pill tone="accent" icon={<Wifi />} className={className}>
      Live API
    </Pill>
  );
}

/* ---------- States ---------- */

export function EmptyState({
  title,
  body,
  action,
  icon,
  className,
}: {
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <div className="mb-4 grid size-12 place-items-center rounded-2xl border border-line bg-surface-2 text-ink-3 [&_svg]:size-5">
        {icon ?? <Inbox />}
      </div>
      <p className="text-[15px] font-bold text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-ink-2">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  retrying,
  className,
  compact,
}: {
  error: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
  compact?: boolean;
}) {
  const msg = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 text-center",
        compact ? "py-6" : "py-12",
        className,
      )}
    >
      <div className="grid size-11 place-items-center rounded-2xl bg-crit-soft text-crit-ink">
        <AlertTriangle className="size-5" />
      </div>
      <div>
        <p className="text-[15px] font-bold text-ink">Couldn’t load this data</p>
        <p className="mt-1 max-w-md text-sm text-ink-2">{msg}</p>
      </div>
      {onRetry && (
        <Button size="sm" onClick={onRetry} disabled={retrying}>
          <RefreshCw className={cn(retrying && "animate-spin")} />
          {retrying ? "Retrying…" : "Retry"}
        </Button>
      )}
    </div>
  );
}

export function InlineNotice({
  tone = "info",
  icon,
  title,
  children,
  className,
}: {
  tone?: "info" | "warn" | "crit" | "neutral";
  icon?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const cls = {
    info: "bg-info-soft border-[color-mix(in_oklab,var(--info)_20%,transparent)] text-info-ink",
    warn: "bg-warn-soft border-[color-mix(in_oklab,var(--warn)_28%,transparent)] text-warn-ink",
    crit: "bg-crit-soft border-[color-mix(in_oklab,var(--crit)_24%,transparent)] text-crit-ink",
    neutral: "bg-surface-2 border-line text-ink-2",
  }[tone];
  return (
    <div className={cn("flex gap-3 rounded-xl border px-4 py-3 text-[13px] leading-relaxed", cls, className)}>
      <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon ?? <Info />}</span>
      <div className="min-w-0">
        {title && <p className="font-bold">{title}</p>}
        {children && <div className={cn(title && "mt-0.5", "text-ink-2")}>{children}</div>}
      </div>
    </div>
  );
}
