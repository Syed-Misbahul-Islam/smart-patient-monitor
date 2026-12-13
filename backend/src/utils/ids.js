import crypto from "node:crypto";

export const randomId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString("base64url")}`;

/**
 * Deterministic reading ID from device + message ID so ESP32 retries map to the same document
 * (idempotent ingestion). Hashing keeps the ID Firestore-safe whatever characters message_id has.
 */
export const readingIdFor = (deviceId, messageId) =>
  "r_" + crypto.createHash("sha256").update(`${deviceId}\u0000${messageId}`).digest("base64url").slice(0, 32);

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export function timingSafeEqualHex(a, b) {
  const ab = Buffer.from(String(a), "hex");
  const bb = Buffer.from(String(b), "hex");
  return ab.length === bb.length && ab.length > 0 && crypto.timingSafeEqual(ab, bb);
}

export const newDeviceSecret = () => crypto.randomBytes(24).toString("base64url");
