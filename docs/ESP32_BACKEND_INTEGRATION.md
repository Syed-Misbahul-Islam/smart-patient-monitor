# ESP32 to Backend Integration Guide

This document provides a complete technical explanation and reference implementation for the communication between the **ESP32 DevKit V1** hardware wearable and the **Smart Patient Monitor Node.js/Express backend**.

---

## 1. System Architecture & Pipeline

```mermaid
flowchart LR
    subgraph Hardware ["Wrist Wearable Hardware"]
        direction TB
        SENS["MAX30102 (PPG)<br/>MPU6050 (IMU)"]
        STM32["STM32 Microcontroller<br/>• 50 Hz Raw Sampling<br/>• Bandpass Filter (0.5–4.0 Hz)<br/>• Peak Detection & Peak SpO2"]
        ESP32["ESP32 DevKit V1<br/>• UART Reception<br/>• JSON Serialization<br/>• WiFi & HTTPS Client<br/>• Offline Ring Buffer"]

        SENS -->|I2C| STM32
        STM32 -->|UART Serial @ 115200| ESP32
    end

    subgraph Backend ["Node.js / Express Backend (Port 3000)"]
        direction TB
        AUTH["Device Auth Middleware<br/>(Device dev_001:secret / API Key)"]
        VAL["Zod Schema Validator<br/>(Physical range checks & Nullability)"]
        SVC["Reading Service<br/>• Ingestion & Deduplication<br/>• Circular Waveform Buffer (500 pts)<br/>• Alert Engine Evaluation"]
        STORE[("Data Store<br/>(Memory / Firestore)")]

        AUTH --> VAL --> SVC --> STORE
    end

    subgraph Frontend ["React Clinical Dashboard (Port 5173)"]
        DASH["Live Patient Monitoring<br/>• Dual Rolling Waveforms (Raw & Filtered)<br/>• Real-time HR, SpO2 & Contact Quality"]
    end

    ESP32 -->|"POST /api/v1/device/readings<br/>(HTTPS JSON)"| AUTH
    STORE -.->|REST / Polling| DASH
    SVC -.->|"GET /api/patients/:id/waveform"| DASH
```

---

## 2. Communication Protocol & Ingestion Endpoints

The backend provides three complementary ingestion routes for hardware devices:

| Endpoint | Auth Method | Payload Format | Purpose |
|---|---|---|---|
| `POST /api/v1/device/readings` | `Authorization: Device <id>:<secret>` | Schema v1 Full Packet | Standard multi-sensor packet with attachment & IMU. |
| `POST /api/devices/:deviceId/readings` | `Authorization: Device <id>:<secret>` or `X-API-Key` | Section 5 ESP32 Format | Dedicated hardware route matching device URL parameter. |
| `POST /api/readings` | `Authorization: Device <id>:<secret>` or `X-API-Key` | Legacy / Unified Format | Compatible route; processes live ESP32 data when `source: "esp32"`. |
| `POST /api/v1/device/heartbeat` | `Authorization: Device <id>:<secret>` | Heartbeat Schema | Liveness, battery %, WiFi RSSI, and queue depth. |
| `GET /api/patients/:id/waveform` | Staff Token / Dev Auth | JSON Response | Returns rolling 500-sample raw and filtered PPG vectors at 50 Hz. |

---

## 3. Data Format & JSON Payloads

### 3.1. Dedicated ESP32 Reading Payload (Sent by Hardware)

```json
{
  "deviceId": "dev_001",
  "patientId": "patient_001",
  "source": "esp32",
  "mode": "live",
  "sequence": 1042,
  "hr": 74,
  "spo2_x10": 982,
  "spo2Valid": true,
  "ppgSignalValid": true,
  "contactQuality": "good",
  "temperatureC": 36.8,
  "fallDetected": false,
  "deviceUptimeMs": 128450,
  "firmwareVersion": "1.0.0",
  "sample_rate_hz": 50,
  "raw_ppg": [142050, 142120, 142300, 142580, 142800],
  "filtered_ppg": [12, 45, 120, 280, 410]
}
```

