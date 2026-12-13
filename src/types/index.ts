/* Planning interfaces from the frontend reference. Match these to the final backend payloads. */

export type ContactQuality = "good" | "poor" | "no_contact" | "unknown";
export type ConnectionStatus = "online" | "offline" | "unknown";
export type Role = "admin" | "doctor" | "nurse";

export interface VitalReading {
  reading_id?: string;
  patient_id: string;
  heart_rate: number | null;
  spo2: number | null;
  fall_detected: boolean | null;
  contact_quality: ContactQuality;
  measured_at?: string;
  received_at?: string;
}

/** Body of POST /api/readings — the one write route the backend implements today. */
export interface ReadingPayload {
  patient_id: string;
  heart_rate: number | null;
  spo2: number | null;
  fall_detected: boolean;
  contact_quality: ContactQuality;
}

export interface Patient {
  patient_id: string;
  name?: string;
  room?: string;
  ward?: string;
  age?: number;
  assigned_nurse?: string;
  assigned_doctor?: string;
  device_id?: string;
  monitoring_status?: "monitoring" | "paused" | "discharged" | "not_started";
  admitted_at?: string;
  latest_reading?: VitalReading;
}

export interface MonitoringDevice {
  device_id: string;
  patient_id?: string;
  device_type?: string;
  connection_status: ConnectionStatus;
  last_seen?: string;
  contact_status?: ContactQuality;
  firmware_version?: string;
  /** Only present if the hardware measures and transmits it. */
  battery_level?: number;
}

export type AlertSeverity = "critical" | "warning" | "info";
export type AlertStatus = "active" | "acknowledged" | "resolved";
export type AlertCategory =
  | "vital_threshold"
  | "fall_event"
  | "poor_contact"
  | "device_offline"
  | "data_transmission";

export interface MonitoringAlert {
  alert_id: string;
  patient_id: string;
  device_id?: string;
  category: AlertCategory;
  severity: AlertSeverity;
  message: string;
  status: AlertStatus;
  created_at: string;
  triggered_at?: string;
  last_triggered_at?: string;
  updated_at?: string;
  acknowledged_by?: string;
  acknowledged_at?: string;
  resolved_at?: string;
  assigned_to?: string;
}

export interface StaffUser {
  user_id: string;
  name: string;
  email: string;
  role: Role;
  status: "active" | "deactivated";
  ward?: string;
  assigned_patients: string[];
  last_active?: string;
}

export type TimeRange = "1h" | "6h" | "24h" | "7d";

/** A bucketed point for history charts. Null means "no valid reading in this bucket". */
export interface TrendPoint {
  t: number;
  hr: number | null;
  hrMin: number | null;
  hrMax: number | null;
  spo2: number | null;
  spo2Min: number | null;
  spo2Max: number | null;
  /** Share of raw readings in the bucket with poor or no contact (0–1), null when no readings. */
  poorContact: number | null;
  /** Number of raw readings received in the bucket. 0 = gap. */
  count: number;
  fall: boolean;
}

export interface ReadingHistory {
  patient_id: string;
  range: TimeRange;
  bucket_ms: number;
  points: TrendPoint[];
  raw_cadence_ms: number;
}

export interface ReportData {
  from: string;
  to: string;
  alerts_by_category: { category: AlertCategory; count: number }[];
  alerts_by_severity: { severity: AlertSeverity; count: number }[];
  device_uptime: { device_id: string; patient_id?: string; uptime: number; readings: number; expected: number }[];
  missing_readings: { patient_id: string; name?: string; expected: number; received: number; poor_contact: number }[];
  daily: { day: string; hr_mean: number | null; spo2_mean: number | null; alerts: number; readings: number }[];
}

export interface MotionData {
  state: 1 | 2 | 3;
  label: "NO_MOTION" | "SLIGHT_MOTION" | "HIGH_MOTION" | string;
  display_state: number;
  display_label: string;
  accel_x_g: number | null;
  accel_y_g: number | null;
  accel_z_g: number | null;
  accel_magnitude_g: number | null;
  motion_delta_g: number | null;
  valid: boolean;
  fall_event: boolean;
}

export interface LiveHardwareReading {
  patient_id: string;
  device_id: string | null;
  source: "LIVE_HARDWARE";
  connection_status: "online" | "stale" | "offline" | "waiting";
  status_label: "LIVE" | "STALE DATA" | "DEVICE OFFLINE" | "WAITING FOR DEVICE";
  message?: string;
  last_received_at: string | null;
  last_measured_at: string | null;
  sequence: number | null;
  heart_rate: {
    raw_bpm: number | null;
    filtered_bpm: number | null;
    valid: boolean;
    signal_quality?: string;
    note?: string;
  } | null;
  spo2: {
    percentage: number | null;
    valid: boolean;
    signal_quality?: string;
    note?: string;
  } | null;
  motion: MotionData | null;
  device_status?: string | null;
  battery_percent?: number | null;
  wifi_rssi?: number | null;
}

export interface LiveWaveformData {
  live: boolean;
  status: "streaming" | "poor_signal" | "no_signal";
  reason?: string;
  patient_id: string;
  device_id: string | null;
  sample_rate_hz: number;
  last_sequence: number | null;
  missing_packets: number;
  contact_quality: ContactQuality;
  ppg_signal_valid: boolean;
  hr: number | null;
  raw_hr?: number | null;
  spo2: number | null;
  spo2_valid?: boolean;
  motion?: MotionData | null;
  last_measured_at: string | null;
  last_received_at: string | null;
  raw_samples: (number | null)[];
  filtered_samples: (number | null)[];
  timestamps: number[];
}
