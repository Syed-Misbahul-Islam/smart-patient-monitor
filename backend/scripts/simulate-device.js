/**
 * Simulated ESP32 DevKit V1: sends Section 5 ESP32 readings (or schema_version 1 packets) with SYNTHETIC
 * values, with a bounded local queue for offline buffering and retries (Section 9).
 *
 *   API_URL=http://localhost:3000 DEVICE_AUTH="Device dev_001:<secret>" node scripts/simulate-device.js [count] [scenario] [format]
 *   scenario: normal | poor_contact | fall | invalid_ppg | tachycardia
 *   format: packet | esp32 | vitals (default: packet)
 */
const API_URL = process.env.API_URL ?? "http://localhost:3000";
const AUTH = (process.env.DEVICE_AUTH || "Device dev_001:demo_dev_001_secret_key_12345").trim();
const [count = "10", scenario = "normal", format = "packet"] = process.argv.slice(2);
const deviceMatch = /^Device ([^:]+):/.exec(AUTH);
const deviceId = deviceMatch ? deviceMatch[1] : "dev_001";

const QUEUE_LIMIT = 50;
const localQueue = [];

function generatePpgSamples(hr, scenario, t0, sampleCount = 50, sampleRate = 50) {
  const invalid = scenario === "invalid_ppg";
  const poor = scenario === "poor_contact";
  const raw = [];
  const filtered = [];
  const baseHr = hr || 72;
  const periodSec = 60 / baseHr;

  for (let i = 0; i < sampleCount; i++) {
    const t = t0 + i / sampleRate;
    if (poor) {
      // Poor contact: photodiode decoupled, low baseline count, noise
      const r = Math.round(18000 + (Math.random() - 0.5) * 800);
      const f = Math.round((Math.random() - 0.5) * 20);
      raw.push(r);
      filtered.push(f);
    } else if (invalid) {
      // Motion corrupted: erratic chaotic sensor saturation
      const motion = Math.sin(2 * Math.PI * 1.7 * t) * 14000 + (Math.random() - 0.5) * 5000;
      const r = Math.round(145000 + motion);
      const f = Math.round(motion * 0.35);
      raw.push(r);
      filtered.push(f);
    } else {
      // Clean cardiac pulse from MAX30102
      const phi = (((t % periodSec) + periodSec) % periodSec) / periodSec;
      // Dual-Gaussian cardiac profile: systolic pulse + dicrotic notch
      const p1 = 0.85 * Math.exp(-Math.pow((phi - 0.18) / 0.08, 2));
      const p2 = 0.32 * Math.exp(-Math.pow((phi - 0.38) / 0.11, 2));
      const cardiac = p1 + p2;

      // Respiratory baseline wander ~0.25 Hz (~15 breaths/min)
      const resp = Math.sin(2 * Math.PI * 0.25 * t) * 750;
      const noise = (Math.random() - 0.5) * 50;

      // Raw MAX30102 IR has ~142,000 ADC count DC pedestal
      const rawIr = Math.round(142000 + cardiac * 2800 + resp + noise);
      // Filtered IR has DC offset and respiratory wander eliminated by STM32 bandpass
      const filteredIr = Math.round((cardiac - 0.24) * 1200 + noise * 0.4);

      raw.push(rawIr);
      filtered.push(filteredIr);
    }
  }
  return { raw, filtered, sampleRate };
}

