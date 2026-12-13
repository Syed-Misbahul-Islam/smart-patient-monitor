/**
 * In-memory store with the same interface as the Firestore store. Used for development without
 * credentials and for tests. Operations that are transactional in Firestore are atomic here because
 * Node runs them on a single thread without awaiting in between.
 */
const clone = (v) => (v === undefined ? undefined : structuredClone(v));

function table() {
  return new Map();
}

function byDateDesc(field) {
  return (a, b) => (a[field] < b[field] ? 1 : a[field] > b[field] ? -1 : 0);
}

export function createMemoryStore() {
  const t = {
    users: table(),
    patients: table(),
    devices: table(),
    credentials: table(),
    readings: new Map(), // patientId -> Map(readingId -> doc)
    alerts: table(),
    notifications: table(),
    assignments: table(),
    config: table(),
    activity: [],
  };

  const crud = (m, idField) => ({
    async get(id) {
      return clone(m.get(id)) ?? null;
    },
    async list() {
      return [...m.values()].map(clone);
    },
    async create(doc) {
      const id = doc[idField];
      if (m.has(id)) return null;
      m.set(id, clone(doc));
      return clone(doc);
    },
    async update(id, patch) {
      const cur = m.get(id);
      if (!cur) return null;
      const next = { ...cur, ...clone(patch) };
      m.set(id, next);
      return clone(next);
    },
    async set(id, doc) {
      m.set(id, clone(doc));
      return clone(doc);
    },
  });

  const store = {
    kind: "memory",
    users: crud(t.users, "user_id"),
    patients: {
      ...crud(t.patients, "patient_id"),
      async list({ ids } = {}) {
        const all = [...t.patients.values()];
        return (ids ? all.filter((p) => ids.includes(p.patient_id)) : all).map(clone);
      },
      async upsert(id, doc) {
        const cur = t.patients.get(id);
        const next = cur ? { ...cur, ...clone(doc) } : { patient_id: id, ...clone(doc) };
        t.patients.set(id, next);
        return clone(next);
      },
      /** Set latest-* fields only if this measurement is newer than what is stored. */
      async applyLatest(id, latest) {
        const cur = t.patients.get(id);
        if (!cur) return false;
        if (cur.latest_measured_at && cur.latest_measured_at >= latest.latest_measured_at) return false;
        const isDemo = latest.isSimulated === true || latest.is_simulated === true || latest.source === "simulation";
        const patch = {};
        if (isDemo) {
          patch.latest_demo_reading_id = latest.latest_reading_id;
          patch.latest_demo_measured_at = latest.latest_measured_at;
          patch.latest_demo_received_at = latest.latest_received_at;
          patch.latest_demo_summary = latest.latest_summary;
          if (cur.latest_live_reading_id) {
            // Do not overwrite latest_reading_id if a live reading exists
            t.patients.set(id, { ...cur, ...clone(patch) });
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
        t.patients.set(id, { ...cur, ...clone(patch) });
        return true;
      },
    },
    devices: {
      ...crud(t.devices, "device_id"),
      /** Monotonic last-seen update; never moves last_seen_at backwards. */
      async touch(id, { seen_at, ...rest }) {
        const cur = t.devices.get(id);
        if (!cur) return null;
        const next = { ...cur, ...clone(rest) };
        if (!cur.last_seen_at || seen_at > cur.last_seen_at) next.last_seen_at = seen_at;
        if (rest.last_sequence_number != null && cur.last_sequence_number != null)
          next.last_sequence_number = Math.max(cur.last_sequence_number, rest.last_sequence_number);
        t.devices.set(id, next);
        return clone(next);
      },
    },
    credentials: {
      async get(deviceId) {
        return clone(t.credentials.get(deviceId)) ?? null;
      },
      async set(deviceId, doc) {
        t.credentials.set(deviceId, clone(doc));
      },
    },
    readings: {
      /** Idempotent insert keyed by reading ID. Returns { created, reading }. */
      async createIfAbsent(patientId, readingId, doc) {
        if (!t.readings.has(patientId)) t.readings.set(patientId, new Map());
        const m = t.readings.get(patientId);
        if (m.has(readingId)) return { created: false, reading: clone(m.get(readingId)) };
        const full = { ...doc, reading_id: readingId, readingId };
        m.set(readingId, clone(full));
        return { created: true, reading: clone(full) };
      },
      async get(patientId, readingId) {
        return clone(t.readings.get(patientId)?.get(readingId)) ?? null;
      },
      async list(patientId, { from, to, limit = 200, before, source } = {}) {
        let all = [...(t.readings.get(patientId)?.values() ?? [])]
          .filter((r) => (!from || r.measured_at >= from) && (!to || r.measured_at <= to) && (!before || r.measured_at < before))
          .sort(byDateDesc("measured_at"));
        if (source) {
          all = all.filter((r) => {
            if (source === "esp32") return r.source === "esp32" || r.source === "device" || r.isSimulated === false;
            if (source === "simulation") return r.source === "simulation" || r.source === "legacy" || r.isSimulated === true;
            return r.source === source;
          });
        }
        return all.slice(0, limit).map(clone);
      },
      async count(patientId, { from, to } = {}) {
        return [...(t.readings.get(patientId)?.values() ?? [])].filter(
          (r) => (!from || r.measured_at >= from) && (!to || r.measured_at <= to),
        ).length;
      },
    },
    alerts: {
      ...crud(t.alerts, "alert_id"),
      async list({ patient_ids, status, severity, category, from, to, limit = 200 } = {}) {
        return [...t.alerts.values()]
          .filter(
            (a) =>
              (!patient_ids || patient_ids.includes(a.patient_id)) &&
              (!status || (Array.isArray(status) ? status.includes(a.status) : a.status === status)) &&
              (!severity || a.severity === severity) &&
              (!category || a.category === category) &&
              (!from || a.triggered_at >= from) &&
              (!to || a.triggered_at <= to),
          )
          .sort(byDateDesc("triggered_at"))
          .slice(0, limit)
          .map(clone);
      },
      /** The open (active or acknowledged) alert for a patient and rule, if any. */
      async findOpen(patientId, ruleId) {
        const a = [...t.alerts.values()].find(
          (x) => x.patient_id === patientId && x.rule_id === ruleId && (x.status === "active" || x.status === "acknowledged"),
        );
        return clone(a) ?? null;
      },
      async lastResolved(patientId, ruleId) {
        const a = [...t.alerts.values()]
          .filter((x) => x.patient_id === patientId && x.rule_id === ruleId && x.status === "resolved")
          .sort(byDateDesc("resolved_at"))[0];
        return clone(a) ?? null;
      },
    },
    notifications: {
      ...crud(t.notifications, "notification_id"),
      async listForUser(userId, { limit = 100 } = {}) {
        return [...t.notifications.values()]
          .filter((n) => n.recipient_user_id === userId)
          .sort(byDateDesc("created_at"))
          .slice(0, limit)
          .map(clone);
      },
      async listForAlert(alertId) {
        return [...t.notifications.values()].filter((n) => n.alert_id === alertId).map(clone);
      },
    },
    assignments: {
      ...crud(t.assignments, "assignment_id"),
      async list({ patient_id, user_id, active } = {}) {
        return [...t.assignments.values()]
          .filter(
            (a) =>
              (!patient_id || a.patient_id === patient_id) &&
              (!user_id || a.user_id === user_id) &&
              (active === undefined || a.active === active),
          )
          .map(clone);
      },
    },
    config: {
      async get(id) {
        return clone(t.config.get(id)) ?? null;
      },
      async set(id, doc) {
        t.config.set(id, clone(doc));
        return clone(doc);
      },
    },
    activity: {
      async log(entry) {
        t.activity.push(clone(entry));
      },
      async list({ limit = 100 } = {}) {
        return t.activity.slice(-limit).reverse().map(clone);
      },
    },
    async ping() {
      return true;
    },
  };
  return store;
}
