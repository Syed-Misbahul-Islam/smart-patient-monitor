import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Wifi, WifiOff, ExternalLink, RefreshCw, Gauge, ShieldCheck, ShieldAlert, Info, BellRing, FlaskConical } from "lucide-react";
import { Card, Button, Tooltip } from "@/components/ui/primitives";
import { LivePpgWaveform } from "@/components/charts/LivePpgWaveform";
import { useLiveWaveform, useLiveLatest } from "@/hooks/queries";
import { usePatientRows } from "@/hooks/usePatientRows";
import { fmtAgo, fmtTime } from "@/utils/format";
import { riskScore } from "@/utils/riskScore";
import { DEMO_RANGES } from "@/services/config";
import { useTestVitals, evaluateVitals } from "@/services/testVitals";
import { cn } from "@/lib/utils";

interface LivePatientMonitoringProps {
  className?: string;
  patientId?: string;
}

/** No blood-pressure sensor is fitted: these are reference display values unless test values are applied. */
const REF_SYS = 118;
const REF_DIA = 78;

type ConnectionState = "LIVE" | "STALE" | "OFFLINE" | "WAITING";

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  LIVE: "Live",
  STALE: "Stale data",
  OFFLINE: "Device offline",
  WAITING: "Waiting for device",
};

function bpCategory(sys: number, dia: number): { label: string; tone: "ok" | "warn" | "crit" } {
  if (sys >= 140 || dia >= 90) return { label: "High", tone: "crit" };
  if (sys >= 130 || dia >= 80) return { label: "Elevated", tone: "warn" };
  if (sys < 90 || dia < 60) return { label: "Low", tone: "warn" };
  return { label: "Normal", tone: "ok" };
}

