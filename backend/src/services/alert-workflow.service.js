import { conflict, notFound } from "../utils/errors.js";
import { DEFAULT_ESCALATION_CONFIG } from "./alert-rules.js";

/** Acknowledge → resolve (or escalate when configured). Actor and time are stored on the alert and audited. */
export function createAlertWorkflowService({ store, access, activity, websocketService = null }) {
  async function load(user, alertId) {
    const alert = await store.alerts.get(alertId);
    if (!alert) throw notFound("Alert");
    await access.requirePatient(user, alert.patient_id);
    return alert;
  }

  return {
    load,
    async acknowledge(user, alertId) {
      const alert = await load(user, alertId);
      if (alert.status !== "active") throw conflict("ALERT_NOT_ACTIVE", `Alert is already ${alert.status}.`);
      const now = new Date().toISOString();
      const updated = await store.alerts.update(alertId, { status: "acknowledged", acknowledged_by: user.user_id, acknowledged_at: now, updated_at: now });
      await activity.log({ action: "alert.acknowledged", alert_id: alertId, patient_id: alert.patient_id, by: user.user_id });
      if (websocketService) websocketService.broadcastAlertUpdate(updated);
      return updated;
    },
    async resolve(user, alertId, note) {
      const alert = await load(user, alertId);
      if (alert.status === "resolved") throw conflict("ALERT_ALREADY_RESOLVED", "Alert is already resolved.");
      const now = new Date().toISOString();
      const patch = { status: "resolved", resolved_by: user.user_id, resolved_at: now, resolution_note: note ?? null, updated_at: now };
      // Resolving implies review; record an implicit acknowledgement if none happened.
      if (!alert.acknowledged_at) Object.assign(patch, { acknowledged_by: user.user_id, acknowledged_at: now });
      const updated = await store.alerts.update(alertId, patch);
      await activity.log({ action: "alert.resolved", alert_id: alertId, patient_id: alert.patient_id, by: user.user_id });
      if (websocketService) websocketService.broadcastAlertUpdate(updated);
      return updated;
    },
    async escalate(user, alertId, note) {
      const alert = await load(user, alertId);
      const cfg = (await store.config.get("escalation")) ?? DEFAULT_ESCALATION_CONFIG;
      if (!cfg.enabled) throw conflict("ESCALATION_NOT_CONFIGURED", "Escalation is not configured for this system.");
      if (alert.status === "resolved") throw conflict("ALERT_ALREADY_RESOLVED", "Alert is already resolved.");
      const now = new Date().toISOString();
      const updated = await store.alerts.update(alertId, { escalated: true, escalated_by: user.user_id, escalated_at: now, escalation_note: note ?? null, updated_at: now });
      await activity.log({ action: "alert.escalated", alert_id: alertId, patient_id: alert.patient_id, by: user.user_id });
      if (websocketService) websocketService.broadcastAlertUpdate(updated);
      return updated;
    },
  };
}
