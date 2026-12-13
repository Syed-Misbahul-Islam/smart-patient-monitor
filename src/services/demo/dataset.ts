/**
 * SYNTHETIC DEMO DATA. Every name, reading, device and alert here is generated.
 * It exists only so the interface can be reviewed before the proposed GET endpoints exist.
 * Nothing in this file is clinical data, and the app labels it "Demo mode" wherever it is shown.
 */
import type {
  AlertCategory,
  AlertSeverity,
  MonitoringAlert,
  MonitoringDevice,
  Patient,
  ReadingHistory,
  ReportData,
  StaffUser,
  TimeRange,
  TrendPoint,
  VitalReading,
} from "@/types";
import { hash, vnoise } from "./random";

export const CADENCE_MS = 15_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Scenario anchor: relative events ("fall 6 min ago") are placed relative to when this tab opened. */
const T0 = Date.now();

type Scenario =
  | "steady"
  | "elevated_hr"
  | "low_spo2"
  | "poor_contact"
  | "fall"
  | "stale"
  | "offline"
  | "intermittent"
  | "none";

interface Profile {
  seed: number;
  hrBase: number;
  hrAmp: number;
  spBase: number;
  scenario: Scenario;
  monitoringSince: number;
}

interface DemoPatient extends Patient {
  _p: Profile;
}

const nurses = ["Priya Sharma", "Neha Joseph", "Rohan Pillai", "Divya Kurian"];
const doctors = ["Dr. Anil Kapoor", "Dr. Sunita Rao", "Dr. Thomas George"];

function mk(
  id: number,
  name: string,
  age: number,
  ward: string,
  room: string,
  scenario: Scenario,
  hrBase: number,
  spBase: number,
  nurse: number,
  doctor: number,
  daysMonitored: number,
): DemoPatient {
  const patient_id = `patient_${String(id).padStart(3, "0")}`;
  return {
    patient_id,
    name,
    age,
    ward,
    room,
    assigned_nurse: nurses[nurse],
    assigned_doctor: doctors[doctor],
    device_id: scenario === "none" ? undefined : `ESP32-${(0x3a10 + id * 7).toString(16).toUpperCase()}`,
    monitoring_status: scenario === "none" ? "not_started" : "monitoring",
    admitted_at: new Date(T0 - daysMonitored * DAY - 3 * HOUR).toISOString(),
    _p: {
      seed: id * 97 + 13,
      hrBase,
      hrAmp: 5 + (id % 4),
      spBase,
      scenario,
      monitoringSince: T0 - daysMonitored * DAY,
    },
  };
}

const PATIENTS: DemoPatient[] = [
  mk(1, "Meera Iyer", 64, "Cardiology", "A-104", "steady", 74, 97.4, 0, 0, 9),
  mk(2, "Arjun Nair", 58, "Cardiology", "A-106", "elevated_hr", 116, 96.2, 0, 0, 4),
  mk(3, "Fatima Khan", 71, "General Medicine", "B-201", "low_spo2", 82, 92.3, 1, 1, 6),
  mk(4, "Daniel Thomas", 45, "General Medicine", "B-203", "poor_contact", 79, 97.8, 1, 1, 3),
  mk(5, "Lakshmi Menon", 83, "Geriatrics", "G-12", "fall", 70, 96.1, 2, 2, 8),
  mk(6, "Rahul Verma", 52, "Step-down", "S-03", "stale", 88, 95.6, 3, 0, 2),
  mk(7, "Grace Fernandes", 67, "General Medicine", "B-207", "offline", 76, 96.8, 1, 1, 5),
  mk(8, "Vikram Singh", 39, "Cardiology", "A-110", "intermittent", 81, 98.1, 0, 0, 3),
  mk(9, "Ananya Rao", 76, "Geriatrics", "G-15", "steady", 68, 96.6, 2, 2, 10),
  mk(10, "Joseph Mathew", 61, "Step-down", "S-05", "steady", 56, 97.2, 3, 0, 7),
  mk(11, "Sara Ali", 29, "General Medicine", "B-212", "none", 0, 0, 1, 1, 0),
  mk(12, "Kiran Das", 55, "Geriatrics", "G-18", "steady", 77, 97.9, 2, 2, 6),
];

