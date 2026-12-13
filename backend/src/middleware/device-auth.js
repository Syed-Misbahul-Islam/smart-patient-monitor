import { AppError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

/**
 * Device authentication:
 *  - "Authorization: Device <device_id>:<secret>" (per-device revocable secret)
 *  - "X-API-Key: <key>" or "X-Device-Key: <key>" or "Authorization: Bearer <key>"
 *  - Matches against registered credentials or ESP32_DEVICE_API_KEY.
 * Each device has its own identity; ESP32 firmware never holds Firebase credentials.
 */
export function deviceAuth({ devices, config }) {
  return async (req, _res, next) => {
    const rawAuth = req.get("authorization") ?? "";
    const authHeader = rawAuth.trim();
    const rawApiKey = req.get("x-api-key") ?? req.get("x-device-key");
    const apiKey = rawApiKey ? rawApiKey.trim() : null;
    const endpoint = req.originalUrl || req.url;
    const timestamp = new Date().toISOString();

    const fail = (reason, deviceId = null, authMethod = "none", status = 401, message = "Device credentials are missing or malformed.") => {
      logger.warn("device_auth.failed", {
        device_id: deviceId,
        endpoint,
        method: req.method,
        auth_method: authMethod,
        reason,
        timestamp,
      });
      throw new AppError(status, "DEVICE_UNAUTHENTICATED", message);
    };

    // 1. Device scheme: "Authorization: Device <device_id>:<secret>"
    if (authHeader.startsWith("Device ")) {
      const m = /^Device ([A-Za-z0-9_.:-]{1,128}):([A-Za-z0-9_-]{16,128})$/.exec(authHeader);
      if (!m) {
        const idMatch = /^Device ([^:]+):?/.exec(authHeader);
        return fail("malformed_header", idMatch ? idMatch[1] : null, "device_header", 401, "Device credentials are missing or malformed.");
      }
      const deviceId = m[1];
      const secret = m[2];
      const authResult = await devices.authenticateDetail(deviceId, secret);
      if (!authResult.success) {
        const msg = authResult.reason === "revoked_credential"
          ? "Device credential has been revoked."
          : "Unknown device or invalid credentials.";
        return fail(authResult.reason, deviceId, "device_header", 401, msg);
      }
      req.device = authResult.device;
      return next();
    }

    // 2. Bearer scheme or API Key
    const bearerMatch = /^Bearer (.+)$/i.exec(authHeader);
    const key = apiKey || (bearerMatch ? bearerMatch[1].trim() : null);

    let deviceId =
      req.params?.deviceId ||
      req.body?.deviceId ||
      req.body?.device_id ||
      req.get("x-device-id");

    let actualKey = key;
    // Support Bearer or key with "Device dev_001:<secret>" or "dev_001:<secret>" format
    if (key && !deviceId && key.includes(":")) {
      const parts = key.replace(/^Device\s+/i, "").split(":");
      if (parts.length === 2 && parts[0] && parts[1]) {
        deviceId = parts[0];
        actualKey = parts[1];
      }
    }

    const authMethod = apiKey ? "api_key" : bearerMatch ? "bearer" : "none";

    if (actualKey && deviceId) {
      // 1. Try per-device registered credential
      const authResult = await devices.authenticateDetail(deviceId, actualKey);
      if (authResult.success) {
        req.device = authResult.device;
        return next();
      }

      // 2. Try configured global ESP32_DEVICE_API_KEY
      if (config?.esp32DeviceApiKey && actualKey === config.esp32DeviceApiKey) {
        const dev = await devices.get(deviceId);
        if (dev) {
          req.device = dev;
          return next();
        }
        return fail("unknown_device", deviceId, authMethod, 401, "Unknown device or invalid credentials.");
      }

      const msg = authResult.reason === "revoked_credential"
        ? "Device credential has been revoked."
        : "Unknown device or invalid credentials.";
      return fail(authResult.reason, deviceId, authMethod, 401, msg);
    }

    if (actualKey && !deviceId) {
      return fail("missing_device_id", null, authMethod, 401, "Device credentials are missing or malformed.");
    }

    return fail("missing_credential", deviceId ?? null, "none", 401, "Device credentials are missing or malformed.");
  };
}
