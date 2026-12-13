import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, Database, Gauge, Loader2, Send, Server, ShieldCheck, SlidersHorizontal, TestTube2, CheckCircle2, XCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { Button, Card, CardHeader, Input, Label, MonoChip, NativeSelect, Segmented } from "@/components/ui/primitives";
import { InlineNotice, Pill } from "@/components/status/Status";
import { setPrefs, usePrefs } from "@/lib/store";
import { apiBaseUrl } from "@/services/api";
import { DATA_MODE, DEMO_RANGES, ENV_API_BASE_URL, LIVE_ENDPOINTS } from "@/services/config";
import { ENDPOINTS, type EndpointKey } from "@/services/endpoints";
import { data, sourceFor } from "@/services/data";
import { useHealth, useNow } from "@/hooks/queries";
import { fmtAgo } from "@/utils/format";

const readingSchema = z.object({
  patient_id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, "Use letters, numbers, _ or - (max 64)."),
  heart_rate: z.union([z.literal(""), z.coerce.number().int("Whole number").min(20, "20–250").max(250, "20–250")]),
  spo2: z.union([z.literal(""), z.coerce.number().int("Whole number").min(50, "50–100").max(100, "50–100")]),
  fall_detected: z.enum(["false", "true"]),
  contact_quality: z.enum(["good", "poor", "no_contact", "unknown"]),
});
type ReadingForm = z.input<typeof readingSchema>;

function Section({ id, title, description, icon, children }: { id: string; title: string; description: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card id={id} className="min-w-0 scroll-mt-24">
      <CardHeader title={title} description={description} icon={icon} />
      <div className="p-5">{children}</div>
    </Card>
  );
}

