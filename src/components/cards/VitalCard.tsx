import type { ReactNode } from "react";
import { HeartPulse, Droplets, Fingerprint, PersonStanding, Router } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { fmtAgo, fmtTime } from "@/utils/format";
import type { MetricAssessment, VitalAssessment } from "@/utils/vitals";
import { STATE_LABEL } from "@/utils/vitals";
import { ConnectionBadge, ContactBadge, FallBadge, RangeBadge, VitalStateBadge } from "@/components/status/Status";
import type { MonitoringDevice } from "@/types";
import { DEMO_RANGES } from "@/services/config";

function Stamp({ at, now }: { at: string | null; now: number }) {
  if (!at) return <p className="text-[12px] font-medium text-ink-3">No reading received</p>;
  return (
    <p className="text-[12px] font-medium text-ink-3">
      <time dateTime={at}>{fmtTime(at)}</time> · {fmtAgo(at, now)}
    </p>
  );
}

function Shell({
  title,
  icon,
  children,
  accent,
  status,
  className,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  accent: "ok" | "warn" | "crit" | "offline" | "neutral";
  status?: ReactNode;
  className?: string;
}) {
  const bar = {
    ok: "bg-ok",
    warn: "bg-warn",
    crit: "bg-crit",
    offline: "bg-offline",
    neutral: "bg-line-strong",
  }[accent];
  return (
    <Card className={cn("relative flex flex-col overflow-hidden p-5", className)}>
      <span aria-hidden className={cn("absolute inset-x-0 top-0 h-[3px]", bar)} />
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[13px] font-bold text-ink-2 [&_svg]:size-4">
          {icon}
          {title}
        </p>
        {status}
      </div>
      {children}
    </Card>
  );
}

const accentFor = (m: MetricAssessment, a: VitalAssessment) =>
  !m.valid
    ? a.state === "offline" || a.state === "unavailable"
      ? "offline"
      : "warn"
    : m.range === "critical"
      ? "crit"
      : m.range === "warning"
        ? "warn"
        : "ok";

/**
 * A single vital. Value, unit and timestamp always appear together. Values that are stale, offline or
 * from poor contact are never shown as current; missing values are "Unavailable", never 0.
 */
export function MetricCard({
  kind,
  a,
  now,
  freshnessSec,
}: {
  kind: "hr" | "spo2";
  a: VitalAssessment;
  now: number;
  freshnessSec: number;
}) {
  const m = kind === "hr" ? a.hr : a.spo2;
  const unit = kind === "hr" ? "bpm" : "%";
  const title = kind === "hr" ? "Heart rate" : "SpO₂";
  const icon = kind === "hr" ? <HeartPulse /> : <Droplets />;
  const range =
    kind === "hr"
      ? `${DEMO_RANGES.heart_rate.warnLow}–${DEMO_RANGES.heart_rate.warnHigh} ${unit}`
      : `≥ ${DEMO_RANGES.spo2.warnLow}${unit}`;

  let body: ReactNode;
  const isHardwareReading = a.at && m.value != null;
  if (m.valid || isHardwareReading) {
    body = (
      <div>
        <p className="mt-4 flex items-baseline gap-1.5">
          <span
            className={cn(
              "text-[52px] font-extrabold leading-none tracking-[-0.04em] tabular",
              m.range === "critical" ? "text-crit-ink" : m.range === "warning" ? "text-warn-ink" : "text-ink",
            )}
          >
            {m.value}
          </span>
          <span className="text-[15px] font-bold text-ink-3">{unit}</span>
        </p>
        {!m.valid && (
          <p className="mt-1 text-[11px] font-medium text-ink-3">
            {a.state === "offline"
              ? "Last hardware reading (device offline)"
              : a.state === "stale"
              ? "Last hardware reading (standby)"
              : "Hardware value"}
          </p>
        )}
      </div>
    );
  } else {
    const showLast = (a.state === "stale" || a.state === "offline") && m.value != null;
    const reason =
      a.state === "poor_contact"
        ? "Poor sensor contact — reading not treated as valid."
        : a.state === "no_contact"
          ? "Sensor reports no skin contact."
          : a.state === "unavailable"
            ? "No reading has been received."
            : a.state === "offline"
              ? "Device offline. Value below is history, not live."
              : `No reading within the ${freshnessSec} s freshness window.`;
    body = (
      <div className="mt-4">
        <p className="text-[28px] font-extrabold leading-none tracking-[-0.03em] text-ink-3">
          {a.state === "unavailable" ? "Unavailable" : a.state === "poor_contact" || a.state === "no_contact" ? "Not valid" : "No recent reading"}
        </p>
        <p className="mt-2 text-[12px] leading-snug text-ink-2">{reason}</p>
        {showLast && (
          <p className="mt-2 inline-flex items-baseline gap-1 rounded-md bg-surface-2 px-2 py-1 text-[12px] font-semibold text-ink-2">
            Last value <span className="tabular text-ink">{m.value} {unit}</span>
          </p>
        )}
      </div>
    );
  }

  return (
    <Shell
      title={title}
      icon={icon}
      accent={accentFor(m, a)}
      status={m.valid ? <RangeBadge range={m.range} /> : <VitalStateBadge state={a.state} />}
    >
      {body}
      <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-4">
        <Stamp at={a.at} now={now} />
        <p className="text-[11px] font-medium text-ink-3" title="Placeholder display range for the demo, not a clinical threshold">
          Range {range} <span className="text-ink-3">(demo)</span>
        </p>
      </div>
    </Shell>
  );
}

