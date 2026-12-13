import { Link } from "react-router-dom";
import { AlertOctagon, AlertTriangle, ChevronRight } from "lucide-react";
import type { PatientRow } from "@/hooks/usePatientRows";
import { cn } from "@/lib/utils";
import { CONTACT_LABEL, fmtAgo, fmtTime } from "@/utils/format";
import type { MetricAssessment, VitalAssessment } from "@/utils/vitals";
import { ContactBadge, FallBadge, Pill, VitalStateBadge, DemoBadge, LiveBadge } from "@/components/status/Status";
import { Skeleton } from "@/components/ui/primitives";

export function MetricCell({ m, unit, a }: { m: MetricAssessment; unit: string; a: VitalAssessment }) {
  if (!m.valid) {
    return (
      <span className="text-[13px] font-semibold text-ink-3" title={a.state === "live" ? "No value" : "Not a live, valid reading"}>
        {a.state === "unavailable" ? "Unavailable" : "—"}
      </span>
    );
  }
  const tone = m.range === "critical" ? "text-crit-ink" : m.range === "warning" ? "text-warn-ink" : "text-ink";
  return (
    <span className={cn("inline-flex items-center gap-1 font-bold tabular", tone)}>
      {m.range === "critical" && <AlertOctagon className="size-3.5" aria-label="Outside configured range" />}
      {m.range === "warning" && <AlertTriangle className="size-3.5" aria-label="Outside configured range" />}
      <span className="text-[15px]">{m.value}</span>
      <span className="text-[11px] font-semibold text-ink-3">{unit}</span>
    </span>
  );
}

function LastKnown({ children }: { children: React.ReactNode }) {
  return (
    <span className="block text-[12px] leading-tight text-ink-3">
      <span className="block text-[10px] font-semibold uppercase tracking-wide">Last known</span>
      {children}
    </span>
  );
}

function MonitoringPill({ status }: { status?: string }) {
  if (status === "monitoring") return <Pill tone="accent">Monitoring</Pill>;
  if (status === "not_started") return <Pill tone="neutral">Not started</Pill>;
  if (status === "paused") return <Pill tone="neutral">Paused</Pill>;
  return <Pill tone="neutral">{status ?? "Unknown"}</Pill>;
}

function AttentionMark({ level }: { level: PatientRow["attention"]["level"] }) {
  const cls = {
    critical: "bg-crit",
    warning: "bg-warn",
    info: "bg-info",
    none: "bg-transparent",
  }[level];
  return <span aria-hidden className={cn("absolute inset-y-2 left-0 w-[3px] rounded-full", cls)} />;
}

