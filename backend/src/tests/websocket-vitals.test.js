import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { WebSocket } from "ws";
import { createApp } from "../app.js";
import { createMemoryStore } from "../repositories/memory/index.js";
import { createWebSocketService } from "../services/websocket.service.js";
import { createLogProvider } from "../services/notification.service.js";

function setupTestServer() {
  const store = createMemoryStore();
  const config = {
    env: "test",
    isProd: false,
    port: 0,
    corsOrigins: ["*"],
    allowLegacyUnauthenticated: true,
    delayedReadingAfterMs: 60_000,
    offlineSweepIntervalMs: 60_000,
    rateLimitDevicePerMin: 1000,
    rateLimitStaffPerMin: 1000,
    jsonBodyLimit: "2mb",
  };

  const websocketService = createWebSocketService({ store });
  const { app, services } = createApp({
    config,
    store,
    notificationProvider: createLogProvider(),
    verifyIdToken: async () => ({ uid: "test_nurse", role: "nurse" }),
    websocketService,
  });

  const server = http.createServer(app);
  websocketService.attachToServer(server);

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      resolve({
        server,
        port,
        store,
        services,
        websocketService,
        close: () =>
          new Promise((done) => {
            websocketService.close();
            server.close(done);
          }),
      });
    });
  });
}

test("WebSocket and Vitals Ingestion Test Suite", async (t) => {
  const env = await setupTestServer();

  // Seed demo patient_001 (Bed 04)
  await env.store.patients.create({
    patient_id: "patient_001",
    full_name: "John Doe",
    bed_id: "04",
    ward: "ICU",
    active: true,
  });

  t.after(async () => {
    await env.close();
  });

  await t.test("POST /api/vitals ingests and persists real reading keyed by bedId + timestamp", async () => {
    const timestamp = new Date().toISOString();
    const res = await fetch(`http://127.0.0.1:${env.port}/api/vitals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bedId: "04",
        hr: 75,
        spo2: 98.2,
        rr: 16,
        hrv: 48.5,
        temp: 36.8,
        sqi: 0.94,
        timestamp,
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.bedId, "04");
    assert.equal(body.patientId, "patient_001");
    assert.ok(body.readingId);

    // Verify stored in DB for trend history
    const readings = await env.store.readings.list("patient_001");
    assert.ok(readings.length >= 1);
    const stored = readings.find((r) => r.reading_id === body.readingId);
    assert.ok(stored);
    assert.equal(stored.ppg.heart_rate_bpm, 75);
    assert.equal(stored.ppg.spo2_percent, 98.2);
    assert.equal(stored.ppg.sqi, 0.94);

    // Verify patient latest was updated
    const patient = await env.store.patients.get("patient_001");
    assert.equal(patient.latest_reading_id, body.readingId);
  });

  await t.test("WebSocket client connects to /ws?bed=04 and receives real-time broadcast from POST /api/vitals", async () => {
    const wsUrl = `ws://127.0.0.1:${env.port}/ws?bed=04`;
    const ws = new WebSocket(wsUrl);

    const receivedMessages = [];
    await new Promise((resolve, reject) => {
      ws.on("open", resolve);
      ws.on("error", reject);
      ws.on("message", (data) => {
        try {
          receivedMessages.push(JSON.parse(data.toString()));
        } catch {}
      });
    });

    // Check handshake
    assert.ok(receivedMessages.length >= 1);
    assert.equal(receivedMessages[0].type, "connected");

    // Post a new reading
    const testTimestamp = new Date().toISOString();
    const postRes = await fetch(`http://127.0.0.1:${env.port}/api/vitals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bedId: "04",
        hr: 82,
        spo2: 99.1,
        rr: 18,
        hrv: 52.0,
        temp: 37.0,
        sqi: 0.96,
        timestamp: testTimestamp,
      }),
    });
    assert.equal(postRes.status, 201);

    // Wait briefly for WebSocket delivery
    await new Promise((r) => setTimeout(r, 100));

    const vitalsMsg = receivedMessages.find((m) => m.type === "vitals" && m.hr === 82);
    assert.ok(vitalsMsg, "WebSocket client should receive live vitals message");
    assert.equal(vitalsMsg.bedId, "04");
    assert.equal(vitalsMsg.patientId, "patient_001");
    assert.equal(vitalsMsg.spo2, 99.1);
    assert.equal(vitalsMsg.rr, 18);
    assert.equal(vitalsMsg.sqi, 0.96);

    ws.close();
  });

  await t.test("POST /api/alerts/graded stores on-device alert and pushes to WebSocket", async () => {
    const wsUrl = `ws://127.0.0.1:${env.port}/ws?bed=04`;
    const ws = new WebSocket(wsUrl);

    const receivedAlerts = [];
    await new Promise((resolve) => {
      ws.on("open", resolve);
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "alert") receivedAlerts.push(msg);
      });
    });

    const alertRes = await fetch(`http://127.0.0.1:${env.port}/api/alerts/graded`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bedId: "04",
        alertType: "FALL_DETECTED",
        grade: "CRITICAL",
        message: "STM32 IMU detected impact pattern and sudden deceleration",
        vitals: { hr: 130, spo2: 95 },
      }),
    });

    assert.equal(alertRes.status, 201);
    const alertBody = await alertRes.json();
    assert.equal(alertBody.success, true);
    assert.equal(alertBody.severity, "critical");
    assert.equal(alertBody.grade, "CRITICAL");
    assert.ok(alertBody.alert_id);

    await new Promise((r) => setTimeout(r, 100));

    const wsAlert = receivedAlerts.find((a) => a.alert_id === alertBody.alert_id);
    assert.ok(wsAlert, "Graded alert must be broadcast over WebSocket");
    assert.equal(wsAlert.severity, "critical");

    // Acknowledge the alert bedside
    const ackRes = await fetch(`http://127.0.0.1:${env.port}/api/alerts/${alertBody.alert_id}/acknowledge-bedside`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nurseId: "nurse_jane" }),
    });
    assert.equal(ackRes.status, 200);
    const ackBody = await ackRes.json();
    assert.equal(ackBody.data.status, "acknowledged");
    assert.equal(ackBody.data.acknowledged_by, "nurse_jane");

    ws.close();
  });
});

