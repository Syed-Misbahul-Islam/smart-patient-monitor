import { Link } from "react-router-dom";
import { AlertOctagon, AlertTriangle, Info, ChevronRight } from "lucide-react";
import type { MonitoringAlert, Patient } from "@/types";
import { CATEGORY_LABEL, fmtAgo, fmtDateTime } from "@/utils/format";
import { AlertStatusBadge, SeverityBadge, DemoBadge, LiveBadge } from "@/components/status/Status";
import { cn } from "@/lib/utils";

const sevIcon = {
  critical: <AlertOctagon className="size-[18px]" />,
  warning: <AlertTriangle className="size-[18px]" />,
  info: <Info className="size-[18px]" />,
};
const sevBox = {
  critical: "bg-crit-soft text-crit-ink",
  warning: "bg-warn-soft text-warn-ink",
  info: "bg-info-soft text-info-ink",
};

export function AlertRow({
  alert,
  patient,
  now,
  actions,
  compact,
}: {
  alert: MonitoringAlert;
  patient?: Patient;
  now: number;
  actions?: React.ReactNode;
  compact?: boolean;
}) {
  const alertTime = alert.triggered_at || alert.created_at || alert.updated_at;
  return (
    <div className={cn("flex flex-wrap gap-3.5 px-4 py-4 sm:flex-nowrap sm:px-5", compact && "py-3.5")}>
      <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl", sevBox[alert.severity])} aria-hidden>
        {sevIcon[alert.severity]}
      </span>
      <div className="min-w-0 flex-1 basis-[calc(100%-56px)] sm:basis-auto">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-[14px] font-bold text-ink">{CATEGORY_LABEL[alert.category]}</p>
          {alert.device_id === "dev_001" || alert.patient_id === "patient_001" ? <LiveBadge /> : <DemoBadge />}
          <SeverityBadge severity={alert.severity} />
          <AlertStatusBadge status={alert.status} />
        </div>
        <p className="mt-1 text-[13px] text-ink-2">{alert.message}</p>
        <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-ink-3">
          <Link to={`/app/patients/${alert.patient_id}`} className="font-semibold text-accent-2-strong hover:underline">
            {patient?.name ?? alert.patient_id}
          </Link>
          {patient?.room && <span>{patient.room}</span>}
          {alert.device_id && <span className="font-mono">{alert.device_id}</span>}
          <span>
            Triggered <time dateTime={alertTime}>{fmtDateTime(alertTime)}</time> ({fmtAgo(alertTime, now)})
          </span>
          {alert.acknowledged_by && alert.status !== "active" && <span>Ack. by {alert.acknowledged_by}</span>}
        </p>
      </div>
      {actions ?? (
        <Link
          to={`/app/alerts?focus=${alert.alert_id}`}
          aria-label={`Open alert ${alert.alert_id}`}
          className="hidden size-8 shrink-0 place-items-center self-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink sm:grid"
        >
          <ChevronRight className="size-4" />
        </Link>
      )}
    </div>
  );
}
