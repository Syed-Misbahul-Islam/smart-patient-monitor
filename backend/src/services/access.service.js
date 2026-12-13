import { forbidden, notFound } from "../utils/errors.js";

/**
 * Patient-level authorisation. Admins see everyone; doctors and nurses see patients they are assigned
 * to (via the patient document or an active assignment). Frontend route hiding is not security —
 * every protected route goes through these checks.
 */
export function createAccessService({ store }) {
  async function assignedPatientIds(user) {
    const ids = new Set();
    for (const p of await store.patients.list()) {
      if (p.assigned_nurse_ids?.includes(user.user_id) || p.assigned_doctor_ids?.includes(user.user_id)) ids.add(p.patient_id);
    }
    for (const a of await store.assignments.list({ user_id: user.user_id, active: true })) ids.add(a.patient_id);
    return [...ids];
  }

  return {
    /** null = all patients (admin). */
    async visiblePatientIds(user) {
      return user.role === "admin" ? null : assignedPatientIds(user);
    },
    async requirePatient(user, patientId) {
      const patient = await store.patients.get(patientId);
      if (!patient) throw notFound("Patient");
      if (user.role === "admin") return patient;
      const ids = await assignedPatientIds(user);
      if (!ids.includes(patientId)) throw forbidden("You are not assigned to this patient.", "PATIENT_ACCESS_DENIED");
      return patient;
    },
  };
}
