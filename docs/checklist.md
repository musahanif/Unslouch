# Unslouch System Verification Checklist

Derived from `W11_IUP_04.pdf` (**TC-01** through **TC-36**) and the ISO/IEC 25010 software quality checks.

---

## 1. Backend (Express API, PostgreSQL, Auth, Background Worker)

### Authentication & Account Management
- [ ] **TC-01:** `POST /api/auth/register` creates an unverified user, sends an Email OTP, marks the account verified upon valid OTP submission, and never leaks `password` or password hashes in responses.
- [ ] **TC-02:** `POST /api/auth/login` authenticates a verified account, creates a session / sets an HTTP-only cookie, and returns user data.
- [ ] **TC-03:** `POST /api/auth/login` with an incorrect password returns `HTTP 401` with a generic error message and creates no session.
- [ ] **TC-04:** Protected endpoints (e.g., `GET /api/sessions`, `GET /api/auth/me`) return `HTTP 401` when no valid auth cookie is present.
- [ ] **TC-36:** Forgot-password flow sends a reset link/code, updates the password (minimum $8$ characters), allows login with the new password, and invalidates the old password.

### Device Pairing & Calibration
- [ ] **TC-05:** QR/serial pairing links the device to the authenticated user and issues device credentials.
- [ ] **TC-06:** Attempting to pair a device already owned by another account fails without changing ownership.
- [ ] **TC-07:** Calibration endpoints accept a valid posture baseline and persist it to the user's profile.
- [ ] **TC-08:** Failed or interrupted calibration saves no new baseline and preserves any previous baseline.

### Sessions, Telemetry & Fault Tolerance
- [ ] **TC-09:** Starting a session creates an `ACTIVE` session and accepts $20\text{ Hz}$ IMU telemetry batches.
- [ ] **TC-10:** Reconnected device uploads buffered batches cleanly with zero data loss or duplication.
- [ ] **TC-11:** Telemetry submitted without an active session is rejected with an error response and stores no readings.
- [ ] **TC-12:** Re-submitting the same `batchId` is idempotent (duplicate is ignored; only one copy is stored).
- [ ] **TC-13:** Server detects device silence/disconnect within $10$ seconds without losing the active session.
- [ ] **TC-14:** Ending a session transitions it to `FINISHING` / `Processing`, triggers ML analysis, and stores the posture breakdown and summary.
- [ ] **TC-15:** Attempting to end an already-completed session is rejected (or safely blocked) with no duplicate analysis job created.
- [ ] **TC-16:** `GET /api/sessions` returns the newly completed session with updated totals and latest summary.
- [ ] **TC-26 & TC-27:** When FastAPI is down at session end, the session enters `"Analysis Failed - will retry"` while keeping raw data; once FastAPI restarts, the background worker automatically retries and stores a valid result.
- [ ] **TC-28:** Aggregated summary durations (upright, slouching, bending) sum to the total session length and match the per-window label counts.

### Exercises & Security
- [ ] **TC-32 & TC-33:** Recommendations endpoint returns posture-matched exercises for users with analyzed sessions, and an empty list (no error or crash) for users with zero sessions.
- [ ] **TC-34 & TC-35:** Completing an exercise records a completion entry with today's date; abandoning an exercise creates no record.
- [ ] **ISO Security (Confidentiality):** User A requesting User B's session detail returns `HTTP 403` (or `404`), and zero sensitive fields (password hashes, JWT secrets, internal tokens) appear in any API response.

---

## 2. Frontend (Next.js Web App & Live Dashboard)

### Auth & Routing
- [ ] **TC-01:** Registration form validates full name, email, and $\ge 8$-character password, routes to OTP verification, and unlocks login after verification.
- [ ] **TC-02 & TC-03:** Login redirects to `/dashboard` on success and displays a generic error message on wrong password.
- [ ] **TC-04:** Navigating directly to `/dashboard` while logged out (or after logout) immediately redirects to login with zero session data displayed.
- [ ] **TC-36:** "Forgot Password" flow lets the user request a reset, enter the code/link, and set a new password.

### Device Pairing & Calibration UI
- [ ] **TC-05 & TC-06:** Device Pairing page scans the QR code, completes the Wi-Fi/BLE wizard, shows `"Connected"` on the dashboard on success, and displays an ownership error if already paired to another account.
- [ ] **TC-07 & TC-08:** Calibration page runs the full countdown, shows a success message on completion, and prompts the user to retry if movement or disconnection interrupts it.

