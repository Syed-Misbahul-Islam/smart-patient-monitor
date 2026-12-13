import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BellRing, Check, CheckCheck, ArrowUpRight, Search, Loader2, Inbox, Eye } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Button, Card, Input, NativeSelect, Segmented, Skeleton, Tooltip } from "@/components/ui/primitives";
import { EmptyState, ErrorState, InlineNotice, SourceBadge } from "@/components/status/Status";
import { AlertRow } from "@/components/alerts/AlertList";
import { useAlertAction, useAlerts, useNow, usePatients } from "@/hooks/queries";
import { sourceFor } from "@/services/data";
import { CATEGORY_LABEL } from "@/utils/format";
import type { AlertCategory, AlertSeverity, MonitoringAlert } from "@/types";
import { cn } from "@/lib/utils";

type Tab = "active" | "acknowledged" | "resolved" | "all";
const SEV_ORDER: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

const STEPS = [
  { k: "Received", d: "Alert raised by the backend", icon: <BellRing /> },
  { k: "Reviewed", d: "Staff opens the patient", icon: <Eye /> },
  { k: "Acknowledged", d: "Ownership recorded", icon: <Check /> },
  { k: "Resolved / escalated", d: "Per the defined workflow", icon: <CheckCheck /> },
];

export default function AlertsPage() {
  const alerts = useAlerts();
  const patients = usePatients();
  const action = useAlertAction();
  const now = useNow(5000);
  const [params] = useSearchParams();
  const focus = params.get("focus");
  const [tab, setTab] = useState<Tab>("active");
  const [sev, setSev] = useState<"all" | AlertSeverity>("all");
  const [cat, setCat] = useState<"all" | AlertCategory>("all");
  const [q, setQ] = useState("");

  const listSource = sourceFor("listAlerts");
  const canAck = sourceFor("acknowledgeAlert") === listSource;
  const canResolve = sourceFor("resolveAlert") === listSource;
  const pMap = useMemo(() => new Map(patients.data?.map((p) => [p.patient_id, p])), [patients.data]);

  const counts = useMemo(() => {
    const d = alerts.data ?? [];
    return {
      active: d.filter((a) => a.status === "active").length,
      acknowledged: d.filter((a) => a.status === "acknowledged").length,
      resolved: d.filter((a) => a.status === "resolved").length,
      all: d.length,
    };
  }, [alerts.data]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (alerts.data ?? [])
      .filter((a) => tab === "all" || a.status === tab)
      .filter((a) => sev === "all" || a.severity === sev)
      .filter((a) => cat === "all" || a.category === cat)
      .filter((a) => {
        if (!s) return true;
        const p = pMap.get(a.patient_id);
        return a.patient_id.toLowerCase().includes(s) || p?.name?.toLowerCase().includes(s) || a.device_id?.toLowerCase().includes(s);
      })
      .sort((a, b) =>
        tab === "resolved" || tab === "all"
          ? +new Date(b.created_at) - +new Date(a.created_at)
          : SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || +new Date(b.created_at) - +new Date(a.created_at),
      );
  }, [alerts.data, tab, sev, cat, q, pMap]);

  const actions = (a: MonitoringAlert) => {
    const busy = action.isPending && action.variables?.id === a.alert_id;
    return (
      <div className="flex w-full shrink-0 flex-wrap items-center gap-2 pl-[50px] sm:w-auto sm:self-center sm:pl-0">
        {a.status === "active" && (
          <Button
            size="sm"
            variant="primary"
            disabled={!canAck || busy}
            onClick={() => action.mutate({ id: a.alert_id, action: "acknowledge" })}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Check />} Acknowledge
          </Button>
        )}
        {a.status !== "resolved" && (
          <Button size="sm" disabled={!canResolve || busy} onClick={() => action.mutate({ id: a.alert_id, action: "resolve" })}>
            <CheckCheck /> Resolve
          </Button>
        )}
        {a.status !== "resolved" && (
          <Tooltip content="Escalation needs a defined clinical workflow and a backend route. Not available.">
            <span tabIndex={0}>
              <Button size="sm" variant="ghost" disabled>
                <ArrowUpRight /> Escalate
              </Button>
            </span>
          </Tooltip>
        )}
      </div>
    );
  };

  return (
    <>
      <PageHeader
        eyebrow="Alerts"
        title="Alerts centre"
        description="Review, acknowledge and resolve alerts. Severity is always shown with an icon and a label."
        meta={<SourceBadge source={listSource} />}
      />

      {/* Workflow */}
      <ol className="mb-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.k} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-[12px] font-extrabold text-ink-2 [&_svg]:size-4">
              {s.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-bold text-ink">
                {i + 1}. {s.k}
              </span>
              <span className="block text-[12px] text-ink-3">{s.d}</span>
            </span>
          </li>
        ))}
      </ol>

      {listSource === "demo" && (
        <InlineNotice className="mb-5" tone="warn" title="Demo actions">
          Acknowledge and Resolve change the synthetic alerts in this browser tab only. On real data they stay disabled until
          <code className="mx-1 rounded bg-surface px-1 font-mono text-[12px]">POST /api/alerts/:id/acknowledge</code> and
          <code className="mx-1 rounded bg-surface px-1 font-mono text-[12px]">/resolve</code> exist. Thresholds and escalation policies need qualified clinical review.
        </InlineNotice>
      )}
      {action.isError && (
        <InlineNotice className="mb-5" tone="crit" title="Action failed">
          {(action.error as Error).message}
        </InlineNotice>
      )}

      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:p-5 xl:flex-row xl:items-center">
          <Segmented<Tab>
            label="Alert status"
            value={tab}
            onChange={setTab}
            className="max-w-full overflow-x-auto"
            options={[
              { value: "active", label: <>Active <span className="ml-1 rounded-md bg-surface-3 px-1.5 text-[11px] text-ink-2 tabular">{counts.active}</span></> },
              { value: "acknowledged", label: <>Acknowledged <span className="ml-1 rounded-md bg-surface-3 px-1.5 text-[11px] text-ink-2 tabular">{counts.acknowledged}</span></> },
              { value: "resolved", label: <>Resolved <span className="ml-1 rounded-md bg-surface-3 px-1.5 text-[11px] text-ink-2 tabular">{counts.resolved}</span></> },
              { value: "all", label: "All" },
            ]}
          />
          <div className="grid flex-1 gap-3 sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
              <label htmlFor="al-q" className="sr-only">Search patient or device</label>
              <Input id="al-q" className="pl-9" placeholder="Patient or device" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div>
              <label htmlFor="al-sev" className="sr-only">Severity</label>
              <NativeSelect id="al-sev" value={sev} onChange={(e) => setSev(e.target.value as typeof sev)}>
                <option value="all">All severities</option>
                <option value="critical">Critical</option>
                <option value="warning">Warning</option>
                <option value="info">Informational</option>
              </NativeSelect>
            </div>
            <div>
              <label htmlFor="al-cat" className="sr-only">Category</label>
              <NativeSelect id="al-cat" value={cat} onChange={(e) => setCat(e.target.value as typeof cat)}>
                <option value="all">All categories</option>
                {(Object.keys(CATEGORY_LABEL) as AlertCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
        </div>

        <div className="divide-y divide-line" aria-live="polite">
          {alerts.isPending ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : alerts.isError ? (
            <ErrorState error={alerts.error} onRetry={() => alerts.refetch()} retrying={alerts.isFetching} />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<Inbox />}
              title={tab === "active" && counts.active === 0 ? "No active alerts" : "No alerts match"}
              body={tab === "active" && counts.active === 0 ? "New alerts appear here when the backend raises them." : "Try a different filter."}
            />
          ) : (
            list.map((a) => (
              <div
                key={a.alert_id}
                className={cn("flex flex-col sm:block", focus === a.alert_id && "bg-accent-2-soft/60")}
              >
                <AlertRow alert={a} patient={pMap.get(a.patient_id)} now={now} actions={a.status === "resolved" ? <span /> : actions(a)} />
              </div>
            ))
          )}
        </div>
      </Card>
    </>
  );
}
