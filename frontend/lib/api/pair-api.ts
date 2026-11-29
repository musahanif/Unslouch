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