export function LivePatientMonitoring({ className, patientId: patientIdProp }: LivePatientMonitoringProps) {
  const { rows, devices, now } = usePatientRows();
  const test = useTestVitals();

  const hardwarePatients = useMemo(() => {
    const list = rows ? rows.map((r) => r.patient) : [];
    if (!list.some((p) => p.patient_id === "patient_001")) {
      list.unshift({
        patient_id: "patient_001",
        name: "Patient 001",
        room: "A-12",
        ward: "Ward A",
        device_id: "dev_001",
        monitoring_status: "monitoring",
      });
    }
    return list;
  }, [rows]);

  const [selectedPatientId, setSelectedPatientId] = useState<string>(patientIdProp || "patient_001");

  useEffect(() => {
    if (patientIdProp) setSelectedPatientId(patientIdProp);
  }, [patientIdProp]);

  const selectedRow = useMemo(() => {
    const found = rows?.find((r) => r.patient.patient_id === selectedPatientId);
    if (found) return found;
    const p = hardwarePatients.find((hp) => hp.patient_id === selectedPatientId) || hardwarePatients[0];
    return { patient: p };
  }, [rows, selectedPatientId, hardwarePatients]);

  const assignedDevice = useMemo(
    () =>
      devices.data?.find(
        (d) =>
          d.device_id === selectedRow?.patient.device_id ||
          d.patient_id === selectedRow?.patient.patient_id ||
          d.device_id === "dev_001",
      ),
    [devices.data, selectedRow],
  );

  const patientId = selectedPatientId || selectedRow?.patient.patient_id || "patient_001";

  const { data: waveform, isFetching: wfFetching, refetch: refetchWaveform } = useLiveWaveform(patientId, true);
  const { data: liveReading, isFetching: rdFetching, refetch: refetchReading } = useLiveLatest(patientId, true);
  const isFetching = wfFetching || rdFetching;
  const refetch = () => {
    refetchWaveform();
    refetchReading();
  };

  const latest = selectedRow?.patient?.latest_reading as any;
  const summary = (selectedRow?.patient as any)?.latest_live_summary;

  const lastPacketTime =
    liveReading?.last_received_at ||
    waveform?.last_received_at ||
    latest?.received_at ||
    latest?.measured_at ||
    assignedDevice?.last_seen;
  const ageMs = lastPacketTime ? now - Date.parse(lastPacketTime) : Infinity;

  let connection: ConnectionState = "WAITING";
  if (lastPacketTime && Number.isFinite(ageMs)) {
    connection = ageMs <= 15000 ? "LIVE" : ageMs <= 60000 ? "STALE" : "OFFLINE";
  }
  if (test.active) connection = "LIVE";
  const isLive = connection === "LIVE";

  const deviceHr: number | null =
    (typeof liveReading?.heart_rate === "number" ? liveReading.heart_rate : liveReading?.heart_rate?.filtered_bpm) ??
    (liveReading as any)?.hr ??
    waveform?.hr ??
    latest?.heart_rate ??
    summary?.heart_rate_bpm ??
    null;

  const deviceSpo2: number | null =
    (typeof liveReading?.spo2 === "number" ? liveReading.spo2 : liveReading?.spo2?.percentage) ??
    (liveReading as any)?.spo2 ??
    waveform?.spo2 ??
    latest?.spo2 ??
    summary?.spo2_percent ??
    null;

  const deviceContact: string =
    (waveform?.contact_quality && waveform.contact_quality !== "unknown" ? waveform.contact_quality : null) ??
    (liveReading?.heart_rate?.signal_quality as any) ??
    (liveReading?.spo2?.signal_quality as any) ??
    latest?.contact_quality ??
    (assignedDevice?.contact_status && assignedDevice.contact_status !== "unknown" ? assignedDevice.contact_status : null) ??
    "unknown";

  const sequenceNumber = liveReading?.sequence ?? (liveReading as any)?.sequence_number ?? waveform?.last_sequence ?? latest?.sequence_number;
  const missingPackets = waveform?.missing_packets ?? 0;

  const liveHr = test.active ? test.hr : deviceHr;
  const liveSpo2 = test.active ? test.spo2 : deviceSpo2;
  const contactQuality = test.active ? test.contact : deviceContact;
  const BP_SYS = test.active && test.sys != null ? test.sys : REF_SYS;
  const BP_DIA = test.active && test.dia != null ? test.dia : REF_DIA;
  const fall = test.active ? test.fall : Boolean(latest?.fall_detected ?? (liveReading as any)?.fall_detected);
  const alarms = evaluateVitals({
    hr: liveHr,
    spo2: liveSpo2,
    sys: test.active ? test.sys : null,
    dia: test.active ? test.dia : null,
    contact: contactQuality as any,
    fall,
  });
  const topAlarm = alarms[0];

  const motion = liveReading?.motion ?? waveform?.motion ?? latest?.motion ?? null;
  const motionState: number = motion?.display_state ?? motion?.state ?? 1;
  const motionLabel = motionState === 1 ? "At rest" : motionState === 2 ? "Slight motion" : "High motion";

  const risk = useMemo(
    () => riskScore({ heartRate: liveHr, spo2: liveSpo2, systolicBp: BP_SYS, diastolicBp: BP_DIA, motionState }),
    [liveHr, liveSpo2, motionState],
  );

  const hrR = DEMO_RANGES.heart_rate;
  const spR = DEMO_RANGES.spo2;
  const hrAlarm = liveHr == null || liveHr === 0 ? null : liveHr <= hrR.critLow || liveHr >= hrR.critHigh ? "crit" : liveHr < hrR.warnLow || liveHr > hrR.warnHigh ? "warn" : null;
  const spAlarm = liveSpo2 == null || liveSpo2 === 0 ? null : liveSpo2 < spR.critLow ? "crit" : liveSpo2 < spR.warnLow ? "warn" : null;

  const map = Math.round(BP_DIA + (BP_SYS - BP_DIA) / 3);
  const bpCat = bpCategory(BP_SYS, BP_DIA);

  return (
    <Card className={cn("overflow-hidden shadow-lift", className)}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative flex size-2.5 shrink-0">
            {isLive && <span className="absolute inline-flex size-full animate-ping rounded-full bg-ok opacity-60" />}
            <span className={cn("relative inline-flex size-2.5 rounded-full", isLive ? "bg-ok" : connection === "STALE" ? "bg-warn" : "bg-offline")} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h3 className="truncate font-display text-[17px] font-bold text-ink">{selectedRow?.patient.name ?? "Patient 001"}</h3>
              <span className="font-mono text-[11px] text-ink-3">{selectedRow?.patient.patient_id ?? "patient_001"}</span>
            </div>
            <p className="text-[12px] text-ink-3">
              {selectedRow?.patient.ward ?? "Ward A"} · Room {selectedRow?.patient.room ?? "A-12"} · Device{" "}
              <span className="font-mono">{assignedDevice?.device_id ?? selectedRow?.patient.device_id ?? "dev_001"}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {test.active && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-soft px-2.5 py-1 text-[11px] font-semibold text-warn-ink">
              <FlaskConical className="size-3.5" /> Test values
            </span>
          )}
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
              isLive ? "bg-ok-soft text-ok" : connection === "STALE" ? "bg-warn-soft text-warn-ink" : "bg-offline-soft text-offline-ink",
            )}
          >
            {isLive ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
            {CONNECTION_LABEL[connection]}
          </span>

          {hardwarePatients.length > 1 && (
            <select
              value={selectedRow?.patient.patient_id}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              aria-label="Select patient"
              className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-medium text-ink"
            >
              {hardwarePatients.map((hp) => (
                <option key={hp.patient_id} value={hp.patient_id}>
                  {hp.name} · {hp.room}
                </option>
              ))}
            </select>
          )}

          <Tooltip content="Refresh">
            <Button variant="secondary" size="sm" onClick={refetch} className="size-8 p-0" aria-label="Refresh live data">
              <RefreshCw className={cn("size-3.5", isFetching && "animate-spin")} />
            </Button>
          </Tooltip>

          {selectedRow && (
            <Link
              to={`/app/patients/${selectedRow.patient.patient_id}`}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12px] font-semibold text-accent-strong hover:bg-accent-soft"
            >
              Open chart <ExternalLink className="size-3" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-4 p-4 sm:p-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* Bedside monitor — measured values */}
        <section aria-label="Measured vitals" className="self-start overflow-hidden rounded-xl border border-slate-800 bg-[#070b12] text-slate-100">
          <div className="flex items-center justify-between border-b border-white/5 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
            <span>{test.active ? "Test values · manual input" : "Measured · device stream"}</span>
            <span>{test.active ? new Date(now).toLocaleTimeString() : lastPacketTime ? fmtTime(lastPacketTime) : "--:--:--"}</span>
          </div>

          {topAlarm && (
            <div
              role="alert"
              className={cn(
                "flex items-center gap-2 px-4 py-1.5 font-mono text-[12px] font-semibold uppercase tracking-wider",
                topAlarm.severity === "critical" ? "animate-pulse bg-rose-600 text-white" : "bg-amber-400 text-slate-950",
              )}
            >
              <BellRing className="size-3.5" />
              {topAlarm.severity === "critical" ? "*** " : "** "}
              {topAlarm.title}
              {alarms.length > 1 && <span className="ml-auto opacity-80">+{alarms.length - 1} more</span>}
            </div>
          )}

          <div className="grid md:grid-cols-[minmax(0,1fr)_220px]">
            <LivePpgWaveform bare height={208} waveform={test.active ? null : waveform} hr={liveHr ?? 0} noContact={contactQuality === "no_contact"} className="border-b border-white/5 md:border-b-0 md:border-r" />

            <div className="grid grid-cols-2 md:grid-cols-1">
              <VitalReadout
                label="HR"
                unit="bpm"
                value={liveHr != null && liveHr > 0 ? String(Math.round(liveHr)) : "---"}
                color="text-emerald-400"
                limits={`${hrR.warnHigh}\n${hrR.warnLow}`}
                alarm={hrAlarm}
                pulse={isLive && liveHr != null && liveHr > 0}
                className="border-r border-white/5 md:border-b md:border-r-0"
              />
              <VitalReadout
                label="SpO₂"
                unit="%"
                value={liveSpo2 != null && liveSpo2 > 0 ? String(Math.round(liveSpo2)) : "---"}
                color="text-cyan-300"
                limits={`100\n${spR.warnLow}`}
                alarm={spAlarm}
              />
            </div>
          </div>

          <dl className="grid grid-cols-2 border-t border-white/5 sm:grid-cols-5">
            <StatusCell label="Sensor contact" value={contactQuality.replace("_", " ")} tone={contactQuality === "good" ? "ok" : contactQuality === "unknown" ? "muted" : "warn"} />
            <StatusCell label="Motion" value={motionLabel} tone={motionState === 1 ? "ok" : "muted"} />
            <StatusCell label="Fall" value={fall ? "Detected" : "None"} tone={fall ? "warn" : "ok"} />
            <StatusCell label="Last packet" value={lastPacketTime ? fmtAgo(lastPacketTime, now) : "No data"} tone={isLive ? "ok" : "warn"} />
            <StatusCell
              label="Packet seq"
              value={sequenceNumber != null ? `#${sequenceNumber}` : "—"}
              sub={missingPackets > 0 ? `${missingPackets} dropped` : undefined}
              tone="muted"
            />
          </dl>
        </section>

        {/* Aside — blood pressure + risk */}
        <aside className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <section aria-label="Blood pressure" className="rounded-xl border border-line bg-surface-2/60 p-4">
            <div className="flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-3">
                <Gauge className="size-4 text-accent" /> Blood pressure
              </h4>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                  bpCat.tone === "ok" ? "bg-ok-soft text-ok" : bpCat.tone === "warn" ? "bg-warn-soft text-warn-ink" : "bg-crit-soft text-crit-ink",
                )}
              >
                {bpCat.label}
              </span>
            </div>

            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="font-display text-[40px] font-bold leading-none tabular text-ink">
                {BP_SYS}
                <span className="text-ink-3">/</span>
                {BP_DIA}
              </span>
              <span className="text-[12px] font-medium text-ink-3">mmHg</span>
            </div>

            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              <MiniStat label="SYS" value={BP_SYS} />
              <MiniStat label="DIA" value={BP_DIA} />
              <MiniStat label="MAP" value={map} />
            </dl>
            <div className="mt-2 flex justify-between text-[11px] text-ink-3">
              <span>Pulse pressure</span>
              <span className="font-semibold tabular text-ink-2">{BP_SYS - BP_DIA} mmHg</span>
            </div>

            <p className="mt-3 flex gap-1.5 border-t border-line pt-3 text-[11px] leading-snug text-ink-3">
              <Info className="mt-px size-3.5 shrink-0" />
              {test.active ? "Manually entered test values." : "Reference values. The wearable has no BP cuff, so these are not measured."}
            </p>
          </section>

          <section aria-label="Early-warning score" className="rounded-xl border border-line bg-surface-2/60 p-4">
            <div className="flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-3">
                {risk.tier === "STABLE" ? <ShieldCheck className="size-4 text-ok" /> : <ShieldAlert className="size-4 text-crit" />}
                Risk score
              </h4>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                  risk.tier === "STABLE" ? "bg-ok-soft text-ok" : risk.tier === "ELEVATED" ? "bg-warn-soft text-warn-ink" : "bg-crit-soft text-crit-ink",
                )}
              >
                {risk.tier === "CRITICAL" ? "Critical" : risk.tier === "ELEVATED" ? "Elevated" : "Stable"}
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-1">
              <span className="font-display text-[32px] font-bold leading-none tabular text-ink">{risk.riskScorePercent}</span>
              <span className="text-[13px] text-ink-3">%</span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3">
              <div
                className={cn("h-full rounded-full", risk.tier === "STABLE" ? "bg-ok" : risk.tier === "ELEVATED" ? "bg-warn" : "bg-crit")}
                style={{ width: `${Math.min(100, Math.max(2, risk.riskScorePercent))}%` }}
              />
            </div>
            <p className="mt-2 text-[12px] text-ink-2">{risk.primaryRiskFactor}</p>
            <p className="mt-1 text-[11px] text-ink-3">Rule-based score from HR, SpO₂ and motion. Not clinically validated.</p>
          </section>
        </aside>
      </div>
    </Card>
  );
}

