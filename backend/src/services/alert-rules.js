/**
 * DEFAULT ALERT RULES — DEMONSTRATION ONLY.
 *
 * Every numeric threshold below is a labelled placeholder so the prototype can be demonstrated with
 * synthetic data. None of them is a clinical recommendation. Real thresholds, persistence windows and
 * escalation policies must be defined and reviewed by qualified clinical staff before any real-world use.
 *
 * Rules are stored in system_config/alert_rules and can be changed without code changes (admin route).
 * Temperature is disabled until the sensor model and measurement site are confirmed (skin surface is
 * not equivalent to core temperature).
 */
export const DEFAULT_RULES_CONFIG = {
  version: 1,
  demo: true,
  note: "Demonstration thresholds. Require qualified clinical review before real-world use.",
  rules: [
    {
      rule_id: "heart_rate_out_of_range",
      type: "threshold",
      category: "vital_threshold",
      metric: "ppg.heart_rate_bpm",
      label: "Heart rate",
      unit: "bpm",
      requires: "ppg_valid",
      enabled: true,
      persistence: 2,
      cooldown_sec: 300,
      levels: { critical: { below: 40, above: 130 }, warning: { below: 50, above: 110 } },
    },
    {
      rule_id: "spo2_low",
      type: "threshold",
      category: "vital_threshold",
      metric: "ppg.spo2_percent",
      label: "SpO₂ (Provisional estimate)",
      unit: "%",
      requires: "ppg_valid",
      enabled: false, // Section 8: Disabled until measurement is clinically validated and approved
      provisional: true,
      persistence: 2,
      cooldown_sec: 300,
      levels: { critical: { below: 90 }, warning: { below: 94 } },
    },
    {
      rule_id: "temperature_out_of_range",
      type: "threshold",
      category: "vital_threshold",
      metric: "temperature.temperature_c",
      label: "Temperature",
      unit: "°C",
      requires: "temperature_valid",
      enabled: false,
      persistence: 3,
      cooldown_sec: 600,
      levels: {},
    },
    { rule_id: "fall_event", type: "fall", category: "fall_event", severity: "critical", enabled: true, persistence: 1, cooldown_sec: 120 },
    { rule_id: "poor_attachment", type: "poor_contact", category: "poor_contact", severity: "warning", enabled: true, persistence: 2, cooldown_sec: 300 },
    { rule_id: "ppg_signal_invalid", type: "ppg_invalid", category: "ppg_signal", severity: "info", enabled: true, persistence: 3, cooldown_sec: 600 },
    { rule_id: "sensor_fault", type: "sensor_fault", category: "sensor_fault", severity: "warning", enabled: true, persistence: 1, cooldown_sec: 600 },
  ],
  /** Device-level rules evaluated by the offline sweeper and the events endpoint. */
  device_rules: {
    device_offline: { enabled: true, severity: "warning", cooldown_sec: 300 },
    communication_failure: { enabled: true, severity: "info", cooldown_sec: 900 },
    sensor_fault: { enabled: true, severity: "warning", cooldown_sec: 600 },
  },
};

export const DEFAULT_ESCALATION_CONFIG = {
  enabled: false,
  note: "Escalation is disabled until a clinical escalation workflow is defined.",
};

export const CATEGORY_TITLE = {
  vital_threshold: "Vital sign outside configured range",
  fall_event: "Suspected fall",
  poor_contact: "Poor sensor attachment",
  ppg_signal: "Low-quality PPG signal",
  sensor_fault: "Sensor fault",
  device_offline: "Device offline",
  communication_failure: "Communication failures",
};
