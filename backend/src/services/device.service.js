import { conflict, notFound } from "../utils/errors.js";
import { newDeviceSecret, randomId, sha256, timingSafeEqualHex } from "../utils/ids.js";

/**
 * Devices: registration with unique, revocable per-device credentials; one device ↔ one patient at a
 * time with assignment history; heartbeats; firmware fault events; and the offline sweeper.
 * Secrets are returned once at creation/rotation and only their SHA-256 hash is stored, in a private
 * collection separate from the device document.
 */
export function createDeviceService({ store, alertEngine, activity, config }) {
  async function issueCredential(deviceId, actorId) {
    const secret = newDeviceSecret();
    await store.credentials.set(deviceId, {
      device_id: deviceId,
      secret_hash: sha256(secret),
      revoked: false,
      created_at: new Date().toISOString(),
      created_by: actorId,
    });
    return secret;
  }

  return {
    /** Returns { success: true, device } or { success: false, reason } */
    async authenticateDetail(deviceId, secret) {
      if (!deviceId || !secret) {
        return { success: false, reason: "missing_credential", device: null };
      }
      const device = await store.devices.get(deviceId);
      if (!device) {
        return { success: false, reason: "unknown_device", device: null };
      }
      const cred = await store.credentials.get(deviceId);
      if (!cred) {
        return { success: false, reason: "missing_credential", device: null };
      }
      if (cred.revoked) {
        return { success: false, reason: "revoked_credential", device: null };
      }
      if (!timingSafeEqualHex(sha256(secret), cred.secret_hash)) {
        return { success: false, reason: "invalid_secret", device: null };
      }
      return { success: true, reason: null, device };
    },

    /** Returns the device for a valid, unrevoked credential, else null. */
    async authenticate(deviceId, secret) {
      const res = await this.authenticateDetail(deviceId, secret);
      return res.success ? res.device : null;
    },

    async get(deviceId) {
      return store.devices.get(deviceId);
    },

    async status(deviceId) {
      const d = await store.devices.get(deviceId);
      if (!d) return null;
      const now = Date.now();
      const lastSeenMs = d.last_seen_at ? Date.parse(d.last_seen_at) : null;
      const isOnline = lastSeenMs && (now - lastSeenMs <= config.deviceOfflineAfterMs) && d.connection_status !== "offline";
      const connStatus = isOnline ? "online" : (d.last_seen_at ? "offline" : (d.connection_status ?? "unknown"));
      return {
        deviceId: d.device_id,
        device_id: d.device_id,
        patientId: d.assigned_patient_id ?? null,
        assigned_patient_id: d.assigned_patient_id ?? null,
        deviceType: d.device_type ?? null,
        device_type: d.device_type ?? null,
        connectionStatus: connStatus,
        connection_status: connStatus,
        lastSeenAt: d.last_seen_at ?? null,
        last_seen_at: d.last_seen_at ?? null,
        lastReadingAt: d.last_reading_at ?? d.last_seen_at ?? null,
        last_reading_at: d.last_reading_at ?? d.last_seen_at ?? null,
        firmwareVersion: d.firmware_version ?? null,
        firmware_version: d.firmware_version ?? null,
        deviceStatus: d.device_status ?? "ok",
        device_status: d.device_status ?? "ok",
        active: d.active ?? true,
        batteryPercent: d.battery_percent ?? null,
        battery_percent: d.battery_percent ?? null,
      };
    },

    async register(input, actor) {
      const now = new Date().toISOString();
      const device = {
        device_id: input.device_id,
        device_type: input.device_type,
        assigned_patient_id: null,
        active: true,
        connection_status: "unknown",
        last_seen_at: null,
        firmware_version: input.firmware_version ?? null,
        last_sequence_number: null,
        device_status: null,
        created_at: now,
        updated_at: now,
      };
      const created = await store.devices.create(device);
      if (!created) throw conflict("DEVICE_EXISTS", "A device with this ID already exists.");
      const secret = await issueCredential(device.device_id, actor.user_id);
      await activity.log({ action: "device.registered", device_id: device.device_id, by: actor.user_id });
      return { device, secret };
    },

    async rotateCredential(deviceId, actor) {
      if (!(await store.devices.get(deviceId))) throw notFound("Device");
      const secret = await issueCredential(deviceId, actor.user_id);
      await activity.log({ action: "device.credential_rotated", device_id: deviceId, by: actor.user_id });
      return secret;
    },

    async revokeCredential(deviceId, actor) {
      const cred = await store.credentials.get(deviceId);
      if (!cred) throw notFound("Device credential");
      await store.credentials.set(deviceId, { ...cred, revoked: true, revoked_at: new Date().toISOString(), revoked_by: actor.user_id });
      await activity.log({ action: "device.credential_revoked", device_id: deviceId, by: actor.user_id });
    },

    /** Assign (or unassign with null). Enforces one device per patient and one patient per device. */
    async assign(deviceId, patientId, actor, reason) {
      const device = await store.devices.get(deviceId);
      if (!device) throw notFound("Device");
      const now = new Date().toISOString();
      if (patientId) {
        const patient = await store.patients.get(patientId);
        if (!patient) throw notFound("Patient");
        if (patient.assigned_device_id && patient.assigned_device_id !== deviceId) {
          await store.devices.update(patient.assigned_device_id, { assigned_patient_id: null, updated_at: now });
        }
        await store.patients.update(patientId, { assigned_device_id: deviceId, updated_at: now });
      }
      if (device.assigned_patient_id && device.assigned_patient_id !== patientId) {
        await store.patients.update(device.assigned_patient_id, { assigned_device_id: null, updated_at: now });
      }
      const updated = await store.devices.update(deviceId, { assigned_patient_id: patientId, updated_at: now });
      await store.assignments.create({
        assignment_id: randomId("asg"),
        kind: "device",
        device_id: deviceId,
        patient_id: patientId,
        previous_patient_id: device.assigned_patient_id ?? null,
        reason: reason ?? null,
        active: true,
        created_at: now,
        created_by: actor.user_id,
      });
      await activity.log({ action: "device.assigned", device_id: deviceId, patient_id: patientId, by: actor.user_id });
      return updated;
    },

    async heartbeat(device, hb, receivedAt = new Date()) {
      const at = receivedAt.toISOString();
      await store.devices.touch(device.device_id, {
        seen_at: at,
        connection_status: "online",
        device_status: hb.device_status,
        ...(hb.firmware_version ? { firmware_version: hb.firmware_version } : {}),
        ...(hb.battery_percent != null ? { battery_percent: hb.battery_percent } : {}),
        ...(hb.wifi_rssi != null ? { wifi_rssi: hb.wifi_rssi } : {}),
        ...(hb.queued_messages != null ? { queued_messages: hb.queued_messages } : {}),
        updated_at: at,
      });
      return { received_at: at, offline_after_sec: config.deviceOfflineAfterMs / 1000 };
    },

    /** Firmware/ESP32 events. Never silently discard: queue overflows and drops become alerts. */
    async recordEvent(device, ev) {
      const now = new Date().toISOString();
      await activity.log({ action: `device.event.${ev.type}`, device_id: device.device_id, event_id: ev.event_id, sensor: ev.sensor ?? null, dropped: ev.dropped_messages ?? null });
      const kind =
        ev.type === "sensor_fault" || ev.type === "sensor_disconnected"
          ? "sensor_fault"
          : ev.type === "communication_failure" || ev.type === "queue_overflow"
            ? "communication_failure"
            : null;
      if (!kind) return { alert: null };
      const message =
        kind === "sensor_fault"
          ? `Firmware reported ${ev.type.replace("_", " ")}${ev.sensor ? ` (${ev.sensor})` : ""}.`
          : ev.type === "queue_overflow"
            ? `Device queue overflow: ${ev.dropped_messages ?? "unknown number of"} readings were dropped.`
            : "Device reported repeated communication failures.";
      const res = await alertEngine.raiseDeviceAlert(kind, { device, message, now });
      return { alert: res?.alert ?? null };
    },

    /**
     * Mark devices offline when nothing (reading or heartbeat) arrived within the timeout, and raise a
     * device_offline alert. "Offline" here means the server has not heard from the device — it does not
     * distinguish Wi-Fi loss from backend reachability; the device's own events can.
     */
    async sweepOffline(now = new Date()) {
      const cutoff = new Date(now.getTime() - config.deviceOfflineAfterMs).toISOString();
      const changed = [];
      for (const d of await store.devices.list()) {
        if (!d.active || !d.last_seen_at || d.connection_status === "offline") continue;
        if (d.last_seen_at >= cutoff) continue;
        const updated = await store.devices.update(d.device_id, { connection_status: "offline", updated_at: now.toISOString() });
        await activity.log({ action: "device.offline", device_id: d.device_id });
        await alertEngine.raiseDeviceAlert("device_offline", {
          device: updated,
          message: `No data from the device since ${d.last_seen_at}.`,
          now: now.toISOString(),
        });
        changed.push(d.device_id);
      }
      return changed;
    },
  };
}
