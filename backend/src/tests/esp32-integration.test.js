import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.js";

describe("ESP32 ingestion and specification compliance", () => {
  test("ESP32 posts valid reading to POST /api/readings with device auth", async () => {
    const { api, dev, store } = await setup();
    const payload = {
      deviceId: "dev_001",
      patientId: "patient_001",
      source: "esp32",
      mode: "live",
      sequence: 1042,
      hr: 60,
      spo2_x10: 942,
      spo2Valid: true,
      ppgSignalValid: true,
      contactQuality: "good",
      temperatureC: null,
      fallDetected: false,
      deviceUptimeMs: 523000,
      firmwareVersion: "1.0.0",
    };

    const r = await api.post("/api/readings").set(dev()).send(payload);
    assert.equal(r.status, 201);
    assert.equal(r.body.success, true);
    assert.ok(r.body.readingId);
    assert.ok(r.body.receivedAt);

    // Verify stored reading document in Firestore / store
    const stored = await store.readings.get("patient_001", r.body.readingId);
    assert.ok(stored, "reading was stored");
    assert.equal(stored.source, "esp32");
    assert.equal(stored.mode, "live");
    assert.equal(stored.isSimulated, false);
    assert.equal(stored.hr, 60);
    assert.equal(stored.spo2_x10, 942);
    assert.equal(stored.spo2, 94.2);
    assert.equal(stored.spo2Valid, true);
    assert.equal(stored.ppgSignalValid, true);

    // Verify patient's latest live reading pointer was updated
    const patient = await store.patients.get("patient_001");
    assert.equal(patient.latest_live_reading_id, r.body.readingId);
    assert.equal(patient.latest_reading_id, r.body.readingId);
  });

  test("ESP32 ingestion rejects unauthenticated requests when source=esp32", async () => {
    const { api } = await setup();
    const payload = {
      deviceId: "dev_001",
      patientId: "patient_001",
      source: "esp32",
      mode: "live",
      hr: 65,
      spo2_x10: 980,
    };
    const r = await api.post("/api/readings").send(payload);
    assert.equal(r.status, 401);
  });

  test("ESP32 ingestion rejects mismatched patient assignment", async () => {
    const { api, dev } = await setup();
    // dev_001 is assigned to patient_001
    const payload = {
      deviceId: "dev_001",
      patientId: "patient_002",
      source: "esp32",
      mode: "live",
      hr: 65,
      spo2_x10: 980,
    };
    const r = await api.post("/api/readings").set(dev()).send(payload);
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "DEVICE_PATIENT_MISMATCH");
  });

  test("ESP32 dedicated route POST /api/devices/:deviceId/readings works", async () => {
    const { api, dev, store } = await setup();
    const payload = {
      source: "esp32",
      mode: "live",
      sequence: 1043,
      hr: 72,
      spo2_x10: 955,
      spo2Valid: true,
      ppgSignalValid: true,
    };
    const r = await api.post("/api/devices/dev_001/readings").set(dev()).send(payload);
    assert.equal(r.status, 201);
    assert.equal(r.body.success, true);
    assert.ok(r.body.readingId);

    const stored = await store.readings.get("patient_001", r.body.readingId);
    assert.equal(stored.hr, 72);
    assert.equal(stored.spo2, 95.5);
  });

  test("ESP32 authenticates with X-API-Key when ESP32_DEVICE_API_KEY is configured", async () => {
    const { api, store } = await setup({ ESP32_DEVICE_API_KEY: "secret_esp32_key_12345" });
    const payload = {
      deviceId: "dev_001",
      source: "esp32",
      mode: "live",
      sequence: 2001,
      hr: 75,
      spo2_x10: 960,
      spo2Valid: true,
      ppgSignalValid: true,
    };
    const r = await api
      .post("/api/devices/dev_001/readings")
      .set("x-api-key", "secret_esp32_key_12345")
      .send(payload);
    assert.equal(r.status, 201);
    assert.equal(r.body.success, true);
  });

  test("Simulated readings and actual ESP32 readings remain strictly separate", async () => {
    const { api, dev, store, as } = await setup();

    // 1. Post a live ESP32 reading
    const liveRes = await api
      .post("/api/readings")
      .set(dev())
      .send({
        deviceId: "dev_001",
        patientId: "patient_001",
        source: "esp32",
        mode: "live",
        hr: 62,
        spo2_x10: 940,
        spo2Valid: true,
        ppgSignalValid: true,
      });
    assert.equal(liveRes.status, 201);
    const liveReadingId = liveRes.body.readingId;

    // 2. Post a simulated / demo reading (simulating the bluff/demo generator)
    const demoRes = await api.post("/api/readings").send({
      patient_id: "patient_001",
      source: "simulation",
      mode: "demo",
      isSimulated: true,
      heart_rate: 99,
      spo2: 99,
      contact_quality: "good",
    });
    assert.equal(demoRes.status, 201);
    const demoReadingId = demoRes.body.readingId;

    // 3. Verify storage separation
    const liveDoc = await store.readings.get("patient_001", liveReadingId);
    const demoDoc = await store.readings.get("patient_001", demoReadingId);
    assert.equal(liveDoc.isSimulated, false);
    assert.equal(liveDoc.source, "esp32");
    assert.equal(demoDoc.isSimulated, true);
    assert.equal(demoDoc.source, "simulation");

    // 4. Verify patient record: demo writes never overwrite latest actual-device reading
    const patient = await store.patients.get("patient_001");
    assert.equal(patient.latest_live_reading_id, liveReadingId);
    assert.equal(patient.latest_demo_reading_id, demoReadingId);
    assert.equal(patient.latest_reading_id, liveReadingId, "live reading remains primary");

    // 5. Verify history queries by source
    const esp32History = await api.get("/api/patients/patient_001/readings?source=esp32").set(as("doctor_1"));
    assert.equal(esp32History.status, 200);
    assert.ok(esp32History.body.data.every((r) => r.source === "esp32" || r.isSimulated === false));

    const simHistory = await api.get("/api/patients/patient_001/readings?source=simulation").set(as("doctor_1"));
    assert.equal(simHistory.status, 200);
    assert.ok(simHistory.body.data.every((r) => r.source === "simulation" || r.isSimulated === true));
  });

  test("Active data source selection GET and PATCH /api/config/data-source", async () => {
    const { api, as } = await setup();

    // Default source is simulation
    const r1 = await api.get("/api/config/data-source").set(as("admin_1"));
    assert.equal(r1.status, 200);
    assert.equal(r1.body.data.activeDataSource, "simulation");

    // Admin switches to esp32
    const r2 = await api.patch("/api/config/data-source").set(as("admin_1")).send({ activeDataSource: "esp32" });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.data.activeDataSource, "esp32");

    // Non-admin cannot switch
    const r3 = await api.patch("/api/config/data-source").set(as("nurse_1")).send({ activeDataSource: "simulation" });
    assert.equal(r3.status, 403);

    // Verify GET reflects the change
    const r4 = await api.get("/api/config/data-source").set(as("admin_1"));
    assert.equal(r4.body.data.activeDataSource, "esp32");
  });

  test("GET /api/devices/:deviceId/status returns connection and activity details", async () => {
    const { api, dev, as } = await setup();
    // Send a heartbeat to mark device online
    await api.post("/api/v1/device/heartbeat").set(dev()).send({ device_id: "dev_001" });

    const r = await api.get("/api/devices/dev_001/status").set(as("nurse_1"));
    assert.equal(r.status, 200);
    assert.equal(r.body.data.deviceId, "dev_001");
    assert.equal(r.body.data.connectionStatus, "online");
    assert.equal(r.body.data.patientId, "patient_001");
    assert.ok(r.body.data.lastSeenAt);
  });

  test("Alerts acknowledge and resolve work via PATCH and POST", async () => {
    const { api, as, dev, store } = await setup();
    // Send 2 tachycardia packets to raise an alert
    await api.post("/api/v1/device/readings").set(dev()).send({
      schema_version: 1,
      message_id: "m-alert-1",
      sequence_number: 991,
      device_id: "dev_001",
      measured_at: new Date().toISOString(),
      ppg: { heart_rate_bpm: 145, spo2_percent: 98, contact_valid: true, algorithm_status: "valid" },
      device_status: "ok",
    });
    await api.post("/api/v1/device/readings").set(dev()).send({
      schema_version: 1,
      message_id: "m-alert-2",
      sequence_number: 992,
      device_id: "dev_001",
      measured_at: new Date().toISOString(),
      ppg: { heart_rate_bpm: 148, spo2_percent: 98, contact_valid: true, algorithm_status: "valid" },
      device_status: "ok",
    });

    const open = await store.alerts.findOpen("patient_001", "heart_rate_out_of_range");
    assert.ok(open, "alert was created");

    // Acknowledge via PATCH
    const ackRes = await api.patch(`/api/alerts/${open.alert_id}/acknowledge`).set(as("nurse_1"));
    assert.equal(ackRes.status, 200);
    assert.equal(ackRes.body.data.status, "acknowledged");
    assert.equal(ackRes.body.data.acknowledged_by, "nurse_1");

    // Resolve via PATCH
    const resRes = await api.patch(`/api/alerts/${open.alert_id}/resolve`).set(as("nurse_1")).send({ note: "Patient calmed down" });
    assert.equal(resRes.status, 200);
    assert.equal(resRes.body.data.status, "resolved");
    assert.equal(resRes.body.data.resolved_by, "nurse_1");
  });

  test("Reading history with range returns aggregated bucketed points", async () => {
    const { api, dev, as } = await setup();
    // Post an ESP32 reading
    await api.post("/api/readings").set(dev()).send({
      deviceId: "dev_001",
      patientId: "patient_001",
      source: "esp32",
      mode: "live",
      hr: 75,
      spo2_x10: 970,
      spo2Valid: true,
      ppgSignalValid: true,
    });

    const res = await api.get("/api/patients/patient_001/readings?range=1h&source=esp32").set(as("doctor_1"));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.range, "1h");
    assert.ok(Array.isArray(res.body.data.points));
    assert.ok(res.body.data.points.length > 0);
  });

  test("Live PPG waveform ingestion and streaming endpoint", async () => {
    const { api, dev, as } = await setup();
    const rawPpg = [142050, 142100, 142300, 143500, 144200, 142600, 142200];
    const filteredPpg = [50, 120, 480, 1150, 920, 180, 20];

    // Ingest ESP32 reading with raw and filtered waveforms
    const postRes = await api.post("/api/readings").set(dev()).send({
      deviceId: "dev_001",
      patientId: "patient_001",
      source: "esp32",
      mode: "live",
      sequence: 2001,
      hr: 74,
      spo2_x10: 978,
      spo2Valid: true,
      ppgSignalValid: true,
      contactQuality: "good",
      sample_rate_hz: 50,
      raw_ppg: rawPpg,
      filtered_ppg: filteredPpg,
    });
    assert.equal(postRes.status, 201);

    // Fetch patient waveform
    const waveRes = await api.get("/api/patients/patient_001/waveform?source=live").set(as("nurse_1"));
    assert.equal(waveRes.status, 200);
    assert.equal(waveRes.body.data.live, true);
    assert.equal(waveRes.body.data.status, "streaming");
    assert.equal(waveRes.body.data.patient_id, "patient_001");
    assert.equal(waveRes.body.data.last_sequence, 2001);
    assert.deepEqual(waveRes.body.data.raw_samples, rawPpg);
    assert.deepEqual(waveRes.body.data.filtered_samples, filteredPpg);

    // Fetch device waveform
    const devWaveRes = await api.get("/api/devices/dev_001/waveform").set(as("admin_1"));
    assert.equal(devWaveRes.status, 200);
    assert.equal(devWaveRes.body.data.status, "streaming");
    assert.equal(devWaveRes.body.data.device_id, "dev_001");

    // Rejection of demo query for live waveform
    const demoQueryRes = await api.get("/api/patients/patient_001/waveform?source=demo").set(as("nurse_1"));
    assert.equal(demoQueryRes.status, 400);
    assert.equal(demoQueryRes.body.error.code, "DEMO_WAVEFORM_UNSUPPORTED");

    // No signal for patient without hardware
    const noSigRes = await api.get("/api/patients/patient_002/waveform").set(as("admin_1"));
    assert.equal(noSigRes.status, 200);
    assert.equal(noSigRes.body.data.status, "no_signal");
    assert.deepEqual(noSigRes.body.data.raw_samples, []);
  });

  test("Section 6 nested payload ingestion with motion classification", async () => {
    const { api, dev, as, store } = await setup();
    const packet = {
      device_id: "dev_001",
      packet_id: "dev_001-1042",
      sequence: 1042,
      device_timestamp: new Date().toISOString(),
      source: "LIVE_HARDWARE",
      heart_rate: {
        raw_bpm: null,
        filtered_bpm: 78,
        valid: true,
        signal_quality: "good",
      },
      spo2: {
        percentage: 98,
        valid: true,
        signal_quality: "good",
      },
      motion: {
        state: 2,
        label: "SLIGHT_MOTION",
        accel_x_g: 0.04,
        accel_y_g: -0.01,
        accel_z_g: 0.99,
        accel_magnitude_g: 0.991,
        motion_delta_g: 0.065,
        valid: true,
      },
    };

    const res = await api.post("/api/devices/dev_001/readings").set(dev()).send(packet);
    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.message, "Reading accepted");
    assert.equal(res.body.device_id, "dev_001");
    assert.equal(res.body.sequence, 1042);

    // Verify stored reading
    const stored = await store.readings.get("patient_001", res.body.readingId);
    assert.ok(stored);
    assert.equal(stored.hr, 78);
    assert.equal(stored.raw_hr, null);
    assert.equal(stored.spo2, 98);
    assert.equal(stored.motion.state, 2);
    assert.equal(stored.motion.label, "SLIGHT_MOTION");
    assert.equal(stored.motion.display_state, 2);
    assert.equal(stored.motion.fall_event, false);

    // Verify GET /api/patients/patient_001/live/latest
    const latestRes = await api.get("/api/patients/patient_001/live/latest").set(as("nurse_1"));
    assert.equal(latestRes.status, 200);
    assert.equal(latestRes.body.data.patient_id, "patient_001");
    assert.equal(latestRes.body.data.device_id, "dev_001");
    assert.equal(latestRes.body.data.connection_status, "online");
    assert.equal(latestRes.body.data.status_label, "LIVE");
    assert.equal(latestRes.body.data.heart_rate.filtered_bpm, 78);
    assert.equal(latestRes.body.data.heart_rate.raw_bpm, null);
    assert.equal(latestRes.body.data.spo2.percentage, 98);
    assert.equal(latestRes.body.data.motion.state, 2);
    assert.equal(latestRes.body.data.motion.label, "SLIGHT_MOTION");

    // Verify GET /api/patients/patient_001/live/history
    const histRes = await api.get("/api/patients/patient_001/live/history").set(as("nurse_1"));
    assert.equal(histRes.status, 200);
    assert.ok(Array.isArray(histRes.body.data));
    assert.ok(histRes.body.data.length >= 1);
    assert.equal(histRes.body.data[0].heart_rate.filtered_bpm, 78);
  });

  test("High motion (State 3, delta >= 0.10g) never triggers a fall alert", async () => {
    const { api, dev, store } = await setup();
    const packet = {
      device_id: "dev_001",
      sequence: 1043,
      heart_rate: { filtered_bpm: 82, valid: true },
      spo2: { percentage: 97, valid: true },
      motion: {
        state: 3,
        label: "HIGH_MOTION",
        accel_x_g: 0.15,
        accel_y_g: 0.22,
        accel_z_g: 1.15,
        accel_magnitude_g: 1.18,
        motion_delta_g: 0.18, // >= 0.10g -> State 3 High Motion
        valid: true,
      },
    };

    const res = await api.post("/api/devices/dev_001/readings").set(dev()).send(packet);
    assert.equal(res.status, 201);

    // Verify fall alert was NOT triggered
    const fallAlert = await store.alerts.findOpen("patient_001", "fall_detected");
    assert.equal(fallAlert, null, "High motion must never raise a fall alert");
  });

  test("GET /api/patients/:id/live/latest returns waiting when no live readings exist", async () => {
    const { api, as } = await setup();
    // patient_002 has no readings
    const res = await api.get("/api/patients/patient_002/live/latest").set(as("admin_1"));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.patient_id, "patient_002");
    assert.equal(res.body.data.connection_status, "waiting");
    assert.equal(res.body.data.status_label, "WAITING FOR DEVICE");
    assert.equal(res.body.data.heart_rate, null);
    assert.equal(res.body.data.spo2, null);
    assert.equal(res.body.data.motion, null);
  });
});
