/**
 * Quality interpretation shared by ingestion and the alert engine. Values produced by STM32 firmware
 * are preserved as-is; these helpers only decide whether a value may be used for physiological rules.
 */
const POOR_ATTACHMENT = new Set(["poor", "no_contact", "loose"]);

export function ppgValid(r) {
  const p = r.ppg;
  if (!p) return false;
  if (p.contact_valid === false) return false;
  if (r.attachment && (POOR_ATTACHMENT.has(r.attachment.attachment_quality) || r.attachment.attachment_valid === false)) return false;
  if (r.source === "legacy") return p.contact_valid === true; // legacy payload has no algorithm status
  return p.algorithm_status === "valid";
}

export function temperatureValid(r) {
  return !!r.temperature && r.temperature.sensor_status === "valid" && r.temperature.temperature_c != null;
}

export function poorContact(r) {
  if (r.attachment && (POOR_ATTACHMENT.has(r.attachment.attachment_quality) || r.attachment.attachment_valid === false)) return true;
  return r.ppg?.contact_valid === false;
}

export function ppgInvalid(r) {
  const s = r.ppg?.algorithm_status;
  return s === "insufficient_signal" || s === "motion_corrupted" || s === "fault";
}

export function sensorFaults(r) {
  const out = [];
  if (r.device_status === "fault") out.push("device");
  for (const k of ["temperature", "motion", "attachment"]) {
    const st = r[k]?.sensor_status;
    if (st === "fault" || st === "disconnected") out.push(k);
  }
  if (r.ppg?.algorithm_status === "fault") out.push("ppg");
  return out;
}

export function get(obj, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
