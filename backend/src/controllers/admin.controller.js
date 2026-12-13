import { conflict, notFound } from "../utils/errors.js";
import { ok } from "../utils/respond.js";
import { DEFAULT_RULES_CONFIG } from "../services/alert-rules.js";

/** Devices (staff side), users, dashboard, notifications, reports and configuration. */
export const adminController = ({ store, access, devices, patients, activity, config, readings }) => ({
  /* ---- devices ---- */
  async listDevices(req, res) {
    const ids = await access.visiblePatientIds(req.user);
    const list = (await store.devices.list()).filter((d) => !ids || (d.assigned_patient_id && ids.includes(d.assigned_patient_id)));
    const enriched = list.map((d) => {
      const now = Date.now();
      const lastSeenMs = d.last_seen_at ? Date.parse(d.last_seen_at) : null;
      const isOnline = lastSeenMs && (now - lastSeenMs <= config.deviceOfflineAfterMs) && d.connection_status !== "offline";
      const connStatus = isOnline ? "online" : (d.last_seen_at ? "offline" : (d.connection_status ?? "unknown"));
      return {
        ...d,
        patient_id: d.assigned_patient_id ?? undefined,
        patientId: d.assigned_patient_id ?? undefined,
        connection_status: connStatus,
        connectionStatus: connStatus,
        last_seen: d.last_seen_at ?? undefined,
        lastSeenAt: d.last_seen_at ?? undefined,
        battery_level: d.battery_percent ?? undefined,
        batteryPercent: d.battery_percent ?? undefined,
      };
    });
    return ok(res, enriched);
  },
  async getDevice(req, res) {
    const d = await store.devices.get(req.params.id);
    if (!d) throw notFound("Device");
    if (req.user.role !== "admin") {
      if (!d.assigned_patient_id) throw notFound("Device");
      await access.requirePatient(req.user, d.assigned_patient_id);
    }
    const status = await devices.status(req.params.id);
    return ok(res, { ...d, ...status });
  },
  async getDeviceStatus(req, res) {
    const status = await devices.status(req.params.id);
    if (!status) throw notFound("Device");
    return ok(res, status);
  },
  async getDeviceWaveform(req, res) {
    const d = await store.devices.get(req.params.id);
    if (!d) throw notFound("Device");
    if (req.user.role !== "admin" && d.assigned_patient_id) {
      await access.requirePatient(req.user, d.assigned_patient_id);
    }
    const data = readings ? readings.getLiveWaveform(req.params.id) : { live: true, status: "no_signal", raw_samples: [], filtered_samples: [] };
    return ok(res, data);
  },
  async registerDevice(req, res) {
    const { device, secret } = await devices.register(req.valid.body, req.user);
    // The secret is shown exactly once. Store it in the device's secure provisioning step.
    return ok(res, { device, credential: { authorization: `Device ${device.device_id}:${secret}`, shown_once: true } }, 201);
  },
  async assignDevice(req, res) {
    return ok(res, await devices.assign(req.params.id, req.valid.body.patient_id, req.user, req.valid.body.reason));
  },
  async rotateDeviceCredential(req, res) {
    const secret = await devices.rotateCredential(req.params.id, req.user);
    return ok(res, { authorization: `Device ${req.params.id}:${secret}`, shown_once: true }, 201);
  },
  async revokeDeviceCredential(req, res) {
    await devices.revokeCredential(req.params.id, req.user);
    return ok(res, { revoked: true });
  },

  /* ---- users ---- */
  async me(req, res) {
    const { notification_tokens, ...safe } = req.user;
    return ok(res, { ...safe, notification_token_count: notification_tokens?.length ?? 0 });
  },
  async addNotificationToken(req, res) {
    const tokens = new Set(req.user.notification_tokens ?? []);
    tokens.add(req.valid.body.token);
    await store.users.update(req.user.user_id, { notification_tokens: [...tokens].slice(-10) });
    return ok(res, { registered: true });
  },
  async listUsers(_req, res) {
    return ok(res, (await store.users.list()).map(({ notification_tokens, ...u }) => ({ ...u, notification_token_count: notification_tokens?.length ?? 0 })));
  },
  async createUser(req, res) {
    const now = new Date().toISOString();
    const created = await store.users.create({ ...req.valid.body, notification_tokens: [], created_at: now, updated_at: now });
    if (!created) throw conflict("USER_EXISTS", "A user with this ID already exists.");
    await activity.log({ action: "user.created", user_id: created.user_id, role: created.role, by: req.user.user_id });
    return ok(res, created, 201);
  },
  async updateUser(req, res) {
    if (req.params.id === req.user.user_id && req.valid.body.role && req.valid.body.role !== "admin")
      throw conflict("CANNOT_DEMOTE_SELF", "Administrators cannot remove their own admin role.");
    const updated = await store.users.update(req.params.id, { ...req.valid.body, updated_at: new Date().toISOString() });
    if (!updated) throw notFound("User");
    await activity.log({ action: "user.updated", user_id: req.params.id, fields: Object.keys(req.valid.body), by: req.user.user_id });
    return ok(res, updated);
  },

  /* ---- dashboard ---- */
  async dashboard(req, res) {
    const ids = await access.visiblePatientIds(req.user);
    const list = await store.patients.list(ids ? { ids } : {});
    const devs = (await store.devices.list()).filter((d) => !ids || ids.includes(d.assigned_patient_id));
    const devMap = new Map(devs.map((d) => [d.device_id, d]));
    const states = list.map((p) => patients.freshness(p, devMap.get(p.assigned_device_id)).state);
    const open = await store.alerts.list({ patient_ids: ids ?? undefined, status: ["active", "acknowledged"] });
    return ok(res, {
      total_patients: list.length,
      monitored_patients: list.filter((p) => p.monitoring_status === "active").length,
      freshness: states.reduce((acc, s) => ({ ...acc, [s]: (acc[s] ?? 0) + 1 }), {}),
      patients_with_open_alerts: new Set(open.map((a) => a.patient_id)).size,
      connected_devices: devs.filter((d) => d.connection_status === "online").length,
      offline_devices: devs.filter((d) => d.connection_status === "offline").length,
      unknown_devices: devs.filter((d) => d.connection_status === "unknown").length,
      active_alerts: open.filter((a) => a.status === "active").length,
      acknowledged_alerts: open.filter((a) => a.status === "acknowledged").length,
      critical_active_alerts: open.filter((a) => a.status === "active" && a.severity === "critical").length,
      generated_at: new Date().toISOString(),
    });
  },

  /* ---- notifications inbox ---- */
  async inbox(req, res) {
    return ok(res, await store.notifications.listForUser(req.user.user_id));
  },
  async markRead(req, res) {
    const n = await store.notifications.get(req.params.id);
    if (!n || n.recipient_user_id !== req.user.user_id) throw notFound("Notification");
    return ok(res, await store.notifications.update(n.notification_id, { read_at: n.read_at ?? new Date().toISOString() }));
  },

  /* ---- reports ---- */
  async report(req, res) {
    const { from, to } = req.valid.query;
    const ids = await access.visiblePatientIds(req.user);
    const alerts = await store.alerts.list({ patient_ids: ids ?? undefined, from, to, limit: 5000 });
    const count = (k) => alerts.reduce((acc, a) => ({ ...acc, [a[k]]: (acc[a[k]] ?? 0) + 1 }), {});
    const list = await store.patients.list(ids ? { ids } : {});
    const readings = [];
    for (const p of list) readings.push({ patient_id: p.patient_id, readings: await store.readings.count(p.patient_id, { from, to }) });
    const acked = alerts.filter((a) => a.acknowledged_at);
    const ackMs = acked.map((a) => Date.parse(a.acknowledged_at) - Date.parse(a.triggered_at)).sort((a, b) => a - b);
    return ok(res, {
      from,
      to,
      alerts_total: alerts.length,
      alerts_by_category: count("category"),
      alerts_by_severity: count("severity"),
      median_time_to_acknowledge_sec: ackMs.length ? Math.round(ackMs[Math.floor(ackMs.length / 2)] / 1000) : null,
      readings_by_patient: readings,
      note: "Device uptime needs heartbeat history, which is not stored yet; see README.",
    });
  },

  /* ---- configuration (admin, audited) ---- */
  async getDataSource(_req, res) {
    const current = (await store.config.get("dataSource")) ?? { activeDataSource: "simulation", updatedAt: new Date().toISOString() };
    return ok(res, current);
  },
  async patchDataSource(req, res) {
    const activeDataSource = req.body?.activeDataSource;
    if (activeDataSource !== "simulation" && activeDataSource !== "esp32") {
      return res.status(400).json({ success: false, error: { code: "INVALID_DATA_SOURCE", message: "activeDataSource must be 'simulation' or 'esp32'." } });
    }
    const next = { activeDataSource, updatedAt: new Date().toISOString() };
    await store.config.set("dataSource", next);
    await activity.log({ action: "config.data_source_updated", activeDataSource, by: req.user?.user_id ?? "admin" });
    return ok(res, next);
  },
  async getAlertRules(_req, res) {
    return ok(res, (await store.config.get("alert_rules")) ?? DEFAULT_RULES_CONFIG);
  },
  async putAlertRules(req, res) {
    const current = (await store.config.get("alert_rules")) ?? DEFAULT_RULES_CONFIG;
    const next = { ...req.valid.body, version: (current.version ?? 1) + 1, updated_at: new Date().toISOString(), updated_by: req.user.user_id };
    await store.config.set("alert_rules", next);
    await activity.log({ action: "config.alert_rules_updated", version: next.version, by: req.user.user_id });
    return ok(res, next);
  },
  async getSystemInfo(_req, res) {
    return ok(res, {
      data_store: store.kind,
      auth_mode: config.authMode,
      notification_provider: config.notificationProvider,
      device_offline_after_sec: config.deviceOfflineAfterMs / 1000,
      delayed_reading_after_sec: config.delayedReadingAfterMs / 1000,
      legacy_route_unauthenticated: config.allowLegacyUnauthenticated,
    });
  },
});