const byId = new Map(PATIENTS.map((p) => [p.patient_id, p]));

const STALE_SINCE = T0 - 26 * MIN;
const OFFLINE_SINCE = T0 - (3 * HOUR + 12 * MIN);
const POOR_SINCE = T0 - 8 * MIN;
const FALL_AT = T0 - 6 * MIN;
const FALL_OLD = T0 - 3 * DAY - 5 * HOUR;
const HR_SPIKE_AT = T0 - 4 * MIN;

const idx = (t: number) => Math.floor(t / CADENCE_MS);

/** One raw reading at absolute slot n, or null when nothing was received in that slot. */
function rawAt(p: DemoPatient, n: number): VitalReading | null {
  const { seed, hrBase, hrAmp, spBase, scenario, monitoringSince } = p._p;
  const t = n * CADENCE_MS;
  if (scenario === "none" || t < monitoringSince) return null;
  if (scenario === "stale" && t > STALE_SINCE) return null;
  if (scenario === "offline" && t > OFFLINE_SINCE) return null;

  // Transmission gaps: sporadic drops for everyone, longer gaps for the intermittent device.
  if (hash(seed + 3, n) < 0.006) return null;
  if (vnoise(seed + 11, n / 300) > 0.955) return null;
  if (scenario === "intermittent" && vnoise(seed + 7, n / 36) > 0.68) return null;

  let contact: VitalReading["contact_quality"] = "good";
  const cn = vnoise(seed + 5, n / 28);
  const poorAt = scenario === "poor_contact" ? 0.6 : 0.9;
  if (cn > poorAt) contact = cn > poorAt + 0.2 ? "no_contact" : "poor";
  if (scenario === "poor_contact" && t > POOR_SINCE) contact = "poor";

  const circadian = Math.sin((t / DAY) * Math.PI * 2 + seed);
  let hr = hrBase + hrAmp * circadian + 14 * (vnoise(seed + 1, n / 24) - 0.5) + 3 * (hash(seed + 2, n) - 0.5);
  let spo2 = spBase + 2.4 * (vnoise(seed + 4, n / 70) - 0.5) + 0.25 * (hash(seed + 6, n) - 0.5);

  if (scenario === "elevated_hr") {
    if (vnoise(seed + 9, n / 50) > 0.62) hr += 11;
    if (t >= HR_SPIKE_AT - 2 * MIN && t <= T0 + 2 * MIN) hr = 133 + 4 * vnoise(seed + 13, n / 4);
  }
  if (scenario === "low_spo2" && vnoise(seed + 15, n / 80) > 0.7) spo2 -= 2.6;
  if (scenario === "fall" && Math.abs(t - FALL_AT) < 3 * MIN) hr += 18;

  let fall = false;
  if (scenario === "fall" && (n === idx(FALL_AT) || n === idx(FALL_OLD))) fall = true;
  if (scenario === "fall" && t > FALL_AT && t < FALL_AT + 10 * MIN) fall = true; // flag held until reviewed

  let heart_rate: number | null = Math.round(hr);
  let sp: number | null = Math.min(100, Math.round(spo2));
  if (contact === "poor") {
    // Poor contact produces implausible, noisy values. They are kept but never treated as valid.
    heart_rate = Math.round(45 + 120 * hash(seed + 21, n));
    sp = Math.round(72 + 27 * hash(seed + 22, n));
  } else if (contact === "no_contact") {
    heart_rate = null;
    sp = null;
  }

  const measured = t;
  return {
    reading_id: `${p.patient_id}-${n}`,
    patient_id: p.patient_id,
    heart_rate,
    spo2: sp,
    fall_detected: fall,
    contact_quality: contact,
    measured_at: new Date(measured).toISOString(),
    received_at: new Date(measured + 300 + Math.round(500 * hash(seed + 8, n))).toISOString(),
  };
}

