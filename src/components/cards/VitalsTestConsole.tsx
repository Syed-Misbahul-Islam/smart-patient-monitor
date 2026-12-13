import { useMemo, useState } from "react";
import { FlaskConical, MessageCircle, AlertOctagon, AlertTriangle, CheckCircle2, Play, Square, Send, Phone } from "lucide-react";
import { Card, Button, Input, Switch } from "@/components/ui/primitives";
import { data } from "@/services/data";
import {
  useTestVitals,
  setTestVitals,
  evaluateVitals,
  NORMAL_TEST_VITALS,
  loadNurseContact,
  saveNurseContact,
  normalizePhone,
  whatsappLink,
  buildAlertMessage,
  type TestVitals,
  type Finding,
} from "@/services/testVitals";
import type { ContactQuality } from "@/types";
import { cn } from "@/lib/utils";

type Form = Omit<TestVitals, "active">;

const PRESETS: { label: string; values: Partial<Form> }[] = [
  { label: "Normal", values: NORMAL_TEST_VITALS },
  { label: "Tachycardia", values: { ...NORMAL_TEST_VITALS, hr: 142 } },
  { label: "Bradycardia", values: { ...NORMAL_TEST_VITALS, hr: 38 } },
  { label: "Low SpO₂", values: { ...NORMAL_TEST_VITALS, spo2: 86 } },
  { label: "High BP", values: { ...NORMAL_TEST_VITALS, sys: 186, dia: 122 } },
  { label: "Low BP", values: { ...NORMAL_TEST_VITALS, sys: 82, dia: 50 } },
  { label: "Sensor loose", values: { ...NORMAL_TEST_VITALS, contact: "poor" } },
  { label: "No contact", values: { ...NORMAL_TEST_VITALS, hr: null, spo2: null, contact: "no_contact" } },
  { label: "Fall", values: { ...NORMAL_TEST_VITALS, fall: true } },
];

interface Props {
  patientId?: string;
  patientName?: string;
  room?: string;
  ward?: string;
  className?: string;
}

