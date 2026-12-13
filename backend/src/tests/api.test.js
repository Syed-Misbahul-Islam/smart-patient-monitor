import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { packet, setup } from "./helpers.js";

describe("health and legacy routes", () => {
  test("GET / health check works", async () => {
    const { api } = await setup();
    const r = await api.get("/");
    assert.equal(r.status, 200);
    assert.equal(r.body.success, true);
    assert.equal(r.body.data.status, "ok");
  });

  test("POST /api/readings keeps the original payload working", async () => {
    const { api, store } = await setup();
    const r = await api
      .post("/api/readings")
      .send({ patient_id: "patient_001", heart_rate: 78, spo2: 97, fall_detected: false, contact_quality: "good" });
    assert.equal(r.status, 201);
    assert.equal(r.body.success, true);
    const stored = await store.readings.get("patient_001", r.body.data.reading_id);
    assert.equal(stored.heart_rate, 78); // original field names preserved
    assert.equal(stored.ppg.heart_rate_bpm, 78);
    const p = await store.patients.get("patient_001");
    assert.equal(p.latest_reading_id, r.body.data.reading_id);
  });

  test("POST /api/readings creates an unknown patient like the original route", async () => {
    const { api, store } = await setup();
    const r = await api.post("/api/readings").send({ patient_id: "patient_new", heart_rate: null, spo2: null, fall_detected: false, contact_quality: "no_contact" });
    assert.equal(r.status, 201);
    assert.ok(await store.patients.get("patient_new"));
  });

  test("legacy route can require device auth", async () => {
    const { api, dev } = await setup({ ALLOW_LEGACY_UNAUTHENTICATED: "false" });
    const body = { patient_id: "patient_001", heart_rate: 70, spo2: 98, fall_detected: false, contact_quality: "good" };
    assert.equal((await api.post("/api/readings").send(body)).status, 401);
    assert.equal((await api.post("/api/readings").set(dev()).send(body)).status, 201);
    assert.equal((await api.post("/api/readings").set(dev()).send({ ...body, patient_id: "patient_002" })).status, 403);
  });
});