function makeEsp32Reading(seq) {
  const hr = scenario === "tachycardia" ? 135 + Math.round(Math.random() * 5) : 70 + Math.round(Math.random() * 8);
  const invalid = scenario === "invalid_ppg";
  const poor = scenario === "poor_contact";
  const spo2Val = invalid || poor ? null : 950 + Math.round(Math.random() * 30); // 950 = 95.0%
  const t0 = seq * 1.0;
  const { raw, filtered, sampleRate } = generatePpgSamples(hr, scenario, t0, 50, 50);

  // Motion simulation matching STM32 MPU classification:
  // State 1: No Motion (< 0.02g), State 2: Slight Motion (0.02g <= delta < 0.10g), State 3: High Motion (delta >= 0.10g)
  let motionState = 1;
  let motionLabel = "NO_MOTION";
  let motionDelta = 0.008 + Math.random() * 0.008;
  if (scenario === "slight_motion" || (scenario === "normal" && seq % 3 === 1)) {
    motionState = 2;
    motionLabel = "SLIGHT_MOTION";
    motionDelta = 0.035 + Math.random() * 0.04;
  } else if (scenario === "high_motion" || (scenario === "normal" && seq % 5 === 0)) {
    motionState = 3;
    motionLabel = "HIGH_MOTION";
    motionDelta = 0.12 + Math.random() * 0.08;
  }

  const ax = Number(((Math.random() - 0.5) * 0.08).toFixed(3));
  const ay = Number(((Math.random() - 0.5) * 0.08).toFixed(3));
  const az = Number((0.98 + (Math.random() - 0.5) * 0.05).toFixed(3));
  const mag = Number(Math.sqrt(ax * ax + ay * ay + az * az).toFixed(3));
  const motionDeltaG = Number(motionDelta.toFixed(3));

  return {
    deviceId,
    device_id: deviceId,
    patientId: "patient_001",
    patient_id: "patient_001",
    source: "esp32",
    mode: "live",
    sequence: seq,
    hr: invalid || poor ? null : hr,
    heart_rate: {
      raw_bpm: null, // Firmware does not compute raw BPM; raw PPG ADC samples are in waveform below
      filtered_bpm: invalid || poor ? null : hr,
      valid: !invalid && !poor,
      signal_quality: poor ? "poor" : "good",
    },
    spo2_x10: spo2Val,
    spo2: {
      percentage: spo2Val ? spo2Val / 10 : null,
      valid: !invalid && !poor && spo2Val != null,
      signal_quality: poor ? "poor" : "good",
    },
    spo2Valid: !invalid && !poor && spo2Val != null,
    ppgSignalValid: !invalid && !poor,
    contactQuality: poor ? "poor" : "good",
    temperatureC: null,
    fallDetected: scenario === "fall" && seq % 5 === 0,
    motion: {
      state: motionState,
      label: motionLabel,
      accel_x_g: ax,
      accel_y_g: ay,
      accel_z_g: az,
      accel_magnitude_g: mag,
      motion_delta_g: motionDeltaG,
      valid: true,
      fall_event: scenario === "fall" && seq % 5 === 0,
    },
    deviceUptimeMs: (seq % 1000) * 1000 + 50000,
    firmwareVersion: "1.0.0",
    sample_rate_hz: sampleRate,
    raw_ppg: raw,
    filtered_ppg: filtered,
  };
}

function makePacket(seq) {
  const hr = scenario === "tachycardia" ? 135 + Math.round(Math.random() * 5) : 70 + Math.round(Math.random() * 8);
  const invalid = scenario === "invalid_ppg";
  const poor = scenario === "poor_contact";
  const t0 = seq * 1.0;
  const { raw, filtered, sampleRate } = generatePpgSamples(hr, scenario, t0, 50, 50);

  // Motion matching STM32 MPU classification
  let motionState = 1;
  let motionLabel = "NO_MOTION";
  let motionDelta = 0.008 + Math.random() * 0.008;
  if (scenario === "slight_motion" || (scenario === "normal" && seq % 3 === 1)) {
    motionState = 2;
    motionLabel = "SLIGHT_MOTION";
    motionDelta = 0.035 + Math.random() * 0.04;
  } else if (scenario === "high_motion" || (scenario === "normal" && seq % 5 === 0)) {
    motionState = 3;
    motionLabel = "HIGH_MOTION";
    motionDelta = 0.12 + Math.random() * 0.08;
  }

  const ax = Number(((Math.random() - 0.5) * 0.08).toFixed(3));
  const ay = Number(((Math.random() - 0.5) * 0.08).toFixed(3));
  const az = Number((0.98 + (Math.random() - 0.5) * 0.05).toFixed(3));
  const mag = Number(Math.sqrt(ax * ax + ay * ay + az * az).toFixed(3));
  const motionDeltaG = Number(motionDelta.toFixed(3));

  return {
    schema_version: 1,
    message_id: `${deviceId}-${String(seq).padStart(8, "0")}`,
    sequence_number: seq,
    device_id: deviceId,
    measured_at: new Date().toISOString(),
    sent_at: new Date().toISOString(),
    firmware_version: "sim-1.0.0",
    device_status: "ok",
    ppg: {
      heart_rate_bpm: invalid || poor ? null : hr,
      spo2_percent: invalid || poor ? null : 96 + Math.round(Math.random() * 2),
      signal_quality: invalid || poor ? "poor" : "good",
      contact_valid: !poor,
      algorithm_status: invalid ? "motion_corrupted" : poor ? "insufficient_signal" : "valid",
      raw_samples: raw,
      filtered_samples: filtered,
      sample_rate_hz: sampleRate,
    },
    temperature: { temperature_c: 33.5 + Math.random(), sensor_status: "valid", site: "skin_surface" },
    motion: {
      accel_x: ax,
      accel_y: ay,
      accel_z: az,
      accel_x_g: ax,
      accel_y_g: ay,
      accel_z_g: az,
      accel_magnitude_g: mag,
      motion_delta_g: motionDeltaG,
      state: motionState,
      label: motionLabel,
      motion_state: motionState === 1 ? "stationary" : "moving",
      fall_event: scenario === "fall" && seq % 5 === 0,
    },
    attachment: { pressure_raw: poor ? 120 : 610, attachment_quality: poor ? "poor" : "good", attachment_valid: !poor },
  };
}

