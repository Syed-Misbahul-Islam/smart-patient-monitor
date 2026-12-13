# Smart Patient Monitor — Backend

Node.js / Express API for the Smart Patient Monitor academic prototype: device ingestion, Firestore persistence,
server-side alert engine, nurse notifications and the staff API used by the website.

> Academic prototype — not a certified medical device. It does not diagnose. All alert thresholds are
> **demonstration values** that require qualified clinical review before any real-world use. Use synthetic data only.

## Status (what is and is not proven)

| Area | Status |
|---|---|
| `GET /`, `POST /api/readings` (original routes) | Kept compatible — same payload, same `patients/{id}/readings` collection |
| v1 device ingestion, alert engine, staff API | Implemented; 30 automated tests pass on the in-memory store **and** the Firestore emulator |
| Simulated device → API → store | Demonstrated with `scripts/simulate-device.js` |
| Real ESP32 / STM32 packets | **Not tested** — needs the confirmed packet format (see Open decisions) |
| Nurse push notifications | Notification records + retry pipeline implemented; FCM provider written but **not tested end to end** |
| Staff login (Firebase Auth) | Token verification implemented; website login integration is the next phase |

## Architecture

```
src/
├── app.js                 # Express app factory (dependencies injected; used by tests)
├── server.js              # Wiring: config, store, providers, offline sweeper, shutdown
├── config/                # environment.js (validated env), firebase.js (Admin SDK, server-side only)
├── routes/                # health, reading (legacy), device, patient, alert, staff-admin
├── controllers/           # Thin HTTP handlers
├── services/              # reading, alert-engine, alert-rules, alert-workflow, notification, device, patient, access, activity
├── middleware/            # authenticate (staff), device-auth, validate-request, rate-limit, request-id, error-handler
├── validators/            # zod schemas: device packet v1, legacy payload, staff requests
├── repositories/          # Same interface, two implementations: memory/ and firestore/
├── utils/                 # errors, respond, logger, ids, demo-seed
└── tests/                 # node:test + supertest
scripts/                   # seed-demo.js, simulate-device.js
firestore.rules            # Denies all direct client access (backend uses the Admin SDK)
```

Alert evaluation runs **on the server** for every stored reading, so alerts are created even when no browser is open.

## Setup

```bash
cd backend
npm install
cp .env.example .env          # then edit
```

### Run locally without Firebase (in-memory, synthetic data)

```bash
DATA_STORE=memory AUTH_MODE=dev npm run dev
```

The server seeds synthetic users (`demo_admin`, `demo_nurse`, `demo_doctor`), two patients and device `dev_001`,
and prints the device credential for this run. Staff requests use `Authorization: Bearer dev:<user_id>`
(dev auth is refused when `NODE_ENV=production`). Data is lost on restart.

Send simulated device packets:

```bash
API_URL=http://localhost:3000 DEVICE_AUTH="Device dev_001:<printed secret>" npm run device:simulate -- 10 normal
```

Scenarios: `normal`, `tachycardia`, `fall`, `poor_contact`, `invalid_ppg`.

### Run with Firestore

1. Put the service-account JSON **outside source control**, e.g. `backend/private/serviceAccountKey.json`
   (`private/` is git-ignored). Never paste it into code or chat.
2. In `.env`: `DATA_STORE=firestore`, `FIREBASE_SERVICE_ACCOUNT_PATH=./private/serviceAccountKey.json`.
3. Deploy `firestore.rules` (denies all client access): `npx firebase-tools deploy --only firestore:rules`.
4. Create staff accounts in Firebase Auth, then seed matching user documents:
   `SEED_ADMIN_UID=<uid> SEED_NURSE_UID=<uid> SEED_DOCTOR_UID=<uid> npm run seed:demo`
   (prints the device credential once).
5. `AUTH_MODE=firebase npm start`.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | 3000 | HTTP port |
| `NODE_ENV` | development | `production` refuses dev auth and the memory store |
| `CORS_ORIGIN` | http://localhost:5173 | Comma-separated allowed website origins |
| `APP_BASE_URL` | http://localhost:5173 | Deep links in notifications (`/app/alerts?focus=<id>`) |
| `DATA_STORE` | memory (firestore if a service-account path is set) | `memory` or `firestore` |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | — | Path to the Admin SDK key (server only) |
| `FIREBASE_PROJECT_ID` | — | Optional project override |
| `AUTH_MODE` | dev (firebase in production) | `firebase` verifies ID tokens; `dev` for local testing |
| `ALLOW_LEGACY_UNAUTHENTICATED` | true | Keep `POST /api/readings` open like the original; set `false` to require device credentials |
| `DEVICE_OFFLINE_AFTER_SEC` | 120 | No reading/heartbeat for this long → device offline + alert |
| `OFFLINE_SWEEP_INTERVAL_SEC` | 30 | How often the offline sweeper runs |
| `DELAYED_READING_AFTER_SEC` | 60 | Readings received later than this are stored as delayed (history, not live) |
| `NOTIFICATION_PROVIDER` | log | `log` records only; `fcm` sends via Firebase Cloud Messaging |
| `RATE_LIMIT_DEVICE_PER_MIN` / `RATE_LIMIT_STAFF_PER_MIN` | 240 / 300 | Rate limits |
| `JSON_BODY_LIMIT` | 32kb | Max request body |

