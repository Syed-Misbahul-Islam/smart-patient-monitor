import { Router } from "express";
import { validate } from "../middleware/validate-request.js";
import { esp32ReadingSchema, legacyReadingSchema } from "../validators/reading.schema.js";
import { AppError } from "../utils/errors.js";

/**
 * Route POST /api/readings, kept compatible with existing tests and extended for ESP32.
 * Also adds dedicated route POST /api/devices/:deviceId/readings for hardware ingestion.
 */
export function readingRoutes({ readings, devices, config, deviceAuthMw }) {
  const r = Router();

  // Helper middleware for optional/conditional device auth
  const optionalDeviceAuth = async (req, res, next) => {
    if (req.get("authorization") || req.get("x-api-key") || req.get("x-device-key")) {
      return deviceAuthMw(req, res, next);
    }
    if (!config.allowLegacyUnauthenticated) {
      return deviceAuthMw(req, res, next);
    }
    next();
  };

  r.post(
    "/api/readings",
    optionalDeviceAuth,
    validate({ body: legacyReadingSchema }, { code: "INVALID_READING", message: "The reading payload is invalid." }),
    async (req, res) => {
      const patientId = req.valid.body.patient_id || req.valid.body.patientId;
      if (req.device && req.device.assigned_patient_id !== patientId) {
        throw new AppError(403, "DEVICE_PATIENT_MISMATCH", "This device is not assigned to that patient.");
      }

      // If source === "esp32", require device authentication
      if (req.valid.body.source === "esp32") {
        if (!req.device) {
          throw new AppError(401, "DEVICE_UNAUTHENTICATED", "Device credentials are required for live ESP32 ingestion.");
        }
        const data = await readings.ingestEsp32(req.device, req.valid.body);
        return res.status(201).json({
          success: true,
          readingId: data.readingId,
          receivedAt: data.receivedAt,
          message: "Reading stored",
          data,
        });
      }

      const data = await readings.ingestLegacy(req.valid.body, new Date(), req.device);
      res.status(201).json({
        success: true,
        readingId: data.readingId,
        receivedAt: data.receivedAt,
        message: "Reading stored",
        data,
      });
    },
  );

  r.post(
    "/api/devices/:deviceId/readings",
    deviceAuthMw,
    validate({ body: esp32ReadingSchema }, { code: "INVALID_READING", status: 422, message: "The reading payload is invalid." }),
    async (req, res) => {
      if (req.device.device_id !== req.params.deviceId) {
        throw new AppError(403, "DEVICE_ID_MISMATCH", "Authenticated device does not match the route deviceId.");
      }
      const data = await readings.ingestEsp32(req.device, { ...req.valid.body, deviceId: req.params.deviceId });
      res.status(data.stored ? 201 : 200).json({
        success: true,
        message: "Reading accepted",
        device_id: req.params.deviceId,
        sequence: data.sequence ?? req.valid.body.sequence ?? req.valid.body.sequence_number ?? null,
        readingId: data.readingId,
        reading_id: data.readingId,
        receivedAt: data.receivedAt,
        received_at: data.received_at ?? data.receivedAt,
        data,
      });
    },
  );

  return r;
}
