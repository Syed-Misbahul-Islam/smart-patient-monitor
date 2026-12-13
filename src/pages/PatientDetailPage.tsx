import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, BellRing, Clock, HeartPulse, Droplets, UserX, Fingerprint, WifiOff, CircleDashed, Activity } from "lucide-react";
import { Card, CardHeader, Segmented, Skeleton } from "@/components/ui/primitives";
import { usePatient, useAlerts, useDevices, useHistory, useNow, useLiveWaveform, useLiveLatest } from "@/hooks/queries";
import { usePrefs } from "@/lib/store";
import { assessVitals } from "@/utils/vitals";
import { ContactCard, DeviceCard, FallCard, MetricCard } from "@/components/cards/VitalCard";
import { EmptyState, ErrorState, InlineNotice, Pill, SourceBadge, VitalStateBadge, DemoBadge, LiveBadge } from "@/components/status/Status";
import { TrendChart, ContactTimeline } from "@/components/charts/TrendChart";
import { LivePpgWaveform } from "@/components/charts/LivePpgWaveform";
import { Viewport3D } from "@/components/three/Viewport3D";
import { BodyFallback } from "@/components/three/Fallbacks";
import { AlertRow } from "@/components/alerts/AlertList";
import { sourceFor } from "@/services/data";
import { DEMO_RANGES } from "@/services/config";
import { fmtAgo, fmtDateTime, initials } from "@/utils/format";
import type { TimeRange, ContactQuality, VitalReading } from "@/types";

const RANGES: { value: TimeRange; label: string }[] = [
  { value: "1h", label: "1 h" },
  { value: "6h", label: "6 h" },
  { value: "24h", label: "24 h" },
  { value: "7d", label: "7 d" },
];

