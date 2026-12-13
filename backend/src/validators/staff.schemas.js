import { z } from "zod";

const id = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/);
const text = (max) => z.string().trim().min(1).max(max);

export const roleSchema = z.enum(["admin", "doctor", "nurse"]);

export const patientCreateSchema = z
  .object({
    patient_id: id,
    display_name: text(120),
    ward: text(60).optional(),
    room: text(30).optional(),
    monitoring_status: z.enum(["active", "paused", "discharged", "not_started"]).default("not_started"),
    assigned_nurse_ids: z.array(id).max(20).default([]),
    assigned_doctor_ids: z.array(id).max(20).default([]),
  })
  .strict();

export const patientPatchSchema = patientCreateSchema.omit({ patient_id: true }).partial().strict();

export const deviceCreateSchema = z
  .object({
    device_id: id,
    device_type: text(60).default("patient_monitor"),
    firmware_version: text(32).optional(),
  })
  .strict();

export const deviceAssignmentSchema = z
  .object({ patient_id: id.nullable(), reason: text(200).optional() })
  .strict();

export const userCreateSchema = z
  .object({
    user_id: id.describe("Firebase Auth UID"),
    display_name: text(120),
    email: z.email().max(200),
    role: roleSchema,
    active: z.boolean().default(true),
  })
  .strict();

export const userPatchSchema = z
  .object({ display_name: text(120), role: roleSchema, active: z.boolean() })
  .partial()
  .strict();

export const notificationTokenSchema = z.object({ token: text(4096) }).strict();

export const alertResolveSchema = z.object({ note: text(1000).optional() }).strict();
export const alertEscalateSchema = z.object({ note: text(1000).optional() }).strict();

export const readingsQuerySchema = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
  range: z.enum(["1h", "6h", "24h", "7d"]).optional(),
  source: z.enum(["simulation", "esp32", "device", "legacy"]).optional(),
});

export const alertsQuerySchema = z.object({
  status: z.enum(["active", "acknowledged", "resolved", "open"]).optional(),
  severity: z.enum(["critical", "warning", "info"]).optional(),
  category: z.string().max(40).optional(),
  patient_id: id.optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const reportQuerySchema = z.object({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});

const ruleSchema = z
  .object({
    rule_id: z.string().regex(/^[a-z0-9_]{2,60}$/),
    type: z.enum(["threshold", "fall", "poor_contact", "ppg_invalid", "sensor_fault"]),
    category: z.string().max(40),
    enabled: z.boolean(),
    persistence: z.number().int().min(1).max(20).default(1),
    cooldown_sec: z.number().int().min(0).max(86400).default(300),
    severity: z.enum(["critical", "warning", "info"]).optional(),
    metric: z.string().max(60).optional(),
    label: z.string().max(60).optional(),
    unit: z.string().max(16).optional(),
    requires: z.enum(["ppg_valid", "temperature_valid"]).optional(),
    levels: z
      .partialRecord(z.enum(["critical", "warning"]), z.object({ below: z.number().optional(), above: z.number().optional() }))
      .optional(),
  })
  .strict();

export const alertRulesSchema = z
  .object({
    demo: z.boolean(),
    note: z.string().max(500).optional(),
    rules: z.array(ruleSchema).max(50),
    device_rules: z.record(
      z.string(),
      z.object({ enabled: z.boolean(), severity: z.enum(["critical", "warning", "info"]), cooldown_sec: z.number().int().min(0) }),
    ),
  })
  .strict();
