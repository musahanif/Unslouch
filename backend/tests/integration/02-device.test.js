// tests/integration/02-device.test.js
// ─────────────────────────────────────────────────────────────────────────────
// TC-07 to TC-10  — Connect Device (Wi-Fi / BLE pairing)
// Tests the full device pairing flow: provision in DB → pair via API →
// verify auth header works for firmware routes.
// ─────────────────────────────────────────────────────────────────────────────
import supertest from "supertest";
import app from "../../src/app.js";
import {
  disconnectDB,
  clearDatabase,
  TRUSTED_ORIGIN,
  createVerifiedUser,
  provisionDevice,
  pairDevice,
} from "../helpers/setup.js";

const request = supertest(app);

jest.mock("../../src/utils/mailService.js", () => ({
  sendEmailVerificationOtp: jest.fn().mockResolvedValue(undefined),
  sendPasswordResetLink: jest.fn().mockResolvedValue(undefined),
}));

beforeEach(async () => clearDatabase());
afterAll(async () => disconnectDB());

// =============================================================================
//  CONNECT DEVICE (TC-07 to TC-10)
// =============================================================================
describe("TC-07 | Connect Device — Positive: QR / serial pairing succeeds", () => {
  test("returns 201 with device details and a one-time credential secret", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-A001");

    const res = await request
      .post("/api/devices/pair")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode });

    expect(res.status).toBe(201);
    expect(res.body.data.device).toBeDefined();
    expect(res.body.data.credential.authorization).toMatch(/^Device /);
  });
});

describe("TC-08 | Connect Device — Positive: paired device can authenticate (simulate reconnect)", () => {
  test("device credential header grants access to firmware route GET /api/device/me", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-B002");
    const { deviceAuthHeader } = await pairDevice(request, cookie, {
      serialNumber,
      setupCode,
    });

    const res = await request
      .get("/api/device/me")
      .set("Authorization", deviceAuthHeader);

    expect(res.status).toBe(200);
    expect(res.body.data.device.serial_number).toBe("UNSLOUCH-B002");
  });
});

describe("TC-09 | Connect Device — Negative: device already paired to another user", () => {
  test("returns 401 when a second user tries to pair the same device (setup code cleared on claim)", async () => {
    const { cookie: cookie1 } = await createVerifiedUser(request, {
      email: "user1@test.com",
    });
    const { cookie: cookie2 } = await createVerifiedUser(request, {
      email: "user2@test.com",
    });
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-C003");

    // First user pairs successfully (clears setup_code_hash)
    await pairDevice(request, cookie1, { serialNumber, setupCode });

    // Second user tries to pair the same device
    const res = await request
      .post("/api/devices/pair")
      .set("Cookie", cookie2)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode });

    expect(res.status).toBe(401);
  });
});

describe("TC-10 | Connect Device — Negative: invalid setup code", () => {
  test("returns 401 when the setup code does not match", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber } = await provisionDevice("UNSLOUCH-D004");

    const res = await request
      .post("/api/devices/pair")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode: "WrongCode999" });

    expect(res.status).toBe(401);
  });
});

describe("Connect Device — Negative: pairing without login", () => {
  test("returns 401 when no auth cookie is provided", async () => {
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-E005");

    const res = await request
      .post("/api/devices/pair")
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode });

    expect(res.status).toBe(401);
  });
});

describe("Connect Device — List devices after pairing", () => {
  test("GET /api/devices returns only the devices owned by the authenticated user", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-F006");
    await pairDevice(request, cookie, { serialNumber, setupCode });

    const res = await request.get("/api/devices").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body.data.devices.length).toBeGreaterThanOrEqual(1);
    expect(res.body.data.devices[0].serial_number).toBe("UNSLOUCH-F006");
  });
});

