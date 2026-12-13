# Smart Patient Monitor

An academic prototype of a wearable patient-monitoring system. A wrist device measures heart rate, SpO₂, sensor contact and movement/falls; a backend stores the readings and raises alerts; a web dashboard shows them to nurses, doctors and administrators.

> **Not a certified medical device.** It does not diagnose or replace clinical judgement. All patient data is synthetic, and every alert threshold is a demonstration value that needs clinical review.

## Contents

1. [How it works](#how-it-works)
2. [Project status](#project-status)
3. [Running the project](#running-the-project)
4. [The website](#the-website)
5. [Vitals test and nurse WhatsApp alert](#vitals-test-and-nurse-whatsapp-alert)
6. [Backend](#backend)
7. [Recent changes](#recent-changes)
8. [Limitations](#limitations)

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

| Part | Folder | Technology |
|---|---|---|
| Website and dashboard | `src/` | React 19, TypeScript, Vite, Tailwind CSS 4, Radix, TanStack Query, React Router, Recharts, Three.js |
| API | `backend/` | Node.js 20+, Express 5, Zod, Firebase Admin, WebSocket |
| Hardware integration guide | `docs/ESP32_BACKEND_INTEGRATION.md` | Payload format and example ESP32 firmware |

## Project status

| Area | Status |
|---|---|
| Website | Runs locally |
| Backend API and alert engine | 64 automated tests pass on the in-memory store |
| Simulated device → API | Works with `backend/scripts/simulate-device.js` |
| Real STM32 / ESP32 hardware | Not tested |
| Firestore | Supported; not used in the local demo |
| Staff login | Demo only, no password check |
| Push notifications (Firebase Cloud Messaging) | Written, not tested end to end |
| WhatsApp alert | Opens a prepared message; a person presses Send |

## Running the project

You need Node.js 20 or newer. Use two terminals, starting in the project folder.

**1. Backend** (no Firebase needed; data is lost on restart):

```bash
cd backend
npm install
DATA_STORE=memory AUTH_MODE=dev npm start
```

In Windows PowerShell:

```powershell
cd backend
npm install
$env:DATA_STORE="memory"; $env:AUTH_MODE="dev"; npm start
```

**2. Website:**

```bash
npm install
cp .env.example .env     # first time only
npm run dev
```

Open <http://localhost:5173> and sign in on `/login` (nothing is verified).

In the website's `.env`, use these to connect to the backend:

```
VITE_API_BASE_URL=http://localhost:3000
VITE_DATA_MODE=live
```

**If Vite starts on port 5174** (because 5173 is busy), the backend will refuse the website's requests. Allow that port when starting the backend:

```bash
CORS_ORIGIN=http://localhost:5173,http://localhost:5174 DATA_STORE=memory AUTH_MODE=dev npm start
```

**3. Optional: send simulated device data** (from `backend/`):

```bash
node scripts/simulate-device.js 30 normal esp32
```

The arguments are count, scenario (`normal`, `tachycardia`, `fall`, `poor_contact`, `invalid_ppg`) and format (`packet`, `esp32`, `vitals`).

**Other commands**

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
- **Risk score card:** a fixed formula using heart rate, SpO₂, blood pressure and motion. It is not a trained or validated model.

The waveform is labelled **DEVICE SIGNAL** when it draws samples from the device and **SIMULATED TRACE** when it draws a generated pulse.

## Vitals test and nurse WhatsApp alert

On the Overview page, below the live monitor. Click **Test vitals and alert the nurse** to open it. It lets you check the alarms without hardware.

1. Enter the nurse's name and WhatsApp number with country code (saved in this browser).
2. Choose a preset, or type heart rate, SpO₂, blood pressure, contact and fall.
3. Press **Apply & run check**. The monitor shows your values, marked *Test values*.
4. If anything is abnormal, WhatsApp opens with the message written. Press **Send**.
5. Press **Stop test** to return to device data.

The message contains the severity, patient, ward and room, each problem found, all vitals and the time.

**Demonstration limits** (not clinical values):

| Item | Warning | Critical |
|---|---|---|
| Heart rate (bpm) | below 50 or above 110 | 40 or less, or 130 or more |
| SpO₂ (%) | below 94 | below 90 |
| Blood pressure (mmHg) | systolic 140+ or diastolic 90+ | 180/120 or higher, or below 90/60 |
| Sensor contact | Loose | Detached |
| Fall | — | Detected |

Notes:

- The alert is triggered by values entered in this panel. Real device readings do not open WhatsApp.
- The panel's message is always for Patient 001.
- When *Also store the reading* is on, heart rate, SpO₂, contact and fall are saved to the backend. Blood pressure is not.
- To stop the browser blocking WhatsApp, allow pop-ups for the site.

## Backend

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

The backend reads settings from environment variables. It does not load `backend/.env` by itself; to use that file, run `node --env-file=.env src/server.js`.

## Recent changes

**Live monitor redesign** (`src/components/cards/LivePatientMonitoring.tsx`)
- Rebuilt as a bedside-style monitor with an alarm bar.
- Removed the signal-processing pipeline banner, the step-by-step explainer and decorative badges.
- Separated blood pressure from measured values and labelled it as a reference value.
- Renamed the "ML Fatality" card to "Risk score" and removed the claim that it was trained on clinical datasets.

**Waveform** (`src/components/charts/LivePpgWaveform.tsx`)
- Removed the unfiltered raw-ADC chart; one filtered pulse trace remains.
- Added a sweep display, a more lifelike pulse shape, beat-to-beat variation and a *Sensor off* state.

**Vitals test and WhatsApp alert** (new)
- `src/components/cards/VitalsTestConsole.tsx`: the panel.
- `src/services/testVitals.ts`: limits, message text and WhatsApp link.
- `src/pages/DashboardPage.tsx`: adds the panel to the Overview.

**Wording** (`src/utils/riskScore.ts`)
- Risk messages now say what is outside range instead of predicting an outcome.

**Cleanup**
- Simplified the Overview page and removed the 3D wristband banner.
- Removed claims of a trained machine-learning model from the landing page.
- Removed unused code, two unused packages, personal packaging scripts and a standalone HTML page.

**Fix** (`src/services/data.ts`)
- Test readings from the website were rejected (401) because a staff token was sent to the device route. They are now accepted.

## Limitations

**Security** — fix these before using anything but synthetic data:
- Sign-in does not verify anyone; `AUTH_MODE=dev` accepts a guessable token, and `POST /api/auth/login` hands one out without a password.
- `POST /api/readings` (by default), `POST /api/vitals` and `POST /api/alerts/graded` accept requests without credentials.
- Never put secrets in `VITE_` variables; they are visible to anyone who opens the site.

**Clinical and hardware:**
- Thresholds and the risk score are not clinically validated.
- Blood pressure is not measured.
- Real hardware has not been connected.

**Alerts:**
- WhatsApp needs a person to press Send. Automatic sending needs the WhatsApp Business API (from Meta or a provider such as Twilio).

## Possible next steps

1. Test with the real STM32 and ESP32.
2. Add real login (Firebase Auth) and require credentials on all ingestion routes.
3. Send WhatsApp alerts automatically from the backend for real device readings.
4. Get the thresholds reviewed by clinical staff.
