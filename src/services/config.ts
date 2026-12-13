/**
 * Runtime configuration. Everything here is public: Vite inlines VITE_* values into the bundle,
 * so never put secrets in them.
 */

export type DataMode = "demo" | "live";

export const ENV_API_BASE_URL: string = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
export const DATA_MODE: DataMode = import.meta.env.VITE_DATA_MODE === "live" ? "live" : "demo";
export const LIVE_ENDPOINTS: ReadonlySet<string> = new Set(
  String(import.meta.env.VITE_LIVE_ENDPOINTS ?? "")
    .split(",")
    .map((s: string) => s.trim())
    .filter(Boolean),
);

/**
 * PLACEHOLDER display ranges used only to demonstrate warning/critical styling with synthetic data.
 * They are not clinical thresholds. Real ranges must be defined and reviewed by qualified clinical staff.
 */
export const DEMO_RANGES = {
  heart_rate: { unit: "bpm", warnLow: 50, warnHigh: 110, critLow: 40, critHigh: 130 },
  spo2: { unit: "%", warnLow: 94, critLow: 90 },
} as const;

export const DEFAULTS = {
  /** A reading older than this is never shown as live. */
  freshnessSec: 60,
  /** Controlled polling interval for read endpoints. */
  pollSec: 15,
};
