/**
 * Registry of backend routes. "implemented" = exists and was tested on the current Express server.
 * "proposed" = planned in the specification; NOT assumed to exist. A proposed endpoint is only called
 * when VITE_DATA_MODE=live and its key is listed in VITE_LIVE_ENDPOINTS.
 */
export type EndpointStatus = "implemented" | "proposed";

export interface EndpointDef {
  method: "GET" | "POST" | "PUT";
  path: string;
  status: EndpointStatus;
  purpose: string;
}

export const ENDPOINTS = {
  health: { method: "GET", path: "/", status: "implemented", purpose: "API health check" },
  postReading: { method: "POST", path: "/api/readings", status: "implemented", purpose: "Store a reading in Firestore" },
  listPatients: { method: "GET", path: "/api/patients", status: "implemented", purpose: "List patients" },
  createPatient: { method: "POST", path: "/api/patients", status: "implemented", purpose: "Create patient" },
  getPatient: { method: "GET", path: "/api/patients/:id", status: "implemented", purpose: "Patient details" },
  updatePatient: { method: "PUT", path: "/api/patients/:id", status: "implemented", purpose: "Update patient" },
  getLatest: { method: "GET", path: "/api/patients/:id/latest", status: "implemented", purpose: "Latest reading" },
  getPatientReadings: { method: "GET", path: "/api/patients/:id/readings", status: "implemented", purpose: "Reading history" },
  listAlerts: { method: "GET", path: "/api/alerts", status: "implemented", purpose: "List alerts" },
  acknowledgeAlert: { method: "POST", path: "/api/alerts/:id/acknowledge", status: "implemented", purpose: "Acknowledge alert" },
  resolveAlert: { method: "POST", path: "/api/alerts/:id/resolve", status: "implemented", purpose: "Resolve alert" },
  listDevices: { method: "GET", path: "/api/devices", status: "implemented", purpose: "List devices" },
  dashboardSummary: { method: "GET", path: "/api/dashboard/summary", status: "proposed", purpose: "Dashboard summary" },
  reports: { method: "GET", path: "/api/reports", status: "proposed", purpose: "Report data" },
  login: { method: "POST", path: "/api/auth/login", status: "implemented", purpose: "Login, if implemented" },
  patientWaveform: { method: "GET", path: "/api/patients/:id/waveform", status: "implemented", purpose: "Live PPG waveform streaming" },
  deviceWaveform: { method: "GET", path: "/api/devices/:id/waveform", status: "implemented", purpose: "Device PPG waveform streaming" },
  patientLiveLatest: { method: "GET", path: "/api/patients/:id/live/latest", status: "implemented", purpose: "Latest live hardware reading" },
  patientLiveHistory: { method: "GET", path: "/api/patients/:id/live/history", status: "implemented", purpose: "Live hardware reading history" },
  deviceStatus: { method: "GET", path: "/api/devices/:id/status", status: "implemented", purpose: "Device hardware status" },
} as const satisfies Record<string, EndpointDef>;

export type EndpointKey = keyof typeof ENDPOINTS;

export function pathFor(key: EndpointKey, params: Record<string, string> = {}) {
  return ENDPOINTS[key].path.replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(params[k] ?? ""));
}
