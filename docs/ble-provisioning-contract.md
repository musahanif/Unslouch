# Unslouch BLE Provisioning Contract (v1)

BLE is used **only** for initial setup and Wi-Fi re-provisioning. Telemetry, calibration, and session tracking run strictly over Wi-Fi.

## 1. GATT Service & Characteristics

- **Advertised Device Name:** `Unslouch`
- **Service UUID:** `7d2c1001-5b1e-4f6a-9c3d-2e8f1a4b6c90`
- **Minimum negotiated MTU:** `517` (firmware requests `BLEDevice::setMTU(517)`)

| Characteristic | UUID | Properties | Purpose |
| --- | --- | --- | --- |
| Device Info | `7d2c1002-5b1e-4f6a-9c3d-2e8f1a4b6c90` | `READ` | Read device `serialNumber`, `provisioned` flag, `deviceId`, `firmwareVersion`, and `mode`. Never exposes secrets. |
| Provisioning Write | `7d2c1003-5b1e-4f6a-9c3d-2e8f1a4b6c90` | `WRITE` | Receives JSON provisioning payload (Wi-Fi + device credentials). |
| Status Notify | `7d2c1004-5b1e-4f6a-9c3d-2e8f1a4b6c90` | `READ`, `NOTIFY` | Emits JSON progress states and error codes during provisioning. |

## 2. Payloads

### Device Info (`READ`)
```json
{
  "serialNumber": "UNSLOUCH-001",
  "provisioned": false,
  "deviceId": "",
  "firmwareVersion": "1.1.0",
  "mode": "PROVISIONING"
}
```

### Provisioning Write (`WRITE`)
```json
{
  "serialNumber": "UNSLOUCH-001",
  "wifiSsid": "MyNetwork",
  "wifiPassword": "MyPassword",
  "deviceId": "cm...",
  "deviceSecret": "...",
  "apiBaseUrl": "http://192.168.1.10:5001"
}
```
- `apiBaseUrl` is optional (defaults to firmware `DEFAULT_API_BASE_URL`).
- On an already-paired device in Wi-Fi-change mode, `deviceId` and `deviceSecret` may be omitted to keep the existing backend credentials while updating Wi-Fi.

### Status Notify (`NOTIFY` / `READ`)
Progress states:
- `{"status":"READY","message":"Waiting for provisioning payload"}`
- `{"status":"CONNECTING_WIFI","message":"Connecting to Wi-Fi network..."}`
- `{"status":"AUTHENTICATING","message":"Authenticating device with backend..."}`
- `{"status":"SUCCESS","message":"Provisioning complete. Restarting in Wi-Fi mode.","deviceId":"cm..."}`

Error states (`status: "ERROR"`):
- `INVALID_JSON` — malformed JSON payload
- `SERIAL_MISMATCH` — payload `serialNumber` does not match firmware `DEVICE_SERIAL_NUMBER`
- `MISSING_FIELDS` — `wifiSsid`, `deviceId`, or `deviceSecret` missing
- `WIFI_FAILED` — failed to associate with Wi-Fi within 15 s
- `AUTH_FAILED` — `GET /api/device/me` did not return HTTP `200`

## 3. Entering Provisioning Mode & Rollback Safety
- **Automatic:** Boots into BLE provisioning automatically whenever `wifiSsid`, `deviceId`, or `deviceSecret` is missing in NVS (`Preferences` namespace `"unslouch"`).
- **Manual Wi-Fi change:** Hold the `BOOT` button (`GPIO 0` LOW for 3 s while running and not in an active session/calibration) or send `REPROVISION` / `BLE` over Serial. (Do not hold `GPIO 0` during reset/power-on, as it is the ESP32 ROM bootloader strapping pin.)
- **Rollback safety:** Incoming credentials stay in RAM during Wi-Fi association and `GET /api/device/me` verification, and are written to NVS only after both succeed (`200`). On failure, prior active credentials in NVS remain untouched. Upon `SUCCESS`, the ESP32 stops BLE advertising and restarts into Wi-Fi-only mode.
