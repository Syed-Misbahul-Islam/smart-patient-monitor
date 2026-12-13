import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertOctagon, PersonStanding, Radio } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Card, NativeSelect, Skeleton } from "@/components/ui/primitives";
import { usePatientRows, type PatientRow } from "@/hooks/usePatientRows";
import { useHistory } from "@/hooks/queries";
import { ContactBadge, ErrorState, VitalStateBadge, DemoBadge, LiveBadge } from "@/components/status/Status";
import { LivePatientMonitoring } from "@/components/cards/LivePatientMonitoring";
import { ATTENTION_ORDER } from "@/utils/vitals";
import { CONTACT_LABEL, fmtAgo, fmtTime } from "@/utils/format";
import { cn } from "@/lib/utils";
import { usePrefs } from "@/lib/store";

/** Last-hour heart-rate sparkline from real (demo) history. Gaps stay gaps. */
function Sparkline({ id }: { id: string }) {
  const h = useHistory(id, "1h");
  const pts = h.data?.points ?? [];
  const vals = pts.map((p) => p.hr);
  const valid = vals.filter((v): v is number => v != null);
  if (!h.data) return <Skeleton className="h-10 w-full" />;
  if (!valid.length) return <p className="flex h-10 items-center text-[11px] text-ink-3">No valid heart-rate readings in the last hour</p>;
  const min = Math.min(...valid) - 3;
  const max = Math.max(...valid) + 3;
  const W = 240;
  const H = 40;
  let d = "";
  let pen = false;
  vals.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    const x = (i / Math.max(1, vals.length - 1)) * W;
    const y = H - ((v - min) / (max - min || 1)) * H;
    d += `${pen ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-10 w-full" role="img" aria-label={`Heart rate, last hour: ${Math.min(...valid)} to ${Math.max(...valid)} bpm`}>
      <path d={d} fill="none" stroke="var(--accent-2)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function Tile({ row, now, i }: { row: PatientRow; now: number; i: number }) {
  const { patient: p, a, attention } = row;
  const ring =
    attention.level === "critical"
      ? "ring-2 ring-crit"
      : attention.level === "warning"
        ? "ring-1 ring-[color-mix(in_oklab,var(--warn)_60%,transparent)]"
        : "";
  const num = (v: number | null, valid: boolean, range: string) => (
    <span
      className={cn(
        "text-[40px] font-extrabold leading-none tracking-[-0.04em] tabular",
        !valid ? "text-ink-3" : range === "critical" ? "text-crit-ink" : range === "warning" ? "text-warn-ink" : "text-ink",
      )}
    >
      {valid ? v : "—"}
    </span>
  );
  return (
    <Link to={`/app/patients/${p.patient_id}`} className="rise-in block" style={{ ["--i" as string]: i }}>
      <Card className={cn("h-full p-5 transition-shadow hover:shadow-lift", ring)}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[15px] font-bold text-ink">{p.name}</p>
              {p.patient_id === "patient_001" ? <LiveBadge /> : <DemoBadge />}
            </div>
            <p className="text-[12px] text-ink-3">
              {p.room} · {p.ward}
            </p>
          </div>
          <VitalStateBadge state={a.state} />
        </div>

        {a.state === "live" && a.fall && (
          <p className="mt-3 flex items-center gap-2 rounded-lg bg-crit-soft px-3 py-2 text-[13px] font-bold text-crit-ink">
            <PersonStanding className="size-4" /> Fall detected
          </p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <p className="text-[11px] font-semibold text-ink-3">Heart rate</p>
            <p className="mt-1 flex items-baseline gap-1">
              {num(a.hr.value, a.hr.valid, a.hr.range)}
              {a.hr.valid && <span className="text-[12px] font-bold text-ink-3">bpm</span>}
              {a.hr.range === "critical" && <AlertOctagon className="ml-1 size-4 self-center text-crit-ink" aria-label="Outside configured range" />}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold text-ink-3">SpO₂</p>
            <p className="mt-1 flex items-baseline gap-1">
              {num(a.spo2.value, a.spo2.valid, a.spo2.range)}
              {a.spo2.valid && <span className="text-[12px] font-bold text-ink-3">%</span>}
            </p>
          </div>
        </div>

        <div className="mt-4 border-t border-line pt-3">
          {p.monitoring_status === "monitoring" ? <Sparkline id={p.patient_id} /> : <p className="flex h-10 items-center text-[11px] text-ink-3">Monitoring not started</p>}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {a.state === "unavailable" ? (
            <span className="text-[12px] text-ink-3">No device data</span>
          ) : a.state === "stale" || a.state === "offline" ? (
            <span className="text-[12px] text-ink-3">Last known: {CONTACT_LABEL[a.contact].toLowerCase()}</span>
          ) : (
            <ContactBadge quality={a.contact} />
          )}
          <span className="text-[11px] text-ink-3 tabular">{a.at ? `${fmtTime(a.at)} · ${fmtAgo(a.at, now)}` : "Never"}</span>
        </div>
      </Card>
    </Link>
  );
}

export default function MonitorPage() {
  const { rows, patients, now } = usePatientRows();
  const pollSec = usePrefs((p) => p.pollSec);
  const [ward, setWard] = useState("all");
  const wards = useMemo(() => [...new Set(rows?.map((r) => r.patient.ward).filter(Boolean) as string[])].sort(), [rows]);
  const shown = useMemo(
    () =>
      rows
        ?.filter((r) => ward === "all" || r.patient.ward === ward)
        .sort((a, b) => ATTENTION_ORDER[a.attention.level] - ATTENTION_ORDER[b.attention.level]),
    [rows, ward],
  );

  return (
    <>
      <PageHeader
        eyebrow="Real-Time Hardware Stream"
        title="Live Patient Monitoring"
        description="Continuous PPG waveform visualization streaming directly from the STM32–ESP32 hardware pipeline."
        meta={
          <>
            <LiveBadge />
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-3">
              <Radio className="size-3.5 text-accent" /> Live Hardware Stream
            </span>
          </>
        }
      />

      {/* 1. Live Patient Monitoring Section (Primary Option) */}
      <section aria-label="Live Patient Monitoring" className="mb-8">
        <LivePatientMonitoring />
      </section>

      {/* 2. Demo Monitoring Wall */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
        <div className="flex items-center gap-2.5">
          <h2 className="text-[18px] font-extrabold text-ink">Demo Monitoring Wall</h2>
          <DemoBadge />
          <span className="text-[12px] text-ink-3">Simulated patient vitals and trends (polling every {pollSec} s)</span>
        </div>

        <div className="w-52">
          <label htmlFor="mon-ward" className="sr-only">Ward</label>
          <NativeSelect id="mon-ward" value={ward} onChange={(e) => setWard(e.target.value)}>
            <option value="all">All wards</option>
            {wards.map((w) => (
              <option key={w}>{w}</option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {patients.isError ? (
        <Card>
          <ErrorState error={patients.error} onRetry={() => patients.refetch()} retrying={patients.isFetching} />
        </Card>
      ) : !shown ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {shown.map((r, i) => (
            <Tile key={r.patient.patient_id} row={r} now={now} i={i} />
          ))}
        </div>
      )}
    </>
  );
}