function VitalReadout({
  label,
  unit,
  value,
  color,
  limits,
  alarm,
  pulse,
  className,
}: {
  label: string;
  unit: string;
  value: string;
  color: string;
  limits: string;
  alarm: "warn" | "crit" | null;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative flex min-h-[104px] flex-col justify-between px-4 py-3",
        alarm === "crit" && "bg-rose-500/15",
        alarm === "warn" && "bg-amber-500/10",
        className,
      )}
    >
      <div className={cn("flex items-center justify-between font-mono text-[11px] font-semibold tracking-wider", color)}>
        <span className="flex items-center gap-1.5">
          {label}
          {pulse && <span className="size-1.5 animate-pulse rounded-full bg-current" />}
        </span>
        <span className="text-slate-500">{unit}</span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className={cn("font-display text-[52px] font-semibold leading-none tabular", value === "---" ? "text-slate-600" : color)}>{value}</span>
        <span className="whitespace-pre text-right font-mono text-[10px] leading-tight text-slate-500">{limits}</span>
      </div>
    </div>
  );
}

function StatusCell({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: "ok" | "warn" | "muted" }) {
  return (
    <div className="border-white/5 px-4 py-2.5 [&:not(:last-child)]:border-r">
      <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">{label}</dt>
      <dd className={cn("mt-0.5 text-[13px] font-medium capitalize", tone === "ok" ? "text-slate-100" : tone === "warn" ? "text-amber-300" : "text-slate-300")}>
        {value}
        {sub && <span className="ml-1.5 text-[11px] normal-case text-amber-300">{sub}</span>}
      </dd>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-2 py-1.5">
      <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-3">{label}</dt>
      <dd className="text-[15px] font-bold tabular text-ink">{value}</dd>
    </div>
  );
}
