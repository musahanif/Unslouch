"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { API_URL } from "@/lib/api/client";
import { createClaimToken, listDevices } from "@/lib/api/pair-api";
import {
  isWebBluetoothSupported,
  parseDeviceQrPayload,
  provisionDeviceOverBle,
  type BleStatusPayload,
} from "@/lib/bluetooth/provision-device";
import { QrScanner } from "@/components/elements/QrScanner";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";
import type { PairedDevice } from "@/types/api";

type Step = 1 | 2 | 3;
type InputTab = "scan" | "manual";

type PendingTarget = {
  deviceId: string;
  serialNumber: string;
  deviceModel: string | null;
  setupPin?: string;
  isOwnedUpdate: boolean;
  claimToken?: string;
  claimExpiresAtMs?: number;
};

export function PairingFlow() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useAuth();

  const isBleUpdateMode = searchParams.get("mode") === "ble";
  const [step, setStep] = useState<Step>(1);
  const [tab, setTab] = useState<InputTab>("manual");
  const [ownedDevices, setOwnedDevices] = useState<PairedDevice[]>([]);

  // Step 1 inputs (supports both new-device Setup Code and already-paired Device ID)
  const [serialNumber, setSerialNumber] = useState("");
  const [setupOrDeviceId, setSetupOrDeviceId] = useState("");
  const [step1Error, setStep1Error] = useState<string | null>(null);
  const [step1Busy, setStep1Busy] = useState(false);

  // Keeps pairing target & short-lived claim token in memory only (no deviceSecret in browser).
  const [targetDevice, setTargetDevice] = useState<PendingTarget | null>(null);
  const [waitingOnline, setWaitingOnline] = useState(false);

  // Step 2: Wi-Fi credentials
  const [wifiSsid, setWifiSsid] = useState("");
  const [wifiPassword, setWifiPassword] = useState("");
  const [step2Error, setStep2Error] = useState<string | null>(null);

  // Step 3: BLE discovery & provisioning
  const [bleStatus, setBleStatus] = useState<BleStatusPayload | null>(null);
  const [bleBusy, setBleBusy] = useState(false);
  const [bleError, setBleError] = useState<string | null>(null);
  const [bleDone, setBleDone] = useState(false);

  const bleSupported =
    typeof window !== "undefined" ? isWebBluetoothSupported() : true;

  useEffect(() => {
    void listDevices()
      .then((res) => {
        setOwnedDevices(res.devices);
      })
      .catch(() => undefined);
  }, []);

  const verifyOrPairDevice = useCallback(
    async (rawSerial: string, rawCodeOrId?: string) => {
      setStep1Error(null);
      const normalizedSerial = rawSerial.trim().toUpperCase();
      const secondVal = (rawCodeOrId ?? "").trim();

      if (!normalizedSerial) {
        setStep1Error("Serial number is required.");
        return;
      }

      setStep1Busy(true);
      try {
        // Check if this serial belongs to an already-paired owned device (Wi-Fi update path).
        const existingOwned = ownedDevices.find(
          (d) => d.serial_number.toUpperCase() === normalizedSerial,
        );

        if (isBleUpdateMode || existingOwned) {
          if (!existingOwned) {
            setStep1Error(
              `No paired device with serial "${normalizedSerial}" belongs to your account. Switch off Wi-Fi Update or enter a valid setup code to claim it.`,
            );
            return;
          }

          if (secondVal && secondVal !== existingOwned.device_id) {
            setStep1Error(
              "Entered Device ID does not match the paired device for this serial number.",
            );
            return;
          }

          setTargetDevice({
            deviceId: existingOwned.device_id,
            serialNumber: existingOwned.serial_number,
            deviceModel: existingOwned.device_model,
            isOwnedUpdate: true,
          });
          setStep(2);
          toast(`Verified ${existingOwned.serial_number}. Enter Wi-Fi details.`);
          return;
        }

        if (!secondVal) {
          setStep1Error("Setup code is required to pair a new device.");
          return;
        }

        const res = await createClaimToken(normalizedSerial, secondVal);
        setTargetDevice({
          deviceId: res.device.device_id,
          serialNumber: res.device.serial_number,
          deviceModel: res.device.device_model,
          setupPin: secondVal,
          isOwnedUpdate: false,
          claimToken: res.claimToken,
          claimExpiresAtMs: new Date(res.expiresAt).getTime(),
        });
        setStep(2);
        toast(
          `Verified ${res.device.serial_number}. Enter Wi-Fi to claim via Bluetooth.`,
        );
      } catch (err) {
        setStep1Error(
          err instanceof Error ? err.message : "Could not verify device details.",
        );
      } finally {
        setStep1Busy(false);
      }
    },
    [isBleUpdateMode, ownedDevices, toast],
  );

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    void verifyOrPairDevice(serialNumber, setupOrDeviceId);
  };

  const handleQrDecoded = useCallback(
    (decodedText: string) => {
      try {
        const parsed = parseDeviceQrPayload(decodedText);
        setSerialNumber(parsed.serialNumber);
        if (parsed.setupCode) {
          setSetupOrDeviceId(parsed.setupCode);
          void verifyOrPairDevice(parsed.serialNumber, parsed.setupCode);
        } else if (isBleUpdateMode) {
          void verifyOrPairDevice(parsed.serialNumber);
        } else {
          setTab("manual");
          setStep1Error(
            "QR contained serial number only. Enter setup code (or Device ID if already paired).",
          );
        }
      } catch (err) {
        setStep1Error(
          err instanceof Error ? err.message : "QR code could not be parsed.",
        );
      }
    },
    [isBleUpdateMode, verifyOrPairDevice],
  );

  const handleQrError = useCallback((message: string) => {
    setStep1Error(message);
  }, []);

  const handleWifiContinue = (e: FormEvent) => {
    e.preventDefault();
    setStep2Error(null);
    if (!wifiSsid.trim()) {
      setStep2Error("Enter your 2.4 GHz Wi-Fi network name (SSID).");
      return;
    }
    setBleError(null);
    setBleStatus(null);
    setStep(3);
  };

  const handleBleProvision = async () => {
    if (!targetDevice) return;
    setBleError(null);
    setBleStatus(null);
    setBleBusy(true);

    try {
      const targetSerial = targetDevice.serialNumber;
      const finalStatus = await provisionDeviceOverBle(
        async (deviceInfo) => {
          // Safety check: abort immediately if selected BLE device does not match our verified serial.
          if (
            deviceInfo.serialNumber.trim().toUpperCase() !==
            targetSerial.trim().toUpperCase()
          ) {
            throw new Error(
              `Wrong Bluetooth device selected: found "${deviceInfo.serialNumber}", expected "${targetSerial}". Please pick your Unslouch Band.`,
            );
          }

          let activeClaimToken = targetDevice.claimToken;
          if (!targetDevice.isOwnedUpdate) {
            const needsRefresh =
              !activeClaimToken ||
              !targetDevice.claimExpiresAtMs ||
              targetDevice.claimExpiresAtMs - Date.now() < 60_000;
            if (needsRefresh && targetDevice.setupPin) {
              const refreshed = await createClaimToken(
                targetSerial,
                targetDevice.setupPin,
              );
              activeClaimToken = refreshed.claimToken;
              setTargetDevice((prev) =>
                prev
                  ? {
                      ...prev,
                      claimToken: refreshed.claimToken,
                      claimExpiresAtMs: new Date(refreshed.expiresAt).getTime(),
                    }
                  : prev,
              );
            }
          }

          const isLoopback =
            API_URL.includes("localhost") || API_URL.includes("127.0.0.1");

          return {
            serialNumber: targetSerial,
            ...(targetDevice.setupPin ? { setupPin: targetDevice.setupPin } : {}),
            wifiSsid: wifiSsid.trim(),
            wifiPassword,
            ...(!targetDevice.isOwnedUpdate && activeClaimToken
              ? { claimToken: activeClaimToken }
              : {}),
            ...(isLoopback ? {} : { apiBaseUrl: API_URL }),
          };
        },
        (status) => setBleStatus(status),
        40_000,
      );

      setBleStatus(finalStatus);
      setBleDone(true);

      // Confirm band shows up online on the backend, then go straight to Calibration.
      setWaitingOnline(true);
      const pollUntil = Date.now() + 18_000;
      let sawOnline = false;
      while (Date.now() < pollUntil) {
        try {
          const devRes = await listDevices();
          setOwnedDevices(devRes.devices);
          const matched = devRes.devices.find(
            (d) => d.serial_number.toUpperCase() === targetSerial.toUpperCase(),
          );
          if (
            matched?.last_seen_at &&
            Date.now() - new Date(matched.last_seen_at).getTime() <= 30_000
          ) {
            sawOnline = true;
            break;
          }
        } catch {
          // Retry briefly while ESP32 finishes rebooting into Wi-Fi mode.
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }
      setWaitingOnline(false);

      toast(
        sawOnline
          ? "Band claimed & online! Continuing to calibration..."
          : "Band claimed! Continuing to calibration...",
      );
      router.replace("/calibration");
    } catch (err) {
      setWaitingOnline(false);
      // Allow retrying on the next Bluetooth attempt with a freshly issued claim token.
      setTargetDevice((prev) =>
        prev ? { ...prev, claimToken: undefined, claimExpiresAtMs: undefined } : prev,
      );
      setBleError(
        err instanceof Error
          ? err.message
          : "Bluetooth setup could not complete.",
      );
    } finally {
      setBleBusy(false);
    }
  };

  return (
    <section className="screen">
      <div className="content" style={{ gap: 14 }}>
        <TopBar
          title={
            step === 1
              ? isBleUpdateMode
                ? "Verify Device (BLE)"
                : "Pair Your Band"
              : step === 2
                ? "Wi-Fi Network"
                : "Bluetooth Setup"
          }
          backHref="/home"
        />

        <div className="step-progress" aria-label={`Step ${step} of 3`}>
          <span className={step >= 1 ? "is-done" : undefined} />
          <span className={step >= 2 ? "is-done" : undefined} />
          <span className={step >= 3 ? "is-done" : undefined} />
        </div>
        <p className="t-caps">STEP {step} OF 3</p>

        {step === 1 && (
          <>
            <div className="pill-row">
              <button
                type="button"
                className={`app-chip${tab === "manual" ? " is-selected" : ""}`}
                onClick={() => {
                  setTab("manual");
                  setStep1Error(null);
                }}
              >
                Manual Input
              </button>
              <button
                type="button"
                className={`app-chip${tab === "scan" ? " is-selected" : ""}`}
                onClick={() => {
                  setTab("scan");
                  setStep1Error(null);
                }}
              >
                Scan QR
              </button>
            </div>

            {ownedDevices.length > 0 && isBleUpdateMode && (
              <div className="glass-card" style={{ gap: 8 }}>
                <p className="t-caps">YOUR PAIRED DEVICES</p>
                <div className="chips">
                  {ownedDevices.map((d) => (
                    <button
                      key={d.device_id}
                      type="button"
                      className={`app-chip${
                        serialNumber.toUpperCase() === d.serial_number
                          ? " is-selected"
                          : ""
                      }`}
                      onClick={() => {
                        setSerialNumber(d.serial_number);
                        setSetupOrDeviceId(d.device_id);
                        setStep1Error(null);
                      }}
                    >
                      {d.serial_number}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === "scan" ? (
              <div className="glass-card" style={{ gap: 12 }}>
                <p className="t-caps">SCAN DEVICE QR CODE</p>
                <p className="t-sub">
                  Point your camera at the QR label on your Unslouch Band to
                  validate ownership automatically.
                </p>
                <div style={{ width: "100%" }}>
                  <QrScanner
                    onDecoded={handleQrDecoded}
                    onError={handleQrError}
                  />
                </div>
                {step1Error && (
                  <p className="t-hint card-error">{step1Error}</p>
                )}
              </div>
            ) : (
              <form
                className="glass-card"
                onSubmit={handleManualSubmit}
                noValidate
              >
                <p className="t-caps">
                  {isBleUpdateMode
                    ? "ENTER SERIAL NUMBER & DEVICE ID"
                    : "ENTER SERIAL NUMBER & SETUP CODE"}
                </p>
                <div className="field">
                  <label className="field__label" htmlFor="sn-input">
                    Serial Number
                  </label>
                  <input
                    id="sn-input"
                    className="app-input"
                    type="text"
                    placeholder="e.g. UNSLOUCH-001"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="code-input">
                    {isBleUpdateMode
                      ? "Device ID (already paired)"
                      : "Setup Code (or Device ID if paired)"}
                  </label>
                  <input
                    id="code-input"
                    className="app-input"
                    type="text"
                    placeholder={
                      isBleUpdateMode
                        ? "Tap device chip above or paste Device ID"
                        : "Enter printed setup code"
                    }
                    value={setupOrDeviceId}
                    onChange={(e) => setSetupOrDeviceId(e.target.value)}
                  />
                </div>
                {step1Error && (
                  <p className="t-hint card-error">{step1Error}</p>
                )}
                <button
                  type="submit"
                  className="app-btn app-btn--primary app-btn--48"
                  disabled={step1Busy}
                >
                  {step1Busy ? "Verifying..." : "Verify & Continue"}
                </button>
              </form>
            )}
          </>
        )}

        {step === 2 && targetDevice && (
          <>
            <form
              className="glass-card"
              onSubmit={handleWifiContinue}
              noValidate
            >
              <p className="t-caps">
                WI-FI CREDENTIALS FOR {targetDevice.serialNumber}
              </p>
              <p className="t-sub">
                Enter your 2.4 GHz Wi-Fi network
              </p>
              <div className="field">
                <label className="field__label" htmlFor="wifi-ssid">
                  2.4 GHz Wi-Fi Network (SSID)
                </label>
                <input
                  id="wifi-ssid"
                  className="app-input"
                  type="text"
                  placeholder="MyHomeWiFi"
                  value={wifiSsid}
                  onChange={(e) => setWifiSsid(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field__label" htmlFor="wifi-pass">
                  Wi-Fi Password
                </label>
                <input
                  id="wifi-pass"
                  className="app-input"
                  type="password"
                  placeholder="Wi-Fi password (blank if open network)"
                  value={wifiPassword}
                  onChange={(e) => setWifiPassword(e.target.value)}
                />
              </div>
              {step2Error && <p className="t-hint card-error">{step2Error}</p>}
              <div className="btn-row">
                <button
                  type="button"
                  className="app-btn app-btn--secondary app-btn--48"
                  onClick={() => setStep(1)}
                >
                  Back
                </button>
                <button
                  type="submit"
                  className="app-btn app-btn--primary app-btn--48"
                >
                  Find Bluetooth Band
                </button>
              </div>
            </form>
          </>
        )}

        {step === 3 && targetDevice && (
          <>
            <div
              className={`center-row${bleDone ? "" : " is-scanning"}`}
              style={{ margin: "-12px 0" }}
            >
              <div className="radar" style={{ transform: "scale(0.84)" }}>
                <img
                  src="/assets/radar-1.svg"
                  width={240}
                  height={240}
                  alt=""
                  style={{ left: 0, top: 0 }}
                />
                <img
                  src="/assets/radar-2.svg"
                  width={180}
                  height={180}
                  alt=""
                  style={{ left: 30, top: 30 }}
                />
                <img
                  src="/assets/radar-3.svg"
                  width={120}
                  height={120}
                  alt=""
                  style={{ left: 60, top: 60 }}
                />
                <div
                  className={`icon-badge ${
                    bleDone ? "icon-badge--green" : "icon-badge--peach"
                  } radar__core`}
                >
                  <img
                    src={
                      bleDone
                        ? "/assets/icon-check.svg"
                        : "/assets/icon-bluetooth-32.svg"
                    }
                    width={32}
                    height={32}
                    alt=""
                  />
                </div>
              </div>
            </div>

            <div className="glass-card" style={{ gap: 10 }}>
              <p className="t-caps">CONNECT TO {targetDevice.serialNumber}</p>
              <p className="t-sub">
                Hold the ESP32 <strong>BOOT</strong> button for 3 seconds if it is
                not already in BLE mode. Clicking below opens Chrome/Edge&apos;s
                Bluetooth chooser filtered to Unslouch bands—select yours and
                confirm. Non-Unslouch or mismatched devices are rejected
                automatically.
              </p>

              {bleStatus && (
                <div className="pill-row">
                  <span
                    className={`pill pill--banner ${
                      bleStatus.status === "SUCCESS"
                        ? "pill--green"
                        : "pill--peach"
                    }`}
                  >
                    {bleStatus.status}: {bleStatus.message}
                  </span>
                </div>
              )}

              {bleError && <p className="t-hint card-error">{bleError}</p>}

              {!bleDone &&
                (bleSupported ? (
                  <button
                    type="button"
                    className="app-btn app-btn--primary app-btn--48"
                    disabled={bleBusy}
                    onClick={() => void handleBleProvision()}
                  >
                    {bleBusy
                      ? "Connecting & Provisioning..."
                      : "Find Unslouch Band"}
                  </button>
                ) : (
                  <Link
                    href="/browser-unsupported"
                    className="app-btn app-btn--secondary app-btn--48"
                  >
                    Web Bluetooth Not Supported — Help
                  </Link>
                ))}

              {!bleDone && (
                <button
                  type="button"
                  className="app-btn app-btn--secondary app-btn--48"
                  disabled={bleBusy}
                  onClick={() => setStep(2)}
                >
                  Edit Wi-Fi Details
                </button>
              )}
            </div>

            {bleDone && (
              <button
                type="button"
                className="app-btn app-btn--primary"
                disabled={waitingOnline}
                onClick={() => router.push("/calibration")}
              >
                {waitingOnline
                  ? "Checking Band Online Status..."
                  : "Continue to Calibration"}
              </button>
            )}

            {!bleDone && (
              <Link href="/pairing-failed" className="text-link w-full">
                Band not showing up? Troubleshooting guide
              </Link>
            )}
          </>
        )}
      </div>
    </section>
  );
}
