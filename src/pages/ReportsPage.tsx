import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis, Cell } from "recharts";
import { BarChart3, Download, FileText, AlertOctagon, AlertTriangle, Info, Cpu, CircleDashed, CalendarRange } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Button, Card, CardHeader, Input, Label, Segmented, Skeleton, Tooltip } from "@/components/ui/primitives";
import { ErrorState, SourceBadge } from "@/components/status/Status";
import { useReport } from "@/hooks/queries";
import { sourceFor } from "@/services/data";
import { CATEGORY_LABEL, fmtDate, fmtDay, fmtPct } from "@/utils/format";
import type { ReportData } from "@/types";

type Preset = "24h" | "3d" | "7d" | "custom";
const DAY = 86_400_000;

function toInput(t: number) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function downloadCsv(name: string, rows: (string | number | null)[][]) {
  const csv = rows.map((r) => r.map((c) => (c == null ? "" : /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportReport(r: ReportData) {
  const rows: (string | number | null)[][] = [
    ["Smart Patient Monitor report (DEMO DATA, synthetic)"],
    ["From", r.from, "To", r.to],
    [],
    ["Patient ID", "Name", "Expected readings", "Received", "Missing %", "Poor-contact readings"],
    ...r.missing_readings.map((m) => [m.patient_id, m.name ?? "", m.expected, m.received, m.expected ? ((1 - m.received / m.expected) * 100).toFixed(1) : "", m.poor_contact]),
    [],
    ["Device ID", "Patient ID", "Uptime %", "Readings", "Expected"],
    ...r.device_uptime.map((d) => [d.device_id, d.patient_id ?? "", (d.uptime * 100).toFixed(1), d.readings, d.expected]),
    [],
    ["Alert category", "Count"],
    ...r.alerts_by_category.map((c) => [CATEGORY_LABEL[c.category], c.count]),
  ];
  downloadCsv(`spm-report-${toInput(Date.now())}.csv`, rows);
}

const tooltipBox = "theme-clinic rounded-xl border border-line bg-surface px-3 py-2 text-[12px] shadow-lift";

export default function ReportsPage() {
  const [preset, setPreset] = useState<Preset>("7d");
  const [anchor] = useState(() => Date.now());
  const [custom, setCustom] = useState({ from: toInput(anchor - 2 * DAY), to: toInput(anchor) });

  const { from, to } = useMemo(() => {
    if (preset === "custom") {
      const f = new Date(custom.from + "T00:00:00").getTime();
      const t = new Date(custom.to + "T23:59:59").getTime();
      return { from: Math.min(f, t), to: Math.min(Math.max(f, t), anchor) };
    }
    const span = preset === "24h" ? DAY : preset === "3d" ? 3 * DAY : 7 * DAY;
    return { from: anchor - span, to: anchor };
  }, [preset, custom, anchor]);

  const report = useReport(from, to);
  const r = report.data;
  const totalAlerts = r?.alerts_by_severity.reduce((s, x) => s + x.count, 0) ?? 0;
  const monitored = r?.device_uptime.filter((d) => d.expected > 0) ?? [];
  const meanUptime = monitored.length ? monitored.reduce((s, d) => s + d.uptime, 0) / monitored.length : null;
  const missingTotal = r?.missing_readings.reduce((s, m) => s + Math.max(0, m.expected - m.received), 0) ?? 0;
  const expectedTotal = r?.missing_readings.reduce((s, m) => s + m.expected, 0) ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Reports"
        title="Reports & analytics"
        description="Alert volume, device uptime and missing readings over a chosen period."
        meta={<SourceBadge source={sourceFor("reports")} />}
        actions={
          <>
            <Button onClick={() => r && exportReport(r)} disabled={!r}>
              <Download /> Export CSV
            </Button>
            <Tooltip content="PDF export is planned, not implemented.">
              <span tabIndex={0}>
                <Button variant="ghost" disabled>
                  <FileText /> PDF (planned)
                </Button>
              </span>
            </Tooltip>
          </>
        }
      />

      <Card className="mb-5 flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-end">
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
            <CalendarRange className="size-4 text-ink-3" /> Period
          </p>
          <Segmented<Preset>
            label="Report period"
            value={preset}
            onChange={setPreset}
            options={[
              { value: "24h", label: "24 h" },
              { value: "3d", label: "3 days" },
              { value: "7d", label: "7 days" },
              { value: "custom", label: "Custom" },
            ]}
          />
        </div>
        {preset === "custom" && (
          <div className="flex flex-wrap gap-3">
            <div className="space-y-1">
              <Label htmlFor="rp-from">From</Label>
              <Input id="rp-from" type="date" value={custom.from} min={toInput(anchor - 7 * DAY)} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="w-44" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rp-to">To</Label>
              <Input id="rp-to" type="date" value={custom.to} min={custom.from} max={toInput(anchor)} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="w-44" />
            </div>
          </div>
        )}
        <p className="text-[12px] text-ink-3 lg:ml-auto">
          {fmtDate(from)} – {fmtDate(to)} · demo history covers the last 7 days
        </p>
      </Card>

      {report.isError ? (
        <Card>
          <ErrorState error={report.error} onRetry={() => report.refetch()} retrying={report.isFetching} />
        </Card>
      ) : !r ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-72 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          {/* Headline numbers */}
          <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Headline label="Alerts raised" value={String(totalAlerts)} sub={`${r.alerts_by_severity.find((s) => s.severity === "critical")?.count ?? 0} critical`} />
            <Headline label="Mean device uptime" value={meanUptime == null ? "—" : fmtPct(meanUptime, 1)} sub="Readings received ÷ expected" />
            <Headline label="Missing readings" value={expectedTotal ? fmtPct(missingTotal / expectedTotal, 1) : "—"} sub={`${missingTotal.toLocaleString()} of ${expectedTotal.toLocaleString()} expected`} />
            <Headline label="Readings received" value={(expectedTotal - missingTotal).toLocaleString()} sub="Every 15 s per device (demo)" />
          </div>

          <div className="mb-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <Card>
              <CardHeader title="Alerts by category" description="Count in period" icon={<BarChart3 />} />
              <div className="h-[260px] p-5 pl-2" role="img" aria-label={r.alerts_by_category.map((c) => `${CATEGORY_LABEL[c.category]}: ${c.count}`).join(", ")}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={r.alerts_by_category.map((c) => ({ ...c, name: CATEGORY_LABEL[c.category] }))} layout="vertical" margin={{ left: 8, right: 24 }} barCategoryGap={10}>
                    <CartesianGrid horizontal={false} stroke="var(--line)" />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: "var(--ink-3)", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="name" width={140} tick={{ fill: "var(--ink-2)", fontSize: 12 }} axisLine={false} tickLine={false} />
                    <RTooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => (active && payload?.[0] ? <div className={tooltipBox}><b className="text-ink">{payload[0].payload.name}</b><br /><span className="text-ink-2">{payload[0].value} alerts</span></div> : null)} />
                    <Bar dataKey="count" fill="var(--accent-2)" radius={[0, 4, 4, 0]} isAnimationActive={false} label={{ position: "right", fill: "var(--ink-2)", fontSize: 12, fontWeight: 600 }} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card>
              <CardHeader title="Alerts by severity" description="Status colours carry icon and label" icon={<AlertTriangle />} />
              <ul className="space-y-3 p-5">
                {r.alerts_by_severity.map((s) => {
                  const meta = {
                    critical: { icon: <AlertOctagon />, cls: "text-crit-ink", bar: "bg-crit", label: "Critical" },
                    warning: { icon: <AlertTriangle />, cls: "text-warn-ink", bar: "bg-warn", label: "Warning" },
                    info: { icon: <Info />, cls: "text-info-ink", bar: "bg-info", label: "Informational" },
                  }[s.severity];
                  const pct = totalAlerts ? s.count / totalAlerts : 0;
                  return (
                    <li key={s.severity}>
                      <div className="flex items-center justify-between text-[13px]">
                        <span className={`flex items-center gap-2 font-bold [&_svg]:size-4 ${meta.cls}`}>
                          {meta.icon} {meta.label}
                        </span>
                        <span className="font-extrabold text-ink tabular">{s.count}</span>
                      </div>
                      <div className="mt-1.5 h-2 rounded-full bg-surface-2">
                        <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${pct * 100}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>

          <div className="mb-5 grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Device uptime" description="Share of expected readings received" icon={<Cpu />} />
              <ul className="space-y-2.5 p-5">
                {[...r.device_uptime].sort((a, b) => a.uptime - b.uptime).map((d) => (
                  <li key={d.device_id} className="grid grid-cols-[110px_1fr_56px] items-center gap-3 text-[12px]">
                    <span className="truncate font-mono text-ink-2">{d.device_id}</span>
                    <span className="h-2 rounded-full bg-surface-2">
                      <span
                        className={`block h-full rounded-full ${d.uptime < 0.6 ? "bg-warn" : "bg-accent-2"}`}
                        style={{ width: `${Math.max(1, d.uptime * 100)}%` }}
                      />
                    </span>
                    <span className="text-right font-bold text-ink tabular">{d.expected ? fmtPct(d.uptime, 0) : "—"}</span>
                  </li>
                ))}
              </ul>
              <p className="px-5 pb-4 text-[11px] text-ink-3">Amber marks uptime below 60% (illustrative cut-off for this demo).</p>
            </Card>
            <Card>
              <CardHeader title="Readings received per day" description="All devices, before excluding poor contact" icon={<BarChart3 />} />
              <div className="h-[240px] p-5 pl-2" role="img" aria-label={r.daily.map((d) => `${fmtDay(d.day)}: ${d.readings} readings`).join(", ")}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={r.daily} margin={{ right: 8 }}>
                    <CartesianGrid vertical={false} stroke="var(--line)" />
                    <XAxis dataKey="day" tickFormatter={(v) => fmtDay(v).split(" ").slice(0, 2).join(" ")} tick={{ fill: "var(--ink-3)", fontSize: 11 }} axisLine={{ stroke: "var(--line-strong)" }} tickLine={false} />
                    <YAxis tick={{ fill: "var(--ink-3)", fontSize: 11 }} axisLine={false} tickLine={false} width={48} />
                    <RTooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => (active && payload?.[0] ? <div className={tooltipBox}><b className="text-ink">{fmtDay(payload[0].payload.day)}</b><br /><span className="text-ink-2">{Number(payload[0].value).toLocaleString()} readings · {payload[0].payload.alerts} alerts</span></div> : null)} />
                    <Bar dataKey="readings" radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={44}>
                      {r.daily.map((d) => (
                        <Cell key={d.day} fill="var(--accent)" />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Missing readings by patient" description="Expected at the demo cadence vs. received" icon={<CircleDashed />} />
            <div className="scrollbar-thin mt-3 overflow-x-auto border-t border-line">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <caption className="sr-only">Missing readings by patient</caption>
                <thead>
                  <tr className="border-b border-line text-[12px] text-ink-3">
                    <th className="py-3 pl-5 pr-3 font-semibold">Patient</th>
                    <th className="px-3 py-3 text-right font-semibold">Expected</th>
                    <th className="px-3 py-3 text-right font-semibold">Received</th>
                    <th className="px-3 py-3 text-right font-semibold">Missing</th>
                    <th className="py-3 pl-3 pr-5 text-right font-semibold">Poor contact</th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {r.missing_readings.map((m) => (
                    <tr key={m.patient_id} className="border-b border-line last:border-0">
                      <td className="py-2.5 pl-5 pr-3">
                        <span className="font-semibold text-ink">{m.name}</span> <span className="font-mono text-[11px] text-ink-3">{m.patient_id}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-ink-2">{m.expected ? m.expected.toLocaleString() : "—"}</td>
                      <td className="px-3 py-2.5 text-right text-ink-2">{m.expected ? m.received.toLocaleString() : "—"}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-ink">{m.expected ? fmtPct(1 - m.received / m.expected, 1) : "Not monitored"}</td>
                      <td className="py-2.5 pl-3 pr-5 text-right text-ink-2">{m.received ? fmtPct(m.poor_contact / m.received, 1) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}

function Headline({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card className="p-5">
      <p className="text-[13px] font-semibold text-ink-2">{label}</p>
      <p className="mt-2 text-[30px] font-extrabold leading-none tracking-[-0.03em] text-ink tabular">{value}</p>
      <p className="mt-2 text-[12px] text-ink-3">{sub}</p>
    </Card>
  );
}
