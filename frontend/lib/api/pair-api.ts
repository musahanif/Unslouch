import { request } from "@/lib/api/client";
import type { DeviceCredential, PairedDevice } from "@/types/api";

export type { DeviceCredential, PairedDevice };

export const pairDevice = (serialNumber: string, setupCode: string) =>
  request<{
    device: PairedDevice;
    credential: DeviceCredential;
  }>("/api/devices/pair", {
    method: "POST",
    body: JSON.stringify({ serialNumber, setupCode }),
  });

export const createClaimToken = (serialNumber: string, setupCode: string) =>
  request<{
    claimToken: string;
    expiresAt: string;
    device: {
      device_id: string;
      serial_number: string;
      device_model: string | null;
    };
  }>("/api/devices/claim-tokens", {
    method: "POST",
    body: JSON.stringify({ serialNumber, setupCode }),
  });

export const listDevices = () =>
  request<{ devices: PairedDevice[] }>("/api/devices");

export const getDevice = (deviceId: string) =>
  request<{ device: PairedDevice }>(`/api/devices/${deviceId}`);

export const rotateDeviceCredential = (deviceId: string) =>
  request<{
    device: PairedDevice;
    credential: DeviceCredential;
  }>(`/api/devices/${deviceId}/credentials/rotate`, {
    method: "POST",
  });

export const unpairDevice = (deviceId: string) =>
  request<{
    device: PairedDevice;
    setupCode: string;
  }>(`/api/devices/${deviceId}/unpair`, {
    method: "POST",
  });
