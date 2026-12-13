import { z } from "zod";

/**
 * Environment configuration, validated once at startup. Secrets come only from the environment;
 * nothing here has a real secret default.
 */
const bool = (def) =>
  z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((v) => (v === undefined ? def : v === "true" || v === "1"));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  APP_BASE_URL: z.string().url().default("http://localhost:5173"),

  /** memory = in-process store for development/tests; firestore = Firebase Admin SDK. */
  DATA_STORE: z.enum(["memory", "firestore"]).optional(),
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),
  ESP32_DEVICE_API_KEY: z.string().optional(),
  ESP32_DEVICE_SECRET: z.string().min(16).max(128).optional(),
  DEMO_DEVICE_SECRET: z.string().min(16).max(128).optional(),

  /** firebase = verify Firebase ID tokens; dev = "Bearer dev:<user_id>" (never allowed in production). */
  AUTH_MODE: z.enum(["firebase", "dev"]).optional(),

  /** The original POST /api/readings route had no device authentication. Keep it open only where intended. */
  ALLOW_LEGACY_UNAUTHENTICATED: bool(true),

  /** A device with no heartbeat or reading for this long is marked offline by the sweeper. */
  DEVICE_OFFLINE_AFTER_SEC: z.coerce.number().int().positive().default(120),
  OFFLINE_SWEEP_INTERVAL_SEC: z.coerce.number().int().positive().default(30),
  /** Readings received later than this after measurement are stored as delayed (historical), not live. */
  DELAYED_READING_AFTER_SEC: z.coerce.number().int().positive().default(60),

  /** log = record notifications without sending (no provider configured); fcm = Firebase Cloud Messaging. */
  NOTIFICATION_PROVIDER: z.enum(["log", "fcm"]).default("log"),

  RATE_LIMIT_DEVICE_PER_MIN: z.coerce.number().int().positive().default(240),
  RATE_LIMIT_STAFF_PER_MIN: z.coerce.number().int().positive().default(300),
  JSON_BODY_LIMIT: z.string().default("32kb"),
});

export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const c = parsed.data;
  const isProd = c.NODE_ENV === "production";
  const config = {
    env: c.NODE_ENV,
    isProd,
    port: c.PORT,
    corsOrigins: c.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean),
    appBaseUrl: c.APP_BASE_URL.replace(/\/+$/, ""),
    dataStore: c.DATA_STORE ?? (c.FIREBASE_SERVICE_ACCOUNT_PATH ? "firestore" : "memory"),
    firebaseServiceAccountPath: c.FIREBASE_SERVICE_ACCOUNT_PATH,
    firebaseProjectId: c.FIREBASE_PROJECT_ID,
    firebaseClientEmail: c.FIREBASE_CLIENT_EMAIL,
    firebasePrivateKey: c.FIREBASE_PRIVATE_KEY,
    esp32DeviceApiKey: c.ESP32_DEVICE_API_KEY,
    esp32DeviceSecret: c.ESP32_DEVICE_SECRET ?? c.DEMO_DEVICE_SECRET ?? (isProd ? undefined : "demo_dev_001_secret_key_12345"),
    demoDeviceSecret: c.ESP32_DEVICE_SECRET ?? c.DEMO_DEVICE_SECRET ?? (isProd ? undefined : "demo_dev_001_secret_key_12345"),
    authMode: c.AUTH_MODE ?? (isProd ? "firebase" : "dev"),
    allowLegacyUnauthenticated: c.ALLOW_LEGACY_UNAUTHENTICATED,
    deviceOfflineAfterMs: c.DEVICE_OFFLINE_AFTER_SEC * 1000,
    offlineSweepIntervalMs: c.OFFLINE_SWEEP_INTERVAL_SEC * 1000,
    delayedReadingAfterMs: c.DELAYED_READING_AFTER_SEC * 1000,
    notificationProvider: c.NOTIFICATION_PROVIDER,
    rateLimitDevicePerMin: c.RATE_LIMIT_DEVICE_PER_MIN,
    rateLimitStaffPerMin: c.RATE_LIMIT_STAFF_PER_MIN,
    jsonBodyLimit: c.JSON_BODY_LIMIT,
  };

  if (isProd && config.authMode === "dev") throw new Error("AUTH_MODE=dev is not allowed in production.");
  if (isProd && config.dataStore === "memory") throw new Error("DATA_STORE=memory is not allowed in production.");
  if (
    config.dataStore === "firestore" &&
    !config.firebaseServiceAccountPath &&
    !(config.firebaseClientEmail && config.firebasePrivateKey) &&
    !process.env.GOOGLE_APPLICATION_CREDENTIALS
  ) {
    throw new Error(
      "DATA_STORE=firestore needs FIREBASE_SERVICE_ACCOUNT_PATH, (FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY), or GOOGLE_APPLICATION_CREDENTIALS.",
    );
  }
  return Object.freeze(config);
}
