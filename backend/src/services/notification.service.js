import { CATEGORY_TITLE } from "./alert-rules.js";
import { randomId } from "../utils/ids.js";
import { logger } from "../utils/logger.js";

/**
 * Nurse notifications (section 6.4). A Firestore alert record alone is not a notification:
 * this service finds the responsible nurses, creates one notification record per recipient, and hands
 * delivery to a provider with bounded retries. Delivery runs off the request path so device ACKs are
 * not delayed. Provider acceptance ≠ the nurse reading it: `sent` means accepted by the provider;
 * acknowledgement is tracked separately on the alert.
 *
 * Statuses: pending → sent | failed | skipped (skipped = no provider configured / nothing to send to).
 */

export class TransientDeliveryError extends Error {}

/** Records notifications without sending anything. Default until FCM is configured. */
export function createLogProvider() {
  return {
    name: "log",
    async send() {
      return { status: "skipped", failure_reason: "provider_not_configured" };
    },
  };
}

/** Firebase Cloud Messaging (web push / mobile) using tokens stored on the user document. */
export function createFcmProvider({ messaging, store }) {
  return {
    name: "fcm",
    async send({ user, notification }) {
      const tokens = user?.notification_tokens ?? [];
      if (!tokens.length) return { status: "failed", failure_reason: "no_device_tokens" };
      let res;
      try {
        res = await messaging.sendEachForMulticast({
          tokens,
          notification: { title: notification.title, body: notification.body },
          data: { alert_id: notification.alert_id, link: notification.link },
          webpush: { fcmOptions: { link: notification.link } },
        });
      } catch (e) {
        throw new TransientDeliveryError(e.code ?? "fcm_error");
      }
      // Drop tokens FCM reports as permanently invalid.
      const invalid = res.responses
        .map((r, i) => (!r.success && /registration-token-not-registered|invalid-argument/.test(r.error?.code ?? "") ? tokens[i] : null))
        .filter(Boolean);
      if (invalid.length) await store.users.update(user.user_id, { notification_tokens: tokens.filter((t) => !invalid.includes(t)) });
      if (res.successCount > 0) return { status: "sent", provider_message_id: res.responses.find((r) => r.success)?.messageId ?? null };
      const transient = res.responses.some((r) => /unavailable|internal|quota/.test(r.error?.code ?? ""));
      if (transient) throw new TransientDeliveryError("fcm_unavailable");
      return { status: "failed", failure_reason: res.responses[0]?.error?.code ?? "fcm_rejected" };
    },
  };
}

export function createNotificationService({ store, provider, appBaseUrl, activity, retry = { attempts: 3, baseMs: 500 } }) {
  const inflight = new Set();

  async function recipientsFor(alert) {
    const patient = await store.patients.get(alert.patient_id);
    const ids = new Set(patient?.assigned_nurse_ids ?? []);
    for (const a of await store.assignments.list({ patient_id: alert.patient_id, active: true })) {
      if (a.role === "nurse") ids.add(a.user_id);
    }
    const users = [];
    for (const id of ids) {
      const u = await store.users.get(id);
      if (u?.active) users.push(u);
    }
    return { users, patient };
  }

  async function deliver(notification, user) {
    for (let attempt = 1; attempt <= retry.attempts; attempt++) {
      try {
        const res = await provider.send({ user, notification });
        await store.notifications.update(notification.notification_id, {
          status: res.status,
          attempts: attempt,
          provider: provider.name,
          provider_message_id: res.provider_message_id ?? null,
          failure_reason: res.failure_reason ?? null,
          sent_at: res.status === "sent" ? new Date().toISOString() : null,
        });
        return;
      } catch (e) {
        const transient = e instanceof TransientDeliveryError;
        if (!transient || attempt === retry.attempts) {
          await store.notifications.update(notification.notification_id, {
            status: "failed",
            attempts: attempt,
            provider: provider.name,
            failure_reason: transient ? `retries_exhausted:${e.message}` : "provider_error",
          });
          logger.warn("notification.failed", { notification_id: notification.notification_id, attempt, code: e.message });
          return;
        }
        await new Promise((r) => setTimeout(r, retry.baseMs * 2 ** (attempt - 1)));
      }
    }
  }

  return {
    /** Create notification records for an alert's responsible nurses and start delivery. */
    async dispatchForAlert(alert, { reason }) {
      const { users } = await recipientsFor(alert);
      if (!users.length) {
        await activity.log({ action: "notification.no_recipient", alert_id: alert.alert_id, patient_id: alert.patient_id });
        return [];
      }
      const created = [];
      for (const user of users) {
        const n = {
          notification_id: randomId("ntf"),
          alert_id: alert.alert_id,
          patient_id: alert.patient_id,
          recipient_user_id: user.user_id,
          channel: "push",
          reason,
          status: "pending",
          attempts: 0,
          // Minimum necessary information for a lock screen: no patient name.
          title: `${alert.severity === "critical" ? "Critical" : alert.severity === "warning" ? "Warning" : "Info"} alert`,
          body: `${CATEGORY_TITLE[alert.category] ?? "Alert"} · patient ${alert.patient_id}`,
          link: `${appBaseUrl}/app/alerts?focus=${encodeURIComponent(alert.alert_id)}`,
          provider_message_id: null,
          failure_reason: null,
          created_at: new Date().toISOString(),
          sent_at: null,
          read_at: null,
        };
        await store.notifications.create(n);
        created.push(n);
        const p = deliver(n, user).finally(() => inflight.delete(p));
        inflight.add(p);
      }
      return created;
    },
    /** Wait for in-flight deliveries (tests, graceful shutdown). */
    async drain() {
      await Promise.allSettled([...inflight]);
    },
  };
}
