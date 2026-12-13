import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { loadConfig } from "../config/environment.js";
import { createMemoryStore } from "../repositories/memory/index.js";
import { createApp } from "../app.js";
import { seedDemo } from "../utils/demo-seed.js";
import { fakeProvider, packet } from "./helpers.js";

test("Persistent ESP32 Device Authentication across Backend Restarts", async (t) => {
  const FIXED_SECRET = "persistent_dev_secret_987654321";
  const EXPECTED_AUTH = `Device dev_001:${FIXED_SECRET}`;

  const envConfig = {
    NODE_ENV: "test",
    AUTH_MODE: "dev",
    DATA_STORE: "memory",
    RATE_LIMIT_DEVICE_PER_MIN: "10000",
    RATE_LIMIT_STAFF_PER_MIN: "10000",
    ESP32_DEVICE_SECRET: FIXED_SECRET,
  };

  // --- Session 1: Initial Backend Startup ---
  let config1 = loadConfig(envConfig);
  let store1 = createMemoryStore();
  let provider1 = fakeProvider();
  let { app: app1, services: services1 } = createApp({
    config: config1,
    store: store1,
    notificationProvider: provider1,
    notificationRetry: { attempts: 2, baseMs: 1 },
  });

  const seeded1 = await seedDemo({ store: store1, services: services1, config: config1 });
  let api1 = request(app1);

  await t.test("Backend Session 1: Initializes demo device dev_001 with configured fixed secret", async () => {
    assert.equal(
      seeded1.deviceAuthorization,
      EXPECTED_AUTH,
      "Seeded device authorization must match configured ESP32_DEVICE_SECRET"
    );

    const dev = await store1.devices.get("dev_001");
    assert.ok(dev, "dev_001 must exist in device repository");
    assert.equal(dev.device_id, "dev_001");
    assert.equal(dev.assigned_patient_id, "patient_001");

    const cred = await store1.credentials.get("dev_001");
    assert.ok(cred, "Credential record must exist in credential repository");
    assert.equal(cred.revoked, false);
  });

  await t.test("Backend Session 1: Authenticates and ingests readings before restart", async () => {
    const reading1 = packet({
      sequence_number: 101,
      message_id: "dev_001-00000101",
      device_id: "dev_001",
      patient_id: "patient_001",
      ppg: { heart_rate_bpm: 74, spo2_percent: 98, contact_valid: true, algorithm_status: "valid" },
    });

    const res = await api1
      .post("/api/v1/device/readings")
      .set("Authorization", EXPECTED_AUTH)
      .send(reading1);

    assert.equal(res.status, 201, "Reading must be accepted and stored");
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.stored, true);

    const hbRes = await api1
      .post("/api/v1/device/heartbeat")
      .set("Authorization", EXPECTED_AUTH)
      .send({
        device_id: "dev_001",
        sent_at: new Date().toISOString(),
        firmware_version: "1.0.0",
        battery_percent: 95,
        wifi_rssi: -58,
      });

    assert.equal(hbRes.status, 200, "Heartbeat must be accepted");
    assert.equal(hbRes.body.success, true);
  });

  // --- Session 2: Backend Restart (Simulating fresh process startup with new memory store) ---
  let config2 = loadConfig(envConfig);
  let store2 = createMemoryStore();
  let provider2 = fakeProvider();
  let { app: app2, services: services2 } = createApp({
    config: config2,
    store: store2,
    notificationProvider: provider2,
    notificationRetry: { attempts: 2, baseMs: 1 },
  });

  const seeded2 = await seedDemo({ store: store2, services: services2, config: config2 });
  let api2 = request(app2);

  await t.test("Backend Session 2 (After Restart): Generates exact same credential", async () => {
    assert.equal(
      seeded2.deviceAuthorization,
      EXPECTED_AUTH,
      "Device authorization after restart must be identical to session 1"
    );
  });

  await t.test("Backend Session 2 (After Restart): Same credential authenticates readings successfully", async () => {
    const reading2 = packet({
      sequence_number: 102,
      message_id: "dev_001-00000102",
      device_id: "dev_001",
      patient_id: "patient_001",
      ppg: { heart_rate_bpm: 76, spo2_percent: 99, contact_valid: true, algorithm_status: "valid" },
    });

    // Device uses the EXACT SAME stored authentication header without any firmware change
    const res = await api2
      .post("/api/v1/device/readings")
      .set("Authorization", EXPECTED_AUTH)
      .send(reading2);

    assert.equal(res.status, 201, "Reading after backend restart must succeed with same credential");
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.stored, true);
    assert.equal(res.body.data.message_id, "dev_001-00000102");

    // Verify config retrieval works
    const cfgRes = await api2
      .get("/api/v1/device/config")
      .set("Authorization", EXPECTED_AUTH);

    assert.equal(cfgRes.status, 200, "Device config retrieval must succeed after restart");
    assert.equal(cfgRes.body.data.device_id, "dev_001");
    assert.equal(cfgRes.body.data.assigned, true);
  });

  await t.test("Backend Session 2 (After Restart): Wrong credential is still rejected with 401", async () => {
    const res = await api2
      .post("/api/v1/device/readings")
      .set("Authorization", "Device dev_001:wrong_restart_secret_123456")
      .send(
        packet({
          sequence_number: 103,
          message_id: "dev_001-00000103",
        })
      );

    assert.equal(res.status, 401, "Invalid secret must return 401");
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, "DEVICE_UNAUTHENTICATED");
  });
});

