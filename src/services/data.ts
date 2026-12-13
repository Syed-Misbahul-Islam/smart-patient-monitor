/**
 * The single place pages get data from. Each resource decides at call time whether it reads the live API
 * or the clearly labelled demo dataset. Switching a page to live data = confirm the endpoint, add its key
 * to VITE_LIVE_ENDPOINTS, set VITE_DATA_MODE=live, and adapt the response mapping below if needed.
 */
import { apiRequest } from "./api";
import { DATA_MODE, LIVE_ENDPOINTS } from "./config";
import { ENDPOINTS, pathFor, type EndpointKey } from "./endpoints";
import * as demo from "./demo/dataset";
import { getPrefs } from "@/lib/store";
import type {
  MonitoringAlert,
  MonitoringDevice,
  Patient,
  ReadingHistory,
  ReadingPayload,
  ReportData,
  StaffUser,
  TimeRange,
  LiveWaveformData,
  LiveHardwareReading,
} from "@/types";

export type Source = "live" | "demo";

export function sourceFor(key: EndpointKey): Source {
  const ep = ENDPOINTS[key];
  if (ep.status === "implemented") return "live";
  return DATA_MODE === "live" && LIVE_ENDPOINTS.has(key) ? "live" : "demo";
}

/** Simulated network for demo data, including optional failure modes from Settings → Demo diagnostics. */
async function demoCall<T>(produce: () => T, empty?: T): Promise<T> {
  const { demoLatency, demoFailure } = getPrefs();
  const ms = demoLatency === "slow" ? 1800 + Math.random() * 1200 : 220 + Math.random() * 380;
  await new Promise((r) => setTimeout(r, ms));
  if (demoFailure === "errors") throw new Error("Simulated API error (Settings → Demo diagnostics).");
  if (demoFailure === "empty" && empty !== undefined) return empty;
  return produce();
}

export const data = {
  /** GET / — implemented. Returns whatever the server sends (plain text or JSON). */
  health: () => apiRequest<unknown>(pathFor("health"), { timeoutMs: 6000 }),

  /** POST /api/readings — implemented and tested with simulated JSON. */
  postReading: (body: ReadingPayload) =>
    // This route authenticates devices, not staff: a staff token here is rejected with 401.
    apiRequest<unknown>(pathFor("postReading"), { method: "POST", body: JSON.stringify(body), headers: { Authorization: "" } }),

  patients: (): Promise<Patient[]> =>
    sourceFor("listPatients") === "live" ? apiRequest<Patient[]>(pathFor("listPatients")) : demoCall(() => demo.listPatients(), []),

  patient: async (id: string): Promise<Patient | null> => {
    if (sourceFor("getPatient") === "live") return apiRequest<Patient>(pathFor("getPatient", { id }));
    return demoCall(() => demo.getPatient(id) ?? null, null);
  },

  history: (id: string, range: TimeRange): Promise<ReadingHistory> =>
    sourceFor("getPatientReadings") === "live"
      ? apiRequest<ReadingHistory>(`${pathFor("getPatientReadings", { id })}?range=${range}`)
      : demoCall(() => demo.history(id, range)),

  alerts: (): Promise<MonitoringAlert[]> =>
    sourceFor("listAlerts") === "live" ? apiRequest<MonitoringAlert[]>(pathFor("listAlerts")) : demoCall(() => demo.listAlerts(), []),

  devices: (): Promise<MonitoringDevice[]> =>
    sourceFor("listDevices") === "live" ? apiRequest<MonitoringDevice[]>(pathFor("listDevices")) : demoCall(() => demo.listDevices(), []),

  users: (): Promise<StaffUser[]> => demoCall(() => demo.listUsers(), []),

  report: (from: number, to: number): Promise<ReportData> =>
    sourceFor("reports") === "live"
      ? apiRequest<ReportData>(`${pathFor("reports")}?from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`)
      : demoCall(() => demo.report(from, to)),

  acknowledgeAlert: (id: string, by: string): Promise<MonitoringAlert> =>
    sourceFor("acknowledgeAlert") === "live"
      ? apiRequest<MonitoringAlert>(pathFor("acknowledgeAlert", { id }), { method: "POST" })
      : demoCall(() =>
          demo.updateAlert(id, { status: "acknowledged", acknowledged_by: by, acknowledged_at: new Date().toISOString() }),
        ),

  resolveAlert: (id: string): Promise<MonitoringAlert> =>
    sourceFor("resolveAlert") === "live"
      ? apiRequest<MonitoringAlert>(pathFor("resolveAlert", { id }), { method: "POST" })
      : demoCall(() => demo.updateAlert(id, { status: "resolved", resolved_at: new Date().toISOString() })),

  /**
   * GET /api/patients/:id/waveform?source=live
   * Live PPG waveform streaming exclusively from real hardware.
   * If hardware is disconnected or no data exists, returns { live: true, status: 'no_signal', raw_samples: [] }.
   * Strictly never falls back to demo waveforms.
   */
  liveWaveform: (patientId: string): Promise<LiveWaveformData> =>
    apiRequest<LiveWaveformData>(`${pathFor("patientWaveform", { id: patientId })}?source=live`),

  /**
   * GET /api/patients/:id/live/latest
   * Dedicated hardware latest reading endpoint. Never falls back to demo values.
   */
  liveLatest: (patientId: string): Promise<LiveHardwareReading> =>
    apiRequest<LiveHardwareReading>(pathFor("patientLiveLatest", { id: patientId })),

  /**
   * GET /api/patients/:id/live/history
   * Live hardware historical readings. Strictly queries source=esp32.
   */
  liveHistory: (patientId: string, params?: { from?: string; to?: string; limit?: number }): Promise<any> => {
    const query = new URLSearchParams();
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return apiRequest(`${pathFor("patientLiveHistory", { id: patientId })}${qs ? `?${qs}` : ""}`);
  },

  /**
   * GET /api/devices/:id/status
   */
  deviceStatus: (deviceId: string): Promise<any> =>
    apiRequest(pathFor("deviceStatus", { id: deviceId })),
};
