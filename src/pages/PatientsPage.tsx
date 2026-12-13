import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, UserPlus, Users, X } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Button, Card, Input, NativeSelect, Tooltip } from "@/components/ui/primitives";
import { EmptyState, ErrorState, SourceBadge } from "@/components/status/Status";
import { PatientTable } from "@/components/tables/PatientTable";
import { usePatientRows } from "@/hooks/usePatientRows";
import { sourceFor } from "@/services/data";
import { usePrefs } from "@/lib/store";
import { ATTENTION_ORDER } from "@/utils/vitals";
import { fmtTime } from "@/utils/format";

export default function PatientsPage() {
  const { rows, patients, now } = usePatientRows();
  const role = usePrefs((p) => p.role);
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const ward = params.get("ward") ?? "all";
  const state = params.get("state") ?? "all";
  const alert = params.get("alert") ?? "all";
  const staff = params.get("staff") ?? "all";
  const sort = params.get("sort") ?? "priority";

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (!v || v === "all" || (k === "sort" && v === "priority")) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  const wards = useMemo(() => [...new Set(patients.data?.map((p) => p.ward).filter(Boolean) as string[])].sort(), [patients.data]);
  const staffList = useMemo(
    () =>
      [...new Set(patients.data?.flatMap((p) => [p.assigned_nurse, p.assigned_doctor]).filter(Boolean) as string[])].sort(),
    [patients.data],
  );

  const filtered = useMemo(() => {
    if (!rows) return undefined;
    const s = q.trim().toLowerCase();
    const out = rows.filter((r) => {
      const p = r.patient;
      if (s && !(p.name?.toLowerCase().includes(s) || p.patient_id.toLowerCase().includes(s))) return false;
      if (ward !== "all" && p.ward !== ward) return false;
      if (state !== "all" && r.a.state !== state) return false;
      if (alert === "open" && r.openAlerts.length === 0) return false;
      if (alert === "critical" && !r.openAlerts.some((a) => a.severity === "critical")) return false;
      if (alert === "none" && r.openAlerts.length > 0) return false;
      if (staff !== "all" && p.assigned_nurse !== staff && p.assigned_doctor !== staff) return false;
      return true;
    });
    return out.sort((a, b) => {
      if (sort === "name") return (a.patient.name ?? "").localeCompare(b.patient.name ?? "");
      if (sort === "updated") return +new Date(b.a.at ?? 0) - +new Date(a.a.at ?? 0);
      return ATTENTION_ORDER[a.attention.level] - ATTENTION_ORDER[b.attention.level] || (a.patient.name ?? "").localeCompare(b.patient.name ?? "");
    });
  }, [rows, q, ward, state, alert, staff, sort]);

  const activeFilters = [ward, state, alert, staff].filter((v) => v !== "all").length + (q ? 1 : 0);

  return (
    <>
      <PageHeader
        eyebrow="Patients"
        title={role === "admin" ? "Patient management" : "Assigned patients"}
        description="Search, filter and open any patient for live vitals and history."
        meta={
          <>
            <SourceBadge source={sourceFor("listPatients")} />
            {patients.dataUpdatedAt > 0 && <span className="text-[12px] text-ink-3">Updated {fmtTime(patients.dataUpdatedAt)}</span>}
          </>
        }
        actions={
          role === "admin" && (
            <Tooltip content="Needs POST /api/patients, which is proposed but not implemented yet.">
              <span tabIndex={0}>
                <Button variant="primary" disabled>
                  <UserPlus /> Add patient
                </Button>
              </span>
            </Tooltip>
          )
        }
      />

      <Card>
        <div className="grid gap-3 p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-[1.6fr_repeat(5,minmax(0,1fr))]">
          <div className="relative md:col-span-2 xl:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
            <label htmlFor="pt-q" className="sr-only">Search by name or patient ID</label>
            <Input id="pt-q" className="pl-9" placeholder="Search by name or patient ID" value={q} onChange={(e) => set("q", e.target.value)} />
          </div>
          <Filter id="pt-ward" label="Ward" value={ward} onChange={(v) => set("ward", v)} options={[["all", "All wards"], ...wards.map((w) => [w, w] as [string, string])]} />
          <Filter
            id="pt-state"
            label="Monitoring state"
            value={state}
            onChange={(v) => set("state", v)}
            options={[
              ["all", "Any state"],
              ["live", "Live"],
              ["stale", "Stale"],
              ["poor_contact", "Poor contact"],
              ["no_contact", "No contact"],
              ["offline", "Device offline"],
              ["unavailable", "No recent reading"],
            ]}
          />
          <Filter
            id="pt-alert"
            label="Alert state"
            value={alert}
            onChange={(v) => set("alert", v)}
            options={[
              ["all", "Any alerts"],
              ["open", "Has open alerts"],
              ["critical", "Has critical alert"],
              ["none", "No open alerts"],
            ]}
          />
          <Filter id="pt-staff" label="Assigned staff" value={staff} onChange={(v) => set("staff", v)} options={[["all", "All staff"], ...staffList.map((s) => [s, s] as [string, string])]} />
          <Filter
            id="pt-sort"
            label="Sort by"
            value={sort}
            onChange={(v) => set("sort", v)}
            options={[
              ["priority", "Sort: alert priority"],
              ["updated", "Sort: last update"],
              ["name", "Sort: name"],
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-[13px]">
          <p className="text-ink-2">
            <span className="font-bold text-ink tabular">{filtered?.length ?? "—"}</span> of {rows?.length ?? "—"} patients
          </p>
          {activeFilters > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setParams({}, { replace: true })}>
              <X /> Clear {activeFilters} filter{activeFilters === 1 ? "" : "s"}
            </Button>
          )}
        </div>
        <div className="border-t border-line">
          {patients.isError ? (
            <ErrorState error={patients.error} onRetry={() => patients.refetch()} retrying={patients.isFetching} />
          ) : rows && rows.length === 0 ? (
            <EmptyState title="No patients registered" body="Patients appear here once they are created on the backend." icon={<Users />} />
          ) : filtered && filtered.length === 0 ? (
            <EmptyState
              title="No patients match these filters"
              body="Try removing a filter or searching for a different name or ID."
              icon={<Search />}
              action={
                <Button size="sm" onClick={() => setParams({}, { replace: true })}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <PatientTable rows={filtered} loading={patients.isPending} now={now} />
          )}
        </div>
      </Card>
    </>
  );
}

function Filter({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