export function ContactCard({ a, now }: { a: VitalAssessment; now: number }) {
  const accent = a.contact === "good" ? "ok" : a.contact === "unknown" ? "neutral" : "warn";
  return (
    <Shell title="Contact quality" icon={<Fingerprint />} accent={a.state === "unavailable" ? "offline" : accent}>
      <div className="mt-4">
        {a.state === "unavailable" ? (
          <p className="text-[22px] font-extrabold text-ink-3">Unavailable</p>
        ) : (
          <>
            <ContactBadge quality={a.contact} />
            <p className="mt-2 text-[12px] leading-snug text-ink-2">
              {a.contact === "good"
                ? "Sensor reports good skin contact."
                : a.contact === "unknown"
                  ? "Contact state was not reported."
                  : "Heart rate and SpO₂ from this reading are excluded from trends."}
            </p>
            {(a.state === "stale" || a.state === "offline") && (
              <p className="mt-1 text-[12px] font-semibold text-warn-ink">As of the last reading, not live.</p>
            )}
          </>
        )}
      </div>
      <div className="mt-auto pt-4">
        <Stamp at={a.at} now={now} />
      </div>
    </Shell>
  );
}

export function FallCard({ a, now }: { a: VitalAssessment; now: number }) {
  const fallLive = a.state !== "unavailable" && a.fall === true;
  const accent = a.state === "unavailable" ? "offline" : fallLive ? "crit" : a.state === "live" ? "ok" : "warn";
  return (
    <Shell title="Fall detection" icon={<PersonStanding />} accent={accent}>
      <div className="mt-4">
        {a.state === "unavailable" ? (
          <p className="text-[22px] font-extrabold text-ink-3">Unavailable</p>
        ) : (
          <>
            <FallBadge fall={a.fall} />
            <p className="mt-2 text-[12px] leading-snug text-ink-2">
              {fallLive
                ? "The wearable reported a fall event. Review the patient and the alert."
                : "No fall event in the latest reading."}
            </p>
            {a.state !== "live" && (
              <p className="mt-1 text-[12px] font-semibold text-warn-ink">{STATE_LABEL[a.state]} — status may have changed.</p>
            )}
          </>
        )}
      </div>
      <div className="mt-auto pt-4">
        <Stamp at={a.at} now={now} />
      </div>
    </Shell>
  );
}

export function DeviceCard({ device, now }: { device?: MonitoringDevice; now: number }) {
  return (
    <Shell
      title="Device"
      icon={<Router />}
      accent={!device ? "offline" : device.connection_status === "online" ? "ok" : device.connection_status === "offline" ? "offline" : "neutral"}
    >
      <div className="mt-4">
        {!device ? (
          <p className="text-[22px] font-extrabold text-ink-3">No device</p>
        ) : (
          <>
            <ConnectionBadge status={device.connection_status} />
            <p className="mt-2 font-mono text-[12px] text-ink-2">{device.device_id}</p>
          </>
        )}
      </div>
      <div className="mt-auto pt-4">
        <p className="text-[12px] font-medium text-ink-3">
          Last seen {device?.last_seen ? `${fmtTime(device.last_seen)} · ${fmtAgo(device.last_seen, now)}` : "never"}
        </p>
      </div>
    </Shell>
  );
}
