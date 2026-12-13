import { useMemo } from "react";
import { useAlerts, useDevices, useNow, usePatients } from "./queries";
import { usePrefs } from "@/lib/store";
import { assessVitals, attentionFor, type AttentionLevel, type VitalAssessment } from "@/utils/vitals";
import type { MonitoringAlert, MonitoringDevice, Patient } from "@/types";

export interface PatientRow {
  patient: Patient;
  device?: MonitoringDevice;
  a: VitalAssessment;
  attention: { level: AttentionLevel; reason: string };
  openAlerts: MonitoringAlert[];
}

/** Joins patients, devices and alerts, and evaluates freshness against the configured window. */
export function usePatientRows() {
  const patients = usePatients();
  const devices = useDevices();
  const alerts = useAlerts();
  const freshnessSec = usePrefs((p) => p.freshnessSec);
  const now = useNow(1000);

  const rows = useMemo<PatientRow[] | undefined>(() => {
    if (!patients.data) return undefined;
    const devMap = new Map(devices.data?.map((d) => [d.device_id, d]));
    return patients.data.map((p) => {
      const device = p.device_id ? devMap.get(p.device_id) : undefined;
      const rawReading = p.latest_reading ?? (
        (p as any).latest_live_summary ? {
          patient_id: p.patient_id,
          heart_rate: (p as any).latest_live_summary.heart_rate_bpm ?? null,
          spo2: (p as any).latest_live_summary.spo2_percent ?? null,
          fall_detected: (p as any).latest_live_summary.fall_event ?? false,
          contact_quality: (p as any).latest_live_summary.attachment_quality ?? "good",
          measured_at: (p as any).latest_live_measured_at ?? (p as any).latest_measured_at,
          received_at: (p as any).latest_live_received_at ?? (p as any).latest_received_at,
        } : undefined
      );
      const a = assessVitals(rawReading, device, now, freshnessSec * 1000);
      const openAlerts = (alerts.data ?? []).filter((x) => x.patient_id === p.patient_id && x.status !== "resolved");
      return { patient: p, device, a, attention: attentionFor(a, p, alerts.data ?? []), openAlerts };
    });
  }, [patients.data, devices.data, alerts.data, now, freshnessSec]);

  return { rows, patients, devices, alerts, now, freshnessSec };
}
