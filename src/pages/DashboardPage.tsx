import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Users, AlertTriangle, Wifi, BellRing, ArrowRight, CheckCircle2, FlaskConical, ChevronDown } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Card, CardHeader, Skeleton } from "@/components/ui/primitives";
import { StatCard } from "@/components/cards/StatCard";
import { usePatientRows } from "@/hooks/usePatientRows";
import { usePrefs } from "@/lib/store";
import { EmptyState, ErrorState, SourceBadge } from "@/components/status/Status";
import { LivePatientMonitoring } from "@/components/cards/LivePatientMonitoring";
import { VitalsTestConsole } from "@/components/cards/VitalsTestConsole";
import { sourceFor } from "@/services/data";
import { AlertRow } from "@/components/alerts/AlertList";
import { PatientTable } from "@/components/tables/PatientTable";
import { ATTENTION_ORDER } from "@/utils/vitals";
import { fmtTime } from "@/utils/format";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

const linkCls = "inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] font-semibold text-accent-2-strong hover:bg-accent-2-soft";

export default function DashboardPage() {
  const { rows, patients, devices, alerts, now } = usePatientRows();
  const user = usePrefs((p) => p.signedInAs);
  const pollSec = usePrefs((p) => p.pollSec);

  const sorted = useMemo(
    () => rows && [...rows].sort((a, b) => ATTENTION_ORDER[a.attention.level] - ATTENTION_ORDER[b.attention.level]),
    [rows],
  );
  const attention = rows?.filter((r) => r.attention.level === "critical" || r.attention.level === "warning").length;
  const online = devices.data?.filter((d) => d.connection_status === "online").length;
  const offline = devices.data?.filter((d) => d.connection_status === "offline").length;
  const active = alerts.data?.filter((a) => a.status === "active");
  const critical = active?.filter((a) => a.severity === "critical").length;
  const openAlerts = (alerts.data ?? []).filter((a) => a.status !== "resolved").slice(0, 4);
  const patientMap = new Map((patients.data ?? []).map((p) => [p.patient_id, p]));
  const loading = patients.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title={`${greeting()}${user ? `, ${user.name.split(" ")[0]}` : ""}`}
        meta={
          <>
            <SourceBadge source={sourceFor("listPatients")} />
            <span className="text-[12px] font-medium text-ink-3">
              {patients.dataUpdatedAt ? `Updated ${fmtTime(patients.dataUpdatedAt)} · every ${pollSec} s` : "Loading…"}
            </span>
          </>
        }
      />

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard index={0} label="Patients" value={rows?.length} icon={<Users />} loading={loading} />
        <StatCard index={1} label="Need attention" value={attention} icon={<AlertTriangle />} tone={attention ? "warn" : "ok"} loading={loading} />
        <StatCard index={2} label="Devices online" value={online} icon={<Wifi />} tone="ok" loading={devices.isPending} hint={offline ? `${offline} offline` : undefined} />
        <StatCard index={3} label="Active alerts" value={active?.length} icon={<BellRing />} tone={critical ? "crit" : "warn"} loading={alerts.isPending} hint={critical ? `${critical} critical` : undefined} />
      </section>

      <section aria-label="Live patient monitoring">
        <LivePatientMonitoring />
      </section>

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-2xl border border-line bg-surface px-5 py-3.5 text-[14px] font-bold text-ink shadow-card [&::-webkit-details-marker]:hidden">
          <FlaskConical className="size-4 text-accent-strong" />
          Test vitals and alert the nurse
          <ChevronDown className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-180" />
        </summary>
        <VitalsTestConsole className="mt-3" />
      </details>

      <Card>
        <CardHeader
          title="Active alerts"
          icon={<BellRing />}
          action={<Link to="/app/alerts" className={linkCls}>All alerts <ArrowRight className="size-4" /></Link>}
        />
        <div className="mt-3 divide-y divide-line border-t border-line">
          {alerts.isPending ? (
            <div className="p-5"><Skeleton className="h-32 w-full" /></div>
          ) : alerts.isError ? (
            <ErrorState error={alerts.error} onRetry={() => alerts.refetch()} retrying={alerts.isFetching} compact />
          ) : openAlerts.length === 0 ? (
            <EmptyState title="No open alerts" body="New alerts will appear here as they are received." icon={<CheckCircle2 />} />
          ) : (
            openAlerts.map((a) => <AlertRow key={a.alert_id} alert={a} patient={patientMap.get(a.patient_id)} now={now} compact />)
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Patients"
          icon={<Users />}
          action={<Link to="/app/patients" className={linkCls}>All patients <ArrowRight className="size-4" /></Link>}
        />
        <div className="mt-3 border-t border-line">
          {patients.isError ? (
            <ErrorState error={patients.error} onRetry={() => patients.refetch()} retrying={patients.isFetching} />
          ) : (
            <PatientTable rows={sorted} loading={loading} now={now} compact />
          )}
        </div>
      </Card>
    </div>
  );
}
