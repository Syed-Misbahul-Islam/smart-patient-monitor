import { firestore } from "../../config/firebase.js";

/**
 * Firestore implementation of the store, following the collection layout in the specification:
 *   users/{user_id}, patients/{patient_id}, patients/{patient_id}/readings/{reading_id}, devices/{device_id},
 *   alerts/{alert_id}, notifications/{notification_id}, assignments/{assignment_id},
 *   system_config/{config_id}, activity_logs/{log_id}
 * Device credential hashes live in device_credentials/{device_id}, a private collection that client-side
 * Firestore rules must deny entirely (the Admin SDK bypasses rules; the backend enforces access).
 *
 * Timestamps are ISO-8601 UTC strings so ordering is identical in Firestore and the memory store.
 * Query patterns are deliberately simple (equality + single-field ordering) to avoid composite indexes;
 * list endpoints fetch a bounded window and filter in memory, which is fine at prototype scale.
 */
const ALREADY_EXISTS = 6;

export function createFirestoreStore(config) {
  const db = firestore(config);
  const col = (name) => db.collection(name);
  const data = (snap) => (snap.exists ? snap.data() : null);

  const crud = (name, idField) => ({
    async get(id) {
      return data(await col(name).doc(id).get());
    },
    async list({ limit = 500 } = {}) {
      return (await col(name).limit(limit).get()).docs.map((d) => d.data());
    },
    async create(doc) {
      try {
        await col(name).doc(doc[idField]).create(doc);
        return doc;
      } catch (e) {
        if (e.code === ALREADY_EXISTS) return null;
        throw e;
      }
    },
    async update(id, patch) {
      const ref = col(name).doc(id);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        tx.update(ref, patch);
        return { ...snap.data(), ...patch };
      });
    },
    async set(id, doc) {
      await col(name).doc(id).set(doc);
      return doc;
    },
  });

  return {
    kind: "firestore",
    users: crud("users", "user_id"),
    patients: {
      ...crud("patients", "patient_id"),
      async list({ ids } = {}) {
        if (!ids) return (await col("patients").limit(1000).get()).docs.map((d) => d.data());
        if (!ids.length) return [];
        const out = [];
        for (let i = 0; i < ids.length; i += 30) {
          const snap = await col("patients").where("patient_id", "in", ids.slice(i, i + 30)).get();
          out.push(...snap.docs.map((d) => d.data()));
        }
        return out;
      },
      async upsert(id, doc) {
        await col("patients").doc(id).set({ patient_id: id, ...doc }, { merge: true });
        return data(await col("patients").doc(id).get());
      },
      async applyLatest(id, latest) {
        const ref = col("patients").doc(id);
        return db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) return false;
          const cur = snap.data();
          if (cur.latest_measured_at && cur.latest_measured_at >= latest.latest_measured_at) return false;
          const isDemo = latest.isSimulated === true || latest.is_simulated === true || latest.source === "simulation";
          const patch = {};
          if (isDemo) {
            patch.latest_demo_reading_id = latest.latest_reading_id;
            patch.latest_demo_measured_at = latest.latest_measured_at;
            patch.latest_demo_received_at = latest.latest_received_at;
            patch.latest_demo_summary = latest.latest_summary;
            if (cur.latest_live_reading_id) {
              tx.update(ref, patch);
              return false;
            }
            Object.assign(patch, latest);
          } else {
            patch.latest_live_reading_id = latest.latest_reading_id;
            patch.latest_live_measured_at = latest.latest_measured_at;
            patch.latest_live_received_at = latest.latest_received_at;
            patch.latest_live_summary = latest.latest_summary;
            Object.assign(patch, latest);
          }
          patch.updated_at = latest.updated_at ?? new Date().toISOString();
          tx.update(ref, patch);
          return true;
        });
      },
    },
    devices: {
      ...crud("devices", "device_id"),
      async touch(id, { seen_at, ...rest }) {
        const ref = col("devices").doc(id);
        return db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) return null;
          const cur = snap.data();
          const patch = { ...rest };
          if (!cur.last_seen_at || seen_at > cur.last_seen_at) patch.last_seen_at = seen_at;
          if (rest.last_sequence_number != null && cur.last_sequence_number != null)
            patch.last_sequence_number = Math.max(cur.last_sequence_number, rest.last_sequence_number);
          tx.update(ref, patch);
          return { ...cur, ...patch };
        });
      },
    },
    credentials: {
      async get(deviceId) {
        return data(await col("device_credentials").doc(deviceId).get());
      },
      async set(deviceId, doc) {
        await col("device_credentials").doc(deviceId).set(doc);
      },
    },
    readings: {
      async createIfAbsent(patientId, readingId, doc) {
        const ref = col("patients").doc(patientId).collection("readings").doc(readingId);
        const topRef = col("readings").doc(readingId);
        const full = { ...doc, reading_id: readingId, readingId };
        try {
          await ref.create(full);
          try {
            await topRef.set(full);
          } catch {
            /* top-level collection set is best-effort */
          }
          return { created: true, reading: full };
        } catch (e) {
          if (e.code !== ALREADY_EXISTS) throw e;
          return { created: false, reading: data(await ref.get()) };
        }
      },
      async get(patientId, readingId) {
        return data(await col("patients").doc(patientId).collection("readings").doc(readingId).get());
      },
      async list(patientId, { from, to, limit = 200, before, source } = {}) {
        let q = col("patients").doc(patientId).collection("readings").orderBy("measured_at", "desc");
        if (from) q = q.where("measured_at", ">=", from);
        if (to) q = q.where("measured_at", "<=", to);
        if (before) q = q.where("measured_at", "<", before);
        const docs = (await q.limit(limit * 2).get()).docs.map((d) => d.data());
        if (!source) return docs.slice(0, limit);
        return docs
          .filter((r) => {
            if (source === "esp32") return r.source === "esp32" || r.source === "device" || r.isSimulated === false;
            if (source === "simulation") return r.source === "simulation" || r.source === "legacy" || r.isSimulated === true;
            return r.source === source;
          })
          .slice(0, limit);
      },
      async count(patientId, { from, to } = {}) {
        let q = col("patients").doc(patientId).collection("readings");
        if (from) q = q.where("measured_at", ">=", from);
        if (to) q = q.where("measured_at", "<=", to);
        return (await q.count().get()).data().count;
      },
    },
    alerts: {
      ...crud("alerts", "alert_id"),
      async list({ patient_ids, status, severity, category, from, to, limit = 200 } = {}) {
        const snap = await col("alerts").orderBy("triggered_at", "desc").limit(Math.max(limit * 3, 300)).get();
        return snap.docs
          .map((d) => d.data())
          .filter(
            (a) =>
              (!patient_ids || patient_ids.includes(a.patient_id)) &&
              (!status || (Array.isArray(status) ? status.includes(a.status) : a.status === status)) &&
              (!severity || a.severity === severity) &&
              (!category || a.category === category) &&
              (!from || a.triggered_at >= from) &&
              (!to || a.triggered_at <= to),
          )
          .slice(0, limit);
      },
      async findOpen(patientId, ruleId) {
        const snap = await col("alerts")
          .where("patient_id", "==", patientId)
          .where("rule_id", "==", ruleId)
          .where("status", "in", ["active", "acknowledged"])
          .limit(1)
          .get();
        return snap.empty ? null : snap.docs[0].data();
      },
      async lastResolved(patientId, ruleId) {
        const snap = await col("alerts")
          .where("patient_id", "==", patientId)
          .where("rule_id", "==", ruleId)
          .where("status", "==", "resolved")
          .get();
        return snap.docs.map((d) => d.data()).sort((a, b) => (a.resolved_at < b.resolved_at ? 1 : -1))[0] ?? null;
      },
    },
    notifications: {
      ...crud("notifications", "notification_id"),
      async listForUser(userId, { limit = 100 } = {}) {
        const snap = await col("notifications").where("recipient_user_id", "==", userId).get();
        return snap.docs
          .map((d) => d.data())
          .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
          .slice(0, limit);
      },
      async listForAlert(alertId) {
        return (await col("notifications").where("alert_id", "==", alertId).get()).docs.map((d) => d.data());
      },
    },
    assignments: {
      ...crud("assignments", "assignment_id"),
      async list({ patient_id, user_id, active } = {}) {
        let q = col("assignments");
        if (patient_id) q = q.where("patient_id", "==", patient_id);
        if (user_id) q = q.where("user_id", "==", user_id);
        if (active !== undefined) q = q.where("active", "==", active);
        return (await q.get()).docs.map((d) => d.data());
      },
    },
    config: {
      async get(id) {
        return data(await col("system_config").doc(id).get());
      },
      async set(id, doc) {
        await col("system_config").doc(id).set(doc);
        return doc;
      },
    },
    activity: {
      async log(entry) {
        await col("activity_logs").add(entry);
      },
      async list({ limit = 100 } = {}) {
        return (await col("activity_logs").orderBy("at", "desc").limit(limit).get()).docs.map((d) => d.data());
      },
    },
    async ping() {
      await col("system_config").limit(1).get();
      return true;
    },
  };
}
