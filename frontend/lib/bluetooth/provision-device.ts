export const BLE_SERVICE_UUID = "7d2c1001-5b1e-4f6a-9c3d-2e8f1a4b6c90";
export const BLE_DEVICE_INFO_UUID = "7d2c1002-5b1e-4f6a-9c3d-2e8f1a4b6c90";
export const BLE_PROVISION_WRITE_UUID = "7d2c1003-5b1e-4f6a-9c3d-2e8f1a4b6c90";
export const BLE_STATUS_NOTIFY_UUID = "7d2c1004-5b1e-4f6a-9c3d-2e8f1a4b6c90";

export type BleDeviceInfo = {
  serialNumber: string;
  provisioned: boolean;
  deviceId: string;
  firmwareVersion?: string;
  popRequired?: boolean;
  mode?: string;
};

export type BleProvisionStatus =
  | "READY"
  | "CONNECTING_WIFI"
  | "CLAIMING"
  | "AUTHENTICATING"
  | "SUCCESS"
  | "ERROR";

export type BleStatusPayload = {
  status: BleProvisionStatus;
  code?: string;
  message: string;
  deviceId?: string;
};

export type ProvisionPayload = {
  serialNumber: string;
  setupPin?: string;
  wifiSsid: string;
  wifiPassword: string;
  claimToken?: string;
  deviceId?: string;
  deviceSecret?: string;
  apiBaseUrl?: string;
};

type GattCharacteristicLike = {
  value?: DataView;
  readValue: () => Promise<DataView>;
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValue: (value: BufferSource) => Promise<void>;
  startNotifications: () => Promise<unknown>;
  addEventListener: (
    type: string,
    listener: (event: Event) => void,
  ) => void;
  removeEventListener: (
    type: string,
    listener: (event: Event) => void,
  ) => void;
};

type GattServiceLike = {
  getCharacteristic: (uuid: string) => Promise<GattCharacteristicLike>;
};

type GattServerLike = {
  connected: boolean;
  connect: () => Promise<GattServerLike>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<GattServiceLike>;
};

type BluetoothDeviceLike = {
  name?: string;
  gatt?: GattServerLike;
};

type NavigatorWithBluetooth = Navigator & {
  bluetooth?: {
    requestDevice: (options: {
      filters?: Array<{ namePrefix?: string; services?: string[] }>;
      optionalServices?: string[];
    }) => Promise<BluetoothDeviceLike>;
  };
};

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === "undefined") return false;
  return typeof (navigator as NavigatorWithBluetooth).bluetooth?.requestDevice === "function";
}

export function parseDeviceQrPayload(raw: string): {
  serialNumber: string;
  setupCode?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("QR payload is empty.");
  }

  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as {
      serialNumber?: string;
      serial?: string;
      setupCode?: string;
      code?: string;
    };
    const serialNumber = (parsed.serialNumber ?? parsed.serial ?? "").trim();
    const setupCode = (parsed.setupCode ?? parsed.code ?? "").trim();
    if (!serialNumber) {
      throw new Error("QR JSON is missing serialNumber.");
    }
    return {
      serialNumber,
      setupCode: setupCode || undefined,
    };
  }

  // Format: UNSLOUCH:SERIAL_NUMBER:SETUP_CODE or SERIAL_NUMBER:SETUP_CODE
  const parts = trimmed.split(":").map((part) => part.trim());
  if (parts[0]?.toUpperCase() === "UNSLOUCH" && parts.length >= 3) {
    return {
      serialNumber: parts[1],
      setupCode: parts[2],
    };
  }

  if (parts.length === 2 && parts[0] && parts[1]) {
    return {
      serialNumber: parts[0],
      setupCode: parts[1],
    };
  }

  return { serialNumber: trimmed };
}

function decodeDataView(view: DataView | undefined): string {
  if (!view) return "";
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  return new TextDecoder().decode(bytes);
}

