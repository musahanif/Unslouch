"use client";

import { useEffect } from "react";

type QrScannerProps = {
  onDecoded: (value: string) => void;
  onError: (message: string) => void;
};

function releaseVideoStreams(containerId: string) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const videos = container.querySelectorAll("video");
  videos.forEach((video) => {
    try {
      const stream = video.srcObject as MediaStream | null;
      stream?.getTracks().forEach((track) => track.stop());
      video.pause();
      video.srcObject = null;
    } catch {
      // Ignore cleanup errors during DOM teardown.
    }
  });
}

export function QrScanner({ onDecoded, onError }: QrScannerProps) {
  useEffect(() => {
    const elementId = "pairing-qr-reader";
    let isActive = true;
    let hasStarted = false;
    let startPromise: Promise<unknown> | null = null;

    let scanner: {
      start: (
        cameraIdOrConfig: { facingMode: string },
        config: { fps: number; qrbox: { width: number; height: number } },
        onSuccess: (decodedText: string) => void,
        onFailure: () => void,
      ) => Promise<unknown>;
      stop: () => Promise<void>;
      clear: () => void;
    } | null = null;

    const stopScanner = async () => {
      if (startPromise) {
        await startPromise.catch(() => undefined);
      }

      if (scanner && hasStarted) {
        hasStarted = false;
        await scanner.stop().catch(() => undefined);
        try {
          scanner.clear();
        } catch {
          // Ignore clear errors after stop.
        }
      }

      releaseVideoStreams(elementId);
    };

    const startScanner = async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (!isActive) return;

        scanner = new Html5Qrcode(elementId);
        startPromise = scanner.start(
          { facingMode: "environment" },
          {
            fps: 10,
            qrbox: {
              width: 220,
              height: 220,
            },
          },
          async (decodedText) => {
            if (!isActive) return;
            isActive = false;
            await stopScanner();
            onDecoded(decodedText);
          },
          () => {
            // Ignore frames without QR code.
          },
        );

        await startPromise;
        hasStarted = true;

        if (!isActive) {
          await stopScanner();
        }
      } catch (error) {
        releaseVideoStreams(elementId);
        if (!isActive) return;

        const message =
          error instanceof Error
            ? error.message
            : "Camera access could not be started.";
        // Suppress expected AbortError if user navigated away mid-play().
        if (message.toLowerCase().includes("interrupted")) {
          return;
        }
        onError(message);
      }
    };

    // Short delay avoids Chrome video play() AbortError under React StrictMode double-mount.
    const bootTimer = window.setTimeout(() => {
      if (isActive) {
        void startScanner();
      }
    }, 100);

    return () => {
      isActive = false;
      window.clearTimeout(bootTimer);
      void stopScanner();
    };
  }, [onDecoded, onError]);

  return (
    <div
      id="pairing-qr-reader"
      className="overflow-hidden rounded-xl bg-slate-100"
    />
  );
}