export function latestReading(patientId: string, now = Date.now()): VitalReading | undefined {
  const p = byId.get(patientId);
  if (!p) return undefined;
  const end = idx(now);
  for (let n = end; n > end - idx(7 * DAY); n--) {
    const r = rawAt(p, n);
    if (r && new Date(r.received_at!).getTime() <= now) return r;
  }
  return undefined;
}

const strip = ({ _p: _ignored, ...rest }: DemoPatient): Patient => rest;

export function listPatients(now = Date.now()): Patient[] {
  return PATIENTS.map((p) => ({ ...strip(p), latest_reading: latestReading(p.patient_id, now) }));
}

export function getPatient(id: string, now = Date.now()): Patient | undefined {
  const p = byId.get(id);
  return p ? { ...strip(p), latest_reading: latestReading(id, now) } : undefined;
}

export const RANGE_CONFIG: Record<TimeRange, { ms: number; bucket: number }> = {
  "1h": { ms: HOUR, bucket: CADENCE_MS },
  "6h": { ms: 6 * HOUR, bucket: 2 * MIN },
  "24h": { ms: DAY, bucket: 10 * MIN },
  "7d": { ms: 7 * DAY, bucket: HOUR },
};

export function history(patientId: string, range: TimeRange, now = Date.now()): ReadingHistory {
  const p = byId.get(patientId);
  const { ms, bucket } = RANGE_CONFIG[range];
  const start = Math.floor((now - ms) / bucket) * bucket;
  const nb = Math.ceil((now - start) / bucket);
  const points: TrendPoint[] = [];
  for (let b = 0; b < nb; b++) {
    points.push({
      t: start + b * bucket,
      hr: null,
      hrMin: null,
      hrMax: null,
      spo2: null,
      spo2Min: null,
      spo2Max: null,
      poorContact: null,
      count: 0,
      fall: false,
    });
  }
  if (p) {
    const acc = points.map(() => ({ hs: 0, hn: 0, ss: 0, sn: 0, poor: 0 }));
    for (let n = idx(start); n <= idx(now); n++) {
      const t = n * CADENCE_MS;
      if (t < start || t > now) continue;
      const r = rawAt(p, n);
      if (!r) continue;
      const b = Math.min(nb - 1, Math.floor((t - start) / bucket));
      const pt = points[b]!;
      const a = acc[b]!;
      pt.count++;
      if (r.fall_detected) pt.fall = true;
      if (r.contact_quality !== "good") {
        a.poor++;
        continue; // poor/no contact readings are excluded from physiological trends
      }
      if (r.heart_rate != null) {
        a.hs += r.heart_rate;
        a.hn++;
        pt.hrMin = pt.hrMin == null ? r.heart_rate : Math.min(pt.hrMin, r.heart_rate);
        pt.hrMax = pt.hrMax == null ? r.heart_rate : Math.max(pt.hrMax, r.heart_rate);
      }
      if (r.spo2 != null) {
        a.ss += r.spo2;
        a.sn++;
        pt.spo2Min = pt.spo2Min == null ? r.spo2 : Math.min(pt.spo2Min, r.spo2);
        pt.spo2Max = pt.spo2Max == null ? r.spo2 : Math.max(pt.spo2Max, r.spo2);
      }
    }
    points.forEach((pt, i) => {
      const a = acc[i]!;
      pt.hr = a.hn ? Math.round((a.hs / a.hn) * 10) / 10 : null;
      pt.spo2 = a.sn ? Math.round((a.ss / a.sn) * 10) / 10 : null;
      pt.poorContact = pt.count ? a.poor / pt.count : null;
    });
  }
  return { patient_id: patientId, range, bucket_ms: bucket, points, raw_cadence_ms: CADENCE_MS };
}