function makeVitalsReading(seq) {
  const hr = scenario === "tachycardia" ? 138 + Math.round(Math.random() * 5) : 72 + Math.round(Math.random() * 6);
  const poor = scenario === "poor_contact";
  const invalid = scenario === "invalid_ppg";
  const spo2 = poor || invalid ? 88.5 : Number((97.5 + Math.random() * 2).toFixed(1));
  const rr = scenario === "tachycardia" ? 24 : 16;
  const hrv = Number((42 + Math.random() * 8).toFixed(1));
  const temp = Number((36.7 + Math.random() * 0.4).toFixed(1));
  const sqi = poor ? 0.35 : invalid ? 0.22 : 0.95;
  const t0 = seq * 1.0;
  const { raw, filtered } = generatePpgSamples(hr, scenario, t0, 50, 50);

  return {
    sequence: seq,
    sequence_number: seq,
    bedId: "04",
    patientId: "patient_001",
    deviceId,
    hr,
    spo2,
    rr,
    hrv,
    temp,
    sqi,
    raw_samples: raw,
    filtered_samples: filtered,
    fall_detected: scenario === "fall",
    timestamp: new Date().toISOString(),
  };
}

async function sendReading(body) {
  const endpoint =
    format === "vitals"
      ? `${API_URL}/api/vitals`
      : format === "esp32"
      ? `${API_URL}/api/devices/${deviceId}/readings`
      : `${API_URL}/api/v1/device/readings`;
  const r = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: AUTH },
    body: JSON.stringify(body),
  });
  const json = await r.json();
  if (r.status === 401) {
    console.error(
      `[ESP32 Auth Error] 401 Unauthorized for device "${deviceId}" at ${endpoint}. ` +
      `Check that DEVICE_AUTH matches the backend startup credential. ` +
      `Response: ${json.error?.message || json.error?.code || JSON.stringify(json)}`
    );
  }
  return { status: r.status, json };
}

async function enqueueReading(body) {
  if (localQueue.length >= QUEUE_LIMIT) {
    console.warn(`[ESP32 Buffer] Queue full (${QUEUE_LIMIT}), dropping oldest reading.`);
    localQueue.shift();
  }
  localQueue.push(body);
}

async function flushQueue() {
  while (localQueue.length > 0) {
    const item = localQueue[0];
    try {
      const { status, json } = await sendReading(item);
      if (status >= 200 && status < 300) {
        localQueue.shift();
        const outcome = status === 201 ? "stored" : "duplicate acknowledged (idempotent)";
        console.log(`[ESP32 Flush] Seq=${item.sequence ?? item.sequence_number} ${outcome} (status=${status})`);
      } else {
        console.warn(`[ESP32 Flush] Failed with status=${status}: ${json.error?.message || json.error?.code}`);
        break; // Leave in queue for next flush attempt
      }
    } catch (e) {
      console.warn(`[ESP32 Flush] Network error: ${e.message}`);
      break;
    }
  }
}

const start = Math.floor(Date.now() / 1000) % 1_000_000;
console.log(`Starting ESP32 simulation (${count} readings, scenario=${scenario}, format=${format}) for device ${deviceId}...`);

for (let i = 0; i < Number(count); i++) {
  const seq = start + i;
  const reading = format === "vitals" ? makeVitalsReading(seq) : format === "esp32" ? makeEsp32Reading(seq) : makePacket(seq);
  await enqueueReading(reading);
  await flushQueue();
  await new Promise((r) => setTimeout(r, 1000));
}