export default function SettingsPage() {
  const prefs = usePrefs();
  const loc = useLocation();
  const health = useHealth();
  const now = useNow(5000);
  const qc = useQueryClient();
  const [url, setUrl] = useState(prefs.apiBaseOverride);
  const [result, setResult] = useState<{ ok: boolean; body: string } | null>(null);

  useEffect(() => {
    if (loc.hash) document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
  }, [loc.hash]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ReadingForm>({
    resolver: zodResolver(readingSchema),
    defaultValues: { patient_id: "patient_001", heart_rate: "78", spo2: "97", fall_detected: "false", contact_quality: "good" },
  });

  const send = async (raw: ReadingForm) => {
    const v = readingSchema.parse(raw);
    setResult(null);
    try {
      const res = await data.postReading({
        patient_id: v.patient_id,
        heart_rate: v.heart_rate === "" ? null : v.heart_rate,
        spo2: v.spo2 === "" ? null : v.spo2,
        fall_detected: v.fall_detected === "true",
        contact_quality: v.contact_quality,
      });
      setResult({ ok: true, body: typeof res === "string" ? res : JSON.stringify(res, null, 2) ?? "(empty response)" });
    } catch (e) {
      setResult({ ok: false, body: e instanceof Error ? e.message : String(e) });
    }
  };

  const base = apiBaseUrl();

  return (
    <>
      <PageHeader eyebrow="Settings" title="Settings" description="Monitoring preferences, the API connection and the data source for each page." />

      <div className="grid gap-5 xl:grid-cols-2">
        <Section id="prefs" title="Monitoring preferences" description="Stored in this browser only" icon={<SlidersHorizontal />}>
          <div className="space-y-5">
            <div>
              <p className="text-[13px] font-semibold text-ink">Freshness window</p>
              <p className="mb-2 text-[12px] text-ink-3">A reading older than this is shown as stale, never as live.</p>
              <Segmented
                label="Freshness window"
                value={String(prefs.freshnessSec)}
                onChange={(v) => setPrefs({ freshnessSec: Number(v) })}
                options={[30, 60, 120, 300].map((s) => ({ value: String(s), label: s < 60 ? `${s} s` : `${s / 60} min` }))}
              />
            </div>
            <div>
              <p className="text-[13px] font-semibold text-ink">Polling interval</p>
              <p className="mb-2 text-[12px] text-ink-3">How often read endpoints are requested. Requests never overlap.</p>
              <Segmented
                label="Polling interval"
                value={String(prefs.pollSec)}
                onChange={(v) => setPrefs({ pollSec: Number(v) })}
                options={[10, 15, 30, 60].map((s) => ({ value: String(s), label: `${s} s` }))}
              />
            </div>
          </div>
        </Section>

        <Section id="alerts-config" title="Alert configuration" description="Display ranges used to colour readings" icon={<Gauge />}>
          <InlineNotice tone="warn" title="Placeholder values" className="mb-4">
            These ranges only demonstrate the interface with synthetic data. They are not clinical thresholds. Real ranges and
            escalation policies must be defined and reviewed by qualified clinical staff, and enforced on the backend.
          </InlineNotice>
          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <div className="rounded-xl border border-line bg-surface-2 p-3">
              <dt className="text-[12px] font-semibold text-ink-3">Heart rate (bpm)</dt>
              <dd className="mt-1 font-bold text-ink tabular">
                Warning &lt;{DEMO_RANGES.heart_rate.warnLow} or &gt;{DEMO_RANGES.heart_rate.warnHigh}
                <br />
                Critical &lt;{DEMO_RANGES.heart_rate.critLow} or &gt;{DEMO_RANGES.heart_rate.critHigh}
              </dd>
            </div>
            <div className="rounded-xl border border-line bg-surface-2 p-3">
              <dt className="text-[12px] font-semibold text-ink-3">SpO₂ (%)</dt>
              <dd className="mt-1 font-bold text-ink tabular">
                Warning &lt;{DEMO_RANGES.spo2.warnLow}
                <br />
                Critical &lt;{DEMO_RANGES.spo2.critLow}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-[12px] text-ink-3">Read-only. Editing needs an authorised backend endpoint.</p>
        </Section>

        <Section id="api" title="API connection" description="Node.js / Express backend" icon={<Server />}>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="font-semibold text-ink">Current base URL</span>
              <MonoChip>{base || "not set"}</MonoChip>
              {prefs.apiBaseOverride && <Pill tone="info">Browser override</Pill>}
            </div>
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault();
                setPrefs({ apiBaseOverride: url.trim() });
                qc.invalidateQueries({ queryKey: ["health"] });
              }}
            >
              <div className="flex-1">
                <Label htmlFor="api-url" className="sr-only">API base URL override</Label>
                <Input id="api-url" placeholder={ENV_API_BASE_URL || "http://localhost:3000"} value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" />
              </div>
              <Button type="submit">Save</Button>
              {prefs.apiBaseOverride && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setUrl("");
                    setPrefs({ apiBaseOverride: "" });
                    qc.invalidateQueries({ queryKey: ["health"] });
                  }}
                >
                  Reset
                </Button>
              )}
            </form>
            <p className="text-[12px] text-ink-3">
              Build default comes from <code className="font-mono">VITE_API_BASE_URL</code>. The server must allow this site in CORS.
              An HTTPS page cannot call an <code className="font-mono">http://</code> API.
            </p>
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2 p-3">
              <span className="flex items-center gap-2 text-[13px] font-bold">
                {health.status === "success" ? (
                  <><CheckCircle2 className="size-4 text-ok" /> <span className="text-ok">GET / responded</span></>
                ) : health.status === "error" ? (
                  <><XCircle className="size-4 text-crit-ink" /> <span className="text-crit-ink">Health check failed</span></>
                ) : (
                  <><Loader2 className="size-4 animate-spin text-ink-3" /> <span className="text-ink-2">Checking…</span></>
                )}
              </span>
              <span className="text-[12px] text-ink-3">
                {health.status === "success"
                  ? `${fmtAgo(health.dataUpdatedAt, now)}`
                  : health.status === "error"
                    ? (health.error as Error).message
                    : ""}
              </span>
              <Button size="sm" className="ml-auto" onClick={() => health.refetch()} disabled={health.isFetching}>
                {health.isFetching ? <Loader2 className="animate-spin" /> : <Activity />} Run check
              </Button>
            </div>
            {health.status === "success" && (
              <pre className="scrollbar-thin max-h-28 overflow-auto rounded-lg bg-navy p-3 font-mono text-[12px] text-white">
                {typeof health.data === "string" ? health.data : JSON.stringify(health.data, null, 2)}
              </pre>
            )}
          </div>
        </Section>

        <Section id="test-reading" title="Send a test reading" description="POST /api/readings — implemented on the backend" icon={<Send />}>
          <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={handleSubmit(send)}>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="r-pid">Patient ID</Label>
              <Input id="r-pid" aria-invalid={!!errors.patient_id} {...register("patient_id")} />
              {errors.patient_id && <p className="text-[12px] font-semibold text-crit-ink">{errors.patient_id.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-hr">Heart rate (bpm)</Label>
              <Input id="r-hr" inputMode="numeric" placeholder="empty = null" aria-invalid={!!errors.heart_rate} {...register("heart_rate")} />
              {errors.heart_rate && <p className="text-[12px] font-semibold text-crit-ink">{errors.heart_rate.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-sp">SpO₂ (%)</Label>
              <Input id="r-sp" inputMode="numeric" placeholder="empty = null" aria-invalid={!!errors.spo2} {...register("spo2")} />
              {errors.spo2 && <p className="text-[12px] font-semibold text-crit-ink">{errors.spo2.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-contact">Contact quality</Label>
              <NativeSelect id="r-contact" {...register("contact_quality")}>
                <option value="good">good</option>
                <option value="poor">poor</option>
                <option value="no_contact">no_contact</option>
                <option value="unknown">unknown</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-fall">Fall detected</Label>
              <NativeSelect id="r-fall" {...register("fall_detected")}>
                <option value="false">false</option>
                <option value="true">true</option>
              </NativeSelect>
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <Button type="submit" variant="accent" disabled={isSubmitting || !base}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : <TestTube2 />} Send to {base ? "API" : "API (set URL first)"}
              </Button>
              <span className="text-[12px] text-ink-3">Use synthetic IDs only. Values are validated here and must be validated again on the server.</span>
            </div>
          </form>
          {result && (
            <div className="mt-4">
              <p className={`mb-1.5 flex items-center gap-1.5 text-[13px] font-bold ${result.ok ? "text-ok" : "text-crit-ink"}`}>
                {result.ok ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
                {result.ok ? "Stored — server response" : "Request failed"}
              </p>
              <pre className="scrollbar-thin max-h-40 overflow-auto rounded-lg bg-navy p-3 font-mono text-[12px] text-white">{result.body}</pre>
            </div>
          )}
        </Section>

        <Section id="data-source" title="Data source per endpoint" description={`Mode: ${DATA_MODE}. Proposed routes are never assumed to exist.`} icon={<Database />}>
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-[12px] text-ink-3">
                  <th className="py-2 pr-3 font-semibold">Route</th>
                  <th className="px-3 py-2 font-semibold">Backend</th>
                  <th className="py-2 pl-3 font-semibold">This app uses</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(ENDPOINTS) as EndpointKey[]).map((k) => {
                  const ep = ENDPOINTS[k];
                  const src = sourceFor(k);
                  return (
                    <tr key={k} className="border-b border-line last:border-0">
                      <td className="py-2 pr-3">
                        <span className="font-mono text-[12px] text-ink">
                          <span className="font-bold text-ink-3">{ep.method}</span> {ep.path}
                        </span>
                        <span className="block text-[11px] text-ink-3">{ep.purpose}</span>
                      </td>
                      <td className="px-3 py-2">{ep.status === "implemented" ? <Pill tone="ok">Implemented</Pill> : <Pill tone="neutral">Proposed</Pill>}</td>
                      <td className="py-2 pl-3">
                        {ep.status === "implemented" ? (
                          <Pill tone="accent">Live API</Pill>
                        ) : src === "live" ? (
                          <Pill tone="accent">Live API{LIVE_ENDPOINTS.has(k) ? "" : ""}</Pill>
                        ) : (
                          <Pill tone="warn">Demo data</Pill>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[12px] text-ink-3">
            To switch a page to live data: confirm the route and its JSON, then set <code className="font-mono">VITE_DATA_MODE=live</code> and add its key to{" "}
            <code className="font-mono">VITE_LIVE_ENDPOINTS</code>.
          </p>
        </Section>

        <Section id="demo" title="Demo diagnostics" description="Preview loading, empty and error states" icon={<ShieldCheck />}>
          <div className="space-y-5">
            <div>
              <p className="mb-2 text-[13px] font-semibold text-ink">Simulated latency</p>
              <Segmented
                label="Simulated latency"
                value={prefs.demoLatency}
                onChange={(v) => {
                  setPrefs({ demoLatency: v });
                  qc.invalidateQueries();
                }}
                options={[
                  { value: "normal", label: "Normal" },
                  { value: "slow", label: "Slow (2–3 s)" },
                ]}
              />
            </div>
            <div>
              <p className="mb-2 text-[13px] font-semibold text-ink">Demo responses</p>
              <Segmented
                label="Demo responses"
                value={prefs.demoFailure}
                onChange={(v) => {
                  setPrefs({ demoFailure: v });
                  qc.resetQueries();
                }}
                options={[
                  { value: "none", label: "Normal" },
                  { value: "empty", label: "Empty" },
                  { value: "errors", label: "Errors" },
                ]}
              />
              <p className="mt-2 text-[12px] text-ink-3">Affects demo data only. Remember to set it back to Normal.</p>
            </div>
          </div>
        </Section>
      </div>
    </>
  );
}