describe("device ingestion", () => {
  test("valid packet is stored and acknowledged", async () => {
    const { api, dev, store } = await setup();
    const p = packet();
    const r = await api.post("/api/v1/device/readings").set(dev()).send(p);
    assert.equal(r.status, 201);
    assert.deepEqual(
      { stored: r.body.data.stored, duplicate: r.body.data.duplicate, message_id: r.body.data.message_id },
      { stored: true, duplicate: false, message_id: p.message_id },
    );
    const reading = await store.readings.get("patient_001", r.body.data.reading_id);
    assert.ok(reading.received_at, "server adds received_at");
    assert.equal(reading.measured_at, new Date(p.measured_at).toISOString());
    assert.equal(reading.ppg_valid, true);
  });

  test("malformed packet is rejected with INVALID_READING", async () => {
    const { api, dev } = await setup();
    const r = await api.post("/api/v1/device/readings").set(dev()).send({ ...packet(), ppg: { heart_rate_bpm: "fast" } });
    assert.equal(r.status, 422);
    assert.equal(r.body.error.code, "INVALID_READING");
    const r2 = await api.post("/api/v1/device/readings").set(dev()).set("content-type", "application/json").send("{not json");
    assert.equal(r2.status, 400);
    assert.equal(r2.body.error.code, "INVALID_JSON");
  });

  test("missing, unknown and revoked device credentials are rejected", async () => {
    const { api, dev, services } = await setup();
    assert.equal((await api.post("/api/v1/device/readings").send(packet())).status, 401);
    assert.equal((await api.post("/api/v1/device/readings").set(dev("dev_999", "x".repeat(32))).send(packet())).status, 401);
    assert.equal((await api.post("/api/v1/device/readings").set(dev("dev_001", "y".repeat(32))).send(packet())).status, 401);
    await services.devices.revokeCredential("dev_001", { user_id: "admin_1" });
    assert.equal((await api.post("/api/v1/device/readings").set(dev()).send(packet())).status, 401);
  });

  test("device assigned to a different patient is rejected", async () => {
    const { api, dev } = await setup();
    const r = await api.post("/api/v1/device/readings").set(dev()).send(packet({ patient_id: "patient_002" }));
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "DEVICE_PATIENT_MISMATCH");
    const r2 = await api.post("/api/v1/device/readings").set(dev()).send(packet({ device_id: "dev_002" }));
    assert.equal(r2.body.error.code, "DEVICE_ID_MISMATCH");
  });

  test("duplicate message_id does not create a duplicate reading", async () => {
    const { api, dev, store } = await setup();
    const p = packet();
    const a = await api.post("/api/v1/device/readings").set(dev()).send(p);
    const b = await api.post("/api/v1/device/readings").set(dev()).send(p);
    assert.equal(a.status, 201);
    assert.equal(b.status, 200);
    assert.equal(b.body.data.duplicate, true);
    assert.equal(a.body.data.reading_id, b.body.data.reading_id);
    assert.equal(await store.readings.count("patient_001"), 1);
  });

  test("an old buffered packet cannot overwrite newer latest state", async () => {
    const { api, dev, store } = await setup();
    const fresh = packet({ measured_at: new Date().toISOString(), ppg: { heart_rate_bpm: 80 } });
    const old = packet({ measured_at: new Date(Date.now() - 10 * 60_000).toISOString(), ppg: { heart_rate_bpm: 60 } });
    const r1 = await api.post("/api/v1/device/readings").set(dev()).send(fresh);
    const r2 = await api.post("/api/v1/device/readings").set(dev()).send(old);
    assert.equal(r2.body.data.delayed, true);
    assert.equal(r2.body.data.latest_updated, false);
    const p = await store.patients.get("patient_001");
    assert.equal(p.latest_reading_id, r1.body.data.reading_id);
    assert.equal(p.latest_summary.heart_rate_bpm, 80);
  });

  test("null measurements and quality states are preserved, never invented", async () => {
    const { api, dev, store } = await setup();
    const p = packet({ ppg: { heart_rate_bpm: null, spo2_percent: null, contact_valid: false, algorithm_status: "insufficient_signal" }, temperature: null });
    const r = await api.post("/api/v1/device/readings").set(dev()).send(p);
    const reading = await store.readings.get("patient_001", r.body.data.reading_id);
    assert.equal(reading.ppg.heart_rate_bpm, null);
    assert.equal(reading.ppg.algorithm_status, "insufficient_signal");
    assert.equal(reading.temperature, null);
    assert.equal(reading.ppg_valid, false);
  });

  test("heartbeat updates last seen; config returns no secrets", async () => {
    const { api, dev, store } = await setup();
    const hb = await api.post("/api/v1/device/heartbeat").set(dev()).send({ device_id: "dev_001", device_status: "ok", wifi_rssi: -61 });
    assert.equal(hb.status, 200);
    assert.equal((await store.devices.get("dev_001")).connection_status, "online");
    const cfg = await api.get("/api/v1/device/config").set(dev());
    assert.equal(cfg.status, 200);
    assert.equal(JSON.stringify(cfg.body).includes("secret"), false);
  });
});