/* ---------------- Devices ---------------- */

export function listDevices(now = Date.now()): MonitoringDevice[] {
  const devices: MonitoringDevice[] = PATIENTS.filter((p) => p.device_id).map((p, i) => {
    const last = latestReading(p.patient_id, now);
    const sc = p._p.scenario;
    return {
      device_id: p.device_id!,
      patient_id: p.patient_id,
      device_type: i % 3 === 2 ? "Wrist wearable · rev B" : "Wrist wearable · rev A",
      connection_status: sc === "offline" ? "offline" : sc === "stale" ? "unknown" : "online",
      last_seen: last?.received_at,
      contact_status: last?.contact_quality ?? "unknown",
      firmware_version: i === 3 || i === 7 ? undefined : i % 3 === 2 ? "0.5.0-dev" : "0.4.2",
      battery_level: i % 3 === 2 ? [78, 41, 63, 22][Math.floor(i / 3) % 4] : undefined,
    };
  });
  devices.push(
    {
      device_id: "ESP32-3AA2",
      device_type: "Wrist wearable · rev B",
      connection_status: "online",
      last_seen: new Date(now - 40_000).toISOString(),
      contact_status: "no_contact",
      firmware_version: "0.5.0-dev",
      battery_level: 96,
    },
    {
      device_id: "ESP32-3AB9",
      device_type: "Wrist wearable · rev A",
      connection_status: "unknown",
      contact_status: "unknown",
    },
  );
  return devices;
}

/* ---------------- Alerts (mutable, in-memory) ---------------- */

const iso = (t: number) => new Date(t).toISOString();

let alerts: MonitoringAlert[] = [
  {
    alert_id: "AL-2041",
    patient_id: "patient_002",
    device_id: byId.get("patient_002")!.device_id,
    category: "vital_threshold",
    severity: "critical",
    message: "Heart rate outside configured range (134 bpm).",
    status: "active",
    created_at: iso(HR_SPIKE_AT),
  },
  {
    alert_id: "AL-2040",
    patient_id: "patient_005",
    device_id: byId.get("patient_005")!.device_id,
    category: "fall_event",
    severity: "critical",
    message: "Fall detected by wearable accelerometer.",
    status: "active",
    created_at: iso(FALL_AT + 2_000),
  },
  {
    alert_id: "AL-2039",
    patient_id: "patient_004",
    device_id: byId.get("patient_004")!.device_id,
    category: "poor_contact",
    severity: "warning",
    message: "Sensor reports poor skin contact. Readings are not being treated as valid.",
    status: "active",
    created_at: iso(POOR_SINCE + 30_000),
  },
  {
    alert_id: "AL-2038",
    patient_id: "patient_006",
    device_id: byId.get("patient_006")!.device_id,
    category: "data_transmission",
    severity: "warning",
    message: "No reading received within the freshness window.",
    status: "active",
    created_at: iso(STALE_SINCE + 2 * MIN),
  },
  {
    alert_id: "AL-2036",
    patient_id: "patient_003",
    device_id: byId.get("patient_003")!.device_id,
    category: "vital_threshold",
    severity: "warning",
    message: "SpO₂ outside configured range (92%).",
    status: "acknowledged",
    created_at: iso(T0 - 52 * MIN),
    acknowledged_by: "Neha Joseph",
    acknowledged_at: iso(T0 - 47 * MIN),
    updated_at: iso(T0 - 47 * MIN),
  },
  {
    alert_id: "AL-2033",
    patient_id: "patient_007",
    device_id: byId.get("patient_007")!.device_id,
    category: "device_offline",
    severity: "warning",
    message: "Device has not checked in since its last reading.",
    status: "acknowledged",
    created_at: iso(OFFLINE_SINCE + 5 * MIN),
    acknowledged_by: "Neha Joseph",
    acknowledged_at: iso(OFFLINE_SINCE + 21 * MIN),
    updated_at: iso(OFFLINE_SINCE + 21 * MIN),
  },
  {
    alert_id: "AL-2035",
    patient_id: "patient_008",
    device_id: byId.get("patient_008")!.device_id,
    category: "data_transmission",
    severity: "info",
    message: "Intermittent transmission: readings missing in the last hour.",
    status: "active",
    created_at: iso(T0 - 38 * MIN),
  },
];

