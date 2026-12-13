/**
 * Server-side freshness: the backend decides live / delayed / stale / offline / no_data using its own
 * receive timestamps and configured limits (section 9), so every client shows the same state.
 */
export function createPatientService({ store, config }) {
  function freshness(patient, device, now = Date.now()) {
    if (!patient.latest_received_at) return { state: "no_data", age_sec: null };
    const age = now - Date.parse(patient.latest_received_at);
    const age_sec = Math.round(age / 1000);
    if (device && device.connection_status === "offline") return { state: "offline", age_sec };
    if (age > config.delayedReadingAfterMs) return { state: "stale", age_sec };
    const delayedLatest =
      patient.latest_measured_at && Date.parse(patient.latest_received_at) - Date.parse(patient.latest_measured_at) > config.delayedReadingAfterMs;
    return { state: delayedLatest ? "delayed" : "live", age_sec };
  }

  return {
    freshness,
    async summary(patient) {
      const device = patient.assigned_device_id ? await store.devices.get(patient.assigned_device_id) : null;
      const latest = patient.latest_reading_id ? await store.readings.get(patient.patient_id, patient.latest_reading_id) : null;
      const openAlerts = await store.alerts.list({ patient_ids: [patient.patient_id], status: ["active", "acknowledged"] });
      return {
        patient,
        device,
        latest_reading: latest,
        freshness: freshness(patient, device),
        open_alerts: openAlerts,
        generated_at: new Date().toISOString(),
      };
    },
  };
}
