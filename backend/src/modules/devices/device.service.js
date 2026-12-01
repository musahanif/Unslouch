import { AppError } from "../../utils/AppError.js";
import {
  generateClaimToken,
  generateDeviceSecret,
  generateSetupCode,
  hashClaimToken,
  hashDeviceSecret,
  hashSetupCode,
  safelyMatchesHash,
} from "../../utils/deviceCredentials.js";
import { sessionRepository } from "../sessions/session.repository.js";
import { deviceRepository } from "./device.repository.js";

const deviceAuthorization = (deviceId, secret) =>
  `Device ${deviceId}.${secret}`;

const PENDING_CREDENTIAL_LIFETIME_MS = 10 * 60 * 1000;
const CLAIM_TOKEN_LIFETIME_MS = 5 * 60 * 1000;

export const deviceService = {
  async createClaimToken(userId, { serialNumber, setupCode }) {
    const device = await deviceRepository.findForPairing(serialNumber);

    if (
      !device ||
      !device.is_active ||
      !device.setup_code_hash ||
      !safelyMatchesHash(device.setup_code_hash, hashSetupCode(setupCode))
    ) {
      throw new AppError("Invalid device pairing details", 401);
    }

    if (device.user_id) {
      throw new AppError("This device has already been paired", 409);
    }

    const claimToken = generateClaimToken();
    const expiresAt = new Date(Date.now() + CLAIM_TOKEN_LIFETIME_MS);

    await deviceRepository.createClaimToken({
      userId,
      deviceId: device.device_id,
      serialNumber: device.serial_number,
      tokenHash: hashClaimToken(claimToken),
      expiresAt,
    });

    // Device remains unclaimed until the physical band joins Wi-Fi and calls /api/device/claim.
    return {
      claimToken,
      expiresAt,
      device: {
        device_id: device.device_id,
        serial_number: device.serial_number,
        device_model: device.device_model,
      },
    };
  },

  async claimWithToken({ serialNumber, claimToken, firmwareVersion }) {
    const secret = generateDeviceSecret();

    const outcome = await deviceRepository.claimDeviceWithToken({
      serialNumber,
      tokenHash: hashClaimToken(claimToken),
      credentialHash: hashDeviceSecret(secret),
      firmwareVersion,
    });

    if (outcome.status === "INVALID_TOKEN") {
      throw new AppError(
        "Claim token is invalid, expired, or has already been used",
        401,
      );
    }

    if (outcome.status === "ALREADY_CLAIMED" || !outcome.device) {
      throw new AppError("This device has already been paired", 409);
    }

    return {
      device: outcome.device,
      credential: {
        deviceId: outcome.device.device_id,
        secret,
        authorization: deviceAuthorization(outcome.device.device_id, secret),
      },
    };
  },
  async pair(userId, { serialNumber, setupCode }) {
    const device = await deviceRepository.findForPairing(serialNumber);

    if (
      !device ||
      !device.is_active ||
      !device.setup_code_hash ||
      !safelyMatchesHash(device.setup_code_hash, hashSetupCode(setupCode))
    ) {
      throw new AppError("Invalid device pairing details", 401);
    }

    if (device.user_id) {
      throw new AppError("This device has already been paired", 409);
    }

    const secret = generateDeviceSecret();

    const claimedDevice = await deviceRepository.claimDevice({
      deviceId: device.device_id,
      userId,
      credentialHash: hashDeviceSecret(secret),
    });

    if (!claimedDevice) {
      throw new AppError(
        "This device was paired by another request. Refresh and try again.",
        409,
      );
    }

    // This is the only time the original device secret is returned.
    return {
      device: claimedDevice,
      credential: {
        deviceId: claimedDevice.device_id,
        secret,
        authorization: deviceAuthorization(claimedDevice.device_id, secret),
      },
    };
  },

  listForUser(userId) {
    return deviceRepository.listForUser(userId);
  },

  async getOwnedDevice(userId, deviceId) {
    const device = await deviceRepository.findOwnedByUser(deviceId, userId);

    if (!device) {
      throw new AppError("Device was not found", 404);
    }

    return device;
  },

  async rotateCredential(userId, deviceId) {
    await this.getOwnedDevice(userId, deviceId);

    const secret = generateDeviceSecret();
    const expiresAt = new Date(Date.now() + PENDING_CREDENTIAL_LIFETIME_MS);

    const device = await deviceRepository.stageCredentialRotation(
      deviceId,
      hashDeviceSecret(secret),
      expiresAt,
    );

    if (!device) {
      throw new AppError(
        "A credential rotation is already pending. Complete it or wait for it to expire.",
        409,
      );
    }

    return {
      device,
      credential: {
        deviceId: device.device_id,
        secret,
        authorization: deviceAuthorization(device.device_id, secret),
        expiresAt,
      },
    };
  },

  async activatePendingCredential(deviceId, secret) {
    const device = await deviceRepository.activatePendingCredential(
      deviceId,
      hashDeviceSecret(secret),
    );

    if (!device) {
      throw new AppError(
        "Pending credential is invalid, expired, or already activated",
        409,
      );
    }

    return device;
  },

  heartbeat(deviceId, data) {
    return deviceRepository.updateHeartbeat(deviceId, data);
  },

  async unpair(userId, deviceId) {
    await this.getOwnedDevice(userId, deviceId);

    const openSession = await sessionRepository.findOpenForDevice(deviceId);
    if (openSession) {
      throw new AppError(
        "Stop the active posture session before unpairing this device",
        409,
      );
    }

    const setupCode = generateSetupCode();
    const device = await deviceRepository.unpairDevice({
      deviceId,
      userId,
      nextSetupCodeHash: hashSetupCode(setupCode),
    });

    if (!device) {
      throw new AppError("Device was not found", 404);
    }

    return {
      device,
      setupCode,
    };
  },
};
