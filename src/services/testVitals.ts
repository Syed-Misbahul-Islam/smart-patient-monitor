import { useSyncExternalStore } from "react";
import { DEMO_RANGES } from "@/services/config";
import type { ContactQuality } from "@/types";

/**
 * Manually entered vitals used to exercise the monitor, abnormality checks and nurse alerts.
 * While `active`, the live monitor shows these values (clearly badged as TEST VALUES).
 */
export interface TestVitals {
  active: boolean;
  hr: number | null;
  spo2: number | null;
  sys: number | null;
  dia: number | null;
  contact: ContactQuality;
  fall: boolean;
}

export const NORMAL_TEST_VITALS: Omit<TestVitals, "active"> = {
  hr: 76,
  spo2: 98,
  sys: 118,
  dia: 78,
  contact: "good",
  fall: false,
};

let state: TestVitals = { active: false, ...NORMAL_TEST_VITALS };
const listeners = new Set<() => void>();

export function setTestVitals(next: Partial<TestVitals>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function useTestVitals(): TestVitals {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export type Severity = "critical" | "warning";

export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
}

/**
 * Same placeholder ranges the rest of the app uses (DEMO_RANGES) plus demonstration BP limits.
 * None of these are clinical thresholds.
 */
export const BP_LIMITS = { critHighSys: 180, critHighDia: 120, warnHighSys: 140, warnHighDia: 90, lowSys: 90, lowDia: 60 };

export function evaluateVitals(v: Omit<TestVitals, "active">): Finding[] {
  const out: Finding[] = [];
  const hr = DEMO_RANGES.heart_rate;
  const sp = DEMO_RANGES.spo2;

  if (v.hr != null) {
    if (v.hr <= hr.critLow || v.hr >= hr.critHigh)
      out.push({ id: "hr", severity: "critical", title: `Heart rate ${v.hr} bpm`, detail: `Outside critical range (${hr.critLow}–${hr.critHigh} bpm)` });
    else if (v.hr < hr.warnLow || v.hr > hr.warnHigh)
      out.push({ id: "hr", severity: "warning", title: `Heart rate ${v.hr} bpm`, detail: `Outside configured range (${hr.warnLow}–${hr.warnHigh} bpm)` });
  }

  if (v.spo2 != null) {
    if (v.spo2 < sp.critLow) out.push({ id: "spo2", severity: "critical", title: `SpO₂ ${v.spo2}%`, detail: `Below ${sp.critLow}%` });
    else if (v.spo2 < sp.warnLow) out.push({ id: "spo2", severity: "warning", title: `SpO₂ ${v.spo2}%`, detail: `Below ${sp.warnLow}%` });
  }

  if (v.sys != null && v.dia != null) {
    const bp = `${v.sys}/${v.dia} mmHg`;
    if (v.sys >= BP_LIMITS.critHighSys || v.dia >= BP_LIMITS.critHighDia)
      out.push({ id: "bp", severity: "critical", title: `Blood pressure ${bp}`, detail: `At or above ${BP_LIMITS.critHighSys}/${BP_LIMITS.critHighDia}` });
    else if (v.sys < BP_LIMITS.lowSys || v.dia < BP_LIMITS.lowDia)
      out.push({ id: "bp", severity: "critical", title: `Blood pressure ${bp}`, detail: `Below ${BP_LIMITS.lowSys}/${BP_LIMITS.lowDia}` });
    else if (v.sys >= BP_LIMITS.warnHighSys || v.dia >= BP_LIMITS.warnHighDia)
      out.push({ id: "bp", severity: "warning", title: `Blood pressure ${bp}`, detail: `At or above ${BP_LIMITS.warnHighSys}/${BP_LIMITS.warnHighDia}` });
  }

  if (v.contact === "no_contact")
    out.push({ id: "contact", severity: "critical", title: "Sensor detached", detail: "No skin contact detected — readings unavailable" });
  else if (v.contact === "poor")
    out.push({ id: "contact", severity: "warning", title: "Sensor loose", detail: "Poor skin contact — readings unreliable" });

  if (v.fall) out.push({ id: "fall", severity: "critical", title: "Fall detected", detail: "Accelerometer reported a suspected fall" });

  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));
}

/* ---------- Nurse WhatsApp contact ---------- */

export interface NurseContact {
  name: string;
  phone: string; // international format, digits only, e.g. 8801712345678
}

const NURSE_KEY = "spm.nurseContact";

export function loadNurseContact(): NurseContact {
  try {
    const raw = localStorage.getItem(NURSE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return { name: "", phone: "" };
}

export function saveNurseContact(c: NurseContact) {
  localStorage.setItem(NURSE_KEY, JSON.stringify(c));
}

export function normalizePhone(p: string): string {
  return p.replace(/[^\d]/g, "").replace(/^00/, "");
}

export function whatsappLink(phone: string, text: string): string {
  return `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(text)}`;
}

export function buildAlertMessage(opts: {
  patientName: string;
  patientId: string;
  room?: string;
  ward?: string;
  findings: Finding[];
  vitals: Omit<TestVitals, "active">;
  isTest: boolean;
}): string {
  const { findings, vitals: v } = opts;
  const top = findings.some((f) => f.severity === "critical") ? "🔴 CRITICAL" : "🟠 WARNING";
  const lines = [
    `${opts.isTest ? "[TEST] " : ""}${top} — Smart Patient Monitor`,
    `Patient: ${opts.patientName} (${opts.patientId})`,
    `Location: ${[opts.ward, opts.room && `Room ${opts.room}`].filter(Boolean).join(", ") || "—"}`,
    "",
    ...findings.map((f) => `• ${f.title} — ${f.detail}`),
    "",
    `Vitals: HR ${v.hr ?? "—"} bpm · SpO₂ ${v.spo2 ?? "—"}% · BP ${v.sys ?? "—"}/${v.dia ?? "—"} mmHg · Contact ${v.contact.replace("_", " ")}${v.fall ? " · FALL" : ""}`,
    `Time: ${new Date().toLocaleString()}`,
    "",
    "Please attend to the patient and acknowledge.",
  ];
  return lines.join("\n");
}
