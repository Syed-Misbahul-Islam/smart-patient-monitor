import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Cpu, Link2, Search, BatteryMedium, Wifi, WifiOff, CircleDashed, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Button, Card, Input, NativeSelect, Skeleton, Tooltip } from "@/components/ui/primitives";
import { ConnectionBadge, ContactBadge, EmptyState, ErrorState, SourceBadge, InlineNotice } from "@/components/status/Status";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { useDevices, useNow, usePatients } from "@/hooks/queries";
import { sourceFor } from "@/services/data";
import { Viewport3D } from "@/components/three/Viewport3D";
import { ModuleFallback } from "@/components/three/Fallbacks";
import { fmtAgo, fmtDateTime } from "@/utils/format";
import type { MonitoringDevice } from "@/types";
import { cn } from "@/lib/utils";

function Battery({ level }: { level?: number }) {
  if (level == null) return <span className="text-[12px] text-ink-3">Not reported</span>;
  const tone = level < 25 ? "text-crit-ink" : level < 50 ? "text-warn-ink" : "text-ink";
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-semibold tabular", tone)}>
      <BatteryMedium className="size-4" /> {level}%
    </span>
  );
}

export default function DevicesPage() {
  const devices = useDevices();
  const patients = usePatients();
  const now = useNow(5000);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState<MonitoringDevice | null>(null);
  const pMap = useMemo(() => new Map(patients.data?.map((p) => [p.patient_id, p])), [patients.data]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (devices.data ?? []).filter(
      (d) =>
        (status === "all" || d.connection_status === status) &&
        (!s || d.device_id.toLowerCase().includes(s) || pMap.get(d.patient_id ?? "")?.name?.toLowerCase().includes(s)),
    );
  }, [devices.data, q, status, pMap]);

  const c = (st: string) => devices.data?.filter((d) => d.connection_status === st).length ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Devices"
        title="Device management"
        description="Connectivity, contact status and assignment for every wearable."
        meta={<SourceBadge source={sourceFor("listDevices")} />}
        actions={
          <Tooltip content="Needs a device-assignment endpoint on the backend. Not available yet.">
            <span tabIndex={0}>
              <Button disabled>
                <Link2 /> Assign device
              </Button>
            </span>
          </Tooltip>
        }
      />

      <div className="mb-5 grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Card className="relative overflow-hidden">
          <div className="grid h-full sm:grid-cols-[1fr_1.1fr]">
            <div className="p-6">
              <p className="mono-label text-ink-3">Signal path</p>
              <h2 className="mt-2 text-[20px] font-extrabold tracking-[-0.02em] text-ink">Sensor → STM32 → ESP32 → API</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
                Each wearable samples on the STM32 and sends readings over Wi-Fi from the ESP32 to
                <code className="mx-1 rounded bg-surface-2 px-1 font-mono text-[12px]">POST /api/readings</code>.
                Battery and firmware appear only when the hardware reports them.
              </p>
              <div className="mt-5 grid grid-cols-3 gap-2">
                {[
                  { l: "Online", n: c("online"), icon: <Wifi />, cls: "text-ok" },
                  { l: "Offline", n: c("offline"), icon: <WifiOff />, cls: "text-offline-ink" },
                  { l: "Unknown", n: c("unknown"), icon: <CircleDashed />, cls: "text-ink-3" },
                ].map((s) => (
                  <div key={s.l} className="rounded-xl border border-line bg-surface-2 p-3">
                    <p className={cn("flex items-center gap-1 text-[11px] font-bold [&_svg]:size-3.5", s.cls)}>
                      {s.icon} {s.l}
                    </p>
                    <p className="mt-1 text-[24px] font-extrabold leading-none text-ink tabular">{devices.isPending ? "–" : s.n}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="relative min-h-[220px] bg-[radial-gradient(circle_at_50%_55%,var(--accent-soft),transparent_70%)]">
              <Viewport3D scene="module" label="3D model of the sensor module circuit board" fallback={<ModuleFallback />} className="absolute inset-0" />
              <p className="mono-label absolute bottom-3 right-4 text-[10px] text-ink-3">Module · render</p>
            </div>
          </div>
        </Card>
        <InlineNotice tone="neutral" title="What is and isn’t known" className="h-full">
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>“Unknown” means the device has not reported a status, not that it is fine.</li>
            <li>Battery is shown only if the hardware measures and transmits it. Missing values read “Not reported”, never 0.</li>
            <li>The full sensor → STM32 → ESP32 → API → Firestore → dashboard path is not yet proven end-to-end.</li>
          </ul>
        </InlineNotice>
      </div>

      <Card>
        <div className="grid gap-3 p-4 sm:grid-cols-[1fr_220px] sm:p-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
            <label htmlFor="dv-q" className="sr-only">Search device or patient</label>
            <Input id="dv-q" className="pl-9" placeholder="Device ID or patient" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div>
            <label htmlFor="dv-st" className="sr-only">Connection status</label>
            <NativeSelect id="dv-st" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="online">Online</option>
              <option value="offline">Offline</option>
              <option value="unknown">Unknown</option>
            </NativeSelect>
          </div>
        </div>
        <div className="border-t border-line">
          {devices.isPending ? (
            <div className="space-y-2 p-5">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : devices.isError ? (
            <ErrorState error={devices.error} onRetry={() => devices.refetch()} retrying={devices.isFetching} />
          ) : list.length === 0 ? (
            <EmptyState icon={<Cpu />} title="No devices match" body="Try a different search or status." />
          ) : (
            <>
              <div className="scrollbar-thin hidden overflow-x-auto md:block">
                <table className="w-full min-w-[900px] text-left text-[13px]">
                  <caption className="sr-only">Devices</caption>
                  <thead>
                    <tr className="border-b border-line text-[12px] text-ink-3">
                      <th className="py-3 pl-5 pr-3 font-semibold">Device</th>
                      <th className="px-3 py-3 font-semibold">Assigned patient</th>
                      <th className="px-3 py-3 font-semibold">Status</th>
                      <th className="px-3 py-3 font-semibold">Last communication</th>
                      <th className="px-3 py-3 font-semibold">Sensor contact</th>
                      <th className="px-3 py-3 font-semibold">Firmware</th>
                      <th className="px-3 py-3 font-semibold">Battery</th>
                      <th className="py-3 pl-3 pr-5"><span className="sr-only">Details</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((d) => {
                      const p = pMap.get(d.patient_id ?? "");
                      return (
                        <tr key={d.device_id} className="border-b border-line last:border-0 hover:bg-surface-2/60">
                          <td className="py-3 pl-5 pr-3">
                            <span className="block font-mono font-semibold text-ink">{d.device_id}</span>
                            <span className="text-[12px] text-ink-3">{d.device_type ?? "Type not reported"}</span>
                          </td>
                          <td className="px-3 py-3">
                            {p ? (
                              <Link to={`/app/patients/${p.patient_id}`} className="font-semibold text-accent-2-strong hover:underline">
                                {p.name}
                              </Link>
                            ) : (
                              <span className="text-ink-3">Unassigned</span>
                            )}
                          </td>
                          <td className="px-3 py-3"><ConnectionBadge status={d.connection_status} /></td>
                          <td className="px-3 py-3 text-ink-2">{d.last_seen ? <span title={d.last_seen}>{fmtAgo(d.last_seen, now)}</span> : <span className="text-ink-3">Never</span>}</td>
                          <td className="px-3 py-3"><ContactBadge quality={d.contact_status ?? "unknown"} /></td>
                          <td className="px-3 py-3 font-mono text-[12px] text-ink-2">{d.firmware_version ?? <span className="font-sans text-ink-3">Not supplied</span>}</td>
                          <td className="px-3 py-3"><Battery level={d.battery_level} /></td>
                          <td className="py-3 pl-3 pr-5 text-right">
                            <Button variant="ghost" size="sm" onClick={() => setOpen(d)} aria-label={`Details for ${d.device_id}`}>
                              Details <ChevronRight />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ul className="divide-y divide-line md:hidden">
                {list.map((d) => (
                  <li key={d.device_id}>
                    <button className="w-full px-4 py-4 text-left hover:bg-surface-2/60" onClick={() => setOpen(d)}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-ink">{d.device_id}</span>
                        <ConnectionBadge status={d.connection_status} />
                      </div>
                      <p className="mt-1 text-[12px] text-ink-3">
                        {pMap.get(d.patient_id ?? "")?.name ?? "Unassigned"} · last seen {d.last_seen ? fmtAgo(d.last_seen, now) : "never"}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Card>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open && (
          <DialogContent title={<span className="font-mono">{open.device_id}</span>} description={open.device_type ?? "Device type not reported"}>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-[13px]">
              <Item k="Connection"><ConnectionBadge status={open.connection_status} /></Item>
              <Item k="Sensor contact"><ContactBadge quality={open.contact_status ?? "unknown"} /></Item>
              <Item k="Assigned patient">{pMap.get(open.patient_id ?? "")?.name ?? "Unassigned"}</Item>
              <Item k="Last communication">{open.last_seen ? `${fmtDateTime(open.last_seen)} (${fmtAgo(open.last_seen, now)})` : "Never"}</Item>
              <Item k="Firmware">{open.firmware_version ?? "Not supplied"}</Item>
              <Item k="Battery"><Battery level={open.battery_level} /></Item>
            </dl>
            <p className="mt-5 rounded-lg bg-surface-2 p-3 text-[12px] text-ink-2">
              Reassigning or retiring devices needs a backend route with authorisation. These controls stay disabled until it exists.
            </p>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function Item({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold text-ink-3">{k}</dt>
      <dd className="mt-1 font-semibold text-ink">{children}</dd>
    </div>
  );
}
