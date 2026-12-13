import { useId, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Table2, LineChart as LineIcon } from "lucide-react";
import type { ReadingHistory, TrendPoint } from "@/types";
import { fmtDateTime, fmtDuration, fmtShortTime, fmtTime, fmtDay } from "@/utils/format";
import { Button } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export type Metric = "hr" | "spo2";

const META = {
  hr: { label: "Heart rate", unit: "bpm", color: "var(--accent-2)", band: "var(--accent-2)", domain: [30, 160] as [number, number] },
  spo2: { label: "SpO₂", unit: "%", color: "var(--accent-strong)", band: "var(--accent)", domain: [80, 100] as [number, number] },
};

interface Row {
  t: number;
  mean: number | null;
  band: [number, number] | null;
  count: number;
  poor: number | null;
  fall: boolean;
}

function toRows(points: TrendPoint[], metric: Metric): Row[] {
  return points.map((p) => {
    const mean = metric === "hr" ? p.hr : p.spo2;
    const lo = metric === "hr" ? p.hrMin : p.spo2Min;
    const hi = metric === "hr" ? p.hrMax : p.spo2Max;
    return {
      t: p.t,
      mean,
      band: lo != null && hi != null ? [lo, hi] : null,
      count: p.count,
      poor: p.poorContact,
      fall: p.fall,
    };
  });
}

/** Contiguous runs where no reading arrived, drawn as hatched gaps rather than interpolated. */
function gapRuns(rows: Row[], bucket: number) {
  const runs: { x1: number; x2: number; kind: "gap" | "poor" }[] = [];
  let cur: { x1: number; x2: number; kind: "gap" | "poor" } | null = null;
  for (const r of rows) {
    const kind = r.count === 0 ? "gap" : r.mean == null ? "poor" : null;
    if (kind && cur && cur.kind === kind) cur.x2 = r.t + bucket;
    else {
      if (cur) runs.push(cur);
      cur = kind ? { x1: r.t, x2: r.t + bucket, kind } : null;
    }
  }
  if (cur) runs.push(cur);
  return runs;
}

function ChartTooltip({
  active,
  payload,
  metric,
  bucket,
  raw,
}: {
  active?: boolean;
  payload?: { payload: Row }[];
  metric: Metric;
  bucket: number;
  raw: number;
}) {
  if (!active || !payload?.length) return null;
  const r = payload[0]!.payload;
  const m = META[metric];
  return (
    <div className="theme-clinic min-w-48 rounded-xl border border-line bg-surface px-3 py-2.5 text-[12px] shadow-lift">
      <p className="font-semibold text-ink-2">
        {fmtDateTime(r.t)}
        {bucket > raw && <span className="text-ink-3"> · {fmtDuration(bucket)} bucket</span>}
      </p>
      {r.count === 0 ? (
        <p className="mt-1.5 font-bold text-ink">No readings received</p>
      ) : r.mean == null ? (
        <p className="mt-1.5 font-bold text-warn-ink">Poor contact — no valid value</p>
      ) : (
        <>
          <p className="mt-1.5 flex items-baseline gap-1">
            <span className="text-[18px] font-extrabold text-ink tabular">{r.mean}</span>
            <span className="font-semibold text-ink-3">{m.unit}</span>
            {bucket > raw && <span className="ml-1 text-ink-3">mean</span>}
          </p>
          {bucket > raw && r.band && (
            <p className="text-ink-2 tabular">
              Range {r.band[0]}–{r.band[1]} {m.unit}
            </p>
          )}
        </>
      )}
      <p className="mt-1 text-ink-3 tabular">
        {r.count} reading{r.count === 1 ? "" : "s"}
        {r.poor ? ` · ${Math.round(r.poor * 100)}% poor contact` : ""}
      </p>
      {r.fall && <p className="mt-1 font-bold text-crit-ink">Fall event in this period</p>}
    </div>
  );
}

