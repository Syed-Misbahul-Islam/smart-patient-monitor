import { conflict, notFound } from "../utils/errors.js";
import { ok } from "../utils/respond.js";

function formatVitalReading(r) {
  if (!r) return undefined;
  return {
    reading_id: r.reading_id ?? r.readingId,
    patient_id: r.patient_id ?? r.patientId,
    heart_rate: r.hr ?? r.heart_rate ?? r.ppg?.heart_rate_bpm ?? null,
    spo2: r.spo2 ?? r.ppg?.spo2_percent ?? (r.spo2_x10 != null ? r.spo2_x10 / 10 : null),
    fall_detected: r.fall_detected ?? r.fallDetected ?? r.motion?.fall_event ?? false,
    contact_quality: r.contact_quality ?? r.contactQuality ?? r.attachment?.attachment_quality ?? "unknown",
    measured_at: r.measured_at,
    received_at: r.received_at ?? r.receivedAt,
    source: r.source,
    mode: r.mode,
    isSimulated: r.isSimulated ?? r.is_simulated ?? false,
    spo2Valid: r.spo2Valid ?? r.spo2_valid ?? true,
    ppgSignalValid: r.ppgSignalValid ?? r.ppg_signal_valid ?? true,
  };
}

export const patientController = ({ store, access, patients, activity, readings }) => ({
  async list(req, res) {
    const ids = await access.visiblePatientIds(req.user);
    const list = await store.patients.list(ids ? { ids } : {});
    const devices = new Map((await store.devices.list()).map((d) => [d.device_id, d]));
    const ds = await store.config.get("dataSource");
    const activeSource = ds?.activeDataSource ?? "simulation";

    const enriched = await Promise.all(
      list.map(async (p) => {
        const dev = p.assigned_device_id ? devices.get(p.assigned_device_id) : null;
        let readingId = p.latest_live_reading_id || p.latest_reading_id || p.latest_demo_reading_id;
        if (activeSource === "esp32" && p.latest_live_reading_id) {
          readingId = p.latest_live_reading_id;
        } else if (activeSource === "simulation" && p.latest_demo_reading_id) {
          readingId = p.latest_demo_reading_id;
        }
        let latestReading = null;
        if (readingId) {
          const raw = await store.readings.get(p.patient_id, readingId);
          latestReading = formatVitalReading(raw);
        }
        return {
          ...p,
          name: p.display_name ?? p.name ?? p.patient_id,
          device_id: p.assigned_device_id ?? p.device_id ?? undefined,
          assigned_nurse: p.assigned_nurse ?? p.assigned_nurse_ids?.[0] ?? undefined,
          assigned_doctor: p.assigned_doctor ?? p.assigned_doctor_ids?.[0] ?? undefined,
          latest_reading: latestReading,
          freshness: patients.freshness(p, dev),
        };
      }),
    );
    enriched.sort((a, b) => String(a.patient_id).localeCompare(String(b.patient_id)));
    return ok(res, enriched);
  },

  async create(req, res) {
    const now = new Date().toISOString();
    const doc = {
      ...req.valid.body,
      assigned_device_id: null,
      latest_reading_id: null,
      latest_measured_at: null,
      latest_received_at: null,
      created_at: now,
      updated_at: now,
    };
    const created = await store.patients.create(doc);
    if (!created) throw conflict("PATIENT_EXISTS", "A patient with this ID already exists.");
    await activity.log({ action: "patient.created", patient_id: doc.patient_id, by: req.user.user_id });
    return ok(res, created, 201);
  },

  async get(req, res) {
    const p = await access.requirePatient(req.user, req.params.id);
    const devices = new Map((await store.devices.list()).map((d) => [d.device_id, d]));
    const dev = p.assigned_device_id ? devices.get(p.assigned_device_id) : null;
    const readingId = p.latest_live_reading_id || p.latest_reading_id || p.latest_demo_reading_id;
    let latestReading = null;
    if (readingId) {
      const raw = await store.readings.get(p.patient_id, readingId);
      latestReading = formatVitalReading(raw);
    }
    return ok(res, {
      ...p,
      name: p.display_name ?? p.name ?? p.patient_id,
      device_id: p.assigned_device_id ?? p.device_id ?? undefined,
      assigned_nurse: p.assigned_nurse ?? p.assigned_nurse_ids?.[0] ?? undefined,
      assigned_doctor: p.assigned_doctor ?? p.assigned_doctor_ids?.[0] ?? undefined,
      latest_reading: latestReading,
      freshness: patients.freshness(p, dev),
    });
  },

  async update(req, res) {
    await access.requirePatient(req.user, req.params.id);
    const updated = await store.patients.update(req.params.id, { ...req.valid.body, updated_at: new Date().toISOString() });
    await activity.log({ action: "patient.updated", patient_id: req.params.id, fields: Object.keys(req.valid.body), by: req.user.user_id });
    return ok(res, updated);
  },

  async latest(req, res) {
    const p = await access.requirePatient(req.user, req.params.id);
    const ds = await store.config.get("dataSource");
    const activeSource = req.query?.source || ds?.activeDataSource || "simulation";

    let readingId = p.latest_reading_id;
    if (activeSource === "esp32" && p.latest_live_reading_id) {
      readingId = p.latest_live_reading_id;
    } else if (activeSource === "simulation" && p.latest_demo_reading_id) {
      readingId = p.latest_demo_reading_id;
    }

    if (!readingId) throw notFound("Latest reading");
    const reading = await store.readings.get(p.patient_id, readingId);
    if (!reading) throw notFound("Latest reading");
    const device = p.assigned_device_id ? await store.devices.get(p.assigned_device_id) : null;
    const formatted = formatVitalReading(reading);

    return ok(res, {
      ...formatted,
      patientId: p.patient_id,
      patient_id: p.patient_id,
      reading,
      freshness: patients.freshness(p, device),
    });
  },

  async readings(req, res) {
    await access.requirePatient(req.user, req.params.id);
    const q = req.valid.query;
    const ds = await store.config.get("dataSource");
    const activeSource = q.source || ds?.activeDataSource || "simulation";

    if (q.range) {
      const RANGE_CONFIG = {
        "1h": { ms: 60 * 60 * 1000, bucket: 15 * 1000 },
        "6h": { ms: 6 * 60 * 60 * 1000, bucket: 2 * 60 * 1000 },
        "24h": { ms: 24 * 60 * 60 * 1000, bucket: 10 * 60 * 1000 },
        "7d": { ms: 7 * 24 * 60 * 60 * 1000, bucket: 60 * 60 * 1000 },
      };
      const cfg = RANGE_CONFIG[q.range] ?? RANGE_CONFIG["1h"];
      const now = Date.now();
      const from = new Date(now - cfg.ms).toISOString();
      const rawList = await store.readings.list(req.params.id, { from, limit: 1000, source: activeSource });

      const numBuckets = Math.ceil(cfg.ms / cfg.bucket);
      const startMs = now - cfg.ms;
      const buckets = Array.from({ length: numBuckets }, (_, i) => ({
        t: startMs + i * cfg.bucket,
        hrs: [],
        spos: [],
        poorContactCount: 0,
        count: 0,
        fall: false,
      }));

      for (const r of rawList) {
        const t = Date.parse(r.measured_at ?? r.received_at);
        if (t < startMs || t > now) continue;
        const bIdx = Math.min(numBuckets - 1, Math.max(0, Math.floor((t - startMs) / cfg.bucket)));
        const b = buckets[bIdx];
        b.count += 1;
        const hr = r.hr ?? r.heart_rate ?? r.ppg?.heart_rate_bpm;
        if (hr != null) b.hrs.push(hr);
        const spo2 = r.spo2 ?? r.ppg?.spo2_percent ?? (r.spo2_x10 != null ? r.spo2_x10 / 10 : null);
        if (spo2 != null) b.spos.push(spo2);
        const cq = r.contact_quality ?? r.contactQuality ?? r.attachment?.attachment_quality;
        if (cq === "poor" || cq === "no_contact") b.poorContactCount += 1;
        if (r.fall_detected || r.fallDetected || r.motion?.fall_event) b.fall = true;
      }

      const points = buckets.map((b) => ({
        t: b.t,
        hr: b.hrs.length ? Math.round(b.hrs.reduce((s, v) => s + v, 0) / b.hrs.length) : null,
        hrMin: b.hrs.length ? Math.min(...b.hrs) : null,
        hrMax: b.hrs.length ? Math.max(...b.hrs) : null,
        spo2: b.spos.length ? Math.round((b.spos.reduce((s, v) => s + v, 0) / b.spos.length) * 10) / 10 : null,
        spo2Min: b.spos.length ? Math.min(...b.spos) : null,
        spo2Max: b.spos.length ? Math.max(...b.spos) : null,
        poorContact: b.count ? b.poorContactCount / b.count : null,
        count: b.count,
        fall: b.fall,
      }));

      return ok(res, {
        patient_id: req.params.id,
        range: q.range,
        bucket_ms: cfg.bucket,
        points,
        raw_cadence_ms: 15000,
      });
    }

    const list = await store.readings.list(req.params.id, { ...q, source: q.source });
    const next_before = list.length === q.limit ? list[list.length - 1].measured_at : null;
    return ok(res, list, 200, { count: list.length, next_before });
  },

  async alerts(req, res) {
    await access.requirePatient(req.user, req.params.id);
    const list = await store.alerts.list({ patient_ids: [req.params.id], limit: 200 });
    return ok(res, list);
  },

  async summary(req, res) {
    const p = await access.requirePatient(req.user, req.params.id);
    return ok(res, await patients.summary(p));
  },

  async waveform(req, res) {
    const p = await access.requirePatient(req.user, req.params.id);
    const source = req.query?.source ?? "live";
    if (source === "demo") {
      return res.status(400).json({
        success: false,
        error: {
          code: "DEMO_WAVEFORM_UNSUPPORTED",
          message: "PPG waveform visualization is exclusively available for live hardware data.",
        },
      });
    }

    const data = readings ? readings.getLiveWaveform(p.patient_id) : { live: true, status: "no_signal", raw_samples: [], filtered_samples: [] };
    return ok(res, data);
  },

  async liveLatest(req, res) {
    const p = await access.requirePatient(req.user, req.params.id);
    const device = p.assigned_device_id ? await store.devices.get(p.assigned_device_id) : null;

    let reading = null;
    if (p.latest_live_reading_id) {
      reading = await store.readings.get(p.patient_id, p.latest_live_reading_id);
    }
    if (!reading) {
      const list = await store.readings.list(p.patient_id, { limit: 1, source: "esp32" });
      if (list && list.length > 0) {
        reading = list[0];
      }
    }

    if (!reading) {
      return ok(res, {
        patient_id: p.patient_id,
        device_id: p.assigned_device_id ?? null,
        source: "LIVE_HARDWARE",
        connection_status: "waiting",
        status_label: "WAITING FOR DEVICE",
        message: "No live reading available",
        last_received_at: null,
        last_measured_at: null,
        sequence: null,
        heart_rate: null,
        spo2: null,
        motion: null,
        device_status: device?.device_status ?? null,
        battery_percent: device?.battery_percent ?? null,
      });
    }

    const lastRecvMs = Date.parse(reading.received_at || reading.receivedAt || reading.measured_at);
    const ageMs = Date.now() - (isNaN(lastRecvMs) ? 0 : lastRecvMs);
    let connStatus = "online";
    let statusLabel = "LIVE";
    if (ageMs > 30000) {
      connStatus = "offline";
      statusLabel = "DEVICE OFFLINE";
    } else if (ageMs > 10000) {
      connStatus = "stale";
      statusLabel = "STALE DATA";
    }

    const hr = reading.hr ?? reading.heart_rate ?? reading.ppg?.heart_rate_bpm ?? null;
    const rawHr = reading.raw_hr ?? reading.raw_bpm ?? reading.ppg?.raw_bpm ?? null;
    const hrValid = reading.heart_rate_valid ?? reading.ppgSignalValid ?? reading.ppg_signal_valid ?? (hr != null);

    const spo2 = reading.spo2 ?? reading.ppg?.spo2_percent ?? (reading.spo2_x10 != null ? reading.spo2_x10 / 10 : null);
    const spo2Valid = reading.spo2Valid ?? reading.spo2_valid ?? (spo2 != null);

    const motion = reading.motion ? {
      state: reading.motion.state ?? 1,
      label: reading.motion.label ?? "NO_MOTION",
      display_state: reading.motion.display_state ?? reading.motion.state ?? 1,
      display_label: reading.motion.display_label ?? "No Motion",
      accel_x_g: reading.motion.accel_x_g ?? null,
      accel_y_g: reading.motion.accel_y_g ?? null,
      accel_z_g: reading.motion.accel_z_g ?? null,
      accel_magnitude_g: reading.motion.accel_magnitude_g ?? null,
      motion_delta_g: reading.motion.motion_delta_g ?? null,
      valid: reading.motion.valid ?? true,
      fall_event: reading.motion.fall_event ?? false,
    } : null;

    return ok(res, {
      patient_id: p.patient_id,
      device_id: reading.device_id ?? p.assigned_device_id ?? null,
      source: "LIVE_HARDWARE",
      connection_status: connStatus,
      status_label: statusLabel,
      last_received_at: reading.received_at ?? reading.receivedAt,
      last_measured_at: reading.measured_at,
      sequence: reading.sequence ?? reading.sequence_number ?? null,
      heart_rate: {
        raw_bpm: rawHr,
        filtered_bpm: hr,
        valid: Boolean(hrValid),
        signal_quality: reading.contact_quality ?? reading.contactQuality ?? "good",
        note: "Raw HR unavailable in firmware (raw PPG ADC samples displayed in waveform)",
      },
      spo2: {
        percentage: spo2,
        valid: Boolean(spo2Valid),
        signal_quality: reading.contact_quality ?? reading.contactQuality ?? "good",
        note: "Provisional uncalibrated MAX30102 R-curve. Not for clinical diagnostic use.",
      },
      motion,
      device_status: reading.device_status ?? device?.device_status ?? "ok",
      battery_percent: reading.battery_percent ?? device?.battery_percent ?? null,
      wifi_rssi: reading.wifi_rssi ?? null,
    });
  },

  async liveHistory(req, res) {
    await access.requirePatient(req.user, req.params.id);
    const { from, to, limit } = req.query;
    const maxLimit = Math.min(parseInt(limit, 10) || 100, 1000);
    const rawList = await store.readings.list(req.params.id, {
      from,
      to,
      limit: maxLimit,
      source: "esp32",
    });

    const items = rawList.map((r) => {
      const hr = r.hr ?? r.heart_rate ?? r.ppg?.heart_rate_bpm ?? null;
      const rawHr = r.raw_hr ?? r.raw_bpm ?? r.ppg?.raw_bpm ?? null;
      const spo2 = r.spo2 ?? r.ppg?.spo2_percent ?? (r.spo2_x10 != null ? r.spo2_x10 / 10 : null);
      return {
        reading_id: r.reading_id ?? r.readingId,
        patient_id: r.patient_id,
        device_id: r.device_id,
        source: "LIVE_HARDWARE",
        sequence: r.sequence ?? r.sequence_number ?? null,
        measured_at: r.measured_at,
        received_at: r.received_at ?? r.receivedAt,
        heart_rate: {
          raw_bpm: rawHr,
          filtered_bpm: hr,
          valid: r.ppg_signal_valid ?? r.ppgSignalValid ?? true,
        },
        spo2: {
          percentage: spo2,
          valid: r.spo2_valid ?? r.spo2Valid ?? true,
        },
        motion: r.motion ?? null,
      };
    });

    return ok(res, items, 200, { count: items.length });
  },
});
