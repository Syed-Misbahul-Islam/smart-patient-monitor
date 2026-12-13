import { Router } from "express";
import { randomId, readingIdFor } from "../utils/ids.js";
import { bedToPatientId, normalizeBedId, patientToBedId } from "../services/websocket.service.js";
import { AppError } from "../utils/errors.js";

/**
 * Routes for live vitals ingestion and STM32 on-device graded alerts.
 * Data flow: STM32 → ESP32 (UART) → Backend Server → Database → Dashboard (WebSocket).
 */
export function vitalsRoutes(services) {
  const r = Router();
  const { store, alertEngine, activity, notifications, websocketService, readings } = services;

  /**
   * POST /api/vitals
   * Primary ingestion endpoint for ESP32 posting readings:
   * Body: { bedId, hr, spo2, rr, hrv, temp, sqi, timestamp, raw_samples, filtered_samples, motion_state, fall_detected }
   */
  r.post("/api/vitals", async (req, res, next) => {
    try {
      const body = req.body || {};
      const bedId = normalizeBedId(body.bedId || body.bed || body.patientId || "04");
      const patientId = bedToPatientId(bedId);
      const deviceId = req.device?.device_id || body.deviceId || body.device_id || "dev_001";

      const now = new Date();
      const measuredAt = body.timestamp ? new Date(body.timestamp).toISOString() : now.toISOString();
      const receivedAt = now.toISOString();

      // Extract physiological vitals
      const hr = body.hr != null ? Number(body.hr) : (body.heart_rate != null ? Number(body.heart_rate) : null);
      const spo2 = body.spo2 != null ? Number(body.spo2) : null;
      const rr = body.rr != null ? Number(body.rr) : (body.respiration_rate != null ? Number(body.respiration_rate) : null);
      const hrv = body.hrv != null ? Number(body.hrv) : null;
      const temp = body.temp != null ? Number(body.temp) : (body.temperature != null ? Number(body.temperature) : null);
      const rawSqi = body.sqi != null ? Number(body.sqi) : null;
      const sqi = rawSqi != null ? (rawSqi > 1 ? rawSqi / 100 : rawSqi) : 0.95;

      const fallDetected = Boolean(body.fall_detected || body.fall || body.motion?.fall_event);
      const motionState = body.motion_state ?? (body.motion?.state ?? (body.motion?.ui_state ?? 1));
      const motionLabel = motionState === 3 ? "HIGH_MOTION" : motionState === 2 ? "SLIGHT_MOTION" : "NO_MOTION";

      const rawSamples = Array.isArray(body.raw_samples) ? body.raw_samples : [];
      const filteredSamples = Array.isArray(body.filtered_samples) ? body.filtered_samples : [];

      // Determine validity based on SQI and physiological range
      const ppgValid = (sqi >= 0.3) && (hr === null || (hr >= 30 && hr <= 230));

      // Key reading in database by patient/bedId + timestamp for trend history
      const timestampMs = Date.parse(measuredAt) || now.getTime();
      const readingId = readingIdFor(patientId, timestampMs);

      const readingDoc = {
        source: "esp32",
        isSimulated: false,
        is_simulated: false,
        reading_id: readingId,
        readingId,
        message_id: body.message_id || `msg_${timestampMs}`,
        sequence_number: body.sequence ?? body.sequence_number ?? null,
        device_id: deviceId,
        patient_id: patientId,
        bed_id: bedId,
        measured_at: measuredAt,
        received_at: receivedAt,
        delayed: false,
        device_status: body.device_status || "ok",
        battery_percent: body.battery_percent ?? 95,
        ppg: {
          heart_rate_bpm: hr,
          spo2_percent: spo2,
          rr,
          hrv,
          sqi,
          raw_samples: rawSamples,
          filtered_samples: filteredSamples,
          sample_rate_hz: body.sample_rate_hz || 50,
        },
        temperature: temp != null ? { temperature_c: temp } : null,
        motion: {
          state: motionState,
          display_state: motionState,
          label: motionLabel,
          display_label: motionLabel === "HIGH_MOTION" ? "High Motion" : motionLabel === "SLIGHT_MOTION" ? "Slight Motion" : "No Motion",
          fall_event: fallDetected,
        },
        attachment: {
          attachment_quality: sqi >= 0.5 ? "good" : "poor",
        },
        ppg_valid: ppgValid,
        // Flat vitals fields for legacy client compatibility
        hr,
        heart_rate: hr,
        spo2,
        rr,
        hrv,
        sqi,
        temperature_c: temp,
        fall_detected: fallDetected,
        contact_quality: sqi >= 0.5 ? "good" : "poor",
      };

      // 1. Store reading in database keyed by bedId + timestamp for trend history
      const { created, reading } = await store.readings.createIfAbsent(patientId, readingId, readingDoc);

      // 2. Update patient record with latest vitals
      await store.patients.applyLatest(patientId, {
        latest_reading_id: readingId,
        latest_measured_at: measuredAt,
        latest_received_at: receivedAt,
        latest_summary: {
          heart_rate_bpm: hr,
          spo2_percent: spo2,
          ppg_valid: ppgValid,
          temperature_c: temp,
          fall_event: fallDetected,
          attachment_quality: readingDoc.attachment.attachment_quality,
          device_status: "ok",
          sqi,
          rr,
          hrv,
        },
        source: "esp32",
        isSimulated: false,
        is_simulated: false,
        updated_at: receivedAt,
      });

      // 3. Keep device online in store
      if (store.devices?.touch) {
        await store.devices.touch(deviceId, {
          seen_at: receivedAt,
          connection_status: "online",
          device_status: "ok",
          updated_at: receivedAt,
        });
      }

      // 4. Record into rolling circular buffer for live waveform requests
      if (readings?.recordLiveWaveform) {
        readings.recordLiveWaveform({
          patientId,
          deviceId,
          rawSamples,
          filteredSamples,
          sampleRateHz: body.sample_rate_hz || 50,
          measuredAt,
          receivedAt,
          contactQuality: readingDoc.attachment.attachment_quality,
          ppgSignalValid: ppgValid,
          hr,
          rawHr: hr,
          spo2,
          spo2Valid: ppgValid,
          motion: readingDoc.motion,
        });
      }

      // 5. Evaluate physiological & motion alert rules
      const alerts = alertEngine ? await alertEngine.evaluateReading(reading) : [];

      // 6. Push new readings to connected dashboards over WebSocket in real time
      if (websocketService) {
        websocketService.broadcastVitals({
          bedId,
          patientId,
          hr,
          spo2,
          rr,
          hrv,
          temp,
          sqi,
          motion: readingDoc.motion,
          contactQuality: readingDoc.attachment.attachment_quality,
          ppgValid,
          fall_detected: fallDetected,
          readingId,
          timestamp: measuredAt,
        });

        if (rawSamples.length > 0 || filteredSamples.length > 0) {
          websocketService.broadcastWaveform({
            bedId,
            patientId,
            raw_samples: rawSamples,
            filtered_samples: filteredSamples,
            sample_rate_hz: body.sample_rate_hz || 50,
            timestamp: measuredAt,
          });
        }
      }

      return res.status(201).json({
        success: true,
        message: "Vitals stored and broadcast to dashboards",
        bedId,
        patientId,
        readingId,
        receivedAt,
        stored: created,
        alertsRaised: alerts.filter((a) => a.created).length,
        data: reading,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/alerts/graded and POST /api/v1/alerts/graded
   * Endpoint for on-device severity-graded alerts from STM32.
   * Body: { bedId, alertType, grade, severity, message, vitals, timestamp }
   */
  const handleGradedAlert = async (req, res, next) => {
    try {
      const body = req.body || {};
      const bedId = normalizeBedId(body.bedId || body.bed || body.patientId || "04");
      const patientId = bedToPatientId(bedId);
      const alertType = String(body.alertType || body.type || "CRITICAL_VITALS").toUpperCase();
      const grade = String(body.grade || body.severity || "HIGH").toUpperCase();

      // Map hardware grade to system severity
      const mappedSeverity =
        grade === "CRITICAL" || grade === "FATAL" || grade === "HIGH"
          ? "critical"
          : grade === "MEDIUM" || grade === "MODERATE"
          ? "warning"
          : "info";

      // Categorize alert
      const category = alertType.includes("FALL")
        ? "fall"
        : alertType.includes("CONTACT") || alertType.includes("SQI") || alertType.includes("SIGNAL")
        ? "technical"
        : "physiological";

      const now = new Date().toISOString();
      const triggeredAt = body.timestamp ? new Date(body.timestamp).toISOString() : now;

      const titleMap = {
        FALL_DETECTED: "Patient Fall Detected",
        TACHYCARDIA: "Severe Tachycardia Alert",
        BRADYCARDIA: "Critical Bradycardia Alert",
        DESATURATION: "Acute Hypoxemia / SpO2 Drop",
        APNEA: "Respiration Arrest / Apnea",
        POOR_SIGNAL_QUALITY: "Sensor Detached / Poor Contact",
        CRITICAL_VITALS: "Critical Physiological Deterioration",
      };

      const title = body.title || titleMap[alertType] || `STM32 On-Device Alert: ${alertType}`;
      const defaultMessage = `On-device ${grade} alert: ${alertType} detected at Bed ${bedId}. Immediate nursing review required.`;
      const message = body.message || defaultMessage;

      // Check if an active alert for this rule already exists
      const ruleId = `stm32_${alertType.toLowerCase()}`;
      const openAlert = await store.alerts.findOpen(patientId, ruleId);

      let alertDoc;
      if (openAlert) {
        alertDoc = await store.alerts.update(openAlert.alert_id, {
          occurrences: (openAlert.occurrences || 1) + 1,
          last_triggered_at: triggeredAt,
          message,
          grade,
          severity: mappedSeverity,
          updated_at: now,
        });
      } else {
        alertDoc = {
          alert_id: randomId("alert"),
          patient_id: patientId,
          bed_id: bedId,
          device_id: req.device?.device_id || body.deviceId || "dev_001",
          category,
          severity: mappedSeverity,
          grade,
          title,
          message,
          rule_id: ruleId,
          rule_version: 1,
          demo: false,
          status: "active",
          occurrences: 1,
          triggered_at: triggeredAt,
          last_triggered_at: triggeredAt,
          created_at: now,
          vitals: body.vitals || null,
          source: "stm32_on_device",
          acknowledged_at: null,
          acknowledged_by: null,
          resolved_at: null,
          resolved_by: null,
          escalated: false,
          escalated_at: null,
        };
        await store.alerts.create(alertDoc);
      }

      // Forward to nurse app via notification service
      if (notifications?.dispatchForAlert) {
        await notifications.dispatchForAlert(alertDoc, { reason: "on_device_hardware_trigger" });
      }

      // Log in audit activity trail
      if (activity?.log) {
        await activity.log({
          action: "alert.stm32_hardware_graded",
          alert_id: alertDoc.alert_id,
          patient_id: patientId,
          details: { grade, alertType, bedId },
        });
      }

      // Push real-time alert over WebSocket to all dashboards
      if (websocketService) {
        websocketService.broadcastAlert(alertDoc);
      }

      return res.status(201).json({
        success: true,
        message: "STM32 graded alert registered and forwarded to nurse app with acknowledgement tracking",
        alert_id: alertDoc.alert_id,
        status: alertDoc.status,
        severity: alertDoc.severity,
        grade: alertDoc.grade,
        bedId,
        patientId,
        data: alertDoc,
      });
    } catch (err) {
      next(err);
    }
  };

  r.post("/api/alerts/graded", handleGradedAlert);
  r.post("/api/v1/alerts/graded", handleGradedAlert);

  /**
   * Fast acknowledgement endpoint for dashboard buttons (supports both unauthenticated nurse monitor and authenticated users)
   */
  const handleAcknowledge = async (req, res, next) => {
    try {
      const alertId = req.params.id;
      const alert = await store.alerts.get(alertId);
      if (!alert) {
        throw new AppError(404, "ALERT_NOT_FOUND", "Alert not found.");
      }

      const now = new Date().toISOString();
      const nurseId = req.user?.user_id || req.body?.nurseId || "nurse_bedside";

      const updated = await store.alerts.update(alertId, {
        status: "acknowledged",
        acknowledged_by: nurseId,
        acknowledged_at: now,
        updated_at: now,
      });

      if (activity?.log) {
        await activity.log({
          action: "alert.acknowledged",
          alert_id: alertId,
          patient_id: alert.patient_id,
          by: nurseId,
        });
      }

      if (websocketService) {
        websocketService.broadcastAlertUpdate(updated);
      }

      return res.status(200).json({
        success: true,
        message: "Alert acknowledged successfully",
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  };

  r.post("/api/alerts/:id/acknowledge-bedside", handleAcknowledge);
  r.patch("/api/alerts/:id/acknowledge-bedside", handleAcknowledge);

  return r;
}