export function TrendChart({
  history,
  metric,
  refLines = [],
  height = 260,
}: {
  history: ReadingHistory;
  metric: Metric;
  refLines?: { y: number; label: string }[];
  height?: number;
}) {
  const m = META[metric];
  const [table, setTable] = useState(false);
  const hatchId = useId().replace(/:/g, "");
  const rows = useMemo(() => toRows(history.points, metric), [history.points, metric]);
  const runs = useMemo(() => gapRuns(rows, history.bucket_ms), [rows, history.bucket_ms]);
  const valid = rows.filter((r) => r.mean != null);
  const bucketed = history.bucket_ms > history.raw_cadence_ms;
  const span = rows.length ? rows[rows.length - 1]!.t - rows[0]!.t : 0;
  const tickFmt = span > 2 * 86_400_000 ? fmtDay : fmtShortTime;

  const lo = valid.length ? Math.min(...valid.map((r) => r.band?.[0] ?? r.mean!)) : m.domain[0];
  const hi = valid.length ? Math.max(...valid.map((r) => r.band?.[1] ?? r.mean!)) : m.domain[1];
  const step = metric === "hr" ? 10 : 2;
  const domain: [number, number] = [
    Math.max(0, Math.floor((Math.min(lo, ...refLines.map((r) => r.y)) - step / 2) / step) * step),
    Math.ceil((Math.max(hi, ...refLines.map((r) => r.y)) + step / 2) / step) * step,
  ];
  const ticks: number[] = [];
  const tickStep = step * Math.max(1, Math.ceil((domain[1] - domain[0]) / step / 6));
  for (let v = domain[0]; v <= domain[1]; v += tickStep) ticks.push(v);
  if (metric === "spo2") domain[1] = Math.min(100, domain[1]);

  const summary = valid.length
    ? `${m.label} over the selected period: ${valid.length} of ${rows.length} intervals have valid readings, from ${Math.min(...valid.map((r) => r.mean!))} to ${Math.max(...valid.map((r) => r.mean!))} ${m.unit}. ${runs.filter((r) => r.kind === "gap").length} gaps with no readings.`
    : `${m.label}: no valid readings in the selected period.`;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-medium text-ink-2">
          <li className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ background: m.color }} />
            {bucketed ? "Mean" : "Reading"} ({m.unit})
          </li>
          {bucketed && (
            <li className="flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm opacity-25" style={{ background: m.band }} />
              Min–max in bucket
            </li>
          )}
          <li className="flex items-center gap-1.5">
            <svg className="h-2.5 w-4 rounded-sm" aria-hidden>
              <rect width="16" height="10" fill={`url(#${hatchId}-gap)`} />
            </svg>
            No readings
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-warn-soft ring-1 ring-[color-mix(in_oklab,var(--warn)_35%,transparent)]" />
            Poor contact
          </li>
        </ul>
        <Button variant="ghost" size="sm" onClick={() => setTable((v) => !v)} aria-pressed={table}>
          {table ? <LineIcon /> : <Table2 />}
          {table ? "Show chart" : "View as table"}
        </Button>
      </div>

      {table ? (
        <div className="scrollbar-thin max-h-[300px] overflow-auto rounded-xl border border-line">
          <table className="w-full text-left text-[13px]">
            <caption className="sr-only">{m.label} readings table</caption>
            <thead className="sticky top-0 bg-surface-2 text-[12px] text-ink-2">
              <tr>
                <th className="px-3 py-2 font-semibold">Time</th>
                <th className="px-3 py-2 font-semibold">{bucketed ? `Mean (${m.unit})` : `Value (${m.unit})`}</th>
                {bucketed && <th className="px-3 py-2 font-semibold">Min–max</th>}
                <th className="px-3 py-2 font-semibold">Readings</th>
                <th className="px-3 py-2 font-semibold">Note</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {[...rows].reverse().map((r) => (
                <tr key={r.t} className="border-t border-line">
                  <td className="px-3 py-1.5 text-ink-2">{bucketed ? fmtDateTime(r.t) : fmtTime(r.t)}</td>
                  <td className="px-3 py-1.5 font-semibold text-ink">{r.mean ?? "—"}</td>
                  {bucketed && <td className="px-3 py-1.5 text-ink-2">{r.band ? `${r.band[0]}–${r.band[1]}` : "—"}</td>}
                  <td className="px-3 py-1.5 text-ink-2">{r.count}</td>
                  <td className="px-3 py-1.5 text-ink-3">
                    {r.count === 0 ? "No readings" : r.mean == null ? "Poor contact" : r.fall ? "Fall event" : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div role="img" aria-label={summary} style={{ height }} className="-ml-2">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <defs>
                <pattern id={`${hatchId}-gap`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="6" height="6" fill="var(--surface-2)" />
                  <line x1="0" y1="0" x2="0" y2="6" stroke="var(--line-strong)" strokeWidth="2" />
                </pattern>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              {runs.map((r, i) => (
                <ReferenceArea
                  key={i}
                  x1={r.x1}
                  x2={r.x2}
                  ifOverflow="hidden"
                  fill={r.kind === "gap" ? `url(#${hatchId}-gap)` : "var(--warn-soft)"}
                  fillOpacity={1}
                  stroke="none"
                />
              ))}
              {refLines.map((l) => (
                <ReferenceLine
                  key={l.label}
                  y={l.y}
                  stroke="var(--ink-3)"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                  label={{ value: l.label, position: "insideTopRight", fill: "var(--ink-3)", fontSize: 11 }}
                />
              ))}
              {rows
                .filter((r, i) => r.fall && !rows[i - 1]?.fall)
                .map((r) => (
                  <ReferenceLine
                    key={`f${r.t}`}
                    x={r.t}
                    stroke="var(--crit)"
                    strokeWidth={1.5}
                    label={{ value: "Fall", position: "insideTopLeft", fill: "var(--crit-ink)", fontSize: 11, fontWeight: 700 }}
                  />
                ))}
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(v) => tickFmt(v)}
                tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: "var(--line-strong)" }}
                minTickGap={36}
              />
              <YAxis
                domain={domain}
                ticks={ticks}
                tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={44}
                allowDecimals={false}
                label={{ value: m.unit, angle: -90, position: "insideLeft", offset: 12, fill: "var(--ink-3)", fontSize: 11 }}
              />
              {bucketed && (
                <Area
                  dataKey="band"
                  stroke="none"
                  fill={m.band}
                  fillOpacity={0.16}
                  connectNulls={false}
                  isAnimationActive={false}
                  activeDot={false}
                />
              )}
              <Line
                dataKey="mean"
                stroke={m.color}
                strokeWidth={2}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2, fill: m.color }}
              />
              <RTooltip
                cursor={{ stroke: "var(--ink-3)", strokeWidth: 1, strokeDasharray: "3 3" }}
                content={<ChartTooltip metric={metric} bucket={history.bucket_ms} raw={history.raw_cadence_ms} />}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className={cn("mt-2 px-1 text-[11px] text-ink-3")}>
        {bucketed
          ? `Each point is a ${fmtDuration(history.bucket_ms)} bucket. Mean line plus min–max band, so short spikes are not smoothed away.`
          : `Raw readings every ${fmtDuration(history.raw_cadence_ms)}.`}{" "}
        Gaps are never joined. Poor-contact readings are excluded.
      </p>
    </div>
  );
}