export async function provisionDeviceOverBle(
  buildPayload: (info: BleDeviceInfo) => ProvisionPayload | Promise<ProvisionPayload>,
  onStatus: (status: BleStatusPayload) => void,
  timeoutMs = 30_000,
): Promise<BleStatusPayload> {
  const nav = navigator as NavigatorWithBluetooth;
  if (!nav.bluetooth?.requestDevice) {
    throw new Error(
      "Web Bluetooth is not available in this browser. Use Chrome or Edge on desktop or Android.",
    );
  }

  // Strictly filter by the Unslouch GATT provisioning service UUID so unrelated BLE devices are excluded.
  const device = await nav.bluetooth.requestDevice({
    filters: [{ services: [BLE_SERVICE_UUID] }],
    optionalServices: [BLE_SERVICE_UUID],
  });

  if (!device.gatt) {
    throw new Error("Selected Bluetooth device does not support GATT.");
  }

  const server = await device.gatt.connect();

  try {
    let service: GattServiceLike;
    try {
      service = await server.getPrimaryService(BLE_SERVICE_UUID);
    } catch {
      throw new Error(
        `Selected Bluetooth device "${device.name || "Unknown"}" is not an Unslouch band (missing Unslouch provisioning service).`,
      );
    }

    let infoChar: GattCharacteristicLike;
    let writeChar: GattCharacteristicLike;
    let statusChar: GattCharacteristicLike;
    try {
      infoChar = await service.getCharacteristic(BLE_DEVICE_INFO_UUID);
      writeChar = await service.getCharacteristic(BLE_PROVISION_WRITE_UUID);
      statusChar = await service.getCharacteristic(BLE_STATUS_NOTIFY_UUID);
    } catch {
      throw new Error(
        `Selected Bluetooth device "${device.name || "Unknown"}" does not expose the expected Unslouch characteristics.`,
      );
    }

    let info: BleDeviceInfo;
    try {
      const infoRaw = decodeDataView(await infoChar.readValue());
      info = JSON.parse(infoRaw) as BleDeviceInfo;
      if (!info || typeof info.serialNumber !== "string" || !info.serialNumber.trim()) {
        throw new Error("Missing serialNumber");
      }
    } catch {
      throw new Error(
        `Selected Bluetooth device "${device.name || "Unknown"}" did not return valid Unslouch device info.`,
      );
    }

    const payload = await buildPayload(info);

    return await new Promise<BleStatusPayload>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        statusChar.removeEventListener("characteristicvaluechanged", handleNotify);
      };

      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error("Timed out waiting for the device to join Wi-Fi."));
      }, timeoutMs);

      const handleNotify = (event: Event) => {
        const target = event.target as unknown as GattCharacteristicLike | null;
        const text = decodeDataView(target?.value);
        if (!text) return;

        try {
          const parsed = JSON.parse(text) as BleStatusPayload;
          onStatus(parsed);

          if (parsed.status === "SUCCESS") {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              cleanup();
              resolve(parsed);
            }
          } else if (parsed.status === "ERROR") {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              cleanup();
              reject(new Error(parsed.message || parsed.code || "Provisioning failed."));
            }
          }
        } catch {
          // Ignore malformed partial reads.
        }
      };

      void (async () => {
        try {
          await statusChar.startNotifications();
          statusChar.addEventListener("characteristicvaluechanged", handleNotify);

          const encoded = new TextEncoder().encode(JSON.stringify(payload));
          if (typeof writeChar.writeValueWithResponse === "function") {
            await writeChar.writeValueWithResponse(encoded);
          } else {
            await writeChar.writeValue(encoded);
          }
        } catch (err) {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            cleanup();
            reject(
              err instanceof Error
                ? err
                : new Error("Failed to send Wi-Fi credentials over Bluetooth."),
            );
          }
        }
      })();
    });
  } finally {
    try {
      if (server.connected) {
        server.disconnect();
      }
    } catch {
      // Best-effort cleanup.
    }
  }
}