## Authentication

- **Devices:** `Authorization: Device <device_id>:<secret>`. One secret per device, stored only as a SHA-256 hash in
  the private `device_credentials` collection; rotate with `POST /api/v1/devices/:id/credentials`, revoke with
  `DELETE /api/v1/devices/:id/credentials`. ESP32 firmware never holds Firebase credentials.
- **Staff:** `Authorization: Bearer <Firebase ID token>`. Role comes from `users/{uid}` on the server.
  Doctors and nurses only see patients they are assigned to; admins see all.

## Routes

Responses use `{ "success": true, "data": … }` or `{ "success": false, "error": { "code", "message" } }`.

### Original (kept compatible)

| Method | Route | Notes |
|---|---|---|
| GET | `/` | Health check |
| POST | `/api/readings` | Original payload (below). Returns `201 { success, message: "Reading stored", data: { reading_id, … } }` |

> The original `server.js` was not available while this was written. If your current clients depend on its exact
> response body, share it and the response can be matched exactly.

### Device (ESP32)

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/v1/device/readings` | Multi-sensor packet (schema_version 1). `201` stored, `200` duplicate replay |
| POST | `/api/v1/device/heartbeat` | Liveness, battery/RSSI if measured, queue depth |
| GET | `/api/v1/device/config` | Permitted configuration (no secrets) |
| POST | `/api/v1/device/events` | Firmware/sensor faults, communication failures, queue overflow |

### Staff

| Method | Route | Role |
|---|---|---|
| GET | `/api/v1/health` | public — includes data-store reachability |
| GET / POST | `/api/v1/patients` | any (filtered) / admin |
| GET / PATCH | `/api/v1/patients/:id` | assigned / admin |
| GET | `/api/v1/patients/:id/latest` | assigned — reading + server-side freshness |
| GET | `/api/v1/patients/:id/readings?from&to&before&limit` | assigned — newest first, `meta.next_before` cursor |
| GET | `/api/v1/patients/:id/summary` | assigned — patient, device, latest reading, freshness, open alerts |
| GET | `/api/v1/alerts?status&severity&category&patient_id&from&to` | filtered to visible patients (`status=open` = active+acknowledged) |
| GET | `/api/v1/alerts/:id` | assigned — includes notification delivery statuses |
| POST | `/api/v1/alerts/:id/acknowledge` | assigned |
| POST | `/api/v1/alerts/:id/resolve` `{ note? }` | assigned |
| POST | `/api/v1/alerts/:id/escalate` `{ note? }` | assigned — `409 ESCALATION_NOT_CONFIGURED` until enabled |
| GET | `/api/v1/devices`, `/api/v1/devices/:id` | filtered / admin |
| POST | `/api/v1/devices` | admin — returns the credential **once** |
| PATCH | `/api/v1/devices/:id/assignment` `{ patient_id \| null, reason? }` | admin — one device ↔ one patient, history kept |
| POST / DELETE | `/api/v1/devices/:id/credentials` | admin — rotate / revoke |
| GET | `/api/v1/dashboard/summary` | any (filtered) |
| GET / POST | `/api/v1/users` | admin |
| PATCH | `/api/v1/users/:id` | admin |
| GET | `/api/v1/users/me` | any |
| POST | `/api/v1/users/me/notification-tokens` `{ token }` | any — FCM token from the website |
| GET | `/api/v1/notifications` | own inbox |
| POST | `/api/v1/notifications/:id/read` | own |
| GET | `/api/v1/reports?from&to` | admin, doctor |
| GET / PUT | `/api/v1/config/alert-rules` | any / admin (versioned, audited) |
| GET | `/api/v1/config/system` | admin |

## Sample payloads

Original route:

```json
{ "patient_id": "patient_001", "heart_rate": 78, "spo2": 97, "fall_detected": false, "contact_quality": "good" }
```

Device packet (schema_version 1 — **illustrative**, the firmware does not emit this yet):

```json
{
  "schema_version": 1,
  "message_id": "dev_001-00001234",
  "sequence_number": 1234,
  "device_id": "dev_001",
  "patient_id": "patient_001",
  "measured_at": "2026-11-01T03:45:12.000Z",
  "firmware_version": "0.1.0",
  "ppg": { "heart_rate_bpm": 78, "spo2_percent": 97, "signal_quality": "good", "contact_valid": true, "algorithm_status": "valid" },
  "temperature": { "temperature_c": 36.7, "sensor_status": "valid", "site": "skin_surface" },
  "motion": { "accel_x": 0.02, "accel_y": 0.11, "accel_z": 9.72, "fall_event": false, "motion_state": "stationary" },
  "attachment": { "pressure_raw": 612, "attachment_quality": "good", "attachment_valid": true },
  "device_status": "ok"
}
```

Invalid measurements must be `null` with a status (e.g. `"algorithm_status": "motion_corrupted"`), never invented.
Unknown fields are rejected so typos in firmware are caught early.

## How ingestion works

1. Authenticate device → 2. validate schema v1 → 3. device must be active and assigned; `patient_id`, if sent, must
match the assignment → 4. reading ID = hash(device_id, message_id), created atomically, so ESP32 retries never
duplicate → 5. nulls and quality states preserved → 6. server adds `received_at`; readings received more than
`DELAYED_READING_AFTER_SEC` after `measured_at` are marked `delayed` → 7. patient "latest" fields update only if
the measurement is newer (old buffered packets cannot overwrite newer state) → 8. alert rules evaluated →
9. notifications created and delivered in the background → 10. ACK returned.

## Alert engine

- Rules live in `system_config/alert_rules` (defaults in `src/services/alert-rules.js`, **labelled demo**).
- Physiological thresholds run **only on valid measurements**; invalid PPG and poor contact raise separate technical alerts.
- Persistence (N consecutive readings), deduplication (open alert updated, not duplicated) and cooldown after resolution.
- Delayed (buffered) readings do not raise "current" vital/contact alerts; falls and sensor faults are still recorded.
- Device-level: offline (sweeper), communication failures / queue overflow and sensor faults (events endpoint).
- Each alert stores `rule_id`, `rule_version`, `demo_rule`, `trigger_reading_id`, actor/time for acknowledge, resolve, escalate.
- Temperature rule is **disabled** until the sensor and measurement site are confirmed.

## Notifications

On alert creation the service finds the patient's assigned nurses, creates one `notifications` record each, and
delivers through the provider with bounded retries (off the request path). Lock-screen text is minimal
(`"Critical alert"` / `"Suspected fall · patient patient_001"`) and links to `/app/alerts?focus=<alert_id>`.
Statuses: `pending → sent | failed | skipped` (`skipped` = no provider configured). A failed push never removes the
in-app alert. `sent` means the provider accepted it — **not** that a nurse read it; acknowledgement is tracked on the alert.

To enable FCM: set `NOTIFICATION_PROVIDER=fcm`, add web-push (VAPID) config and a service worker to the website,
and register tokens via `POST /api/v1/users/me/notification-tokens`. This path is not yet tested end to end.

## Tests

```bash
npm test                 # in-memory store (30 tests)
npm run test:firestore   # same suite against the Firestore emulator (needs Java 11+)
```

Covered: health, original route, valid/malformed packets, missing/unknown/revoked device credentials, device–patient
mismatch, duplicate message IDs, old buffered packet vs newer state, null preservation, invalid PPG never triggering
vital alerts, poor-contact technical alerts, alert flood prevention, delayed readings, nurse notification content,
notification failure keeping the alert, offline detection, queue-overflow alerts, acknowledge/resolve actor+time,
escalation gating, patient access by assignment, admin-only actions, credential shown once, freshness and
pagination, dashboard/reports, no stack traces in errors, production config safety.

## Open decisions (from the specification — not guessed)

Thermal sensor model and site; MPU model and units (accel units are unconfirmed); pressure sensor calibration and
attachment classification; STM32 part and STM32↔ESP32 link; PPG algorithm parameters; fall-detection logic;
device provisioning method; nurse delivery channel; live-update method (polling now, SSE later); real alert rules
(clinical review); data retention; deployment target.

## Known issues / next steps

- `npm audit` reports moderate advisories in `glob`/`minimatch` inside `firebase-admin` → `@google-cloud/firestore-api`
  → `google-gax` → `rimraf`. They are not reachable from request handling and cannot be fixed without an upstream release.
- Device uptime in reports needs stored heartbeat history (not yet persisted).
- Website integration: switch the frontend's data layer to these `/api/v1` routes and add Firebase Auth login.
- Server-Sent Events for live updates (the service layer is ready for it).
