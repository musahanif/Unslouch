"use client";

import { useCallback, useEffect, useState } from "react";
import { WS_URL } from "@/lib/api/client";
import type {
  LivePostureAlertEvent,
  LivePostureStatusEvent,
} from "@/types/api";

const DISCONNECT_THRESHOLD_MS = 10_000;

export type PostureStreamState = {
  connected: boolean;
  subscribed: boolean;
  isStaleOrDisconnected: boolean;
  latestStatus: LivePostureStatusEvent | null;
  latestAlert: LivePostureAlertEvent | null;
  clearAlert: () => void;
};

export function usePostureStream(
  deviceId: string | null | undefined,
  enabled: boolean,
): PostureStreamState {
  const [connected, setConnected] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [latestStatus, setLatestStatus] =
    useState<LivePostureStatusEvent | null>(null);
  const [lastValidFrameAtMs, setLastValidFrameAtMs] = useState<number | null>(
    null,
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [latestAlert, setLatestAlert] =
    useState<LivePostureAlertEvent | null>(null);

  useEffect(() => {
    if (!enabled || !deviceId) {
      return;
    }

    let isCancelled = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (isCancelled) return;
      socket = new WebSocket(`${WS_URL}/ws/user`);

      socket.onopen = () => {
        if (isCancelled || !socket) return;
        setConnected(true);
        socket.send(JSON.stringify({ type: "subscribe", deviceId }));
      };

      socket.onmessage = (event) => {
        if (isCancelled) return;
        try {
          const msg = JSON.parse(String(event.data)) as
            | { type: "subscribed" }
            | LivePostureStatusEvent
            | LivePostureAlertEvent;

          if (msg.type === "subscribed") {
            setSubscribed(true);
          } else if (msg.type === "posture_status") {
            if (msg.status === "UNKNOWN") {
              setLatestStatus({
                ...msg,
                pitchDeviation: null,
                rollDeviation: null,
              });
              setLastValidFrameAtMs(0);
            } else {
              setLatestStatus(msg);
              setLastValidFrameAtMs(Date.now());
            }
          } else if (msg.type === "posture_alert") {
            setLatestAlert(msg);
          }
        } catch {
          // Ignore non-JSON frames.
        }
      };

      socket.onclose = () => {
        if (isCancelled) return;
        setConnected(false);
        setSubscribed(false);
        reconnectTimer = window.setTimeout(connect, 3000);
      };

      socket.onerror = () => {
        socket?.close();
      };
    };

    connect();

    const watchdogTimer = window.setInterval(() => {
      if (!isCancelled) {
        setNowMs(Date.now());
      }
    }, 1000);

    return () => {
      isCancelled = true;
      window.clearInterval(watchdogTimer);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      socket?.close();
    };
  }, [deviceId, enabled]);

  const clearAlert = useCallback(() => {
    setLatestAlert(null);
  }, []);

  const isActive = Boolean(enabled && deviceId);
  const timedOut =
    lastValidFrameAtMs !== null &&
    nowMs - lastValidFrameAtMs >= DISCONNECT_THRESHOLD_MS;
  const isStaleOrDisconnected =
    isActive &&
    (!connected ||
      latestStatus?.status === "UNKNOWN" ||
      timedOut);

  // Never surface stale posture deviations once disconnected/unknown.
  const safeStatus: LivePostureStatusEvent | null = !isActive
    ? null
    : isStaleOrDisconnected
      ? {
          type: "posture_status",
          deviceId: deviceId!,
          sessionId: latestStatus?.sessionId ?? null,
          calibrationId: latestStatus?.calibrationId ?? null,
          status: "UNKNOWN",
          pitchDeviation: null,
          rollDeviation: null,
          observedAt: latestStatus?.observedAt ?? new Date(nowMs).toISOString(),
        }
      : latestStatus;

  return {
    connected: isActive && connected,
    subscribed: isActive && subscribed,
    isStaleOrDisconnected,
    latestStatus: safeStatus,
    latestAlert: isActive ? latestAlert : null,
    clearAlert,
  };
}