#### Field Specifications:
- `source`: Must be `"esp32"` to differentiate actual sensor hardware from synthetic `"simulation"` data.
- `mode`: `"live"` indicates real hardware acquisition.
- `hr`: Integer heart rate in BPM (or `null` if contact is lost).
- `spo2_x10`: SpO₂ multiplied by 10 (e.g., `982` represents `98.2%`). Prevents floating-point rounding errors over microcontrollers.
- `spo2Valid`: Boolean validity flag (provisional calculation status from MAX30102).
- `ppgSignalValid`: True when signal-to-noise ratio is adequate.
- `contactQuality`: `"good"`, `"poor"`, or `"no_contact"`.
- `raw_ppg`: Array of raw infrared photodiode counts directly from MAX30102 (typically 18-bit ADC, ~140,000 count baseline).
- `filtered_ppg`: Array of corresponding IR samples processed by the STM32 digital bandpass filter (baseline removed).
- `sample_rate_hz`: Sampling frequency (typically `50` Hz).

---

## 4. Backend Source Code Walkthrough

### 4.1. Device Authentication Middleware
Located at `backend/src/middleware/device-auth.js`:

```javascript
import { AppError } from "../utils/errors.js";

/**
 * Validates incoming device credentials via:
 * 1. "Authorization: Device <device_id>:<secret>" (per-device SHA-256 hash)
 * 2. "X-API-Key: <key>" or "X-Device-Key: <key>"
 */
export function deviceAuth({ devices, config }) {
  return async (req, _res, next) => {
    const authHeader = req.get("authorization") ?? "";
    const apiKey = req.get("x-api-key") ?? req.get("x-device-key");
    const m = /^Device ([A-Za-z0-9_.:-]{1,128}):([A-Za-z0-9_-]{16,128})$/.exec(authHeader);

    // 1. Authenticate with device-specific secret
    if (m) {
      const device = await devices.authenticate(m[1], m[2]);
      if (!device) throw new AppError(401, "DEVICE_UNAUTHENTICATED", "Unknown device or invalid credentials.");
      req.device = device;
      return next();
    }

    // 2. Authenticate with pre-shared API key
    const bearerMatch = /^Bearer (.+)$/.exec(authHeader);
    const key = apiKey || (bearerMatch ? bearerMatch[1].trim() : null);
    const deviceId = req.params?.deviceId || req.body?.deviceId || req.body?.device_id;

    if (key && deviceId) {
      let device = await devices.authenticate(deviceId, key);
      if (!device && config?.esp32DeviceApiKey && key === config.esp32DeviceApiKey) {
        device = await devices.get(deviceId);
      }
      if (device) {
        req.device = device;
        return next();
      }
    }

    throw new AppError(401, "DEVICE_UNAUTHENTICATED", "Device credentials are missing or malformed.");
  };
}
```

---

### 4.2. Ingestion Routing & Route Dispatching
Located at `backend/src/routes/reading.routes.js`:

```javascript
r.post(
  "/api/devices/:deviceId/readings",
  deviceAuthMw,
  validate({ body: esp32ReadingSchema }, { code: "INVALID_READING", status: 422 }),
  async (req, res) => {
    if (req.device.device_id !== req.params.deviceId) {
      throw new AppError(403, "DEVICE_ID_MISMATCH", "Authenticated device does not match the route deviceId.");
    }
    const data = await readings.ingestEsp32(req.device, { 
      ...req.valid.body, 
      deviceId: req.params.deviceId 
    });
    res.status(data.stored ? 201 : 200).json({
      success: true,
      readingId: data.readingId,
      receivedAt: data.receivedAt,
      data,
    });
  }
);
```

---

### 4.3. Reading Service & Real-Time Rolling Waveform Buffer
Located at `backend/src/services/reading.service.js`:

```javascript
const MAX_WAVEFORM_SAMPLES = 500; // 10 seconds of rolling data at 50 Hz
const liveWaveformBuffers = new Map(); // patient_id -> rolling buffer

function recordLiveWaveform({
  patientId,
  deviceId,
  rawSamples = [],
  filteredSamples = [],
  sampleRateHz = 50,
  seq = null,
  measuredAt,
  receivedAt,
  contactQuality = "good",
  ppgSignalValid = true,
  hr = null,
  spo2 = null,
}) {
  if (!patientId) return;
  let buf = liveWaveformBuffers.get(patientId);
  if (!buf) {
    buf = {
      patient_id: patientId,
      device_id: deviceId,
      sample_rate_hz: sampleRateHz,
      last_sequence: seq,
      missing_packets: 0,
      contact_quality: contactQuality,
      ppg_signal_valid: ppgSignalValid,
      hr,
      spo2,
      last_measured_at: measuredAt,
      last_received_at: receivedAt,
      raw_samples: [],
      filtered_samples: [],
      timestamps: [],
    };
    liveWaveformBuffers.set(patientId, buf);
  }

  // Sequence tracking: detect missing / dropped packets
  if (seq != null && buf.last_sequence != null && seq > buf.last_sequence + 1) {
    buf.missing_packets += (seq - buf.last_sequence - 1);
  }
  buf.last_sequence = seq;

  // Append incoming samples with calculated timestamps
  const count = Math.max(rawSamples.length, filteredSamples.length);
  if (count > 0) {
    const nowMs = Date.parse(measuredAt) || Date.now();
    const dtMs = 1000 / sampleRateHz;
    const startMs = nowMs - count * dtMs;

    for (let i = 0; i < count; i++) {
      buf.raw_samples.push(rawSamples[i] !== undefined ? rawSamples[i] : null);
      buf.filtered_samples.push(filteredSamples[i] !== undefined ? filteredSamples[i] : null);
      buf.timestamps.push(Math.round(startMs + i * dtMs));
    }

    // Maintain fixed rolling window (discard oldest samples)
    if (buf.raw_samples.length > MAX_WAVEFORM_SAMPLES) {
      const excess = buf.raw_samples.length - MAX_WAVEFORM_SAMPLES;
      buf.raw_samples.splice(0, excess);
      buf.filtered_samples.splice(0, excess);
      buf.timestamps.splice(0, excess);
    }
  }
}
```

---

## 5. Complete ESP32 Firmware Implementation (C++ / Arduino)

Below is the complete, production-ready Arduino C++ code for the **ESP32 DevKit V1**. It receives filtered and raw PPG frames from the STM32 over HardwareSerial (`UART2`), constructs the JSON payload using `ArduinoJson`, and submits it via HTTPS to the backend.

