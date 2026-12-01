# Unslouch — Project Completion Plan

## Purpose

Unslouch is a wearable posture-monitoring system. An ESP32 + MPU6050 collects
motion data, the backend persists it, a Python ML service classifies posture
windows, and the Next.js application lets an authenticated user pair a device,
calibrate it, run a session, and view the result.

This document is the working plan for finishing the project. It describes the
current architecture, the contracts that must remain compatible, and the order
of work. It is a plan, not a substitute for checking the implementation before
changing it.

## Repository map

| Area | Location | Responsibility |
| --- | --- | --- |
| Frontend | `frontend/` | Next.js user interface and browser-side flows |
| Backend | `backend/` | Express API, auth, PostgreSQL persistence, Swagger, realtime, ML worker |
| Database | `backend/prisma/` | Prisma schema and migrations |
| ML service | `ml/service/` | Python API that classifies one finalized session |
| Wi-Fi firmware | `ml/firmware/unslouch_wifi/` | ESP32 MPU6050 sampling, LittleFS queue, backend communication |
| BLE firmware/prototype | `ml/firmware/unslouch_ble/` | Basis for Bluetooth provisioning work |

## Non-negotiable system rules

1. User authentication and device authentication are separate.
   - Browser/user API: HTTP-only cookie `unslouch_token`, sent with
     `credentials: "include"`.
   - State-changing browser API: send the CSRF header/token required by the
     backend middleware.
   - Firmware API: `Authorization: Device <deviceId>.<deviceSecret>` only.
   - Never put a user JWT or device secret in browser local storage.

2. The device may retry uploads. Telemetry must therefore be idempotent.
   - A batch has a unique, stable `batchId`.
   - Retrying the identical batch is success (`200` or `201`).
   - Reusing a `batchId` with changed content is an error and must not be
     silently accepted.

3. A session is only finalized after every queued telemetry batch is stored.
   - User completion changes the session into `FINISHING`.
   - Firmware flushes LittleFS, then calls firmware finalization.
   - Backend creates/queues ML analysis only after finalization.

4. Raw telemetry belongs in PostgreSQL while it is needed for analysis and
   audit. Object storage/R2 is not required for the current five-second JSON
   batches. Re-evaluate it only for long-term raw-data archival, exports, or
   large uploaded files.

5. Do not change an API payload, database meaning, sensor unit, or session
   state transition in just one component. Update its producers, consumers,
   Swagger docs, tests, and this document together.

## Source-of-truth contracts

### Units and sampling

| Field | Meaning | Contract |
| --- | --- | --- |
| Sampling rate | Firmware collection rate | 20 Hz (`SAMPLE_MS = 50`) |
| Batch size | Firmware upload unit | up to 100 samples; backend permits 1–200 |
| `offsetMs` | Time since this batch began | Starts at 0 and strictly increases |
| `ax`, `ay`, `az` | Accelerometer | `g`, currently MPU6050 ±8g scaling (`raw / 4096.0`) |
| `gx`, `gy`, `gz` | Gyroscope | degrees/second, MPU6050 ±500 dps scaling (`raw / 65.5`) |
| `startedAt` | Batch start timestamp | ISO-8601 UTC timestamp from NTP-synchronised firmware clock |

The backend ML client sends `accelUnit: "g"` to the ML service. Do not convert
to m/s² in firmware unless the backend and ML contract change together.

### User-facing API

All user routes require cookie authentication unless explicitly public.

| User goal | Endpoint | Expected behavior |
| --- | --- | --- |
| Register | `POST /api/auth/register` | Creates unverified account and sends verification OTP |
| Verify email | `POST /api/auth/email-verification/verify` | Validates OTP and sets the auth cookie |
| Resend verification | `POST /api/auth/email-verification/resend` | Sends a new OTP without account enumeration |
| Sign in/out | `POST /api/auth/login`, `POST /api/auth/logout` | Creates/clears HTTP-only cookie |
| Current user | `GET /api/auth/me` | Restores app state after refresh |
| Reset password | `POST /api/auth/password-reset/request`, `POST /api/auth/password-reset` | Sends/uses single-use reset-link token |
| Pair device (legacy) | `POST /api/devices/pair` | Uses serial number + setup code; receives secret only once |
| Issue claim token | `POST /api/devices/claim-tokens` | Validates serial number + setup code without claiming; issues 5-min single-use `claimToken` |
| List/manage devices | `/api/devices/*` | Display owner devices, status, credential rotation, and unpair (`POST /api/devices/:deviceId/unpair`) |
| Request/calibration | `/api/devices/:deviceId/calibration*` | User requests baseline; device submits result |
| Start session | `POST /api/sessions` | Requires owned, active, calibrated device |
| List/details | `GET /api/sessions`, `GET /api/sessions/:sessionId` | Show history/status |
| Stop session | `POST /api/sessions/:sessionId/complete` | Requests graceful finish; it is not immediate analysis completion |
| Analysis result | `GET /api/sessions/:sessionId/analysis` | Frontend polls until `COMPLETED` or `FAILED` |

