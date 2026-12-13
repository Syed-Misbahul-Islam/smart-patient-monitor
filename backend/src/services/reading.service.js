import { conflict, forbidden, unprocessable } from "../utils/errors.js";
import { randomId, readingIdFor } from "../utils/ids.js";
import { ppgValid } from "./reading-quality.js";

const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const MAX_WAVEFORM_SAMPLES = 600; // ~12 seconds of 50 Hz rolling samples

/** Reading ingestion (section 6.1). Idempotent, preserves nulls and firmware quality states. */
export function createReadingService({ store, alertEngine, activity, config, websocketService = null }) {
  // In-memory rolling circular buffer for live hardware PPG waveforms only.
  // Never populated by demo data or synthetic fallbacks.
  const liveWaveformBuffers = new Map();
  const deviceToPatientMap = new Map();

  function normalizeMotion(rawMotion, fallDetected = false) {
    if (!rawMotion && fallDetected == null) return null;
    if (typeof rawMotion === "boolean") {
      return {
        state: 1,
        label: "NO_MOTION",
        display_state: 1,
        display_label: "No Motion",
        accel_x_g: null,
        accel_y_g: null,
        accel_z_g: null,
        accel_magnitude_g: null,
        motion_delta_g: null,
        valid: true,
        fall_event: Boolean(fallDetected || rawMotion),
      };
    }

    const m = rawMotion || {};
    let state = m.state ?? null;
    let label = m.label ? String(m.label).toUpperCase() : null;
    const delta = m.motion_delta_g ?? m.delta_g ?? null;

    let uiState = 1;
    let uiLabel = "NO_MOTION";
    let displayLabel = "No Motion";

    if (delta != null) {
      if (delta < 0.02) {
        uiState = 1;
        uiLabel = "NO_MOTION";
        displayLabel = "No Motion";
      } else if (delta < 0.10) {
        uiState = 2;
        uiLabel = "SLIGHT_MOTION";
        displayLabel = "Slight Motion";
      } else {
        uiState = 3;
        uiLabel = "HIGH_MOTION";
        displayLabel = "High Motion";
      }
    } else if (label) {
      if (label.includes("HIGH")) {
        uiState = 3;
        uiLabel = "HIGH_MOTION";
        displayLabel = "High Motion";
      } else if (label.includes("SLIGHT")) {
        uiState = 2;
        uiLabel = "SLIGHT_MOTION";
        displayLabel = "Slight Motion";
      } else {
        uiState = 1;
        uiLabel = "NO_MOTION";
        displayLabel = "No Motion";
      }
    } else if (state != null) {
      // Map firmware zero-based 0, 1, 2 to website states 1, 2, 3
      if (state === 0) {
        uiState = 1;
        uiLabel = "NO_MOTION";
        displayLabel = "No Motion";
      } else if (state === 1) {
        uiState = 2;
        uiLabel = "SLIGHT_MOTION";
        displayLabel = "Slight Motion";
      } else if (state === 2 || state === 3) {
        uiState = 3;
        uiLabel = "HIGH_MOTION";
        displayLabel = "High Motion";
      }
    }

    // High motion (State 3) is common during walking and must NEVER trigger a fall alert
    const isFall = Boolean(m.fall_event || (fallDetected && m.fall_event !== false));

    return {
      state: uiState,
      firmware_state: state,
      label: uiLabel,
      display_state: uiState,
      display_label: displayLabel,
      accel_x_g: m.accel_x_g ?? m.accel_x ?? null,
      accel_y_g: m.accel_y_g ?? m.accel_y ?? null,
      accel_z_g: m.accel_z_g ?? m.accel_z ?? null,
      accel_magnitude_g: m.accel_magnitude_g ?? m.magnitude_g ?? null,
      motion_delta_g: delta,
      valid: m.valid ?? true,
      fall_event: isFall,
    };
  }

  function recordLiveWaveform({
    patientId,
    deviceId,
    rawSamples = [],
    filteredSamples = [],
    sampleRateHz = 50,
    seq = null,
    measuredAt,
    receivedAt,
    contactQuality = "good",
    ppgSignalValid = true,
    hr = null,
    rawHr = null,
    spo2 = null,
    spo2Valid = true,
    motion = null,
  }) {
    if (deviceId && patientId) deviceToPatientMap.set(deviceId, patientId);
    const key = patientId || deviceId;
    if (!key) return;

    let buf = liveWaveformBuffers.get(key);
    if (!buf) {
      buf = {
        patient_id: patientId,
        device_id: deviceId,
        sample_rate_hz: sampleRateHz,
        last_sequence: seq,
        missing_packets: 0,
        last_measured_at: measuredAt,
        last_received_at: receivedAt,
        contact_quality: contactQuality,
        ppg_signal_valid: ppgSignalValid,
        hr,
        raw_hr: rawHr,
        spo2,
        spo2_valid: spo2Valid,
        motion,
        raw_samples: [],
        filtered_samples: [],
        timestamps: [],
      };
      liveWaveformBuffers.set(key, buf);
    }

    if (seq != null && buf.last_sequence != null) {
      if (seq > buf.last_sequence + 1) {
        buf.missing_packets += seq - buf.last_sequence - 1;
      }
      buf.last_sequence = seq;
    } else if (seq != null) {
      buf.last_sequence = seq;
    }

    buf.patient_id = patientId ?? buf.patient_id;
    buf.device_id = deviceId ?? buf.device_id;
    buf.sample_rate_hz = sampleRateHz;
    buf.last_measured_at = measuredAt;
    buf.last_received_at = receivedAt;
    buf.contact_quality = contactQuality;
    buf.ppg_signal_valid = ppgSignalValid;
    buf.hr = hr;
    buf.raw_hr = rawHr;
    buf.spo2 = spo2;
    buf.spo2_valid = spo2Valid;
    if (motion) buf.motion = motion;

    const count = Math.max(rawSamples.length, filteredSamples.length);
    if (count > 0) {
      const nowMs = Date.parse(measuredAt) || Date.now();
      const dtMs = 1000 / sampleRateHz;
      const startMs = nowMs - count * dtMs;

      for (let i = 0; i < count; i++) {
        buf.raw_samples.push(rawSamples[i] !== undefined ? rawSamples[i] : null);
        buf.filtered_samples.push(filteredSamples[i] !== undefined ? filteredSamples[i] : null);
        buf.timestamps.push(Math.round(startMs + i * dtMs));
      }

      if (buf.raw_samples.length > MAX_WAVEFORM_SAMPLES) {
        const excess = buf.raw_samples.length - MAX_WAVEFORM_SAMPLES;
        buf.raw_samples.splice(0, excess);
        buf.filtered_samples.splice(0, excess);
        buf.timestamps.splice(0, excess);
      }
    }
  }

  function summarise(r) {
    return {
      heart_rate_bpm: r.ppg?.heart_rate_bpm ?? null,
      spo2_percent: r.ppg?.spo2_percent ?? null,
      ppg_valid: r.ppg_valid,
      temperature_c: r.temperature?.temperature_c ?? null,
      fall_event: r.motion?.fall_event ?? null,
      attachment_quality: r.attachment?.attachment_quality ?? null,
      device_status: r.device_status ?? null,
    };
  }

  async function storeAndEvaluate(patientId, readingId, doc) {
    const { created, reading } = await store.readings.createIfAbsent(patientId, readingId, doc);
    if (!created) return { reading, created: false, latestUpdated: false, alerts: [] };
    const latestUpdated = await store.patients.applyLatest(patientId, {
      latest_reading_id: readingId,
      latest_measured_at: reading.measured_at,
      latest_received_at: reading.received_at,
      latest_summary: summarise(reading),
      source: reading.source,
      isSimulated: reading.isSimulated,
      is_simulated: reading.is_simulated,
      updated_at: reading.received_at,
    });
    const alerts = await alertEngine.evaluateReading(reading);
    return { reading, created: true, latestUpdated, alerts };
  }

  return {
    /** POST /api/v1/device/readings — full multi-sensor packet from an authenticated device. */
    async ingestDevicePacket(device, packet, receivedAt = new Date()) {
      if (packet.device_id !== device.device_id)
        throw forbidden("device_id does not match the authenticated device.", "DEVICE_ID_MISMATCH");
      if (!device.active) throw forbidden("This device is deactivated.", "DEVICE_INACTIVE");
      const patientId = device.assigned_patient_id;
      if (!patientId) throw conflict("DEVICE_NOT_ASSIGNED", "This device is not assigned to a patient.");
      if (packet.patient_id && packet.patient_id !== patientId)
        throw forbidden("This device is not assigned to that patient.", "DEVICE_PATIENT_MISMATCH");
      const measuredMs = Date.parse(packet.measured_at);
      if (measuredMs - receivedAt.getTime() > FUTURE_TOLERANCE_MS)
        throw unprocessable("MEASURED_AT_IN_FUTURE", "measured_at is too far in the future; check the device clock.");

      const received_at = receivedAt.toISOString();
      const delayed = receivedAt.getTime() - measuredMs > config.delayedReadingAfterMs;
      const readingId = readingIdFor(device.device_id, packet.message_id);
      const normalizedMotion = packet.motion ? normalizeMotion(packet.motion, packet.motion?.fall_event) : null;
      const doc = {
        source: "device",
        isSimulated: false,
        is_simulated: false,
        schema_version: packet.schema_version,
        message_id: packet.message_id,
        sequence_number: packet.sequence_number,
        device_id: device.device_id,
        patient_id: patientId,
        firmware_version: packet.firmware_version ?? null,
        measured_at: new Date(measuredMs).toISOString(),
        sent_at: packet.sent_at ? new Date(packet.sent_at).toISOString() : null,
        received_at,
        delayed,
        device_status: packet.device_status,
        battery_percent: packet.battery_percent ?? null,
        wifi_rssi: packet.wifi_rssi ?? null,
        ppg: packet.ppg ?? null,
        temperature: packet.temperature ?? null,
        motion: normalizedMotion || packet.motion || null,
        attachment: packet.attachment ?? null,
        // Flat aliases for backwards compatibility with frontends expecting flat vitals
        hr: packet.ppg?.heart_rate_bpm ?? null,
        heart_rate: packet.ppg?.heart_rate_bpm ?? null,
        spo2: packet.ppg?.spo2_percent ?? null,
        temperature_c: packet.temperature?.temperature_c ?? null,
        fall_detected: Boolean(packet.motion?.fall_event),
        contact_quality: packet.attachment?.attachment_quality ?? "good",
      };
      doc.ppg_valid = ppgValid(doc);

      const rawSamples = packet.ppg?.raw_samples ?? [];
      const filteredSamples = packet.ppg?.filtered_samples ?? [];
      const sampleRateHz = packet.ppg?.sample_rate_hz ?? 50;
      recordLiveWaveform({
        patientId,
        deviceId: device.device_id,
        rawSamples,
        filteredSamples,
        sampleRateHz,
        seq: packet.sequence_number,
        measuredAt: doc.measured_at,
        receivedAt: received_at,
        contactQuality: packet.attachment?.attachment_quality ?? "good",
        ppgSignalValid: Boolean(doc.ppg_valid),
        hr: packet.ppg?.heart_rate_bpm ?? null,
        rawHr: packet.ppg?.heart_rate_bpm ?? null,
        spo2: packet.ppg?.spo2_percent ?? null,
        spo2Valid: Boolean(doc.ppg_valid),
        motion: doc.motion,
      });

      const res = await storeAndEvaluate(patientId, readingId, doc);
      await store.devices.touch(device.device_id, {
        seen_at: received_at,
        connection_status: "online",
        firmware_version: packet.firmware_version ?? device.firmware_version ?? null,
        last_sequence_number: packet.sequence_number,
        device_status: packet.device_status,
        ...(packet.battery_percent != null ? { battery_percent: packet.battery_percent } : {}),
        updated_at: received_at,
      });

      if (websocketService) {
        websocketService.broadcastVitals({
          bedId: patientId === "patient_001" ? "04" : patientId,
          patientId,
          hr: doc.hr,
          spo2: doc.spo2,
          temp: doc.temperature_c,
          motion: doc.motion,
          contactQuality: doc.attachment?.attachment_quality,
          ppgValid: Boolean(doc.ppg_valid),
          fall_detected: Boolean(doc.motion?.fall_event),
          readingId,
          timestamp: doc.measured_at,
        });
        if (rawSamples.length > 0 || filteredSamples.length > 0) {
          websocketService.broadcastWaveform({
            bedId: patientId === "patient_001" ? "04" : patientId,
            patientId,
            raw_samples: rawSamples,
            filtered_samples: filteredSamples,
            sample_rate_hz: sampleRateHz,
            timestamp: doc.measured_at,
          });
        }
      }

      return {
        message_id: packet.message_id,
        reading_id: readingId,
        stored: res.created,
        duplicate: !res.created,
        delayed: res.reading.delayed,
        latest_updated: res.latestUpdated,
        alerts_raised: res.alerts.filter((a) => a.created).length,
      };
    },

    /**
     * POST /api/devices/:deviceId/readings or POST /api/readings with source="esp32"
     * Handles live readings from ESP32 DevKit V1 (Section 5 of specification).
     */
    async ingestEsp32(device, packet, receivedAt = new Date()) {
      const deviceId = packet.deviceId || packet.device_id || device?.device_id;
      if (device && deviceId && device.device_id !== deviceId) {
        throw forbidden("device_id does not match the authenticated device.", "DEVICE_ID_MISMATCH");
      }
      if (device && !device.active) {
        throw forbidden("This device is deactivated.", "DEVICE_INACTIVE");
      }

      const assignedPatientId = device?.assigned_patient_id;
      const explicitPatientId = packet.patientId || packet.patient_id;
      if (!assignedPatientId && !explicitPatientId) {
        throw conflict("DEVICE_NOT_ASSIGNED", "This device is not assigned to a patient.");
      }
      if (assignedPatientId && explicitPatientId && explicitPatientId !== assignedPatientId) {
        throw forbidden("This device is not assigned to that patient.", "DEVICE_PATIENT_MISMATCH");
      }
      const patientId = assignedPatientId || explicitPatientId;

      const received_at = receivedAt.toISOString();
      const measuredMs = packet.measured_at ? Date.parse(packet.measured_at) : receivedAt.getTime();
      if (measuredMs - receivedAt.getTime() > FUTURE_TOLERANCE_MS) {
        throw unprocessable("MEASURED_AT_IN_FUTURE", "measured_at is too far in the future; check device clock.");
      }
      const delayed = receivedAt.getTime() - measuredMs > config.delayedReadingAfterMs;

      // Extract HR (number or nested object per Section 6)
      let hr = null;
      let raw_bpm = null;
      let hr_valid = true;
      if (typeof packet.heart_rate === "object" && packet.heart_rate !== null) {
        hr = packet.heart_rate.filtered_bpm ?? packet.heart_rate.bpm ?? packet.heart_rate.value ?? null;
        raw_bpm = packet.heart_rate.raw_bpm ?? null;
        hr_valid = packet.heart_rate.valid ?? (hr != null);
      } else if (typeof packet.heart_rate === "number") {
        hr = packet.heart_rate;
      } else if (typeof packet.hr === "number") {
        hr = packet.hr;
      }

      // Extract SpO2 (number, nested object, or spo2_x10)
      let spo2_percent = null;
      let spo2_x10 = null;
      let spo2_valid = true;
      if (typeof packet.spo2 === "object" && packet.spo2 !== null) {
        spo2_percent = packet.spo2.percentage ?? packet.spo2.value ?? null;
        spo2_valid = packet.spo2.valid ?? (spo2_percent != null);
        spo2_x10 = spo2_percent != null ? Math.round(spo2_percent * 10) : null;
      } else if (packet.spo2_x10 != null) {
        spo2_x10 = packet.spo2_x10;
        spo2_percent = Math.round(spo2_x10) / 10;
        spo2_valid = packet.spo2Valid ?? packet.spo2_valid ?? true;
      } else if (typeof packet.spo2 === "number") {
        spo2_percent = packet.spo2;
        spo2_x10 = Math.round(packet.spo2 * 10);
        spo2_valid = packet.spo2Valid ?? packet.spo2_valid ?? true;
      } else {
        spo2_valid = packet.spo2Valid ?? packet.spo2_valid ?? false;
      }

      // Motion classification (States 1, 2, 3)
      const motionData = normalizeMotion(packet.motion, packet.fallDetected ?? packet.fall_detected);

      const ppgSignalValid = packet.ppgSignalValid ?? packet.ppg_signal_valid ?? hr_valid;
      const contactQuality = packet.contactQuality ?? packet.contact_quality ?? null;
      const temperatureC = packet.temperatureC ?? packet.temperature_c ?? null;
      const fallDetected = motionData ? motionData.fall_event : Boolean(packet.fallDetected ?? packet.fall_detected);
      const seq = packet.sequence ?? packet.sequence_number ?? null;
      const uptime = packet.deviceUptimeMs ?? packet.device_uptime_ms ?? null;
      const fw = packet.firmwareVersion ?? packet.firmware_version ?? device?.firmware_version ?? null;

      const messageId = packet.packet_id || packet.messageId || packet.message_id || (seq != null ? `seq-${seq}` : null);
      const readingId = messageId && device ? readingIdFor(device.device_id, messageId) : randomId("r");

      const doc = {
        patientId,
        patient_id: patientId,
        deviceId: device?.device_id ?? deviceId ?? null,
        device_id: device?.device_id ?? deviceId ?? null,
        packet_id: packet.packet_id ?? messageId,
        source: "esp32",
        mode: "live",
        isSimulated: false,
        is_simulated: false,
        hr,
        heart_rate: hr,
        raw_hr: raw_bpm,
        heart_rate_valid: hr_valid,
        spo2_x10,
        spo2: spo2_percent,
        spo2Valid: Boolean(spo2_valid),
        spo2_valid: Boolean(spo2_valid),
        ppgSignalValid: Boolean(ppgSignalValid),
        ppg_signal_valid: Boolean(ppgSignalValid),
        contactQuality,
        contact_quality: contactQuality ?? "unknown",
        temperatureC,
        temperature_c: temperatureC,
        fallDetected: Boolean(fallDetected),
        fall_detected: Boolean(fallDetected),
        sequence: seq,
        sequence_number: seq,
        deviceUptimeMs: uptime,
        device_uptime_ms: uptime,
        firmwareVersion: fw,
        firmware_version: fw,
        measured_at: new Date(measuredMs).toISOString(),
        sent_at: packet.sent_at ? new Date(packet.sent_at).toISOString() : null,
        received_at,
        receivedAt: received_at,
        delayed,
        device_status: packet.device_status ?? "ok",
        battery_percent: packet.batteryPercent ?? packet.battery_percent ?? null,
        wifi_rssi: packet.wifi_rssi ?? null,
        ppg: {
          heart_rate_bpm: hr,
          raw_bpm: raw_bpm,
          spo2_percent: spo2_valid ? spo2_percent : null,
          signal_quality: ppgSignalValid ? "good" : "poor",
          contact_valid: contactQuality ? contactQuality === "good" : true,
          algorithm_status: ppgSignalValid ? "valid" : "insufficient_signal",
        },
        temperature: temperatureC != null ? { temperature_c: temperatureC } : null,
        motion: motionData,
        attachment: contactQuality ? { attachment_quality: contactQuality } : null,
        ppg_valid: Boolean(ppgSignalValid && hr != null),
      };

      const rawSamples = packet.raw_ppg ?? packet.rawSamples ?? packet.waveform?.raw ?? packet.ppg?.raw_samples ?? [];
      const filteredSamples = packet.filtered_ppg ?? packet.filteredSamples ?? packet.waveform?.filtered ?? packet.ppg?.filtered_samples ?? [];
      const sampleRateHz = packet.sample_rate_hz ?? packet.sampleRateHz ?? packet.waveform?.sample_rate_hz ?? packet.ppg?.sample_rate_hz ?? 50;

      doc.raw_ppg = rawSamples;
      doc.filtered_ppg = filteredSamples;
      doc.sample_rate_hz = sampleRateHz;

      if (rawSamples.length > 0 || filteredSamples.length > 0 || hr != null || spo2_percent != null || motionData != null) {
        recordLiveWaveform({
          patientId,
          deviceId: device?.device_id ?? deviceId ?? null,
          rawSamples,
          filteredSamples,
          sampleRateHz,
          seq,
          measuredAt: doc.measured_at,
          receivedAt: received_at,
          contactQuality: contactQuality ?? "good",
          ppgSignalValid: Boolean(ppgSignalValid),
          hr,
          rawHr: raw_bpm,
          spo2: spo2_percent,
          spo2Valid: Boolean(spo2_valid),
          motion: motionData,
        });
      }

      const res = await storeAndEvaluate(patientId, readingId, doc);

      if (device) {
        await store.devices.touch(device.device_id, {
          seen_at: received_at,
          last_reading_at: received_at,
          connection_status: "online",
          firmware_version: fw,
          last_sequence_number: seq,
          updated_at: received_at,
        });
      }

      if (websocketService) {
        websocketService.broadcastVitals({
          bedId: patientId === "patient_001" ? "04" : patientId,
          patientId,
          hr,
          spo2: spo2_percent,
          temp: temperatureC,
          motion: motionData,
          contactQuality: contactQuality ?? "good",
          ppgValid: Boolean(ppgSignalValid),
          fall_detected: Boolean(motionData?.fall_event),
          readingId,
          timestamp: doc.measured_at,
        });
        if (rawSamples.length > 0 || filteredSamples.length > 0) {
          websocketService.broadcastWaveform({
            bedId: patientId === "patient_001" ? "04" : patientId,
            patientId,
            raw_samples: rawSamples,
            filtered_samples: filteredSamples,
            sample_rate_hz: sampleRateHz,
            timestamp: doc.measured_at,
          });
        }
      }

      return {
        success: true,
        message: "Reading accepted",
        device_id: device?.device_id ?? deviceId ?? null,
        sequence: seq,
        readingId,
        reading_id: readingId,
        receivedAt: received_at,
        received_at,
        stored: res.created,
        duplicate: !res.created,
        delayed: res.reading.delayed,
        latest_updated: res.latestUpdated,
        alerts_raised: res.alerts.filter((a) => a.created).length,
      };
    },

    /**
     * POST /api/readings — the original, tested route. Same payload as before; stored in the same
     * patients/{patient_id}/readings sub-collection, normalised to the new reading shape.
     * There is no message_id in this payload, so retries cannot be de-duplicated here.
     */
    async ingestLegacy(payload, receivedAt = new Date(), device = null) {
      if (payload.source === "esp32") {
        return this.ingestEsp32(device, payload, receivedAt);
      }

      const received_at = receivedAt.toISOString();
      const patientId = payload.patient_id || payload.patientId;
      const existing = await store.patients.get(patientId);
      if (!existing) {
        await store.patients.upsert(patientId, {
          display_name: null,
          monitoring_status: "active",
          assigned_nurse_ids: [],
          assigned_doctor_ids: [],
          created_via: "legacy_api",
          created_at: received_at,
          updated_at: received_at,
        });
        await activity.log({ action: "patient.created_by_legacy_reading", patient_id: patientId });
      }
      const cq = payload.contact_quality ?? payload.contactQuality ?? "unknown";
      const hr = payload.heart_rate ?? payload.hr ?? null;
      const spo2 = payload.spo2 ?? (payload.spo2_x10 != null ? payload.spo2_x10 / 10 : null);
      const spo2_x10 = payload.spo2_x10 ?? (spo2 != null ? Math.round(spo2 * 10) : null);
      const isSimulated = payload.isSimulated !== undefined ? payload.isSimulated : true;
      const doc = {
        source: payload.source ?? "simulation",
        mode: payload.mode ?? "demo",
        isSimulated,
        is_simulated: isSimulated,
        schema_version: 0,
        message_id: null,
        sequence_number: null,
        device_id: payload.device_id ?? payload.deviceId ?? null,
        deviceId: payload.device_id ?? payload.deviceId ?? null,
        patient_id: patientId,
        patientId,
        firmware_version: null,
        measured_at: payload.measured_at ? new Date(payload.measured_at).toISOString() : received_at,
        sent_at: null,
        received_at,
        receivedAt: received_at,
        delayed: false,
        device_status: null,
        battery_percent: null,
        wifi_rssi: null,
        hr,
        heart_rate: hr,
        spo2,
        spo2_x10,
        spo2Valid: payload.spo2Valid ?? payload.spo2_valid ?? (spo2 != null),
        ppgSignalValid: payload.ppgSignalValid ?? payload.ppg_signal_valid ?? true,
        ppg: {
          heart_rate_bpm: hr,
          spo2_percent: spo2,
          contact_valid: cq === "good" ? true : cq === "unknown" ? null : false,
          algorithm_status: null,
        },
        temperature: payload.temperatureC != null || payload.temperature_c != null ? { temperature_c: payload.temperatureC ?? payload.temperature_c } : null,
        motion: { fall_event: payload.fall_detected ?? payload.fallDetected ?? null },
        attachment: { attachment_quality: cq },
        fall_detected: payload.fall_detected ?? payload.fallDetected ?? null,
        contact_quality: cq,
      };
      doc.ppg_valid = ppgValid(doc);
      const readingId = randomId("r");
      const res = await storeAndEvaluate(patientId, readingId, doc);

      if (websocketService) {
        websocketService.broadcastVitals({
          bedId: patientId === "patient_001" ? "04" : patientId,
          patientId,
          hr: doc.hr,
          spo2: doc.spo2,
          temp: doc.temperature?.temperature_c,
          motion: doc.motion,
          contactQuality: doc.contact_quality,
          ppgValid: Boolean(doc.ppg_valid),
          fall_detected: Boolean(doc.fall_detected),
          readingId,
          timestamp: doc.measured_at,
        });
      }

      return {
        success: true,
        readingId,
        reading_id: readingId,
        receivedAt: received_at,
        received_at,
        patient_id: patientId,
        stored: true,
        alerts_raised: res.alerts.filter((a) => a.created).length,
      };
    },

    /**
     * Retrieve rolling PPG waveform frame for live hardware monitoring.
     * Guaranteed never to return synthetic or demo data.
     */
    getLiveWaveform(identifier) {
      let targetId = identifier;
      if (deviceToPatientMap.has(identifier)) {
        targetId = deviceToPatientMap.get(identifier);
      }
      const buf = liveWaveformBuffers.get(targetId) || liveWaveformBuffers.get(identifier);
      if (!buf) {
        return {
          live: true,
          status: "no_signal",
          reason: "No live hardware data received yet.",
          patient_id: targetId,
          device_id: null,
          sample_rate_hz: 50,
          last_sequence: null,
          missing_packets: 0,
          contact_quality: "no_contact",
          ppg_signal_valid: false,
          hr: null,
          raw_hr: null,
          spo2: null,
          spo2_valid: false,
          motion: null,
          last_measured_at: null,
          last_received_at: null,
          raw_samples: [],
          filtered_samples: [],
          timestamps: [],
        };
      }

      const isStale = Date.now() - (Date.parse(buf.last_received_at) || 0) > 12000;
      if (isStale) {
        return {
          live: true,
          status: "no_signal",
          reason: "Live hardware connection timed out (>12s).",
          patient_id: buf.patient_id,
          device_id: buf.device_id,
          sample_rate_hz: buf.sample_rate_hz,
          last_sequence: buf.last_sequence,
          missing_packets: buf.missing_packets,
          contact_quality: buf.contact_quality,
          ppg_signal_valid: false,
          hr: buf.hr,
          raw_hr: buf.raw_hr ?? null,
          spo2: buf.spo2,
          spo2_valid: buf.spo2_valid ?? false,
          motion: buf.motion ?? null,
          last_measured_at: buf.last_measured_at,
          last_received_at: buf.last_received_at,
          raw_samples: [],
          filtered_samples: [],
          timestamps: [],
        };
      }

      return {
        live: true,
        status: buf.ppg_signal_valid ? "streaming" : "poor_signal",
        patient_id: buf.patient_id,
        device_id: buf.device_id,
        sample_rate_hz: buf.sample_rate_hz,
        last_sequence: buf.last_sequence,
        missing_packets: buf.missing_packets,
        contact_quality: buf.contact_quality,
        ppg_signal_valid: buf.ppg_signal_valid,
        hr: buf.hr,
        raw_hr: buf.raw_hr ?? null,
        spo2: buf.spo2,
        spo2_valid: buf.spo2_valid ?? true,
        motion: buf.motion ?? null,
        last_measured_at: buf.last_measured_at,
        last_received_at: buf.last_received_at,
        raw_samples: buf.raw_samples.slice(-MAX_WAVEFORM_SAMPLES),
        filtered_samples: buf.filtered_samples.slice(-MAX_WAVEFORM_SAMPLES),
        timestamps: buf.timestamps.slice(-MAX_WAVEFORM_SAMPLES),
      };
    },
    recordLiveWaveform,
  };
}
