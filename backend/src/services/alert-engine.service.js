import { CATEGORY_TITLE, DEFAULT_RULES_CONFIG } from "./alert-rules.js";
import { get, poorContact, ppgInvalid, ppgValid, sensorFaults, temperatureValid } from "./reading-quality.js";
import { randomId } from "../utils/ids.js";

const SEVERITY_RANK = { info: 0, warning: 1, critical: 2 };

/**
 * Server-side alert evaluation. Runs on every newly stored reading, so alerts are created even when
 * no browser is open. Rules:
 *  - physiological thresholds only on valid measurements (invalid PPG never triggers them);
 *  - poor contact / invalid signal / sensor faults are separate technical alerts;
 *  - persistence: a condition must hold for N consecutive readings;
 *  - deduplication: an open alert for the same patient+rule is updated, not duplicated;
 *  - cooldown: no new alert for a rule shortly after one was resolved.
 * Every alert records rule_id, rule_version, the trigger reading and whether the rule is a demo rule.
 */
export function createAlertEngine({ store, notifications, activity, websocketService = null }) {
  async function rulesConfig() {
    return (await store.config.get("alert_rules")) ?? DEFAULT_RULES_CONFIG;
  }

  /** Returns { severity, value } when the rule's condition holds for this reading, else null. */
  function evaluate(rule, r) {
    switch (rule.type) {
      case "threshold": {
        if (rule.requires === "ppg_valid" && !ppgValid(r)) return null;
        if (rule.requires === "temperature_valid" && !temperatureValid(r)) return null;
        const v = get(r, rule.metric);
        if (v == null) return null;
        for (const sev of ["critical", "warning"]) {
          const l = rule.levels?.[sev];
          if (!l) continue;
          if ((l.below != null && v < l.below) || (l.above != null && v > l.above)) return { severity: sev, value: v };
        }
        return null;
      }
      case "fall":
        return r.motion?.fall_event === true ? { severity: rule.severity } : null;
      case "poor_contact":
        return poorContact(r) ? { severity: rule.severity } : null;
      case "ppg_invalid":
        return ppgInvalid(r) ? { severity: rule.severity } : null;
      case "sensor_fault": {
        const f = sensorFaults(r);
        return f.length ? { severity: rule.severity, value: f.join(", ") } : null;
      }
      default:
        return null;
    }
  }

  function messageFor(rule, hit) {
    if (rule.type === "threshold") return `${rule.label} outside configured range (${hit.value} ${rule.unit}).`;
    if (rule.type === "fall") return "The wearable reported a candidate fall event. Review the patient.";
    if (rule.type === "poor_contact") return "The wearable reports poor attachment or skin contact. Readings are not treated as valid.";
    if (rule.type === "ppg_invalid") return "The PPG algorithm reports an unusable signal for consecutive readings.";
    if (rule.type === "sensor_fault") return `Sensor fault reported: ${hit.value}.`;
    return "Rule condition met.";
  }

  async function raise({ patientId, deviceId, rule, ruleVersion, demo, severity, category, message, readingId, value, delayed, now }) {
    const open = await store.alerts.findOpen(patientId, rule.rule_id);
    if (open) {
      const patch = { last_triggered_at: now, occurrences: (open.occurrences ?? 1) + 1, updated_at: now };
      const escalatedSeverity = SEVERITY_RANK[severity] > SEVERITY_RANK[open.severity];
      if (escalatedSeverity) Object.assign(patch, { severity, message, trigger_reading_id: readingId ?? open.trigger_reading_id });
      const updated = await store.alerts.update(open.alert_id, patch);
      if (escalatedSeverity) await notifications.dispatchForAlert(updated, { reason: "severity_increased" });
      if (websocketService) websocketService.broadcastAlert(updated);
      return { alert: updated, created: false };
    }
    const last = await store.alerts.lastResolved(patientId, rule.rule_id);
    if (last && Date.parse(now) - Date.parse(last.resolved_at) < (rule.cooldown_sec ?? 0) * 1000) return null;

    const alert = {
      alert_id: randomId("alert"),
      patient_id: patientId,
      device_id: deviceId ?? null,
      category,
      severity,
      title: CATEGORY_TITLE[category] ?? "Alert",
      message,
      status: "active",
      triggered_at: now,
      last_triggered_at: now,
      updated_at: now,
      occurrences: 1,
      trigger_reading_id: readingId ?? null,
      measured_value: value ?? null,
      rule_id: rule.rule_id,
      rule_version: ruleVersion,
      demo_rule: !!demo,
      delayed: !!delayed,
      acknowledged_by: null,
      acknowledged_at: null,
      resolved_by: null,
      resolved_at: null,
      resolution_note: null,
      escalated: false,
    };
    await store.alerts.create(alert);
    await activity.log({ action: "alert.created", alert_id: alert.alert_id, patient_id: patientId, rule_id: rule.rule_id, severity });
    await notifications.dispatchForAlert(alert, { reason: "created" });
    if (websocketService) websocketService.broadcastAlert(alert);
    return { alert, created: true };
  }

  return {
    rulesConfig,

    /** Evaluate patient-level rules for a newly stored reading. */
    async evaluateReading(reading) {
      const cfg = await rulesConfig();
      const now = reading.received_at;
      const results = [];
      const maxN = Math.max(1, ...cfg.rules.filter((r) => r.enabled).map((r) => r.persistence ?? 1));
      // Recent history (newest first) for persistence checks; includes the new reading.
      const recent = await store.readings.list(reading.patient_id, { limit: maxN, to: reading.measured_at });
      if (!recent.some((r) => r.reading_id === reading.reading_id)) recent.unshift(reading);

      for (const rule of cfg.rules) {
        if (!rule.enabled) continue;
        // Late, buffered readings are history: they must not raise "current" vital-sign or contact alerts.
        // Falls and sensor faults are still recorded so the event is not lost.
        if (reading.delayed && !(rule.type === "fall" || rule.type === "sensor_fault")) continue;
        const hit = evaluate(rule, reading);
        if (!hit) continue;
        const n = rule.persistence ?? 1;
        if (n > 1) {
          const window = recent.slice(0, n);
          if (window.length < n || !window.every((r) => evaluate(rule, r))) continue;
        }
        const res = await raise({
          patientId: reading.patient_id,
          deviceId: reading.device_id,
          rule,
          ruleVersion: cfg.version,
          demo: cfg.demo,
          severity: hit.severity,
          category: rule.category,
          message: messageFor(rule, hit),
          readingId: reading.reading_id,
          value: hit.value,
          delayed: reading.delayed,
          now,
        });
        if (res) results.push(res);
      }
      return results;
    },

    /** Device-level alerts (offline, repeated communication failures). */
    async raiseDeviceAlert(kind, { device, message, now }) {
      const cfg = await rulesConfig();
      const r = cfg.device_rules?.[kind];
      if (!r?.enabled || !device.assigned_patient_id) return null;
      return raise({
        patientId: device.assigned_patient_id,
        deviceId: device.device_id,
        rule: { rule_id: `device_${kind}`, cooldown_sec: r.cooldown_sec },
        ruleVersion: cfg.version,
        demo: cfg.demo,
        severity: r.severity,
        category: kind,
        message,
        now,
      });
    },
  };
}
