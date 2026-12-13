<div align="center">

# 🩺 Smart Patient Monitor

**An academic prototype of a wearable patient-monitoring system, from finger sensor to nurse dashboard.**

![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Status](https://img.shields.io/badge/status-academic%20prototype-orange)

</div>

> [!WARNING]
> **Not a certified medical device.** This project does not diagnose and does not replace clinical judgement. All patient data is **synthetic**, and every alert threshold is a **demonstration value** that needs clinical review.

A finger-worn device measures **heart rate, SpO₂, sensor contact and movement/falls**. A backend stores the readings and raises alerts, and a web dashboard shows them to nurses, doctors and administrators.

<!-- Add screenshots here, e.g.:
![Live monitor](docs/images/live-monitor.png)
-->

## Table of contents

- [How it works](#how-it-works)
- [Hardware and signal processing](#hardware-and-signal-processing)
- [Project status](#project-status)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [The website](#the-website)
- [Vitals test and nurse WhatsApp alert](#vitals-test-and-nurse-whatsapp-alert)
- [Backend API](#backend-api)
- [Limitations](#limitations)
- [Roadmap](#roadmap)
- [Changelog](#changelog)
- [License](#license)

## How it works

```mermaid
flowchart LR
    S["Sensors<br/>MAX30102 (PPG), MPU-6050 (motion)"] --> M["STM32<br/>filtering, peak detection"]
    M --> E["ESP32<br/>Wi-Fi, JSON"]
    E --> B["Node.js / Express API<br/>validation, alert rules"]
    B --> D[("Memory or Firestore")]
    B --> W["React dashboard"]
    W --> N["Nurse on WhatsApp"]
```

## Hardware and signal processing

> [!NOTE]
> The real STM32 / ESP32 hardware has **not been tested** with this backend yet. Values marked **(typical)** are common choices for this kind of design and should be confirmed against the firmware.

### Hardware overview

The wearable is a small finger-worn unit with four main parts. Each part has one job, so the backend only receives clean, ready-to-use readings.

| Component | Role | What it provides |
|---|---|---|
| **MAX30102** | Optical pulse sensor (PPG) | Red and infrared light reflected from the finger, used for heart rate and SpO₂ |
| **MPU-6050** | 6-axis motion sensor | Accelerometer and gyroscope data, used for movement and fall detection |
| **STM32** | Microcontroller (signal processing) | Filtering, peak detection, contact check, motion analysis |
| **ESP32** | Wi-Fi microcontroller (communication) | Builds the JSON packet and sends it to the backend over Wi-Fi |

**Why two microcontrollers?** The STM32 handles timing-sensitive sampling and filtering. The ESP32 handles Wi-Fi and networking. Splitting the work keeps sampling steady even when the network is slow.

### Hardware block diagram

```mermaid
flowchart LR
    subgraph FINGER["Finger-worn unit"]
        direction LR
        subgraph SENSE["Sensing"]
            PPG["MAX30102<br/>Red + IR LEDs<br/>photodiode"]
            IMU["MPU-6050<br/>accelerometer<br/>gyroscope"]
        end
        subgraph PROC["Processing"]
            STM["STM32<br/>sampling, filtering,<br/>peak detection"]
        end
        subgraph COMM["Communication"]
            ESP["ESP32<br/>Wi-Fi + JSON"]
        end
        BAT["Battery +<br/>regulator"]
    end

    PPG -- "I2C (typical)" --> STM
    IMU -- "I2C (typical)" --> STM
    STM -- "UART (typical)" --> ESP
    BAT -. "3.3 V power" .-> PPG
    BAT -. "3.3 V power" .-> IMU
    BAT -. "3.3 V power" .-> STM
    BAT -. "3.3 V power" .-> ESP

    ESP -- "Wi-Fi, HTTP POST (JSON)" --> API["Node.js / Express API"]
    API --> DB[("Memory or Firestore")]
    API --> DASH["React dashboard"]
```

### How the sensors work

**Heart rate and SpO₂ (PPG).** The MAX30102 shines red and infrared light into the fingertip and measures how much light returns. Each heartbeat pushes more blood through the finger, so the returned light changes slightly with every beat. That repeating change is the *photoplethysmogram (PPG)*. Oxygen-rich and oxygen-poor blood absorb red and infrared light differently, so comparing the two signals gives an estimate of SpO₂.

**Motion and falls.** The MPU-6050 reports acceleration and rotation. A fall usually shows up as a short period of near free-fall, then a sharp impact, then little movement. Movement also matters for the pulse signal, because a moving finger corrupts the PPG.

**Sensor contact.** If the finger is loose or removed, the infrared level drops and the pulse pattern disappears. The firmware reports this as *Loose* or *Detached*, and the dashboard shows *Sensor off* instead of a misleading number.

### Signal processing pipeline

All of this runs on the STM32, before anything is sent to the backend.

```mermaid
flowchart TD
    A["1. Raw PPG samples<br/>Red + IR from MAX30102"] --> B["2. Contact check<br/>is the IR level high enough?"]
    B -- "No: Loose or Detached" --> X["Report contact state<br/>no HR or SpO2 value"]
    B -- "Yes" --> C["3. Filtering<br/>remove DC drift<br/>and high-frequency noise"]
    M["Motion data<br/>MPU-6050"] --> Q
    C --> Q["4. Signal quality check<br/>valid pulse shape?<br/>too much motion?"]
    Q -- "Poor or invalid" --> Y["Flag as invalid<br/>do not report vitals"]
    Q -- "Good" --> D["5. Peak detection<br/>find each heartbeat"]
    D --> E["6. Heart rate<br/>from time between peaks"]
    C --> F["7. SpO2 estimate<br/>red vs IR ratio"]
    E --> P["8. Packet<br/>HR, SpO2, contact,<br/>motion, fall"]
    F --> P
    X --> P
    Y --> P
    M --> G["Motion and fall analysis"]
    G --> P
    P --> H["Send to ESP32"]
```

| Step | What happens | Why it matters |
|---|---|---|
| **1. Raw samples** | Red and IR values are read from the MAX30102 at a fixed rate (typical: 25 to 100 samples per second). | The raw signal is the starting point for every measurement. |
| **2. Contact check** | The IR level is compared with a minimum threshold. | Without a finger on the sensor, any "heart rate" would be noise. |
| **3. Filtering** | A low-frequency filter removes the slow DC baseline, and a low-pass or band-pass filter removes high-frequency noise (typical pulse band: about 0.5 to 4 Hz). | Leaves a clean pulse waveform. |
| **4. Quality check** | The pulse shape and motion level are checked. | Prevents false readings during movement. This is what the `invalid_ppg` simulator scenario tests. |
| **5. Peak detection** | Each pulse peak is located in the filtered signal. | Each peak is one heartbeat. |
| **6. Heart rate** | `HR (bpm) = 60 / average time between peaks (seconds)` | Averaging several beats smooths out noise. |
| **7. SpO₂ estimate** | The AC/DC ratio of red and IR light is combined into `R = (AC_red / DC_red) / (AC_ir / DC_ir)`. A common approximation is `SpO₂ ≈ 110 − 25 × R`, which must be calibrated per sensor. | Turns two light signals into an oxygen percentage. |
| **8. Packet** | The results are bundled with contact state, motion and fall flags. | The ESP32 only forwards finished data. |

### Motion and fall detection

```mermaid
flowchart LR
    A["Accelerometer<br/>magnitude"] --> B{"Near free-fall?<br/>magnitude very low"}
    B -- "No" --> N["Normal movement"]
    B -- "Yes" --> C{"Sharp impact<br/>soon after?"}
    C -- "No" --> N
    C -- "Yes" --> D{"Little movement<br/>afterwards?"}
    D -- "No" --> N
    D -- "Yes" --> F["Fall detected<br/>critical alert"]
```

> [!IMPORTANT]
> This is a demonstration approach. It has not been validated for finger placement, which moves very differently from the wrist or chest.

### Data flow from device to nurse

```mermaid
sequenceDiagram
    participant S as Sensors
    participant M as STM32
    participant E as ESP32
    participant B as Backend API
    participant D as Dashboard
    participant N as Nurse (WhatsApp)

    loop Every sampling interval
        S->>M: Raw PPG and motion data
        M->>M: Filter, detect peaks, check contact
        M->>E: HR, SpO2, contact, motion, fall
    end
    E->>B: HTTP POST with JSON packet
    B->>B: Validate with Zod, apply alert rules
    B-->>B: Store reading (memory or Firestore)
    D->>B: Poll for latest readings
    B-->>D: Latest vitals and alerts
    D->>N: Prepared WhatsApp message (person presses Send)
```

### Alert decision logic

The backend applies the demonstration limits to each incoming reading.

```mermaid
flowchart TD
    R["New reading arrives"] --> V{"Valid packet?"}
    V -- "No" --> REJ["Reject or flag invalid"]
    V -- "Yes" --> C{"Sensor contact?"}
    C -- "Detached" --> CRIT["Critical alert"]
    C -- "Loose" --> WARN["Warning"]
    C -- "Good" --> T{"HR, SpO2, BP<br/>within limits?"}
    T -- "Outside critical limits" --> CRIT
    T -- "Outside warning limits" --> WARN
    T -- "Within limits" --> OK["Normal"]
    F{"Fall flag?"} -- "Yes" --> CRIT
    R --> F
    CRIT --> ALERT["Create alert<br/>show red alarm bar"]
    WARN --> ALERT2["Create alert<br/>show amber alarm bar"]
```

The exact limits are listed under [Demonstration limits](#demonstration-limits). They are not clinical values.

### Hardware limitations

- The pipeline has only been exercised with the **simulator**, not real sensors.
- PPG signals from a finger are sensitive to motion, cold fingers, nail polish and ambient light.
- SpO₂ from a low-cost sensor needs calibration against a reference oximeter before the numbers mean anything clinically.
- The wearable has **no blood pressure sensor**. Blood pressure on the dashboard is a reference value only.
- For the exact packet fields and example firmware, see [`docs/ESP32_BACKEND_INTEGRATION.md`](docs/ESP32_BACKEND_INTEGRATION.md).

## Project status

| Area | Status |
|---|---|
| Website | ✅ Runs locally |
| Backend API and alert engine | ✅ 64 automated tests pass on the in-memory store |
| Simulated device → API | ✅ Works with `backend/scripts/simulate-device.js` |
| Real STM32 / ESP32 hardware | ⚠️ Not tested |
| Firestore | ✅ Supported; not used in the local demo |
| Staff login | ⚠️ Demo only, no password check |
| Push notifications (Firebase Cloud Messaging) | ⚠️ Written, not tested end to end |
| WhatsApp alert | ℹ️ Opens a prepared message; a person presses Send |

## Tech stack

| Part | Folder | Technology |
|---|---|---|
| Website and dashboard | `src/` | React 19, TypeScript, Vite, Tailwind CSS 4, Radix, TanStack Query, React Router, Recharts, Three.js |
| API | `backend/` | Node.js 20+, Express 5, Zod, Firebase Admin, WebSocket |
| Hardware integration guide | `docs/ESP32_BACKEND_INTEGRATION.md` | Payload format and example ESP32 firmware |

## Getting started

**Prerequisite:** Node.js 20 or newer. Use two terminals, starting in the project folder.

### 0. Clone the repository

```bash
git clone https://github.com/<your-username>/<your-repo-name>.git
cd <your-repo-name>
```

### 1. Start the backend

No Firebase is needed. Data is lost on restart.

```bash
cd backend
npm install
DATA_STORE=memory AUTH_MODE=dev npm start
```

<details>
<summary>Windows PowerShell</summary>

```powershell
cd backend
npm install
$env:DATA_STORE="memory"; $env:AUTH_MODE="dev"; npm start
```

</details>

### 2. Start the website

In a second terminal, from the project folder:

```bash
npm install
cp .env.example .env     # first time only
npm run dev
```

Open <http://localhost:5173> and sign in on `/login` (nothing is verified).

To connect the website to the backend, set these in `.env`:

```env
VITE_API_BASE_URL=http://localhost:3000
VITE_DATA_MODE=live
```

> [!TIP]
> **If Vite starts on port 5174** (because 5173 is busy), the backend will refuse the website's requests. Allow that port when starting the backend:
>
> ```bash
> CORS_ORIGIN=http://localhost:5173,http://localhost:5174 DATA_STORE=memory AUTH_MODE=dev npm start
> ```

### 3. Optional: send simulated device data

From `backend/`:

```bash
node scripts/simulate-device.js 30 normal esp32
```

Arguments are `count`, `scenario` and `format`:

| Argument | Values |
|---|---|
| scenario | `normal`, `tachycardia`, `fall`, `poor_contact`, `invalid_ppg` |
| format | `packet`, `esp32`, `vitals` |

### Other commands

| Command | Where | Purpose |
|---|---|---|
| `npm run typecheck` | project folder | Check TypeScript |
| `npm run build` | project folder | Build the website into `dist/`, which the backend can also serve |
| `npm test` | `backend/` | Run backend tests |

## The website

| Route | Page |
|---|---|
| `/` | Landing page: what the system does, signal path, safety rules, roles |
| `/login` | Demo sign-in and role choice |
| `/app` | Overview: four summary counts, live monitor, vitals test panel (collapsed), alerts, patients |
| `/app/monitor` | Live monitor and a tile for every patient, ordered by attention |
| `/app/patients` | Search, filter and sort patients |
| `/app/patients/:id` | One patient: live vitals, pulse waveform, trends, contact timeline, sensor placement |
| `/app/alerts` | Alerts with acknowledge and resolve |
| `/app/devices` | Connectivity, contact, firmware, battery |
| `/app/reports` | Alert counts, device uptime, missing readings, CSV export |
| `/app/users` | Staff and roles (layout only) |
| `/app/settings` | Freshness window, polling, API address, test reading, diagnostics |

### Live monitor

Styled like a bedside monitor:

- **Measured panel:** heart rate and SpO₂ with their limits, a sweeping pulse (PLETH) waveform, sensor contact, motion, fall, time of last packet and packet number.
- **Alarm bar:** amber for warnings, red for critical values.
- **Connection state:** *Live* (data within 15 s), *Stale* (within 60 s), *Offline* or *Waiting*.
- **Blood pressure card:** kept separate from measured values, because the wearable has no BP sensor.
- **Risk score card:** a fixed formula using heart rate, SpO₂, blood pressure and motion. It is **not** a trained or validated model.

The waveform is labelled **DEVICE SIGNAL** when it draws samples from the device and **SIMULATED TRACE** when it draws a generated pulse.

## Vitals test and nurse WhatsApp alert

Found on the Overview page, below the live monitor. Click **Test vitals and alert the nurse** to open it. It lets you check the alarms without hardware.

1. Enter the nurse's name and WhatsApp number with country code (saved in this browser).
2. Choose a preset, or type heart rate, SpO₂, blood pressure, contact and fall.
3. Press **Apply & run check**. The monitor shows your values, marked *Test values*.
4. If anything is abnormal, WhatsApp opens with the message written. Press **Send**.
5. Press **Stop test** to return to device data.

The message contains the severity, patient, ward and room, each problem found, all vitals and the time.

### Demonstration limits

> These are **not clinical values**.

| Item | Warning | Critical |
|---|---|---|
| Heart rate (bpm) | below 50 or above 110 | 40 or less, or 130 or more |
| SpO₂ (%) | below 94 | below 90 |
| Blood pressure (mmHg) | systolic 140+ or diastolic 90+ | 180/120 or higher, or below 90/60 |
| Sensor contact | Loose | Detached |
| Fall | — | Detected |

### Notes

- The alert is triggered by values entered in this panel. Real device readings do not open WhatsApp.
- The panel's message is always for Patient 001.
- When *Also store the reading* is on, heart rate, SpO₂, contact and fall are saved to the backend. Blood pressure is not.
- To stop the browser blocking WhatsApp, allow pop-ups for the site.

## Backend API

Full route list, data model and alert rules: [`backend/README.md`](backend/README.md).

| Purpose | Routes |
|---|---|
| Health | `GET /`, `GET /api/health` |
| Device readings | `POST /api/v1/device/readings`, `POST /api/devices/:deviceId/readings`, `POST /api/readings`, `POST /api/vitals` |
| On-device alerts | `POST /api/alerts/graded` |
| Patients | `GET /api/patients`, `/:id`, `/:id/latest`, `/:id/waveform`, `/:id/live/latest` |
| Alerts | `GET /api/alerts`, acknowledge, resolve |
| Devices and admin | `/api/devices`, `/api/users`, `/api/reports` |
| Live updates | WebSocket at `/ws` (the React dashboard currently polls instead) |

For connecting an ESP32, see [`docs/ESP32_BACKEND_INTEGRATION.md`](docs/ESP32_BACKEND_INTEGRATION.md).

The backend reads settings from environment variables. It does not load `backend/.env` by itself; to use that file, run:

```bash
node --env-file=.env src/server.js
```

## Limitations

### 🔒 Security

Fix these before using anything but synthetic data:

- Sign-in does not verify anyone. `AUTH_MODE=dev` accepts a guessable token, and `POST /api/auth/login` hands one out without a password.
- `POST /api/readings` (by default), `POST /api/vitals` and `POST /api/alerts/graded` accept requests without credentials.
- Never put secrets in `VITE_` variables; they are visible to anyone who opens the site.

### 🏥 Clinical and hardware

- Thresholds and the risk score are not clinically validated.
- Blood pressure is not measured.
- Fall detection is a demonstration and has not been validated for finger placement.
- Real hardware has not been connected.

### 🔔 Alerts

- WhatsApp needs a person to press Send. Automatic sending needs the WhatsApp Business API (from Meta or a provider such as Twilio).

## Roadmap

- [ ] Test with the real STM32 and ESP32
- [ ] Add real login (Firebase Auth) and require credentials on all ingestion routes
- [ ] Send WhatsApp alerts automatically from the backend for real device readings
- [ ] Get the thresholds reviewed by clinical staff

## Changelog

See [`CHANGELOG.md`](CHANGELOG.md).

## License

<!-- Add a LICENSE file to the repository and name it here, e.g. "This project is licensed under the MIT License. See [LICENSE](LICENSE)." -->

_No license specified yet._
