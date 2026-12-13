import request from "supertest";
import { loadConfig } from "../config/environment.js";
import { createMemoryStore } from "../repositories/memory/index.js";
import { createApp } from "../app.js";

/** Fake notification provider: records sends; can be switched to fail. */
export function fakeProvider() {
  const sent = [];
  return {
    name: "fake",
    mode: "ok",
    sent,
    async send({ user, notification }) {
      if (this.mode === "fail") return { status: "failed", failure_reason: "fake_failure" };
      if (this.mode === "throw") throw new Error("provider exploded");
      sent.push({ to: user.user_id, title: notification.title, body: notification.body, link: notification.link });
      return { status: "sent", provider_message_id: `fake-${sent.length}` };
    },
  };
}

export async function setup(envOverrides = {}) {
  const config = loadConfig({
    NODE_ENV: "test",
    AUTH_MODE: "dev",
    DATA_STORE: "memory",
    RATE_LIMIT_DEVICE_PER_MIN: "10000",
    RATE_LIMIT_STAFF_PER_MIN: "10000",
    ...envOverrides,
  });
  // TEST_STORE=firestore runs the same suite against the Firestore emulator (FIRESTORE_EMULATOR_HOST).
  let store;
  if (process.env.TEST_STORE === "firestore") {
    const project = process.env.GCLOUD_PROJECT ?? "demo-spm";
    await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: "DELETE" });
    const { createFirestoreStore } = await import("../repositories/firestore/index.js");
    store = createFirestoreStore({ firebaseProjectId: project });
  } else {
    store = createMemoryStore();
  }
  const provider = fakeProvider();
  const { app, services } = createApp({ config, store, notificationProvider: provider, notificationRetry: { attempts: 2, baseMs: 1 } });

  const now = new Date().toISOString();
  const users = [
    { user_id: "admin_1", display_name: "Demo Admin", email: "admin@example.invalid", role: "admin" },
    { user_id: "nurse_1", display_name: "Demo Nurse", email: "nurse1@example.invalid", role: "nurse" },
    { user_id: "nurse_2", display_name: "Other Nurse", email: "nurse2@example.invalid", role: "nurse" },
    { user_id: "doctor_1", display_name: "Demo Doctor", email: "doctor@example.invalid", role: "doctor" },
  ];
  for (const u of users) await store.users.create({ ...u, active: true, notification_tokens: [], created_at: now });
  for (const id of ["patient_001", "patient_002"]) {
    await store.patients.create({
      patient_id: id,
      display_name: `Synthetic ${id}`,
      ward: "Ward A",
      room: id === "patient_001" ? "A-12" : "A-14",
      monitoring_status: "active",
      assigned_device_id: null,
      assigned_nurse_ids: id === "patient_001" ? ["nurse_1"] : ["nurse_2"],
      assigned_doctor_ids: id === "patient_001" ? ["doctor_1"] : [],
      created_at: now,
    });
  }
  const admin = users[0];
  const d1 = await services.devices.register({ device_id: "dev_001", device_type: "patient_monitor" }, admin);
  await services.devices.assign("dev_001", "patient_001", admin);
  const d2 = await services.devices.register({ device_id: "dev_002", device_type: "patient_monitor" }, admin);
  await services.devices.assign("dev_002", "patient_002", admin);

  const api = request(app);
  const as = (userId) => ({ Authorization: `Bearer dev:${userId}` });
  const dev = (id = "dev_001", secret = d1.secret) => ({ Authorization: `Device ${id}:${secret}` });
  return { app, api, store, services, provider, as, dev, secrets: { dev_001: d1.secret, dev_002: d2.secret }, config };
}

let seq = 0;
/** A valid packet; override any field. */
export function packet(over = {}) {
  seq += 1;
  const base = {
    schema_version: 1,
    message_id: `dev_001-${String(seq).padStart(8, "0")}`,
    sequence_number: seq,
    device_id: "dev_001",
    patient_id: "patient_001",
    measured_at: new Date().toISOString(),
    firmware_version: "0.1.0",
    ppg: { heart_rate_bpm: 78, spo2_percent: 97, signal_quality: "good", contact_valid: true, algorithm_status: "valid" },
    temperature: { temperature_c: 33.9, sensor_status: "valid", site: "skin_surface" },
    motion: { accel_x: 0.02, accel_y: 0.11, accel_z: 9.72, fall_event: false, motion_state: "stationary" },
    attachment: { pressure_raw: 612, attachment_quality: "good", attachment_valid: true },
    device_status: "ok",
  };
  const merged = { ...base, ...over };
  for (const k of ["ppg", "temperature", "motion", "attachment"]) {
    if (over[k] && typeof over[k] === "object") merged[k] = { ...base[k], ...over[k] };
  }
  return merged;
}