// Resolved history over the past week.
(() => {
  const cats: [AlertCategory, AlertSeverity, string][] = [
    ["vital_threshold", "warning", "Heart rate outside configured range."],
    ["poor_contact", "warning", "Sensor reports poor skin contact."],
    ["data_transmission", "info", "Readings missing for more than 5 minutes."],
    ["vital_threshold", "critical", "SpO₂ outside configured range."],
    ["device_offline", "warning", "Device did not check in."],
    ["fall_event", "critical", "Fall detected by wearable accelerometer."],
  ];
  const monitored = PATIENTS.filter((p) => p.device_id);
  for (let i = 0; i < 26; i++) {
    const p = monitored[Math.floor(hash(91, i) * monitored.length)]!;
    let [category, severity, message] = cats[Math.floor(hash(92, i) * cats.length)]!;
    if (category === "fall_event" && p._p.scenario !== "fall") {
      category = "poor_contact";
      severity = "warning";
      message = "Sensor reports poor skin contact.";
    }
    const created = T0 - (2 * HOUR + hash(93, i) * 6.7 * DAY);
    const ack = created + (2 + hash(94, i) * 9) * MIN;
    alerts.push({
      alert_id: `AL-${1990 + i}`,
      patient_id: p.patient_id,
      device_id: p.device_id,
      category,
      severity,
      message,
      status: "resolved",
      created_at: iso(created),
      acknowledged_by: p.assigned_nurse,
      acknowledged_at: iso(ack),
      resolved_at: iso(ack + (5 + hash(95, i) * 50) * MIN),
      updated_at: iso(ack + (5 + hash(95, i) * 50) * MIN),
    });
  }
  const old = PATIENTS.find((p) => p._p.scenario === "fall")!;
  alerts.push({
    alert_id: "AL-1987",
    patient_id: old.patient_id,
    device_id: old.device_id,
    category: "fall_event",
    severity: "critical",
    message: "Fall detected by wearable accelerometer.",
    status: "resolved",
    created_at: iso(FALL_OLD),
    acknowledged_by: old.assigned_nurse,
    acknowledged_at: iso(FALL_OLD + 3 * MIN),
    resolved_at: iso(FALL_OLD + 25 * MIN),
    updated_at: iso(FALL_OLD + 25 * MIN),
  });
  alerts.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
})();

export function listAlerts(): MonitoringAlert[] {
  return alerts.map((a) => ({ ...a }));
}

export function updateAlert(id: string, patch: Partial<MonitoringAlert>): MonitoringAlert {
  const i = alerts.findIndex((a) => a.alert_id === id);
  if (i < 0) throw new Error(`Alert ${id} not found`);
  alerts = alerts.map((a, j) => (j === i ? { ...a, ...patch, updated_at: new Date().toISOString() } : a));
  return { ...alerts[i]! };
}

/* ---------------- Staff ---------------- */

