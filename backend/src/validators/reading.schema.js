import { z } from "zod";

/**
 * Device packet, schema_version 1 (section 5 of the specification).
 *
 * Every sensor block is optional and every measurement nullable: firmware must send null with a
 * status when a value is invalid, never an invented number. The numeric limits below are physical
 * plausibility checks to reject corrupt packets — they are NOT clinical thresholds.
 * Units follow the spec's field names; motion units are NOT yet confirmed (see README "Open decisions").
 */
const id = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/, "letters, digits, _ . : - only");
const quality = z.string().trim().min(1).max(32); // firmware-defined label, e.g. "good", "poor"
const sensorStatus = z.enum(["valid", "fault", "disconnected", "unknown"]);
const num = (min, max) => z.number().finite().min(min).max(max).nullable().optional();

export const ppgSchema = z
  .object({
    heart_rate_bpm: num(0, 300),
    spo2_percent: num(0, 100),
    signal_quality: quality.nullable().optional(),
    contact_valid: z.boolean().nullable().optional(),
    algorithm_status: z.enum(["valid", "insufficient_signal", "motion_corrupted", "initializing", "fault"]).nullable().optional(),
    sample_time: z.iso.datetime({ offset: true }).nullable().optional(),
    perfusion_index: num(0, 100),
    heart_rate_confidence: num(0, 1),
    raw_samples: z.array(z.number().finite()).max(1000).optional(),
    filtered_samples: z.array(z.number().finite()).max(1000).optional(),
    sample_rate_hz: z.number().finite().positive().max(1000).optional(),
  })
  .strict();

export const temperatureSchema = z
  .object({
    temperature_c: num(-20, 60),
    sensor_status: sensorStatus.nullable().optional(),
    quality: quality.nullable().optional(),
    site: z.string().trim().max(32).nullable().optional(),
  })
  .strict();

export const motionSchema = z
  .object({
    accel_x: num(-2000, 2000),
    accel_y: num(-2000, 2000),
    accel_z: num(-2000, 2000),
    accel_x_g: num(-200, 200),
    accel_y_g: num(-200, 200),
    accel_z_g: num(-200, 200),
    accel_magnitude_g: num(-200, 200),
    motion_delta_g: num(-200, 200),
    gyro_x: num(-5000, 5000),
    gyro_y: num(-5000, 5000),
    gyro_z: num(-5000, 5000),
    state: z.number().int().min(0).max(3).nullable().optional(),
    label: z.string().trim().max(32).nullable().optional(),
    motion_state: z.union([z.enum(["stationary", "moving", "unknown"]), z.string().trim().max(32)]).nullable().optional(),
    fall_event: z.boolean().nullable().optional(),
    fall_confidence: num(0, 1),
    quality: quality.nullable().optional(),
    sensor_status: sensorStatus.nullable().optional(),
  })
  .strict();

export const attachmentSchema = z
  .object({
    pressure_raw: num(-1e7, 1e7),
    pressure_value: num(-1e7, 1e7),
    pressure_unit: z.string().trim().max(16).nullable().optional(),
    attachment_quality: z.enum(["good", "loose", "too_tight", "poor", "no_contact", "unknown"]).nullable().optional(),
    attachment_valid: z.boolean().nullable().optional(),
    contact_quality_score: num(0, 100),
    sensor_status: sensorStatus.nullable().optional(),
  })
  .strict();

export const devicePacketSchema = z
  .object({
    schema_version: z.literal(1),
    message_id: id,
    sequence_number: z.number().int().nonnegative(),
    device_id: id,
    patient_id: id.optional(),
    measured_at: z.iso.datetime({ offset: true }),
    sent_at: z.iso.datetime({ offset: true }).optional(),
    firmware_version: z.string().trim().max(32).optional(),
    device_status: z.enum(["ok", "degraded", "fault", "initializing"]).default("ok"),
    battery_percent: num(0, 100),
    wifi_rssi: num(-150, 0),
    ppg: ppgSchema.nullable().optional(),
    temperature: temperatureSchema.nullable().optional(),
    motion: motionSchema.nullable().optional(),
    attachment: attachmentSchema.nullable().optional(),
  })
  .strict();

