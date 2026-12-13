import { ok } from "../utils/respond.js";

export const alertController = ({ store, access, workflow }) => ({
  async list(req, res) {
    const q = req.valid.query;
    let ids = await access.visiblePatientIds(req.user);
    if (q.patient_id) {
      await access.requirePatient(req.user, q.patient_id);
      ids = [q.patient_id];
    }
    const status = q.status === "open" ? ["active", "acknowledged"] : q.status;
    const list = await store.alerts.list({ ...q, status, patient_ids: ids ?? undefined });
    return ok(res, list, 200, { count: list.length });
  },
  async get(req, res) {
    const alert = await workflow.load(req.user, req.params.id);
    const notifications = (await store.notifications.listForAlert(alert.alert_id)).map((n) => ({
      notification_id: n.notification_id,
      recipient_user_id: n.recipient_user_id,
      channel: n.channel,
      status: n.status,
      attempts: n.attempts,
      failure_reason: n.failure_reason,
      created_at: n.created_at,
      sent_at: n.sent_at,
      read_at: n.read_at,
    }));
    return ok(res, { ...alert, notifications });
  },
  async acknowledge(req, res) {
    return ok(res, await workflow.acknowledge(req.user, req.params.id));
  },
  async resolve(req, res) {
    return ok(res, await workflow.resolve(req.user, req.params.id, req.valid.body.note));
  },
  async escalate(req, res) {
    return ok(res, await workflow.escalate(req.user, req.params.id, req.valid.body.note));
  },
});