### Live Session, Alerts & History
- [ ] **TC-09:** Clicking `"Start Session"` shows the session as active and displays live incoming posture status in real time.
- [ ] **TC-13:** Powering off/disconnecting the ESP32 updates the dashboard to `"Unknown Device / Disconnected"` within $10$ seconds with no false posture reading and no JavaScript console errors.
- [ ] **TC-14 & TC-15:** Clicking `"End Session"` shows `"Processing"` and then renders the posture breakdown/summary on the session detail page; re-submitting on a completed session shows an already-finalized message.
- [ ] **TC-16:** Dashboard session list, posture trend chart, total sessions, and latest summary update immediately after a session finishes.
- [ ] **TC-17, TC-18, TC-19, TC-20:** Dashboard shows `"Good Posture"` (no alert) when upright, `"Unfavorable"` with a visual/audio alert when slouching, `"bending"` distinctly from slouching, and reflects an upright-to-slouching transition within $4$ seconds.
- [ ] **TC-26:** Dashboard shows `"Analysis Failed - will retry"` when ML is offline, with no fabricated results.

### Exercises UI
- [ ] **TC-32 & TC-33:** Exercise Recommendations page renders exercise name, description, and illustrated guide when analyzed sessions exist, and a clean empty-state message when none exist.
- [ ] **TC-34 & TC-35:** Following the exercise timer/reps and tapping `"Complete"` adds the entry to exercise history; navigating away or tapping `"Back"` early does not mark it complete.

---

## 3. Machine Learning Service (FastAPI + Extra Trees)

### Functional Classification
- [ ] **TC-17, TC-18, TC-19:** Model distinguishes `"sitting upright"`, `"slouching"`, and `"bending"` (hip bend) separately.
- [ ] **TC-20:** Transition from upright to slouching is detected within $2$ windows ($\le 4$ seconds).
- [ ] **TC-21:** `POST` of one valid $2$-second window ($40$ samples at $20\text{ Hz}$, all accelerometer and gyroscope fields) returns `HTTP 200` with one valid label and a confidence score.

### Input Validation & Auth
- [ ] **TC-22:** Incomplete window ($< 40$ samples, e.g., $25$) returns `HTTP 422` (or is skipped safely) without storing a label or crashing.
- [ ] **TC-23:** Window containing `NaN` or out-of-range values (e.g., $999\text{ g}$) returns `HTTP 422` naming the invalid field.
- [ ] **TC-24:** Empty request body or empty sample list returns `HTTP 422` without crashing.
- [ ] **TC-25:** $40$-sample window missing one gyroscope axis returns `HTTP 422` naming the missing field.
- [ ] **TC-31:** Valid window sent with no token or an invalid token returns `HTTP 401` and runs no inference.

### Performance, Accuracy & Recovery
- [ ] **TC-26 & TC-27:** Stopping and restarting FastAPI recovers cleanly when the backend worker retries pending sessions.
- [ ] **TC-28:** Per-window labels produced for a full session sum accurately to the final summary durations.
- [ ] **TC-29:** $20$ consecutive single-window inference requests average **under $1$ second** with zero timeouts.
- [ ] **TC-30:** Model achieves **$\ge 80\%$ accuracy** on each of $3$ manually labelled test sessions.

---

## 4. Hardware & Firmware (ESP32 + MPU6050)

- [ ] **TC-05:** BLE provisioning advertises `"Unslouch"`, verifies serial number, connects to Wi-Fi, authenticates with `/api/device/me`, and saves credentials to NVS.
- [ ] **TC-07 & TC-08:** Calibration samples at the requested rate, rejects excessive movement ($\text{stdDev} > 1.5^\circ$) or I2C failure, and submits valid baseline pitch/roll to `/api/device/calibrations`.
- [ ] **TC-09:** Polls active session and streams IMU data at **$20\text{ Hz}$** ($50\text{ ms}$ intervals) with live posture updates over WebSocket.
- [ ] **TC-10:** Mid-session Wi-Fi dropout buffers batches to LittleFS flash and uploads them automatically upon reconnection without dropping or duplicating data.
- [ ] **TC-11:** Device does not upload telemetry when no active session exists (and backend rejects any stray uploads).
- [ ] **TC-12:** Retrying a batch after a timeout reuses the same `batchId` so the backend deduplicates it.
- [ ] **TC-13:** Powering off the ESP32 mid-session cleanly triggers the dashboard disconnect state within $10$ seconds.
- [ ] **TC-14:** On `FINISHING` / `finishRequested`, firmware drains queued batches, flushes the final partial batch, and calls `/finalize`.

---

## 5. Worksheet & System Mismatches to Resolve

- [ ] **Automated test coverage gap:** Add Jest tests or clarify scope for **calibration (TC-07/08)**, **Email OTP (TC-01)**, **exercises (TC-32–35)**, and **password recovery (TC-36)**.
- [x] **Live `"bending"` status (TC-19):** Live WebSocket keeps `NEUTRAL` / `UNFAVORABLE` / `UNKNOWN`; `"bend"` is classified and verified via the post-session FastAPI analysis summary (`MIN_SAMPLES = 30` preserved for `19.2 Hz` hardware compatibility).
- [x] **Calibration pose & failure feedback (TC-07 / TC-08):** Aligned calibration pose to `NEUTRAL_UPRIGHT_STANDING` (`Stand upright`) and added firmware/backend failure & cancel callbacks so UI prompts retry immediately when interrupted.