import { DEFAULT_ESCALATION_CONFIG, DEFAULT_RULES_CONFIG } from "../services/alert-rules.js";
import { sha256 } from "./ids.js";

/**
 * SYNTHETIC demo data: staff user documents, two patients, demo alert rules and one device.
 * Returns the device's Authorization header value when the device is newly created (shown once).
 */
export async function seedDemo({ store, services, config, uids = {} }) {
  const now = new Date().toISOString();
  const admin = { user_id: uids.admin ?? "demo_admin" };
  const nurse = uids.nurse ?? "demo_nurse";
  const doctor = uids.doctor ?? "demo_doctor";
  const log = [];

  for (const u of [
    { user_id: admin.user_id, display_name: "Demo Admin", email: "admin@example.invalid", role: "admin" },
    { user_id: nurse, display_name: "Demo Nurse", email: "nurse@example.invalid", role: "nurse" },
    { user_id: doctor, display_name: "Demo Doctor", email: "doctor@example.invalid", role: "doctor" },
  ]) {
    const created = await store.users.create({ ...u, active: true, notification_tokens: [], created_at: now, synthetic: true });
    log.push(`user ${u.user_id} ${created ? "created" : "exists"}`);
  }
  for (const [id, room] of [
    ["patient_001", "A-12"],
    ["patient_002", "A-14"],
  ]) {
    const created = await store.patients.create({
      patient_id: id,
      display_name: `Synthetic patient ${id.slice(-3)}`,
      ward: "Ward A",
      room,
      monitoring_status: "active",
      assigned_device_id: null,
      assigned_nurse_ids: [nurse],
      assigned_doctor_ids: [doctor],
      latest_reading_id: null,
      latest_measured_at: null,
      latest_received_at: null,
      created_at: now,
      updated_at: now,
      synthetic: true,
    });
    log.push(`patient ${id} ${created ? "created" : "exists"}`);
  }
  if (!(await store.config.get("alert_rules"))) await store.config.set("alert_rules", DEFAULT_RULES_CONFIG);
  if (!(await store.config.get("escalation"))) await store.config.set("escalation", DEFAULT_ESCALATION_CONFIG);

  const demoSecret =
    process.env.ESP32_DEVICE_SECRET ||
    process.env.DEMO_DEVICE_SECRET ||
    config?.esp32DeviceSecret ||
    config?.demoDeviceSecret ||
    "demo_dev_001_secret_key_12345";
  const deviceAuthorization = `Device dev_001:${demoSecret}`;

  let dev = await store.devices.get("dev_001");
  if (!dev) {
    dev = {
      device_id: "dev_001",
      device_type: "patient_monitor",
      assigned_patient_id: "patient_001",
      active: true,
      connection_status: "unknown",
      last_seen_at: null,
      firmware_version: "1.0.0",
      last_sequence_number: null,
      device_status: "ok",
      created_at: now,
      updated_at: now,
      synthetic: true,
    };
    await store.devices.create(dev);
    await store.patients.update("patient_001", { assigned_device_id: "dev_001", updated_at: now });
    log.push("device dev_001 registered and assigned to patient_001");
  } else {
    if (!dev.assigned_patient_id) {
      await store.devices.update("dev_001", { assigned_patient_id: "patient_001", updated_at: now });
      await store.patients.update("patient_001", { assigned_device_id: "dev_001", updated_at: now });
    }
    log.push("device dev_001 exists and is assigned to patient_001");
  }

  // Ensure dev_001 has a valid, unrevoked credential stored in the credential repository
  // matching the fixed development secret across backend restarts
  const cred = await store.credentials.get("dev_001");
  const expectedHash = sha256(demoSecret);
  if (!cred || cred.revoked || cred.secret_hash !== expectedHash || store.kind === "memory") {
    await store.credentials.set("dev_001", {
      device_id: "dev_001",
      secret_hash: expectedHash,
      revoked: false,
      created_at: now,
      created_by: admin.user_id,
    });
    log.push("device dev_001 credential initialized with configured development secret");
  }

  return { log, deviceAuthorization, users: { admin: admin.user_id, nurse, doctor } };
}