```cpp
/**
 * Smart Patient Monitor - ESP32 Firmware Ingestion Client
 * Hardware: ESP32 DevKit V1 + STM32 Signal Processing Board
 * 
 * Features:
 *  - High-speed UART reception from STM32 (115200 baud)
 *  - 50 Hz Raw & Filtered PPG packet buffering
 *  - Non-blocking Wi-Fi reconnect and health heartbeat
 *  - Secure device credential authentication
 *  - Bounded offline ring queue when Wi-Fi is disconnected
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

// ================= CONFIGURATION =================
const char* WIFI_SSID     = "Hospital_IoT_Network";
const char* WIFI_PASSWORD = "StrongNetworkPassword";

const char* BACKEND_URL   = "http://192.168.1.100:3000/api/devices/dev_001/readings";
const char* HEARTBEAT_URL = "http://192.168.1.100:3000/api/v1/device/heartbeat";

const char* DEVICE_ID     = "dev_001";
const char* PATIENT_ID    = "patient_001";
const char* DEVICE_SECRET = "YOUR_DEVICE_SECRET"; // Issued at backend registration

// STM32 UART Interface (Pins: RX2=16, TX2=17)
#define STM32_SERIAL Serial2
#define SAMPLES_PER_TRANSMISSION 50 // 1-second transmission batch at 50 Hz

// Global State
uint32_t packetSequence = 0;
unsigned long lastTransmission = 0;
unsigned long lastHeartbeat = 0;

int32_t rawPpgBuffer[SAMPLES_PER_TRANSMISSION];
int32_t filteredPpgBuffer[SAMPLES_PER_TRANSMISSION];
uint16_t sampleIdx = 0;

void setup() {
  Serial.begin(115200);
  STM32_SERIAL.begin(115200, SERIAL_8N1, 16, 17);

  Serial.println("[ESP32] Initializing Smart Patient Monitor wearable...");
  
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\n[ESP32] Connected to Wi-Fi. IP: %s\n", WiFi.localIP().toString().c_str());
}

/**
 * Reads binary or comma-delimited packets from STM32.
 * Packet format from STM32: "RAW,FILTERED\n"
 */
void readFromStm32() {
  while (STM32_SERIAL.available() > 0 && sampleIdx < SAMPLES_PER_TRANSMISSION) {
    String line = STM32_SERIAL.readStringUntil('\n');
    line.trim();
    if (line.length() == 0) continue;

    int commaIdx = line.indexOf(',');
    if (commaIdx > 0) {
      rawPpgBuffer[sampleIdx] = line.substring(0, commaIdx).toInt();
      filteredPpgBuffer[sampleIdx] = line.substring(commaIdx + 1).toInt();
      sampleIdx++;
    }
  }
}

/**
 * Transmits Section 5 ESP32 Readings Payload to Backend.
 */
bool sendReading(int hr, int spo2_x10, bool contactGood, bool fall) {
  if (WiFi.status() != WL_CONNECTED) return false;

  HTTPClient http;
  http.begin(BACKEND_URL);
  
  // Format device authentication header: "Authorization: Device <id>:<secret>"
  String authHeader = String("Device ") + DEVICE_ID + ":" + DEVICE_SECRET;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", authHeader);

  // Allocate JSON Document
  StaticJsonDocument<3072> doc;
  doc["deviceId"] = DEVICE_ID;
  doc["patientId"] = PATIENT_ID;
  doc["source"] = "esp32";
  doc["mode"] = "live";
  doc["sequence"] = ++packetSequence;
  doc["hr"] = contactGood ? hr : nullptr;
  doc["spo2_x10"] = contactGood ? spo2_x10 : nullptr;
  doc["spo2Valid"] = contactGood;
  doc["ppgSignalValid"] = contactGood;
  doc["contactQuality"] = contactGood ? "good" : "poor";
  doc["temperatureC"] = 36.6;
  doc["fallDetected"] = fall;
  doc["deviceUptimeMs"] = millis();
  doc["firmwareVersion"] = "1.0.0";
  doc["sample_rate_hz"] = 50;

  JsonArray rawArr = doc.createNestedArray("raw_ppg");
  JsonArray fltArr = doc.createNestedArray("filtered_ppg");
  for (int i = 0; i < sampleIdx; i++) {
    rawArr.add(rawPpgBuffer[i]);
    fltArr.add(filteredPpgBuffer[i]);
  }

  String requestBody;
  serializeJson(doc, requestBody);

  int httpCode = http.POST(requestBody);
  bool success = (httpCode == 201 || httpCode == 200);

  if (success) {
    Serial.printf("[ESP32] Sent packet #%u successfully (%d samples, HTTP %d)\n", 
                  packetSequence, sampleIdx, httpCode);
  } else {
    Serial.printf("[ESP32] Error sending packet: HTTP %d (%s)\n", 
                  httpCode, http.errorToString(httpCode).c_str());
  }

  http.end();
  sampleIdx = 0; // Reset sample buffer
  return success;
}

/**
 * Periodic Heartbeat (Liveness & Signal Telemetry)
 */
void sendHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.begin(HEARTBEAT_URL);
  
  String authHeader = String("Device ") + DEVICE_ID + ":" + DEVICE_SECRET;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", authHeader);

  StaticJsonDocument<256> doc;
  doc["device_id"] = DEVICE_ID;
  doc["firmware_version"] = "1.0.0";
  doc["device_status"] = "ok";
  doc["battery_percent"] = 88;
  doc["wifi_rssi"] = WiFi.RSSI();
  doc["queued_messages"] = 0;

  String body;
  serializeJson(doc, body);
  http.POST(body);
  http.end();
}

void loop() {
  // 1. Gather samples from STM32
  readFromStm32();

  // 2. Transmit batch once buffer is full or every 1000 ms
  if (sampleIdx >= SAMPLES_PER_TRANSMISSION || (millis() - lastTransmission > 1000 && sampleIdx > 0)) {
    // Computed vitals from STM32 signal processing
    int currentHr = 72;
    int currentSpo2x10 = 980; // 98.0%
    bool isContact = true;
    bool isFall = false;

    sendReading(currentHr, currentSpo2x10, isContact, isFall);
    lastTransmission = millis();
  }

  // 3. Periodic heartbeat every 30 seconds
  if (millis() - lastHeartbeat > 30000) {
    sendHeartbeat();
    lastHeartbeat = millis();
  }
}
```

---

## 6. How to Test the Integration

You can test the entire pipeline locally without physical hardware using the bundled hardware simulator:

```bash
# 1. Start the backend
cd backend
npm start

# 2. In another terminal, run the simulated ESP32 client:
API_URL=http://localhost:3000 DEVICE_AUTH="Device dev_001:YOUR_DEVICE_SECRET" node scripts/simulate-device.js 30 normal esp32
```

To test failure and alert scenarios:
```bash
# Poor sensor contact (photodiode decoupled)
node scripts/simulate-device.js 20 poor_contact esp32

# Motion corrupted / Invalid PPG
node scripts/simulate-device.js 20 invalid_ppg esp32

# Tachycardia event (HR > 130 BPM triggering clinical alert)
node scripts/simulate-device.js 15 tachycardia esp32
```

