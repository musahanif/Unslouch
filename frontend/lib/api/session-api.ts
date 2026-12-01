import { request } from "@/lib/api/client";
import type { Session, SessionAnalysis } from "@/types/api";

export const createSession = (deviceId: string) =>
  request<{ session: Session }>("/api/sessions", {
    method: "POST",
    body: JSON.stringify({ deviceId }),
  });

export const listSessions = (limit = 50) =>
  request<{ sessions: Session[] }>(`/api/sessions?limit=${limit}`);

export const getSession = (sessionId: string) =>
  request<{ session: Session }>(`/api/sessions/${sessionId}`);

export const completeSession = (sessionId: string) =>
  request<{
    session: Session;
    alreadyCompleted: boolean;
    alreadyRequested: boolean;
  }>(`/api/sessions/${sessionId}/complete`, {
    method: "POST",
  });

export const getSessionAnalysis = (sessionId: string) =>
  request<{ analysis: SessionAnalysis }>(`/api/sessions/${sessionId}/analysis`);

export const retrySessionAnalysis = (sessionId: string) =>
  request<{ analysis: SessionAnalysis }>(
    `/api/sessions/${sessionId}/analysis/retry`,
    {
      method: "POST",
    },
  );
