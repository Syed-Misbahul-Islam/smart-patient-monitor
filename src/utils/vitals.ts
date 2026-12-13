import { DEMO_RANGES } from "@/services/config";
import type { MonitoringAlert, MonitoringDevice, Patient, VitalReading } from "@/types";

/**
 * Display state of a patient's latest vitals. Ordered by how they are resolved:
 *  unavailable  → no reading has ever been received
 *  offline      → the device reports offline; last values are history, never live
 *  stale        → last reading is older than the freshness window
 *  no_contact   → sensor reports no skin contact; no measurement
 *  poor_contact → sensor reports poor contact; values are not treated as valid
 *  live         → fresh reading with good contact
 */
export type VitalState = "live" | "stale" | "offline" | "poor_contact" | "no_contact" | "unavailable";
export type RangeState = "in_range" | "warning" | "critical" | "not_assessed";

export interface MetricAssessment {
  value: number | null;
  /** Whether the value may be presented as a current physiological measurement. */
  valid: boolean;
  range: RangeState;
}

export interface VitalAssessment {
  state: VitalState;
  ageMs: number | null;
  at: string | null;
  hr: MetricAssessment;
  spo2: MetricAssessment;
  fall: boolean | null;
  contact: VitalReading["contact_quality"];
}

export function readingTime(r?: VitalReading): string | null {
  return r?.received_at ?? r?.measured_at ?? null;
}

export function hrRange(v: number | null): RangeState {
  if (v == null) return "not_assessed";
  const r = DEMO_RANGES.heart_rate;
  if (v < r.critLow || v > r.critHigh) return "critical";
  if (v < r.warnLow || v > r.warnHigh) return "warning";
  return "in_range";
}

export function spo2Range(v: number | null): RangeState {
  if (v == null) return "not_assessed";
  const r = DEMO_RANGES.spo2;
  if (v < r.critLow) return "critical";
  if (v < r.warnLow) return "warning";
  return "in_range";
}

export function assessVitals(
  reading: VitalReading | undefined,
  device: MonitoringDevice | undefined,
  now: number,
  freshnessMs: number,
): VitalAssessment {
  const at = readingTime(reading);
  const ageMs = at ? now - new Date(at).getTime() : null;
  const contact = reading?.contact_quality ?? "good";

  let state: VitalState;
  if (!reading || !at) state = "unavailable";
  else if (device?.connection_status === "offline") state = "offline";
  else if (ageMs == null || ageMs > freshnessMs) state = "stale";
  else if (contact === "no_contact") state = "no_contact";
  else if (contact === "poor") state = "poor_contact";
  else state = "live";

  const hrV = reading?.heart_rate ?? null;
  const spV = reading?.spo2 ?? null;

  return {
    state,
    ageMs,
    at,
    contact,
    fall: reading?.fall_detected ?? null,
    hr: { value: hrV, valid: hrV != null, range: hrRange(hrV) },
    spo2: { value: spV, valid: spV != null, range: spo2Range(spV) },
  };
}

export type AttentionLevel = "critical" | "warning" | "info" | "none";

/** Highest-priority reason a patient needs a look, used for sorting and the summary card. */
export function attentionFor(
  a: VitalAssessment,
  patient: Patient,
  alerts: MonitoringAlert[] = [],
): { level: AttentionLevel; reason: string } {
  const active = alerts.filter((x) => x.patient_id === patient.patient_id && x.status !== "resolved");
  if (a.state === "live" && a.fall) return { level: "critical", reason: "Fall detected" };
  if (a.hr.range === "critical" || a.spo2.range === "critical")
    return { level: "critical", reason: "Outside configured range" };
  if (active.some((x) => x.severity === "critical")) return { level: "critical", reason: "Critical alert open" };
  if (a.hr.range === "warning" || a.spo2.range === "warning")
    return { level: "warning", reason: "Outside configured range" };
  if (patient.monitoring_status === "monitoring") {
    if (a.state === "offline") return { level: "warning", reason: "Device offline" };
    if (a.state === "stale") return { level: "warning", reason: "No recent reading" };
    if (a.state === "poor_contact" || a.state === "no_contact") return { level: "warning", reason: "Sensor contact" };
    if (a.state === "unavailable") return { level: "info", reason: "Awaiting first reading" };
  }
  if (active.length) return { level: "info", reason: "Open alert" };
  return { level: "none", reason: "No action flagged" };
}

export const ATTENTION_ORDER: Record<AttentionLevel, number> = { critical: 0, warning: 1, info: 2, none: 3 };

export const STATE_LABEL: Record<VitalState, string> = {
  live: "Live",
  stale: "Stale",
  offline: "Device offline",
  poor_contact: "Poor contact",
  no_contact: "No contact",
  unavailable: "No recent reading",
};