export default function PatientDetailPage() {
  const { id = "" } = useParams();
  const patient = usePatient(id);
  const devices = useDevices();
  const alerts = useAlerts();
  const freshnessSec = usePrefs((p) => p.freshnessSec);
  const now = useNow(1000);
  const [range, setRange] = useState<TimeRange>("1h");
  const history = useHistory(id, range);
  const isLivePatient = id === "patient_001" || patient.data?.device_id != null;
  const { data: liveWaveform } = useLiveWaveform(id, isLivePatient);
  const { data: liveReading } = useLiveLatest(id, isLivePatient);

  const p = patient.data;
  const device = devices.data?.find((d) => d.device_id === p?.device_id);

  // Merge latest hardware reading with patient data, preserving actual 0 heart rate
  const latestVitalReading = useMemo<VitalReading | undefined>(() => {
    if (liveReading && (liveReading.last_received_at || liveReading.heart_rate != null || liveReading.spo2 != null)) {
      const liveHr = (typeof liveReading.heart_rate === "number" ? liveReading.heart_rate : liveReading.heart_rate?.filtered_bpm) ?? p?.latest_reading?.heart_rate ?? null;
      const liveSpo2 = (typeof liveReading.spo2 === "number" ? liveReading.spo2 : liveReading.spo2?.percentage) ?? p?.latest_reading?.spo2 ?? null;
      return {
        patient_id: id,
        heart_rate: liveHr,
        spo2: liveSpo2,
        fall_detected: liveReading.motion?.fall_event ?? p?.latest_reading?.fall_detected ?? null,
        contact_quality: (liveReading.heart_rate?.signal_quality as ContactQuality) ?? p?.latest_reading?.contact_quality ?? "good",
        received_at: liveReading.last_received_at ?? undefined,
        measured_at: liveReading.last_measured_at ?? undefined,
      };
    }
    return p?.latest_reading;
  }, [liveReading, p?.latest_reading, id]);

  const a = useMemo(() => assessVitals(latestVitalReading, device, now, freshnessSec * 1000), [latestVitalReading, device, now, freshnessSec]);
  const patientAlerts = (alerts.data ?? []).filter((x) => x.patient_id === id);
  const open = patientAlerts.filter((x) => x.status !== "resolved");

  if (patient.isPending) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-36 w-full rounded-2xl" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-48 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }
  if (patient.isError) {
    return (
      <Card>
        <ErrorState error={patient.error} onRetry={() => patient.refetch()} retrying={patient.isFetching} />
      </Card>
    );
  }
  if (!p) {
    return (
      <Card>
        <EmptyState
          icon={<UserX />}
          title="Patient not found"
          body={`No patient with ID “${id}”. It may have been removed or the link is wrong.`}
          action={
            <Link to="/app/patients" className="text-[14px] font-semibold text-accent-2-strong hover:underline">
              Back to patients
            </Link>
          }
        />
      </Card>
    );
  }

  const notLive = a.state !== "live";
  const bpm = a.hr.valid && a.hr.value ? a.hr.value : 64;

  return (
    <>
      <Link to="/app/patients" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-2 hover:text-ink">
        <ArrowLeft className="size-4" /> Patients
      </Link>

      {/* Patient header */}
      <Card className="mb-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-5">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-navy text-[18px] font-extrabold text-white">{initials(p.name)}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-ink">{p.name ?? "Unnamed patient"}</h1>
              {isLivePatient ? <LiveBadge /> : <DemoBadge />}
              <VitalStateBadge state={a.state} />
              {p.monitoring_status === "monitoring" ? <Pill tone="accent">Monitoring</Pill> : <Pill tone="neutral">Monitoring not started</Pill>}
              <SourceBadge source={sourceFor("getPatient")} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-3 xl:grid-cols-6">
              <Meta k="Patient ID" v={<span className="font-mono">{p.patient_id}</span>} />
              <Meta k="Ward / room" v={`${p.ward ?? "—"} · ${p.room ?? "—"}`} />
              <Meta k="Assigned nurse" v={p.assigned_nurse ?? "Not assigned"} />
              <Meta k="Assigned doctor" v={p.assigned_doctor ?? "Not assigned"} />
              <Meta k="Device" v={<span className="font-mono">{p.device_id ?? "None"}</span>} />
              <Meta
                k="Last data received"
                v={a.at ? <time dateTime={a.at} title={a.at}>{fmtDateTime(a.at)} · {fmtAgo(a.at, now)}</time> : "Never"}
              />
            </dl>
          </div>
        </div>
      </Card>

      {notLive && (
        <InlineNotice
          className="mb-5"
          tone={a.state === "unavailable" ? "neutral" : "warn"}
          icon={
            a.state === "offline" ? <WifiOff /> : a.state === "unavailable" ? <CircleDashed /> : a.state === "stale" ? <Clock /> : <Fingerprint />
          }
          title={
            a.state === "offline"
              ? "Device offline — values are history, not live"
              : a.state === "stale"
                ? `No reading in the last ${freshnessSec} s — values are not live`
                : a.state === "unavailable"
                  ? "No reading has been received for this patient"
                  : "Sensor contact problem — readings are not treated as valid"
          }
        >
          {a.state === "unavailable"
            ? "Monitoring has not started, or the device has not sent a reading yet."
            : a.state === "poor_contact" || a.state === "no_contact"
              ? "Heart rate and SpO₂ from poor-contact readings are hidden and excluded from trends. Check the band's fit."
              : `Last reading ${a.at ? fmtAgo(a.at, now) : ""}. Check the device and its connection.`}
        </InlineNotice>
      )}

      {/* Vitals + body */}
      <div className="mb-5 grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
          <MetricCard kind="hr" a={a} now={now} freshnessSec={freshnessSec} />
          <MetricCard kind="spo2" a={a} now={now} freshnessSec={freshnessSec} />
          <ContactCard a={a} now={now} />
          <FallCard a={a} now={now} />
          <div className="sm:col-span-2 2xl:col-span-4">
            <DeviceCard device={device} now={now} />
          </div>
        </div>
        <Card className="relative hidden overflow-hidden xl:block">
          <div className="absolute inset-0 hairline-grid opacity-60 [mask-image:radial-gradient(circle_at_50%_45%,black,transparent_70%)]" />
          <p className="mono-label absolute left-5 top-5 z-10 text-ink-3">Sensor placement</p>
          <Viewport3D scene="body" label="3D figure showing the wrist sensor and heart-rate marker" fallback={<BodyFallback />} className="absolute inset-0" props={{ bpm }} />
          <ul className="absolute inset-x-5 bottom-5 z-10 space-y-1.5 rounded-xl border border-line bg-[color-mix(in_oklab,var(--surface)_88%,transparent)] p-3 text-[12px] backdrop-blur">
            <li className="flex items-center gap-2 font-semibold text-ink">
              <span className="size-2.5 rounded-full bg-accent" /> Wrist band · HR, SpO₂, motion
            </li>
            <li className="flex items-center gap-2 font-semibold text-ink">
              <span className="size-2.5 rounded-full bg-crit" /> Pulse marker · beats at {a.hr.valid ? `${bpm} bpm` : "a resting rate (no live HR)"}
            </li>
            <li className="text-[11px] text-ink-3">Illustration. Not anatomical or diagnostic.</li>
          </ul>
        </Card>
      </div>

      {/* Live Waveform Stream (Exclusive for Live Hardware) */}
      {isLivePatient && (
        <Card className="mb-5 p-5">
          <CardHeader
            title="Real-Time PPG Waveform Visualization"
            description="Continuous IR photoplethysmogram acquired from MAX30102 and processed through STM32 bandpass filter."
            icon={<Activity />}
            action={<LiveBadge />}
          />
          <div className="mt-4">
            <LivePpgWaveform waveform={liveWaveform} hr={liveReading?.heart_rate?.filtered_bpm ?? a.hr.value} />
          </div>
        </Card>
      )}

      {/* Trends */}
      <Card className="mb-5">
        <CardHeader
          title="Vital trends"
          description="Missing data is shown as gaps. Times are local."
          icon={<HeartPulse />}
          action={
            <div className="flex items-center gap-2.5">
              <DemoBadge />
              <Segmented label="Time range" value={range} onChange={setRange} options={RANGES} />
            </div>
          }
        />
        <div className="grid gap-6 p-5 lg:grid-cols-2">
          {history.isError ? (
            <div className="lg:col-span-2">
              <ErrorState error={history.error} onRetry={() => history.refetch()} retrying={history.isFetching} compact />
            </div>
          ) : !history.data ? (
            <>
              <Skeleton className="h-[300px]" />
              <Skeleton className="h-[300px]" />
            </>
          ) : history.data.points.every((x) => x.count === 0) ? (
            <div className="lg:col-span-2">
              <EmptyState title="No readings in this period" body="Choose a longer time range, or wait for the device to send data." icon={<CircleDashed />} />
            </div>
          ) : (
            <>
              <section aria-labelledby="hr-h">
                <h3 id="hr-h" className="mb-2 flex items-center gap-2 px-1 text-[14px] font-bold text-ink">
                  <HeartPulse className="size-4 text-accent-2" /> Heart rate <span className="font-medium text-ink-3">(bpm)</span>
                </h3>
                <TrendChart
                  history={history.data}
                  metric="hr"
                  refLines={[
                    { y: DEMO_RANGES.heart_rate.warnHigh, label: `${DEMO_RANGES.heart_rate.warnHigh} demo range` },
                    { y: DEMO_RANGES.heart_rate.warnLow, label: `${DEMO_RANGES.heart_rate.warnLow}` },
                  ]}
                />
              </section>
              <section aria-labelledby="sp-h">
                <h3 id="sp-h" className="mb-2 flex items-center gap-2 px-1 text-[14px] font-bold text-ink">
                  <Droplets className="size-4 text-accent" /> SpO₂ <span className="font-medium text-ink-3">(%)</span>
                </h3>
                <TrendChart history={history.data} metric="spo2" refLines={[{ y: DEMO_RANGES.spo2.warnLow, label: `${DEMO_RANGES.spo2.warnLow}% demo range` }]} />
              </section>
              <section aria-labelledby="ct-h" className="lg:col-span-2">
                <h3 id="ct-h" className="mb-3 flex items-center gap-2 px-1 text-[14px] font-bold text-ink">
                  <Fingerprint className="size-4 text-ink-3" /> Contact quality timeline
                </h3>
                <ContactTimeline history={history.data} />
              </section>
            </>
          )}
        </div>
        <p className="border-t border-line px-5 py-3 text-[11px] text-ink-3">
          Dashed lines are placeholder demo ranges, not clinical thresholds. Ranges must be set by qualified clinical staff before real use.
        </p>
      </Card>

      {/* Alerts */}
      <Card>
        <CardHeader
          title="Alerts for this patient"
          description={`${open.length} open · ${patientAlerts.length - open.length} resolved in the last 7 days`}
          icon={<BellRing />}
        />
        <div className="mt-3 divide-y divide-line border-t border-line">
          {alerts.isError ? (
            <ErrorState error={alerts.error} onRetry={() => alerts.refetch()} compact />
          ) : patientAlerts.length === 0 ? (
            <EmptyState title="No alerts" body="No alerts have been raised for this patient." icon={<BellRing />} />
          ) : (
            patientAlerts.slice(0, 8).map((al) => <AlertRow key={al.alert_id} alert={al} patient={p} now={now} compact />)
          )}
        </div>
      </Card>
    </>
  );
}

function Meta({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold text-ink-3">{k}</dt>
      <dd className="truncate font-semibold text-ink">{v}</dd>
    </div>
  );
}