### Firmware-facing API

Every endpoint below requires device authentication (`Authorization: Device ...`), except `POST /api/device/claim` which authenticates via a single-use `claimToken`.

| Firmware goal | Endpoint | Required behavior |
| --- | --- | --- |
| Claim device | `POST /api/device/claim` | Validates `serialNumber` + single-use `claimToken`; claims ownership and returns `deviceId` + `secret` directly to firmware |
| Check work | `GET /api/device/sessions/active` | Returns active/finishing session or `null`; firmware polls only between batches |
| Upload telemetry | `POST /api/telemetry/batches` | JSON batch; `201` new, `200` safe duplicate, `4xx` requires diagnostic handling |
| Flush session | `POST /api/device/sessions/:sessionId/finalize` | Call only when LittleFS queue is empty |
| Fetch calibration command | `GET /api/device/calibration-requests/next` | Future firmware calibration flow |
| Submit calibration | `POST /api/device/calibrations` | Includes stable command ID and calibration statistics |
| Activate rotated credential | `POST /api/device/credentials/activate` | Used by two-phase credential rotation |

Swagger at `/api-docs` is the public human-readable API reference. Keep it
aligned with validation and controllers.

### Session lifecycle

```text
User starts session
  -> ACTIVE
  -> firmware polls and samples
  -> user requests completion
  -> FINISHING
  -> firmware queues/uploads every remaining batch
  -> firmware finalizes
  -> PROCESSING
  -> COMPLETED or FAILED
```

Frontend must represent `FINISHING` and `PROCESSING` as in-progress states,
not as completed sessions.

## Completion milestones

### Milestone 1 — Stabilize current firmware

Goal: make telemetry collection safe before physical-device testing.

- [ ] Implement the firmware fixes already identified:
  - safe session polling between batches;
  - reset sample timing after blocking HTTP calls;
  - retry NTP after initial Wi-Fi failure, with throttling;
  - prevent out-of-bounds writes when a full RAM batch cannot be queued;
  - normalize LittleFS queue filenames and self-heal queue-count cache;
  - use collision-resistant batch IDs and never overwrite an existing queued file;
  - do not finalize if the final partial batch was not saved/uploaded;
  - verify the MPU6050 returned all 14 bytes before decoding.
- [ ] Remove stale/unused firmware code and logs that contradict the backend.
- [ ] Keep credentials out of committed firmware source. Development constants
  are temporary; production Wi-Fi credentials must be provisioned.
- [ ] Compile the Wi-Fi firmware with the intended ESP32 board and record the
  Arduino core/library versions used.

Definition of done: firmware can collect 20 Hz samples, survive temporary
network failure/reboot, and upload each batch once or safely retry it.

### Milestone 2 — Prove backend data flow without hardware

Goal: validate the full contract before debugging electronics.

- [ ] Run migrations against the intended development database.
- [ ] Start backend, ML service, and analysis worker as separate processes.
- [ ] Create a test user, verify email, pair a test device, and calibrate it.
- [ ] Use Postman or a scripted test device request to upload a valid batch.
- [ ] Retry the exact same batch ID and verify idempotent success.
- [ ] Submit a changed payload with the same batch ID and verify conflict.
- [ ] Complete and finalize the session; confirm a worker creates analysis data.
- [ ] Verify raw samples, batch metadata, session state, and analysis rows in
  PostgreSQL.
- [ ] Add automated integration tests for these success and failure paths.

Definition of done: a controlled session can reach `COMPLETED` end-to-end
without physical hardware.

### Milestone 3 — Finish the frontend minimum product

Goal: provide a coherent user flow, not merely isolated pages.

- [ ] Authentication pages: register, OTP verification, resend verification,
  login, forgot-password request, reset-password form, logout.
- [ ] In the shared request client, always use `credentials: "include"` and
  include CSRF protection for state-changing user requests.
- [ ] Implement route protection: unauthenticated user is redirected to login;
  authenticated user loading `/login` is redirected to `/home`.
- [ ] Home/dashboard: load `/api/auth/me`, list paired devices, show their
  calibration/readiness state.
- [ ] Pairing: retain QR/manual setup-code flow; validate QR content before
  sending `/api/devices/pair`; show the one-time device secret only in the
  secure setup/provisioning stage, never in general UI logs.
- [ ] Calibration UI: explain posture, request calibration, display pending,
  success, failure, and retry states.
- [ ] Session UI: select ready device, start, display `ACTIVE`, request stop,
  display `FINISHING`/`PROCESSING`, poll the analysis endpoint, and present
  label percentages/window summaries when complete.
- [ ] Add all error, empty, loading, expired-session, and network-offline
  states.
- [ ] Run `npm run lint` and `npm run build` in `frontend/`.