export function VitalsTestConsole({ patientId = "patient_001", patientName = "Patient 001", room = "A-12", ward = "Ward A", className }: Props) {
  const live = useTestVitals();
  const [form, setForm] = useState<Form>({ hr: live.hr, spo2: live.spo2, sys: live.sys, dia: live.dia, contact: live.contact, fall: live.fall });
  const [nurse, setNurse] = useState(loadNurseContact);
  const [autoWhatsApp, setAutoWhatsApp] = useState(true);
  const [sendToBackend, setSendToBackend] = useState(true);
  const [markTest, setMarkTest] = useState(true);
  const [checked, setChecked] = useState<Finding[] | null>(null);
  const [log, setLog] = useState<{ t: string; text: string; tone: "ok" | "warn" | "crit" | "muted" }[]>([]);

  const findings = useMemo(() => evaluateVitals(form), [form]);
  const phoneOk = normalizePhone(nurse.phone).length >= 8;
  const hasCritical = findings.some((f) => f.severity === "critical");

  const addLog = (text: string, tone: "ok" | "warn" | "crit" | "muted") =>
    setLog((l) => [{ t: new Date().toLocaleTimeString(), text, tone }, ...l].slice(0, 6));

  const update = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const num = (s: string) => (s.trim() === "" ? null : Number(s));

  const openWhatsApp = (fs: Finding[]) => {
    if (!phoneOk) {
      addLog("No nurse WhatsApp number set — alert not sent", "warn");
      return;
    }
    const text = buildAlertMessage({ patientName, patientId, room, ward, findings: fs, vitals: form, isTest: markTest });
    window.open(whatsappLink(nurse.phone, text), "_blank", "noopener");
    addLog(`WhatsApp opened for ${nurse.name || "+" + normalizePhone(nurse.phone)}`, "ok");
  };

  const runCheck = async () => {
    setTestVitals({ ...form, active: true });
    const fs = evaluateVitals(form);
    setChecked(fs);

    if (fs.length === 0) addLog("All values within configured ranges", "ok");
    else addLog(`${fs.length} abnormalit${fs.length === 1 ? "y" : "ies"} detected`, fs.some((f) => f.severity === "critical") ? "crit" : "warn");

    // Must open inside the click handler, before any await, or the browser blocks the pop-up.
    if (fs.length > 0 && autoWhatsApp) openWhatsApp(fs);

    if (sendToBackend) {
      try {
        await data.postReading({
          patient_id: patientId,
          heart_rate: form.hr,
          spo2: form.spo2,
          fall_detected: form.fall,
          contact_quality: form.contact,
        });
        addLog("Reading stored on backend (POST /api/readings)", "ok");
      } catch (e) {
        addLog(`Backend: ${e instanceof Error ? e.message : String(e)}`, "warn");
      }
    }
  };

  const stop = () => {
    setTestVitals({ active: false });
    setChecked(null);
    addLog("Test values cleared — monitor back on device data", "muted");
  };

  const saveNurse = (next: typeof nurse) => {
    setNurse(next);
    saveNurseContact(next);
  };

  return (
    <Card className={cn("overflow-hidden", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
            <FlaskConical className="size-4.5" />
          </span>
          <div>
            <h3 className="font-display text-[16px] font-bold text-ink">Vitals test & nurse alert</h3>
            <p className="text-[12px] text-ink-3">Enter values to drive the monitor, run the abnormality checks and alert the nurse on WhatsApp.</p>
          </div>
        </div>
        {live.active && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-soft px-2.5 py-1 text-[11px] font-semibold text-warn-ink">
            <span className="size-1.5 animate-pulse rounded-full bg-warn" /> Monitor showing test values
          </span>
        )}
      </div>

      <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* Inputs */}
        <div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setForm((f) => ({ ...f, ...p.values }))}
                className="rounded-full border border-line bg-surface px-3 py-1 text-[12px] font-medium text-ink-2 transition-colors hover:border-accent hover:text-ink"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <NumField label="Heart rate" unit="bpm" value={form.hr} onChange={(s) => update("hr", num(s))} flagged={findings.some((f) => f.id === "hr")} />
            <NumField label="SpO₂" unit="%" value={form.spo2} onChange={(s) => update("spo2", num(s))} flagged={findings.some((f) => f.id === "spo2")} />
            <NumField label="Systolic" unit="mmHg" value={form.sys} onChange={(s) => update("sys", num(s))} flagged={findings.some((f) => f.id === "bp")} />
            <NumField label="Diastolic" unit="mmHg" value={form.dia} onChange={(s) => update("dia", num(s))} flagged={findings.some((f) => f.id === "bp")} />
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[12px] font-medium text-ink-2">Sensor contact</span>
              <select
                value={form.contact}
                onChange={(e) => update("contact", e.target.value as ContactQuality)}
                className="h-10 w-full rounded-[10px] border border-line bg-surface px-3 text-[14px] text-ink"
              >
                <option value="good">Good contact</option>
                <option value="poor">Loose / poor contact</option>
                <option value="no_contact">No contact (detached)</option>
              </select>
            </label>
            <div className="flex items-end">
              <label className="flex h-10 w-full items-center justify-between rounded-[10px] border border-line bg-surface px-3">
                <span className="text-[14px] text-ink">Fall detected</span>
                <Switch checked={form.fall} onCheckedChange={(v) => update("fall", v)} aria-label="Fall detected" />
              </label>
            </div>
          </div>

          {/* Nurse contact */}
          <div className="mt-5 rounded-xl border border-line bg-surface-2/60 p-4">
            <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-ink-3">
              <Phone className="size-3.5" /> Nurse on duty
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-medium text-ink-2">Name</span>
                <Input value={nurse.name} placeholder="e.g. Nurse Rahima" onChange={(e) => saveNurse({ ...nurse, name: e.target.value })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-medium text-ink-2">WhatsApp number (with country code)</span>
                <Input
                  value={nurse.phone}
                  inputMode="tel"
                  placeholder="+880 1XXX XXXXXX"
                  onChange={(e) => saveNurse({ ...nurse, phone: e.target.value })}
                  aria-invalid={nurse.phone !== "" && !phoneOk}
                />
              </label>
            </div>
            <div className="mt-3 space-y-2">
              <Toggle label="Open WhatsApp automatically when an abnormality is found" checked={autoWhatsApp} onChange={setAutoWhatsApp} />
              <Toggle label="Also store the reading on the backend" checked={sendToBackend} onChange={setSendToBackend} />
              <Toggle label='Prefix message with "[TEST]"' checked={markTest} onChange={setMarkTest} />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="accent" onClick={runCheck}>
              <Play /> Apply & run check
            </Button>
            <Button variant="secondary" onClick={() => openWhatsApp(findings)} disabled={findings.length === 0 || !phoneOk}>
              <MessageCircle /> Message nurse
            </Button>
            {live.active && (
              <Button variant="ghost" onClick={stop}>
                <Square /> Stop test
              </Button>
            )}
          </div>
        </div>

        {/* Results */}
        <div className="flex flex-col gap-4">
          <div
            className={cn(
              "rounded-xl border p-4",
              findings.length === 0 ? "border-ok/30 bg-ok-soft/50" : hasCritical ? "border-crit/40 bg-crit-soft/60" : "border-warn/40 bg-warn-soft/60",
            )}
          >
            <div className="flex items-center gap-2">
              {findings.length === 0 ? (
                <CheckCircle2 className="size-5 text-ok" />
              ) : hasCritical ? (
                <AlertOctagon className="size-5 text-crit" />
              ) : (
                <AlertTriangle className="size-5 text-warn-ink" />
              )}
              <h4 className="text-[14px] font-bold text-ink">
                {findings.length === 0 ? "All values within configured ranges" : `${findings.length} abnormalit${findings.length === 1 ? "y" : "ies"}`}
              </h4>
              {checked && <span className="ml-auto text-[11px] text-ink-3">checked</span>}
            </div>
            {findings.length > 0 && (
              <ul className="mt-3 space-y-2">
                {findings.map((f) => (
                  <li key={f.id} className="flex items-start gap-2.5 rounded-lg bg-surface/80 px-3 py-2">
                    <span className={cn("mt-1 size-2 shrink-0 rounded-full", f.severity === "critical" ? "bg-crit" : "bg-warn")} />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-ink">{f.title}</div>
                      <div className="text-[12px] text-ink-3">{f.detail}</div>
                    </div>
                    <span
                      className={cn(
                        "ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                        f.severity === "critical" ? "bg-crit-soft text-crit-ink" : "bg-warn-soft text-warn-ink",
                      )}
                    >
                      {f.severity}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {findings.length > 0 && (
            <div className="rounded-xl border border-line bg-[#e7f7ee] p-3 dark:bg-emerald-950/30">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                <Send className="size-3" /> WhatsApp preview {phoneOk ? `→ +${normalizePhone(nurse.phone)}` : "(set a number)"}
              </div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-white/80 p-3 font-sans text-[12px] leading-relaxed text-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
                {buildAlertMessage({ patientName, patientId, room, ward, findings, vitals: form, isTest: markTest })}
              </pre>
            </div>
          )}

          <div className="rounded-xl border border-line p-3">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-3">Activity</div>
            {log.length === 0 ? (
              <p className="text-[12px] text-ink-3">No checks run yet.</p>
            ) : (
              <ul className="space-y-1">
                {log.map((l, i) => (
                  <li key={i} className="flex gap-2 text-[12px]">
                    <span className="font-mono text-ink-3">{l.t}</span>
                    <span className={cn(l.tone === "ok" ? "text-ink-2" : l.tone === "crit" ? "text-crit-ink" : l.tone === "warn" ? "text-warn-ink" : "text-ink-3")}>{l.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

function NumField({ label, unit, value, onChange, flagged }: { label: string; unit: string; value: number | null; onChange: (s: string) => void; flagged: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-[12px] font-medium text-ink-2">
        {label}
        <span className="text-ink-3">{unit}</span>
      </span>
      <Input
        type="number"
        inputMode="decimal"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        className={cn("tabular text-[16px] font-semibold", flagged && "border-crit/60 bg-crit-soft/40")}
      />
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-[13px] text-ink-2">
      {label}
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}