describe("alert engine", () => {
  const send = (ctx, over) => ctx.api.post("/api/v1/device/readings").set(ctx.dev()).send(packet(over));

  test("valid reading meeting a demo rule creates an alert after persistence", async () => {
    const ctx = await setup();
    await send(ctx, { ppg: { heart_rate_bpm: 140 } });
    assert.equal((await ctx.store.alerts.list()).length, 0, "persistence = 2 readings");
    await send(ctx, { ppg: { heart_rate_bpm: 142 } });
    const alerts = await ctx.store.alerts.list();
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].rule_id, "heart_rate_out_of_range");
    assert.equal(alerts[0].severity, "critical");
    assert.equal(alerts[0].demo_rule, true);
    assert.ok(alerts[0].trigger_reading_id);
  });

  test("invalid PPG never triggers a physiological threshold alert", async () => {
    const ctx = await setup();
    for (let i = 0; i < 4; i++) await send(ctx, { ppg: { heart_rate_bpm: 190, spo2_percent: 70, contact_valid: true, algorithm_status: "motion_corrupted" } });
    const alerts = await ctx.store.alerts.list();
    assert.equal(alerts.filter((a) => a.category === "vital_threshold").length, 0);
    assert.equal(alerts.filter((a) => a.rule_id === "ppg_signal_invalid").length, 1, "technical alert instead");
  });

  test("poor contact creates a technical alert, not a vital alert", async () => {
    const ctx = await setup();
    for (let i = 0; i < 2; i++) await send(ctx, { attachment: { attachment_quality: "poor", attachment_valid: false }, ppg: { heart_rate_bpm: 30 } });
    const alerts = await ctx.store.alerts.list();
    assert.deepEqual(alerts.map((a) => a.category), ["poor_contact"]);
  });

  test("repeated packets do not flood alerts", async () => {
    const ctx = await setup();
    for (let i = 0; i < 6; i++) await send(ctx, { motion: { fall_event: true } });
    const alerts = await ctx.store.alerts.list();
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].occurrences, 6);
  });

  test("delayed (buffered) readings do not raise current vital alerts", async () => {
    const ctx = await setup();
    const old = (m) => new Date(Date.now() - m * 60_000).toISOString();
    await send(ctx, { measured_at: old(10), ppg: { heart_rate_bpm: 150 } });
    await send(ctx, { measured_at: old(9), ppg: { heart_rate_bpm: 150 } });
    assert.equal((await ctx.store.alerts.list()).length, 0);
  });

  test("alerts notify the assigned nurse with minimal lock-screen text", async () => {
    const ctx = await setup();
    await send(ctx, { motion: { fall_event: true } });
    await ctx.services.notifications.drain();
    assert.equal(ctx.provider.sent.length, 1);
    assert.equal(ctx.provider.sent[0].to, "nurse_1");
    assert.equal(ctx.provider.sent[0].body.includes("Synthetic"), false, "no patient name on lock screen");
    assert.match(ctx.provider.sent[0].link, /\/app\/alerts\?focus=alert_/);
  });

  test("notification failure does not delete the in-app alert", async () => {
    const ctx = await setup();
    ctx.provider.mode = "throw";
    await send(ctx, { motion: { fall_event: true } });
    await ctx.services.notifications.drain();
    const [alert] = await ctx.store.alerts.list();
    assert.equal(alert.status, "active");
    const ns = await ctx.store.notifications.listForAlert(alert.alert_id);
    assert.equal(ns[0].status, "failed");
  });

  test("device silence marks the device offline and raises an alert", async () => {
    const ctx = await setup();
    await send(ctx, {});
    const later = new Date(Date.now() + ctx.config.deviceOfflineAfterMs + 5000);
    const changed = await ctx.services.devices.sweepOffline(later);
    assert.deepEqual(changed, ["dev_001"]);
    assert.equal((await ctx.store.devices.get("dev_001")).connection_status, "offline");
    const alerts = await ctx.store.alerts.list({ category: "device_offline" });
    assert.equal(alerts.length, 1);
  });

  test("queue overflow events become communication alerts (never silently dropped)", async () => {
    const ctx = await setup();
    const r = await ctx.api
      .post("/api/v1/device/events")
      .set(ctx.dev())
      .send({ device_id: "dev_001", event_id: "ev1", occurred_at: new Date().toISOString(), type: "queue_overflow", dropped_messages: 12 });
    assert.equal(r.status, 201);
    assert.ok(r.body.data.alert_id);
  });
});