// =============================================================================
//  BLE CLAIM TOKEN FLOW (Zero deviceSecret in browser)
// =============================================================================
describe("Device Claim Token Flow — browser issues claimToken, ESP32 claims directly", () => {
  test("POST /api/devices/claim-tokens validates setupCode without claiming ownership yet", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-CLAIM-1");

    const tokenRes = await request
      .post("/api/devices/claim-tokens")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode });

    expect(tokenRes.status).toBe(201);
    expect(tokenRes.body.data.claimToken).toBeDefined();
    expect(tokenRes.body.data.expiresAt).toBeDefined();
    expect(tokenRes.body.data.credential).toBeUndefined();

    // Device should still NOT be claimed in user's list yet.
    const listRes = await request.get("/api/devices").set("Cookie", cookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.devices).toHaveLength(0);
  });

  test("ESP32 calls POST /api/device/claim to claim ownership, obtain secret, and authenticate", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-CLAIM-2");

    const tokenRes = await request
      .post("/api/devices/claim-tokens")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode });

    const claimToken = tokenRes.body.data.claimToken;

    const claimRes = await request
      .post("/api/device/claim")
      .send({ serialNumber, claimToken, firmwareVersion: "1.1.0" });

    expect(claimRes.status).toBe(201);
    expect(claimRes.body.data.device.serial_number).toBe("UNSLOUCH-CLAIM-2");
    expect(claimRes.body.data.credential.secret).toBeDefined();

    // Device now appears owned by the user and can authenticate directly.
    const listRes = await request.get("/api/devices").set("Cookie", cookie);
    expect(listRes.body.data.devices).toHaveLength(1);

    const meRes = await request
      .get("/api/device/me")
      .set("Authorization", claimRes.body.data.credential.authorization);
    expect(meRes.status).toBe(200);

    // Reusing the single-use claimToken fails cleanly with 401.
    const replayRes = await request
      .post("/api/device/claim")
      .send({ serialNumber, claimToken });
    expect(replayRes.status).toBe(401);
  });

  test("rejects mismatched serialNumber on /api/device/claim and invalid setupCode on /api/devices/claim-tokens", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-CLAIM-3");

    const badSetup = await request
      .post("/api/devices/claim-tokens")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode: "BadCode12345" });
    expect(badSetup.status).toBe(401);

    const okSetup = await request
      .post("/api/devices/claim-tokens")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode });
    expect(okSetup.status).toBe(201);

    const wrongSerial = await request
      .post("/api/device/claim")
      .send({
        serialNumber: "UNSLOUCH-OTHER",
        claimToken: okSetup.body.data.claimToken,
      });
    expect(wrongSerial.status).toBe(401);
  });
});

// =============================================================================
//  UNPAIR DEVICE (Soft-release + revoke credential + fresh setupCode)
// =============================================================================
describe("Unpair Device — releases ownership, revokes secret, issues fresh setupCode", () => {
  test("unpairing revokes old device credential, returns fresh setupCode, and allows re-claiming", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-UNPAIR-1");
    const { device, deviceAuthHeader } = await pairDevice(request, cookie, {
      serialNumber,
      setupCode,
    });

    const unpairRes = await request
      .post(`/api/devices/${device.device_id}/unpair`)
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN);

    expect(unpairRes.status).toBe(200);
    expect(unpairRes.body.data.setupCode).toBeDefined();
    expect(unpairRes.body.data.setupCode).not.toBe(setupCode);

    // Owner no longer lists the device
    const listRes = await request.get("/api/devices").set("Cookie", cookie);
    expect(listRes.body.data.devices).toHaveLength(0);

    // Old device credential immediately returns 401 so firmware auto-clears NVS
    const oldMeRes = await request
      .get("/api/device/me")
      .set("Authorization", deviceAuthHeader);
    expect(oldMeRes.status).toBe(401);

    // Fresh setupCode works with claim-tokens -> /api/device/claim
    const { cookie: user2Cookie } = await createVerifiedUser(request, {
      email: "nextowner@test.com",
    });
    const tokenRes = await request
      .post("/api/devices/claim-tokens")
      .set("Cookie", user2Cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ serialNumber, setupCode: unpairRes.body.data.setupCode });
    expect(tokenRes.status).toBe(201);

    const reclaimRes = await request.post("/api/device/claim").send({
      serialNumber,
      claimToken: tokenRes.body.data.claimToken,
    });
    expect(reclaimRes.status).toBe(201);
  });

  test("rejects unpair with 409 while an ACTIVE session is running on the device", async () => {
    const { cookie } = await createVerifiedUser(request);
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-UNPAIR-2");
    const { device, deviceAuthHeader } = await pairDevice(request, cookie, {
      serialNumber,
      setupCode,
    });

    // Calibrate & start session
    const cmdRes = await request
      .post(`/api/devices/${device.device_id}/calibration-requests`)
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ sampleCount: 300, samplingRateHz: 50 });
    expect(cmdRes.status).toBe(201);

    const calRes = await request
      .post("/api/device/calibrations")
      .set("Authorization", deviceAuthHeader)
      .send({
        commandId: cmdRes.body.data.command.command_id,
        baselinePitch: 1.0,
        baselineRoll: 0.5,
        sampleCount: 300,
        samplingRateHz: 50,
        pitchStdDev: 0.2,
        rollStdDev: 0.1,
        algorithmVersion: "unslouch-calib-v1",
        capturedAt: new Date().toISOString(),
      });
    expect(calRes.status).toBe(201);

    const sessRes = await request
      .post("/api/sessions")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ deviceId: device.device_id });
    expect(sessRes.status).toBe(201);

    const unpairRes = await request
      .post(`/api/devices/${device.device_id}/unpair`)
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN);
    expect(unpairRes.status).toBe(409);
  });
});