export function PatientTable({
  rows,
  loading,
  now,
  compact,
}: {
  rows?: PatientRow[];
  loading?: boolean;
  now: number;
  compact?: boolean;
}) {
  if (loading || !rows) {
    return (
      <div className="space-y-2 p-5" aria-busy="true" aria-label="Loading patients">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }

  return (
    <>
      {/* Desktop / tablet table */}
      <div className="scrollbar-thin hidden overflow-x-auto md:block">
        <table className="w-full min-w-[980px] text-left text-[13px]">
          <caption className="sr-only">Patients with latest readings</caption>
          <thead>
            <tr className="border-b border-line text-[12px] text-ink-3">
              <th className="py-3 pl-5 pr-3 font-semibold">Patient</th>
              <th className="px-3 py-3 font-semibold">Room / ward</th>
              <th className="px-3 py-3 font-semibold">Heart rate</th>
              <th className="px-3 py-3 font-semibold">SpO₂</th>
              <th className="px-3 py-3 font-semibold">Contact</th>
              <th className="px-3 py-3 font-semibold">Fall</th>
              <th className="px-3 py-3 font-semibold">Last updated</th>
              {!compact && <th className="px-3 py-3 font-semibold">Monitoring</th>}
              <th className="py-3 pl-3 pr-5 font-semibold"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ patient: p, a, attention }) => (
              <tr key={p.patient_id} className="group relative border-b border-line last:border-0 hover:bg-surface-2/60">
                <td className="relative py-3 pl-5 pr-3">
                  <AttentionMark level={attention.level} />
                  <Link to={`/app/patients/${p.patient_id}`} className="block rounded focus-visible:outline-offset-4">
                    <div className="flex items-center gap-1.5">
                      <span className="block font-bold text-ink group-hover:text-accent-2-strong">{p.name ?? "Unnamed"}</span>
                      {p.patient_id === "patient_001" ? <LiveBadge /> : <DemoBadge />}
                    </div>
                    <span className="font-mono text-[11px] text-ink-3">{p.patient_id}</span>
                  </Link>
                </td>
                <td className="px-3 py-3">
                  <span className="block font-semibold text-ink">{p.room ?? "—"}</span>
                  <span className="text-[12px] text-ink-3">{p.ward ?? "—"}</span>
                </td>
                <td className="px-3 py-3"><MetricCell m={a.hr} unit="bpm" a={a} /></td>
                <td className="px-3 py-3"><MetricCell m={a.spo2} unit="%" a={a} /></td>
                <td className="px-3 py-3">
                  {a.state === "unavailable" ? (
                    <span className="text-ink-3">—</span>
                  ) : a.state === "stale" || a.state === "offline" ? (
                    <LastKnown>{CONTACT_LABEL[a.contact]}</LastKnown>
                  ) : (
                    <ContactBadge quality={a.contact} />
                  )}
                </td>
                <td className="px-3 py-3">
                  {a.state === "unavailable" ? (
                    <span className="text-ink-3">—</span>
                  ) : a.state === "stale" || a.state === "offline" ? (
                    <LastKnown>{a.fall ? "Fall detected" : a.fall === false ? "No fall" : "Unknown"}</LastKnown>
                  ) : (
                    <FallBadge fall={a.fall} />
                  )}
                </td>
                <td className="px-3 py-3">
                  <div className="flex flex-col items-start gap-1">
                    <VitalStateBadge state={a.state} />
                    {a.at && (
                      <span className="text-[11px] text-ink-3 tabular" title={a.at}>
                        {fmtTime(a.at)} · {fmtAgo(a.at, now)}
                      </span>
                    )}
                  </div>
                </td>
                {!compact && (
                  <td className="px-3 py-3">
                    <MonitoringPill status={p.monitoring_status} />
                  </td>
                )}
                <td className="py-3 pl-3 pr-5 text-right">
                  <Link
                    to={`/app/patients/${p.patient_id}`}
                    className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] font-semibold text-accent-2-strong hover:bg-accent-2-soft"
                    aria-label={`Open ${p.name ?? p.patient_id}`}
                  >
                    Open <ChevronRight className="size-4" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y divide-line md:hidden">
        {rows.map(({ patient: p, a, attention }) => (
          <li key={p.patient_id} className="relative">
            <Link to={`/app/patients/${p.patient_id}`} className="block px-4 py-4 hover:bg-surface-2/60">
              <AttentionMark level={attention.level} />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-bold text-ink">{p.name ?? "Unnamed"}</p>
                  <p className="text-[12px] text-ink-3">
                    <span className="font-mono">{p.patient_id}</span> · {p.room} · {p.ward}
                  </p>
                </div>
                <VitalStateBadge state={a.state} />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-surface-2 p-3">
                <div>
                  <p className="text-[11px] font-semibold text-ink-3">Heart rate</p>
                  <MetricCell m={a.hr} unit="bpm" a={a} />
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-ink-3">SpO₂</p>
                  <MetricCell m={a.spo2} unit="%" a={a} />
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-ink-3">Fall</p>
                  <span className="text-[13px] font-bold text-ink">
                    {a.state === "unavailable" || a.fall == null ? "—" : a.fall ? <span className="text-crit-ink">Detected</span> : "None"}
                  </span>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-ink-3">
                {a.at ? `Updated ${fmtTime(a.at)} · ${fmtAgo(a.at, now)}` : "No reading received"} ·{" "}
                {a.state === "unavailable" ? "" : a.contact.replace("_", " ") + " contact"}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