/** Thin strip showing, per bucket, whether readings arrived and their contact quality. */
export function ContactTimeline({ history }: { history: ReadingHistory }) {
  const pts = history.points;
  const good = pts.filter((p) => p.count > 0 && (p.poorContact ?? 0) < 0.5).length;
  const poor = pts.filter((p) => p.count > 0 && (p.poorContact ?? 0) >= 0.5).length;
  const gaps = pts.filter((p) => p.count === 0).length;
  return (
    <div>
      <div
        className="flex h-6 w-full overflow-hidden rounded-md"
        role="img"
        aria-label={`Contact quality timeline: ${good} intervals good contact, ${poor} poor contact, ${gaps} with no readings.`}
      >
        {pts.map((p) => {
          const cls =
            p.count === 0 ? "bg-surface-3" : (p.poorContact ?? 0) >= 0.5 ? "bg-warn" : (p.poorContact ?? 0) > 0 ? "bg-[color-mix(in_oklab,var(--ok)_55%,var(--warn))]" : "bg-ok";
          return <span key={p.t} className={cn("h-full flex-1 border-r border-surface last:border-0", cls)} />;
        })}
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-2 text-[11px] font-medium text-ink-3">
        <span>{pts.length ? fmtDateTime(pts[0]!.t) : ""}</span>
        <span className="flex flex-wrap gap-3">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-ok" /> Good ({good})</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-warn" /> Poor ({poor})</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-surface-3 ring-1 ring-line-strong" /> No readings ({gaps})</span>
        </span>
        <span>now</span>
      </div>
    </div>
  );
}
