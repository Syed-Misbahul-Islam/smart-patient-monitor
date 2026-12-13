import { ok } from "../utils/respond.js";

/** Device-facing endpoints (ESP32). */
export const deviceController = ({ readings, devices, config }) => ({
  async ingest(req, res) {
    const result = await readings.ingestDevicePacket(req.device, req.valid.body);
    // 201 for a new reading, 200 for an idempotent replay of one already stored.
    return ok(res, result, result.stored ? 201 : 200);
  },
  async heartbeat(req, res) {
    if (req.valid.body.device_id !== req.device.device_id)
      return res.status(403).json({ success: false, error: { code: "DEVICE_ID_MISMATCH", message: "device_id does not match the authenticated device." } });
    return ok(res, await devices.heartbeat(req.device, req.valid.body));
  },
  async config(req, res) {
    // Only what the device is permitted to know. No secrets, no patient details.
    return ok(res, {
      device_id: req.device.device_id,
      accepted_schema_versions: [1],
      assigned: !!req.device.assigned_patient_id,
      heartbeat_interval_sec: Math.max(10, Math.floor(config.deviceOfflineAfterMs / 1000 / 4)),
      offline_after_sec: config.deviceOfflineAfterMs / 1000,
      server_time: new Date().toISOString(),
    });
  },
  async event(req, res) {
    if (req.valid.body.device_id !== req.device.device_id)
      return res.status(403).json({ success: false, error: { code: "DEVICE_ID_MISMATCH", message: "device_id does not match the authenticated device." } });
    const r = await devices.recordEvent(req.device, req.valid.body);
    return ok(res, { recorded: true, alert_id: r.alert?.alert_id ?? null }, 201);
  },
});