export function listUsers(): StaffUser[] {
  const assigned = (key: "assigned_nurse" | "assigned_doctor", name: string) =>
    PATIENTS.filter((p) => p[key] === name).map((p) => p.patient_id);
  return [
    { user_id: "u_01", name: "Kavya Reddy", email: "kavya.reddy@demo.hospital", role: "admin", status: "active", assigned_patients: [], last_active: iso(T0 - 3 * MIN) },
    ...doctors.map((d, i) => ({
      user_id: `u_1${i}`,
      name: d,
      email: `${d.replace("Dr. ", "").toLowerCase().replace(/\s+/g, ".")}@demo.hospital`,
      role: "doctor" as const,
      status: "active" as const,
      ward: ["Cardiology", "General Medicine", "Geriatrics"][i],
      assigned_patients: assigned("assigned_doctor", d),
      last_active: iso(T0 - (12 + i * 40) * MIN),
    })),
    ...nurses.map((n, i) => ({
      user_id: `u_2${i}`,
      name: n,
      email: `${n.toLowerCase().replace(/\s+/g, ".")}@demo.hospital`,
      role: "nurse" as const,
      status: "active" as const,
      ward: ["Cardiology", "General Medicine", "Geriatrics", "Step-down"][i],
      assigned_patients: assigned("assigned_nurse", n),
      last_active: iso(T0 - (1 + i * 7) * MIN),
    })),
    { user_id: "u_30", name: "Manoj Kumar", email: "manoj.kumar@demo.hospital", role: "nurse", status: "deactivated", assigned_patients: [], last_active: iso(T0 - 19 * DAY) },
  ];
}

/* ---------------- Reports ---------------- */

export function report(fromMs: number, toMs: number): ReportData {
  const from = Math.max(fromMs, T0 - 7 * DAY);
  const to = Math.min(toMs, Date.now());
  const inRange = alerts.filter((a) => {
    const t = +new Date(a.created_at);
    return t >= from && t <= to;
  });
  const catKeys: AlertCategory[] = ["vital_threshold", "fall_event", "poor_contact", "device_offline", "data_transmission"];
  const sevKeys: AlertSeverity[] = ["critical", "warning", "info"];

  const dayStart = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = new Map<number, { hs: number; hn: number; ss: number; sn: number; readings: number }>();
  for (let d = dayStart(from); d <= to; d += DAY) days.set(d, { hs: 0, hn: 0, ss: 0, sn: 0, readings: 0 });

  const uptime: ReportData["device_uptime"] = [];
  const missing: ReportData["missing_readings"] = [];
  for (const p of PATIENTS) {
    const start = Math.max(from, p._p.monitoringSince);
    const expected = p.device_id && to > start ? Math.floor((to - start) / CADENCE_MS) : 0;
    let received = 0;
    let poor = 0;
    if (p.device_id) {
      for (let n = idx(start); n < idx(to); n++) {
        const r = rawAt(p, n);
        if (!r) continue;
        received++;
        const day = days.get(dayStart(n * CADENCE_MS));
        if (day) day.readings++;
        if (r.contact_quality !== "good") {
          poor++;
          continue;
        }
        if (day && r.heart_rate != null) {
          day.hs += r.heart_rate;
          day.hn++;
        }
        if (day && r.spo2 != null) {
          day.ss += r.spo2;
          day.sn++;
        }
      }
      uptime.push({ device_id: p.device_id, patient_id: p.patient_id, uptime: expected ? received / expected : 0, readings: received, expected });
    }
    missing.push({ patient_id: p.patient_id, name: p.name, expected, received, poor_contact: poor });
  }

  return {
    from: iso(from),
    to: iso(to),
    alerts_by_category: catKeys.map((category) => ({ category, count: inRange.filter((a) => a.category === category).length })),
    alerts_by_severity: sevKeys.map((severity) => ({ severity, count: inRange.filter((a) => a.severity === severity).length })),
    device_uptime: uptime,
    missing_readings: missing,
    daily: [...days.entries()].map(([d, v]) => ({
      day: iso(d),
      hr_mean: v.hn ? Math.round((v.hs / v.hn) * 10) / 10 : null,
      spo2_mean: v.sn ? Math.round((v.ss / v.sn) * 10) / 10 : null,
      readings: v.readings,
      alerts: inRange.filter((a) => dayStart(+new Date(a.created_at)) === d).length,
    })),
  };
}