describe("staff workflow and access control", () => {
  async function withAlert() {
    const ctx = await setup();
    await ctx.api.post("/api/v1/device/readings").set(ctx.dev()).send(packet({ motion: { fall_event: true } }));
    const [alert] = await ctx.store.alerts.list();
    return { ...ctx, alert };
  }

  test("acknowledge and resolve persist actor and time", async () => {
    const ctx = await withAlert();
    const a = await ctx.api.post(`/api/v1/alerts/${ctx.alert.alert_id}/acknowledge`).set(ctx.as("nurse_1"));
    assert.equal(a.status, 200);
    assert.equal(a.body.data.acknowledged_by, "nurse_1");
    assert.ok(a.body.data.acknowledged_at);
    const again = await ctx.api.post(`/api/v1/alerts/${ctx.alert.alert_id}/acknowledge`).set(ctx.as("nurse_1"));
    assert.equal(again.status, 409);
    const r = await ctx.api.post(`/api/v1/alerts/${ctx.alert.alert_id}/resolve`).set(ctx.as("nurse_1")).send({ note: "Patient assisted; no injury observed." });
    assert.equal(r.body.data.status, "resolved");
    assert.equal(r.body.data.resolved_by, "nurse_1");
    assert.equal(r.body.data.resolution_note, "Patient assisted; no injury observed.");
  });

  test("escalation is refused unless configured", async () => {
    const ctx = await withAlert();
    const r = await ctx.api.post(`/api/v1/alerts/${ctx.alert.alert_id}/escalate`).set(ctx.as("nurse_1")).send({});
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "ESCALATION_NOT_CONFIGURED");
    await ctx.store.config.set("escalation", { enabled: true });
    const r2 = await ctx.api.post(`/api/v1/alerts/${ctx.alert.alert_id}/escalate`).set(ctx.as("nurse_1")).send({});
    assert.equal(r2.body.data.escalated, true);
  });

  test("unauthorised users cannot access patient data", async () => {
    const ctx = await withAlert();
    assert.equal((await ctx.api.get("/api/v1/patients/patient_001")).status, 401);
    const other = await ctx.api.get("/api/v1/patients/patient_001").set(ctx.as("nurse_2"));
    assert.equal(other.status, 403);
    assert.equal(other.body.error.code, "PATIENT_ACCESS_DENIED");
    const ack = await ctx.api.post(`/api/v1/alerts/${ctx.alert.alert_id}/acknowledge`).set(ctx.as("nurse_2"));
    assert.equal(ack.status, 403);
    const list = await ctx.api.get("/api/v1/patients").set(ctx.as("nurse_2"));
    assert.deepEqual(list.body.data.map((p) => p.patient_id), ["patient_002"]);
    const alerts = await ctx.api.get("/api/v1/alerts").set(ctx.as("nurse_2"));
    assert.equal(alerts.body.data.length, 0);
  });

  test("nurse cannot perform admin-only actions", async () => {
    const ctx = await setup();
    const r = await ctx.api.post("/api/v1/devices").set(ctx.as("nurse_1")).send({ device_id: "dev_x" });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "ROLE_FORBIDDEN");
    assert.equal((await ctx.api.get("/api/v1/users").set(ctx.as("nurse_1"))).status, 403);
    assert.equal((await ctx.api.put("/api/v1/config/alert-rules").set(ctx.as("doctor_1")).send({})).status, 403);
  });

  test("admin registers a device; secret is shown once and works", async () => {
    const ctx = await setup();
    const r = await ctx.api.post("/api/v1/devices").set(ctx.as("admin_1")).send({ device_id: "dev_new" });
    assert.equal(r.status, 201);
    const auth = r.body.data.credential.authorization;
    assert.match(auth, /^Device dev_new:/);
    const cfg = await ctx.api.get("/api/v1/device/config").set("Authorization", auth);
    assert.equal(cfg.status, 200);
    const get = await ctx.api.get("/api/v1/devices/dev_new").set(ctx.as("admin_1"));
    assert.equal(JSON.stringify(get.body).includes(auth.split(":")[1]), false, "secret never returned again");
  });

  test("patient summary reports server-side freshness; readings paginate", async () => {
    const ctx = await setup();
    for (let i = 0; i < 3; i++) await ctx.api.post("/api/v1/device/readings").set(ctx.dev()).send(packet());
    const s = await ctx.api.get("/api/v1/patients/patient_001/summary").set(ctx.as("doctor_1"));
    assert.equal(s.status, 200);
    assert.equal(s.body.data.freshness.state, "live");
    const page = await ctx.api.get("/api/v1/patients/patient_001/readings?limit=2").set(ctx.as("doctor_1"));
    assert.equal(page.body.data.length, 2);
    assert.ok(page.body.meta.next_before);
  });

  test("dashboard summary and reports respond for staff", async () => {
    const ctx = await withAlert();
    const d = await ctx.api.get("/api/v1/dashboard/summary").set(ctx.as("admin_1"));
    assert.equal(d.status, 200);
    assert.equal(d.body.data.active_alerts, 1);
    const from = new Date(Date.now() - 3600_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();
    const rep = await ctx.api.get(`/api/v1/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`).set(ctx.as("doctor_1"));
    assert.equal(rep.status, 200);
    assert.equal(rep.body.data.alerts_by_category.fall_event, 1);
  });

  test("errors never leak stack traces", async () => {
    const ctx = await setup();
    ctx.store.patients.list = async () => {
      throw new Error("firestore exploded at /secret/path");
    };
    const r = await ctx.api.get("/api/v1/patients").set(ctx.as("admin_1"));
    assert.equal(r.status, 500);
    assert.equal(r.body.error.code, "INTERNAL_ERROR");
    assert.equal(JSON.stringify(r.body).includes("secret"), false);
  });
});

describe("configuration safety", () => {
  test("production refuses dev auth and the memory store", async () => {
    const { loadConfig } = await import("../config/environment.js");
    assert.throws(() => loadConfig({ NODE_ENV: "production", AUTH_MODE: "dev" }), /AUTH_MODE=dev/);
    assert.throws(() => loadConfig({ NODE_ENV: "production", AUTH_MODE: "firebase", DATA_STORE: "memory" }), /DATA_STORE=memory/);
  });
});
