import { request } from "@/lib/api/client";
import type { Alert } from "@/types/api";

export const listSessionAlerts = (sessionId: string) =>
  request<{ alerts: Alert[] }>(`/api/sessions/${sessionId}/alerts`);

export const dismissAlert = (alertId: string) =>
  request<{ alert: Alert }>(`/api/alerts/${alertId}/dismiss`, {
    method: "PATCH",
  });
