import { request } from "@/lib/api/client";
import type { Calibration, CalibrationCommand } from "@/types/api";

export const requestCalibration = (
  deviceId: string,
  options: { sampleCount?: number; samplingRateHz?: number } = {},
) =>
  request<{ command: CalibrationCommand }>(
    `/api/devices/${deviceId}/calibration-requests`,
    {
      method: "POST",
      body: JSON.stringify(options),
    },
  );

export const getLatestCalibrationRequest = (deviceId: string) =>
  request<{ command: CalibrationCommand | null }>(
    `/api/devices/${deviceId}/calibration-requests/latest`,
  );

export const cancelCalibrationRequest = (deviceId: string) =>
  request<{ cancelledCount: number }>(
    `/api/devices/${deviceId}/calibration-requests/cancel`,
    {
      method: "POST",
    },
  );

export const getActiveCalibration = (deviceId: string) =>
  request<{ calibration: Calibration | null }>(
    `/api/devices/${deviceId}/calibration`,
  );