Definition of done: a user can complete the documented product journey through
the browser using the backend test device.

### Milestone 4 — Integrate the physical device

Goal: prove the actual ESP32 + MPU6050 follows the same contract.

- [ ] Confirm wiring, I2C address, axis orientation, power stability, and
  accelerometer/gyro ranges.
- [ ] Log device ID only; never print device secret in Serial output.
- [ ] Test first boot with working Wi-Fi and a valid clock.
- [ ] Test delayed Wi-Fi, disconnection during a batch, and reconnection.
- [ ] Test power reset with queued LittleFS batch files still present.
- [ ] Test finishing with an incomplete (partial) batch.
- [ ] Confirm database values agree with expected stationary/orientation data.
- [ ] Compare one real finalized session's samples and ML result with expected
  posture behavior.

Definition of done: one physical session reliably reaches ML analysis, and
the results can be shown in the frontend.

### Milestone 5 — Bluetooth provisioning and production pairing

Goal: remove hard-coded Wi-Fi credentials while preserving secure ownership.

Chosen user experience:

```text
Phone scans QR (serial number + non-secret setup identifier)
  -> user authenticates and pairs ownership with backend
  -> app connects to the nearby device over BLE
  -> device and app verify the short-lived setup/pairing authorization
  -> app transmits Wi-Fi credentials over encrypted BLE
  -> device joins Wi-Fi and proves device credentials to backend
  -> app displays successful setup
```

- [ ] Define BLE GATT service, characteristics, message formats, maximum
  length, acknowledgement/error codes, and timeouts in a versioned document.
- [ ] Require BLE encryption/bonding and short-lived provisioning access; do
  not expose a permanent device secret in a QR code or unprotected BLE advert.
- [ ] Add a physical/local reset or explicit owner-authorized re-provisioning
  flow for changing Wi-Fi networks.
- [ ] Support an owner adding/replacing a device without allowing a stranger
  who scans an old QR code to claim or control it.
- [ ] Use backend credential rotation: old credential authenticates the device,
  receives a pending credential, stores it, activates it, then backend revokes
  the old credential only after confirmation.
- [ ] Build the frontend provisioning wizard with BLE support detection and a
  manual fallback only for development/support.

Definition of done: a new owner can set up or move a device to a new Wi-Fi
network without recompiling firmware or disclosing long-lived credentials.

### Milestone 6 — ML, operations, and release quality

Goal: make results dependable and deployment repeatable.

- [ ] Define ML input/output schemas and test them against real stored
  telemetry; preserve model version with every analysis.
- [ ] Test insufficient-data, malformed-data, timeout, ML-service-down, and
  worker-restart cases. Failed jobs must be visible and retriable/admin-safe.
- [ ] Decide whether ML needs raw data only in PostgreSQL or archival in R2;
  document retention period, deletion policy, and privacy rationale.
- [ ] Add environment templates without secrets for backend, frontend, and ML.
- [ ] Configure production CORS, `Secure` cookie behavior, CSRF origins,
  SMTP, database connection pool/SSL, ML URL/timeouts, logging, and health
  checks.
- [ ] Add database backup/restore procedure and migration deployment steps.
- [ ] Run security review: input validation, ownership checks, cookie settings,
  rate limits for auth/email routes, secret redaction, and dependency audit.
- [ ] Create a demo script and test checklist for evaluation day.

Definition of done: deployment can be reproduced from documented environment
variables, and failures are observable without exposing user or device secrets.

## Minimum test matrix

| Scenario | Expected result |
| --- | --- |
| Register then verify email | Cookie session issued only after valid OTP |
| Login with unverified email | Rejected with clear UI state |
| Password reset link reused/expired | Rejected; password unchanged |
| Pair device twice by different users | Rejected according to ownership policy |
| Start uncalibrated device session | Rejected by backend and shown clearly |
| Upload same batch twice | First `201`, retry `200`; no duplicate samples |
| Network lost mid-session | Full batches stay in LittleFS; sampling pauses safely at full queue |
| Power reset with queue | Queued batches remain and later upload without overwrite |
| Finish during partial batch | Partial batch queues/uploads before finalization |
| ML service unavailable | Session analysis becomes `FAILED` with safe error message |
| Credential rotation interrupted | Old credential remains usable until new credential is activated |

## Suggested implementation order

1. Complete Milestone 1 firmware safety changes and compile.
2. Run Milestone 2 with synthetic telemetry and fix backend/ML contract gaps.
3. Complete Milestone 3 frontend flow against that stable API.
4. Perform Milestone 4 hardware integration and capture evidence.
5. Build Milestone 5 BLE provisioning only after Wi-Fi telemetry is stable.
6. Finish Milestone 6 hardening, documentation, and demo preparation.

Do not begin production BLE provisioning or R2 work merely because they are
planned: first pass the full telemetry/session/analysis path with the existing
Wi-Fi development setup.
