import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { loadConfig } from "../config/environment.js";
import { createMemoryStore } from "../repositories/memory/index.js";
import { createApp } from "../app.js";
import { seedDemo } from "../utils/demo-seed.js";
import { fakeProvider, packet } from "./helpers.js";

test("Device Lifecycle and ESP32 Integration Sequence", async (t) => {
  // Step 1: Start the backend and initialize the demo device
  const config = loadConfig({
    NODE_ENV: "test",
    AUTH_MODE: "dev",
    DATA_STORE: "memory",
    RATE_LIMIT_DEVICE_PER_MIN: "10000",
    RATE_LIMIT_STAFF_PER_MIN: "10000",
    DEMO_DEVICE_SECRET: "demo_dev_001_secret_key_12345",
  });
  const store = createMemoryStore();
  const provider = fakeProvider();
  const { app, services } = createApp({
    config,
    store,
    notificationProvider: provider,
    notificationRetry: { attempts: 2, baseMs: 1 },
  });

  const seeded = await seedDemo({ store, services, config });
  const api = request(app);

  let startupAuth = "";

  await t.test("Step 1 & 2: Backend started with demo device and startup credential initialized", async () => {
    assert.ok(seeded.deviceAuthorization, "Seeded demo device authorization must be present");
    assert.equal(
      seeded.deviceAuthorization,
      "Device dev_001:demo_dev_001_secret_key_12345",
      "Startup credential matches expected demo secret"
    );
    startupAuth = seeded.deviceAuthorization;

    // Verify demo device dev_001 exists and is assigned to patient_001
    const dev = await store.devices.get("dev_001");
    assert.ok(dev, "dev_001 must exist in device store");
    assert.equal(dev.assigned_patient_id, "patient_001");

    // Verify stored credential exists and is not revoked
    const cred = await store.credentials.get("dev_001");
    assert.ok(cred, "Credential for dev_001 must exist");
    assert.equal(cred.revoked, false);
  });

  await t.test("Step 3: Upload the first reading using the startup credential", async () => {
    const reading1 = packet({
      sequence_number: 1,
      message_id: "dev_001-00000001",
      device_id: "dev_001",
      patient_id: "patient_001",
      ppg: { heart_rate_bpm: 72, spo2_percent: 98, contact_valid: true, algorithm_status: "valid" },
    });

    const res = await api
      .post("/api/v1/device/readings")
      .set("Authorization", startupAuth)
      .send(reading1);

    assert.equal(res.status, 201, "First reading must return 201 Created");
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.stored, true);
    assert.equal(res.body.data.duplicate, false);
    assert.equal(res.body.data.message_id, "dev_001-00000001");
  });

  await t.test("Step 4: Upload at least five additional readings using the same credential", async () => {
    for (let seq = 2; seq <= 6; seq++) {
      const msgId = `dev_001-${String(seq).padStart(8, "0")}`;
      const r = packet({
        sequence_number: seq,
        message_id: msgId,
        device_id: "dev_001",
        patient_id: "patient_001",
        ppg: { heart_rate_bpm: 70 + seq, spo2_percent: 98, contact_valid: true, algorithm_status: "valid" },
      });

      const res = await api
        .post("/api/v1/device/readings")
        .set("Authorization", startupAuth)
        .send(r);

      assert.equal(res.status, 201, `Reading seq=${seq} must return 201 Created`);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.stored, true);
      assert.equal(res.body.data.duplicate, false);
    }

    // Verify duplicate reading is handled idempotently with 200 OK
    const duplicateRes = await api
      .post("/api/v1/device/readings")
      .set("Authorization", startupAuth)
      .send(
        packet({
          sequence_number: 3,
          message_id: "dev_001-00000003",
          device_id: "dev_001",
          patient_id: "patient_001",
        })
      );

    assert.equal(duplicateRes.status, 200, "Duplicate reading must return 200 OK");
    assert.equal(duplicateRes.body.success, true);
    assert.equal(duplicateRes.body.data.stored, false);
    assert.equal(duplicateRes.body.data.duplicate, true);
  });

  await t.test("Step 5: Send a heartbeat", async () => {
    const res = await api
      .post("/api/v1/device/heartbeat")
      .set("Authorization", startupAuth)
      .send({
        device_id: "dev_001",
        sent_at: new Date().toISOString(),
        firmware_version: "1.0.0",
        battery_percent: 92,
        wifi_rssi: -65,
      });

    assert.equal(res.status, 200, "Heartbeat must return 200 OK");
    assert.equal(res.body.success, true);
    assert.ok(res.body.data.received_at);
    assert.ok(res.body.data.offline_after_sec > 0);

    const dev = await store.devices.get("dev_001");
    assert.equal(dev.connection_status, "online");
    assert.equal(dev.battery_percent, 92);
  });

  await t.test("Step 6: Retrieve device configuration", async () => {
    const res = await api
      .get("/api/v1/device/config")
      .set("Authorization", startupAuth);

    assert.equal(res.status, 200, "Device config must return 200 OK");
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.device_id, "dev_001");
    assert.equal(res.body.data.assigned, true);
    assert.ok(res.body.data.heartbeat_interval_sec > 0);
  });

  await t.test("Step 7: Submit a device event", async () => {
    const res = await api
      .post("/api/v1/device/events")
      .set("Authorization", startupAuth)
      .send({
        device_id: "dev_001",
        event_id: "evt_001",
        occurred_at: new Date().toISOString(),
        type: "sensor_fault",
        sensor: "ppg",
        detail: "Optical sensor disconnected momentarily",
      });

    assert.equal(res.status, 201, "Device event must return 201 Created");
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.recorded, true);
  });

  await t.test("Step 8: Confirm that authentication still works after all operations", async () => {
    const finalReading = packet({
      sequence_number: 7,
      message_id: "dev_001-00000007",
      device_id: "dev_001",
      patient_id: "patient_001",
      ppg: { heart_rate_bpm: 75, spo2_percent: 99, contact_valid: true, algorithm_status: "valid" },
    });

    const res = await api
      .post("/api/v1/device/readings")
      .set("Authorization", startupAuth)
      .send(finalReading);

    assert.equal(res.status, 201, "Authentication must still work after all operations");
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.stored, true);
  });

  await t.test("Step 9: Confirm that an invalid credential returns 401", async () => {
    // 9a: Invalid secret in Device scheme
    const res1 = await api
      .post("/api/v1/device/readings")
      .set("Authorization", "Device dev_001:wrong_secret_12345678")
      .send(
        packet({
          sequence_number: 8,
          message_id: "dev_001-00000008",
        })
      );

    assert.equal(res1.status, 401, "Invalid secret must return 401");
    assert.equal(res1.body.success, false);
    assert.equal(res1.body.error.code, "DEVICE_UNAUTHENTICATED");

    // 9b: Unknown device ID
    const res2 = await api
      .post("/api/v1/device/readings")
      .set("Authorization", "Device dev_999:demo_dev_001_secret_key_12345")
      .send(
        packet({
          sequence_number: 9,
          message_id: "dev_001-00000009",
        })
      );

    assert.equal(res2.status, 401, "Unknown device must return 401");
    assert.equal(res2.body.success, false);

    // 9c: Missing credential header
    const res3 = await api
      .post("/api/v1/device/readings")
      .send(
        packet({
          sequence_number: 10,
          message_id: "dev_001-00000010",
        })
      );

    assert.equal(res3.status, 401, "Missing credential must return 401");
    assert.equal(res3.body.success, false);
  });

  await t.test("Step 10: Confirm that a revoked credential returns 401", async () => {
    // Admin revokes the credential for dev_001
    await services.devices.revokeCredential("dev_001", { user_id: "demo_admin" });

    const cred = await store.credentials.get("dev_001");
    assert.equal(cred.revoked, true, "Credential must be marked revoked");

    // Attempt request with original startup credential
    const res = await api
      .post("/api/v1/device/readings")
      .set("Authorization", startupAuth)
      .send(
        packet({
          sequence_number: 11,
          message_id: "dev_001-00000011",
        })
      );

    assert.equal(res.status, 401, "Revoked credential must return 401");
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, "DEVICE_UNAUTHENTICATED");
    assert.match(res.body.error.message, /revoked/i);
  });
});