export const heartbeatSchema = z
  .object({
    device_id: id,
    sent_at: z.iso.datetime({ offset: true }).optional(),
    firmware_version: z.string().trim().max(32).optional(),
    device_status: z.enum(["ok", "degraded", "fault", "initializing"]).default("ok"),
    battery_percent: num(0, 100),
    wifi_rssi: num(-150, 0),
    queued_messages: z.number().int().nonnegative().optional(),
  })
  .strict();

export const deviceEventSchema = z
  .object({
    device_id: id,
    event_id: id,
    occurred_at: z.iso.datetime({ offset: true }),
    type: z.enum(["sensor_fault", "sensor_disconnected", "communication_failure", "queue_overflow", "reboot", "other"]),
    sensor: z.enum(["ppg", "temperature", "motion", "attachment", "esp32", "stm32", "other"]).optional(),
    detail: z.string().trim().max(500).optional(),
    dropped_messages: z.number().int().nonnegative().optional(),
  })
  .strict();

/**
 * The currently tested payload of POST /api/readings. Kept permissive (unknown keys are ignored)
 * so existing simulators keep working.
 */
export const legacyReadingSchema = z
  .object({
    patient_id: id.optional(),
    patientId: id.optional(),
    device_id: id.optional(),
    deviceId: id.optional(),
    source: z.enum(["simulation", "esp32", "legacy", "device"]).optional(),
    mode: z.string().optional(),
    isSimulated: z.boolean().optional(),
    sequence: z.number().int().nonnegative().nullable().optional(),
    sequence_number: z.number().int().nonnegative().nullable().optional(),
    deviceUptimeMs: z.number().int().nonnegative().nullable().optional(),
    device_uptime_ms: z.number().int().nonnegative().nullable().optional(),
    firmwareVersion: z.string().trim().max(32).nullable().optional(),
    firmware_version: z.string().trim().max(32).nullable().optional(),
    heart_rate: z.number().finite().min(0).max(300).nullable().optional(),
    hr: z.number().finite().min(0).max(300).nullable().optional(),
    spo2: z.number().finite().min(0).max(100).nullable().optional(),
    spo2_x10: z.number().int().min(0).max(1000).nullable().optional(),
    spo2_valid: z.union([z.boolean(), z.literal(0), z.literal(1)]).optional(),
    spo2Valid: z.union([z.boolean(), z.literal(0), z.literal(1)]).optional(),
    ppgSignalValid: z.union([z.boolean(), z.literal(0), z.literal(1)]).optional(),
    fall_detected: z.boolean().nullable().optional(),
    fallDetected: z.boolean().nullable().optional(),
    contact_quality: z.enum(["good", "poor", "no_contact", "unknown"]).nullable().optional(),
    contactQuality: z.enum(["good", "poor", "no_contact", "unknown"]).nullable().optional(),
    temperatureC: z.number().finite().min(-20).max(60).nullable().optional(),
    temperature_c: z.number().finite().min(-20).max(60).nullable().optional(),
    raw_ppg: z.array(z.number().finite()).max(2000).optional(),
    filtered_ppg: z.array(z.number().finite()).max(2000).optional(),
    rawSamples: z.array(z.number().finite()).max(2000).optional(),
    filteredSamples: z.array(z.number().finite()).max(2000).optional(),
    sample_rate_hz: z.number().finite().positive().max(1000).optional(),
    sampleRateHz: z.number().finite().positive().max(1000).optional(),
    waveform: z
      .object({
        raw: z.array(z.number().finite()).optional(),
        filtered: z.array(z.number().finite()).optional(),
        sample_rate_hz: z.number().finite().positive().optional(),
      })
      .optional(),
    measured_at: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((data) => data.patient_id || data.patientId || data.source === "esp32" || data.deviceId || data.device_id, {
    message: "patient_id or patientId (or deviceId for authenticated devices) is required",
    path: ["patient_id"],
  });

/**
 * Dedicated ESP32 reading schema (Section 5 & 6 of the hardware integration specification).
 * Accepts both flat field structures and nested heart_rate / spo2 / motion objects.
 */
export const esp32ReadingSchema = z
  .object({
    deviceId: id.optional(),
    device_id: id.optional(),
    patientId: id.optional(),
    patient_id: id.optional(),
    packet_id: z.string().trim().max(128).optional(),
    messageId: z.string().trim().max(128).optional(),
    message_id: z.string().trim().max(128).optional(),
    source: z.enum(["esp32", "LIVE_HARDWARE", "live", "device"]).default("esp32"),
    mode: z.string().default("live"),
    sequence: z.number().int().nonnegative().nullable().optional(),
    sequence_number: z.number().int().nonnegative().nullable().optional(),
    hr: z.number().finite().min(0).max(300).nullable().optional(),
    heart_rate: z
      .union([
        z.number().finite().min(0).max(300).nullable(),
        z.object({
          raw_bpm: z.number().finite().min(0).max(300).nullable().optional(),
          filtered_bpm: z.number().finite().min(0).max(300).nullable().optional(),
          bpm: z.number().finite().min(0).max(300).nullable().optional(),
          valid: z.boolean().nullable().optional(),
          signal_quality: z.string().nullable().optional(),
        }).passthrough(),
      ])
      .optional(),
    spo2_x10: z.number().int().min(0).max(1000).nullable().optional(),
    spo2: z
      .union([
        z.number().finite().min(0).max(100).nullable(),
        z.object({
          percentage: z.number().finite().min(0).max(100).nullable().optional(),
          value: z.number().finite().min(0).max(100).nullable().optional(),
          valid: z.boolean().nullable().optional(),
          signal_quality: z.string().nullable().optional(),
        }).passthrough(),
      ])
      .optional(),
    spo2Valid: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((v) => v === true || v === 1).optional(),
    spo2_valid: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((v) => v === true || v === 1).optional(),
    ppgSignalValid: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((v) => v === true || v === 1).optional(),
    ppg_signal_valid: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((v) => v === true || v === 1).optional(),
    contactQuality: z.enum(["good", "poor", "no_contact", "unknown"]).nullable().optional(),
    contact_quality: z.enum(["good", "poor", "no_contact", "unknown"]).nullable().optional(),
    temperatureC: z.number().finite().min(-20).max(60).nullable().optional(),
    temperature_c: z.number().finite().min(-20).max(60).nullable().optional(),
    fallDetected: z.boolean().nullable().optional(),
    fall_detected: z.boolean().nullable().optional(),
    deviceUptimeMs: z.number().int().nonnegative().nullable().optional(),
    device_uptime_ms: z.number().int().nonnegative().nullable().optional(),
    firmwareVersion: z.string().trim().max(32).nullable().optional(),
    firmware_version: z.string().trim().max(32).nullable().optional(),
    batteryPercent: z.number().finite().min(0).max(100).nullable().optional(),
    battery_percent: z.number().finite().min(0).max(100).nullable().optional(),
    sensorStatus: z.string().trim().max(32).nullable().optional(),
    sensor_status: z.string().trim().max(32).nullable().optional(),
    raw_ppg: z.array(z.number().finite()).max(2000).optional(),
    filtered_ppg: z.array(z.number().finite()).max(2000).optional(),
    rawSamples: z.array(z.number().finite()).max(2000).optional(),
    filteredSamples: z.array(z.number().finite()).max(2000).optional(),
    sample_rate_hz: z.number().finite().positive().max(1000).optional(),
    sampleRateHz: z.number().finite().positive().max(1000).optional(),
    waveform: z
      .object({
        raw: z.array(z.number().finite()).optional(),
        filtered: z.array(z.number().finite()).optional(),
        sample_rate_hz: z.number().finite().positive().optional(),
      })
      .optional(),
    motion: z
      .union([
        z.boolean().nullable(),
        z.object({
          state: z.number().int().min(0).max(3).nullable().optional(),
          label: z.string().nullable().optional(),
          accel_x_g: z.number().finite().nullable().optional(),
          accel_y_g: z.number().finite().nullable().optional(),
          accel_z_g: z.number().finite().nullable().optional(),
          accel_magnitude_g: z.number().finite().nullable().optional(),
          motion_delta_g: z.number().finite().nullable().optional(),
          valid: z.boolean().nullable().optional(),
          fall_event: z.boolean().nullable().optional(),
          motion_state: z.string().nullable().optional(),
        }).passthrough(),
      ])
      .optional(),
    measured_at: z.iso.datetime({ offset: true }).optional(),
    device_timestamp: z.iso.datetime({ offset: true }).optional(),
    sent_at: z.iso.datetime({ offset: true }).optional(),
  });
