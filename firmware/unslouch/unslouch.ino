// Unslouch unified wireless firmware:
//   - BLE is used ONLY for initial setup / Wi-Fi re-provisioning.
//   - Wi-Fi is used for calibration, LittleFS offline buffering, and 20 Hz telemetry.

#include <Wire.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <time.h>
#include <LittleFS.h>
#include <esp_system.h>
#include <math.h>

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#include <WebSocketsClient.h>

// Live posture thresholds (degrees away from calibrated upright baseline)
const float LIVE_FWD_SLOUCH_DEG = 15.0f;   // positive = leaning forward
const float LIVE_SIDE_LEAN_DEG = 12.0f;    // absolute left/right lean
const float LIVE_EMA_ALPHA = 0.2f;         // smooths 20 Hz jitter before checking threshold
const uint32_t LIVE_STATUS_INTERVAL_MS = 1000; // backend enforces >= 750 ms throttle

// ---------- device & backend configuration ----------
// Match the serial number provisioned in the backend database (provision-device.js).
const char* DEVICE_SERIAL_NUMBER = "UNSLOUCH-001";

// Optional local Proof-of-Possession PIN matching QR / provision-device.js.
// Leave "" in dev to skip local PIN comparison, or set to require matching setupCode over BLE.
const char* DEVICE_SETUP_PIN = "";
const int BLE_MAX_PIN_ATTEMPTS = 5;
const char* FIRMWARE_VERSION = "1.1.0";
const char* CALIBRATION_ALGO_VERSION = "unslouch-calib-v1";

// Local backend URL used when not overridden by provisioning.
const char* DEFAULT_API_BASE_URL = "https://unslouch.duckdns.org";

// Physical BOOT button on most ESP32 dev boards (GPIO 0, active LOW) to enter
// Wi-Fi change / re-provisioning mode.
const int REPROVISION_BTN_PIN = 0;
const uint32_t REPROVISION_HOLD_MS = 3000;
// ----------------------------------------------------

// ---------- BLE GATT UUIDs (provisioning only) ----------
#define BLE_SERVICE_UUID            "7d2c1001-5b1e-4f6a-9c3d-2e8f1a4b6c90"
#define BLE_CHAR_DEVICE_INFO_UUID   "7d2c1002-5b1e-4f6a-9c3d-2e8f1a4b6c90"
#define BLE_CHAR_PROVISION_UUID     "7d2c1003-5b1e-4f6a-9c3d-2e8f1a4b6c90"
#define BLE_CHAR_STATUS_NOTIFY_UUID "7d2c1004-5b1e-4f6a-9c3d-2e8f1a4b6c90"
// --------------------------------------------------------

Preferences preferences;

String wifiSsid;
String wifiPassword;
String deviceId;
String deviceSecret;
String apiBaseUrl;
String pendingClaimToken;

const uint8_t MPU_ADDR = 0x68;        // sensor I2C address (AD0 to GND)
const uint32_t SAMPLE_MS = 50;        // 50 ms between readings = exactly 20 Hz
const int BATCH_SIZE = 100;           // send every 100 readings = every 5 seconds
const int MAX_QUEUED_BATCHES = 20;

const uint32_t UPLOAD_RETRY_MS = 5000;
const uint32_t SESSION_POLL_MS = 2000;
const uint32_t CALIBRATION_POLL_MS = 3000;
const uint32_t CALIBRATION_RETRY_COOLDOWN_MS = 3000;
const uint32_t CLOCK_RETRY_MS = 30000;

const int MAX_CALIBRATION_SAMPLES = 1000;
const float CALIB_MAX_STD_DEV_DEG = 3.0f;

struct SensorSample {
  uint32_t offsetMs;
  float ax;
  float ay;
  float az;
  float gx;
  float gy;
  float gz;
};

struct ActiveSessionInfo {
  String sessionId;
  String status;
  bool finishRequested;
  String calibrationId;
  float baselinePitch;
  float baselineRoll;
  bool hasCalibration;
};

WebSocketsClient wsClient;
bool wsConnected = false;
bool wsStarted = false;
float smoothedFwdLean = 0.0f;
float smoothedSideLean = 0.0f;
bool liveFilterInitialized = false;
uint32_t lastLiveStatusSentAt = 0;

enum CalibrationState {
  CALIB_IDLE,
  CALIB_COLLECTING,
  CALIB_SUBMITTING,
  CALIB_FAILED
};

struct CalibrationCommand {
  String commandId;
  int sampleCount;
  int samplingRateHz;
  String requiredPose;
};

// Telemetry state
SensorSample batch[BATCH_SIZE];
uint32_t batchStartedAt = 0;
uint32_t lastUploadAttemptAt = 0;
String currentBatchId = "";
String currentBatchStartedAt = "";
int batchCount = 0;
uint32_t nextSample = 0;
int queuedBatchCountCache = 0;

// Calibration state (isolated from telemetry batch RAM buffer; uses Welford's
// online algorithm so zero sample array is needed in DRAM)
CalibrationState calibrationState = CALIB_IDLE;
CalibrationCommand pendingCalibration;
int calibSamplesCollected = 0;
double calibMeanPitch = 0.0;
double calibM2Pitch = 0.0;
double calibMeanRoll = 0.0;
double calibM2Roll = 0.0;
uint32_t calibNextSampleUs = 0;
uint32_t calibIntervalUs = 20000;
uint32_t lastCalibrationPollAt = 0;
uint32_t calibrationFailedAt = 0;

// BLE provisioning state
bool provisioningMode = false;
bool bleClientConnected = false;
int blePinFailedAttempts = 0;
int consecutiveAuthFailures = 0;
volatile bool blePayloadPending = false;
String bleIncomingPayload = "";
BLEServer* bleServer = nullptr;
BLECharacteristic* deviceInfoChar = nullptr;
BLECharacteristic* provisionWriteChar = nullptr;
BLECharacteristic* statusNotifyChar = nullptr;

// Forward declarations
void startBleProvisioning();
void stopBleProvisioning();
void updateDeviceInfoCharacteristic();
void notifyBleStatus(const String& status, const String& code = "", const String& message = "");

void writeReg(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(value);
  Wire.endTransmission();
}

bool readMpuSample(
  float& ax, float& ay, float& az,
  float& gx, float& gy, float& gz
) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  Wire.endTransmission(false);
  const uint8_t received = Wire.requestFrom(MPU_ADDR, (uint8_t)14);

  if (received != 14) {
    return false;
  }

  int16_t raw[7];
  for (int i = 0; i < 7; i++) {
    raw[i] = (Wire.read() << 8) | Wire.read();
  }

  // Accelerometer in g (+-8 g), Gyroscope in deg/s (+-500 deg/s)
  ax = raw[0] / 4096.0f;
  ay = raw[1] / 4096.0f;
  az = raw[2] / 4096.0f;
  gx = raw[4] / 65.5f;
  gy = raw[5] / 65.5f;
  gz = raw[6] / 65.5f;

  return true;
}

bool hasStoredCredentials() {
  return wifiSsid.length() > 0 &&
         deviceId.length() > 0 &&
         deviceSecret.length() > 0;
}

void loadStoredConfig() {
  preferences.begin("unslouch", true);
  wifiSsid = preferences.getString("wifiSsid", "");
  wifiPassword = preferences.getString("wifiPass", "");
  deviceId = preferences.getString("deviceId", "");
  deviceSecret = preferences.getString("deviceSecret", "");
  apiBaseUrl = preferences.getString("apiBaseUrl", DEFAULT_API_BASE_URL);
  pendingClaimToken = preferences.getString("claimToken", "");
  preferences.end();

  if (apiBaseUrl.length() == 0) {
    apiBaseUrl = DEFAULT_API_BASE_URL;
  }
}

void saveActiveProvisioning(
  const String& nextSsid,
  const String& nextPass,
  const String& nextDeviceId,
  const String& nextDeviceSecret,
  const String& nextApiBaseUrl
) {
  preferences.begin("unslouch", false);
  preferences.putString("wifiSsid", nextSsid);
  preferences.putString("wifiPass", nextPass);
  preferences.putString("deviceId", nextDeviceId);
  preferences.putString("deviceSecret", nextDeviceSecret);
  preferences.remove("claimToken");
  if (nextApiBaseUrl.length() > 0) {
    preferences.putString("apiBaseUrl", nextApiBaseUrl);
  }
  preferences.end();

  wifiSsid = nextSsid;
  wifiPassword = nextPass;
  deviceId = nextDeviceId;
  deviceSecret = nextDeviceSecret;
  pendingClaimToken = "";
  if (nextApiBaseUrl.length() > 0) {
    apiBaseUrl = nextApiBaseUrl;
  }
}

void savePendingClaimProvisioning(
  const String& nextSsid,
  const String& nextPass,
  const String& nextClaimToken,
  const String& nextApiBaseUrl
) {
  preferences.begin("unslouch", false);
  preferences.putString("wifiSsid", nextSsid);
  preferences.putString("wifiPass", nextPass);
  preferences.putString("claimToken", nextClaimToken);
  preferences.remove("deviceId");
  preferences.remove("deviceSecret");
  if (nextApiBaseUrl.length() > 0) {
    preferences.putString("apiBaseUrl", nextApiBaseUrl);
  }
  preferences.end();

  wifiSsid = nextSsid;
  wifiPassword = nextPass;
  pendingClaimToken = nextClaimToken;
  deviceId = "";
  deviceSecret = "";
  if (nextApiBaseUrl.length() > 0) {
    apiBaseUrl = nextApiBaseUrl;
  }
}

void clearPendingClaimToken() {
  preferences.begin("unslouch", false);
  preferences.remove("claimToken");
  preferences.end();
  pendingClaimToken = "";
}

bool connectWiFiWith(const String& ssid, const String& pass, uint32_t timeoutMs = 15000) {
  if (ssid.length() == 0) {
    return false;
  }

  if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == ssid) {
    return true;
  }

  // Do not start a blocking Wi-Fi attempt while the user is holding BOOT to re-provision.
  if (!provisioningMode && digitalRead(REPROVISION_BTN_PIN) == LOW) {
    return false;
  }

  WiFi.disconnect(true);
  delay(100);
  WiFi.mode(WIFI_STA);

  Serial.printf("Connecting to Wi-Fi SSID '%s'", ssid.c_str());
  WiFi.begin(ssid.c_str(), pass.c_str());

  const uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < timeoutMs) {
    if (!provisioningMode && digitalRead(REPROVISION_BTN_PIN) == LOW) {
      Serial.println("\nWi-Fi connect interrupted by BOOT button.");
      return false;
    }
    delay(100);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\nConnected, ESP32 IP: ");
    Serial.println(WiFi.localIP());
    return true;
  }

  Serial.println("\nWi-Fi connection failed.");
  return false;
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }
  connectWiFiWith(wifiSsid, wifiPassword, 15000);
}

String deviceAuthorizationHeaderFor(const String& id, const String& secret) {
  return "Device " + id + "." + secret;
}

String deviceAuthorizationHeader() {
  return deviceAuthorizationHeaderFor(deviceId, deviceSecret);
}

bool beginApiHttp(
  HTTPClient& http,
  WiFiClient& plainClient,
  WiFiClientSecure& secureClient,
  const String& url
) {
  if (url.startsWith("https://")) {
    secureClient.setInsecure();
    return http.begin(secureClient, url);
  }
  return http.begin(plainClient, url);
}

bool verifyBackendDeviceAuth(
  const String& baseUrl,
  const String& id,
  const String& secret
) {
  if (WiFi.status() != WL_CONNECTED || id.length() == 0 || secret.length() == 0) {
    return false;
  }

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  if (!beginApiHttp(http, plainClient, secureClient, baseUrl + "/api/device/me")) {
    Serial.println("Failed to initialize HTTP client for verifyBackendDeviceAuth.");
    return false;
  }
  http.addHeader("Authorization", deviceAuthorizationHeaderFor(id, secret));
  http.setTimeout(10000);

  const int statusCode = http.GET();
  const String responseBody = http.getString();
  http.end();

  Serial.printf("Verify device auth (%s) -> HTTP %d\n", id.c_str(), statusCode);
  if (statusCode < 0) {
    Serial.printf("HTTP transport error: %s\n", http.errorToString(statusCode).c_str());
  }

  if (statusCode != 200) {
    Serial.println(responseBody);
    return false;
  }

  return true;
}

bool claimDeviceWithBackend(
  const String& baseUrl,
  const String& serial,
  const String& claimToken,
  String& outDeviceId,
  String& outDeviceSecret,
  String& outErrorMessage
) {
  outDeviceId = "";
  outDeviceSecret = "";
  outErrorMessage = "";

  if (WiFi.status() != WL_CONNECTED || serial.length() == 0 || claimToken.length() == 0) {
    outErrorMessage = "Wi-Fi or claim token unavailable.";
    return false;
  }

  DynamicJsonDocument reqDoc(384);
  reqDoc["serialNumber"] = serial;
  reqDoc["claimToken"] = claimToken;
  reqDoc["firmwareVersion"] = FIRMWARE_VERSION;

  String reqBody;
  serializeJson(reqDoc, reqBody);

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  if (!beginApiHttp(http, plainClient, secureClient, baseUrl + "/api/device/claim")) {
    outErrorMessage = "Failed to initialize HTTPS/HTTP client (" + baseUrl + ").";
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(15000);

  const int statusCode = http.POST(reqBody);
  const String responseBody = http.getString();
  http.end();

  Serial.printf("Claim device (%s) -> HTTP %d\n", serial.c_str(), statusCode);
  if (statusCode < 0) {
    Serial.printf("HTTP transport error: %s\n", http.errorToString(statusCode).c_str());
  }

  DynamicJsonDocument resDoc(1024);
  const DeserializationError parseErr = deserializeJson(resDoc, responseBody);

  if (statusCode != 200 && statusCode != 201) {
    Serial.println(responseBody);
    if (!parseErr && !resDoc["message"].isNull()) {
      outErrorMessage = resDoc["message"].as<String>();
    } else if (statusCode < 0) {
      outErrorMessage = "Could not reach backend (" + baseUrl + ").";
    } else {
      outErrorMessage = "Backend claim failed (HTTP " + String(statusCode) + ").";
    }
    return false;
  }

  if (parseErr) {
    outErrorMessage = "Could not parse backend claim response.";
    return false;
  }

  outDeviceId = resDoc["data"]["credential"]["deviceId"] | "";
  outDeviceSecret = resDoc["data"]["credential"]["secret"] | "";
  outDeviceId.trim();
  outDeviceSecret.trim();

  if (outDeviceId.length() == 0 || outDeviceSecret.length() == 0) {
    outErrorMessage = "Backend claim response omitted device credential.";
    return false;
  }

  return true;
}

// ---------- BLE Provisioning Callbacks & Helpers ----------
class ProvisionServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* server) override {
    bleClientConnected = true;
    Serial.println("BLE client connected for provisioning.");
  }

  void onDisconnect(BLEServer* server) override {
    bleClientConnected = false;
    Serial.println("BLE client disconnected.");
    if (provisioningMode) {
      BLEDevice::startAdvertising();
      Serial.println("BLE advertising restarted.");
    }
  }
};

class ProvisionWriteCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* characteristic) override {
    if (blePayloadPending) {
      return;
    }
    // Using .c_str() works across both ESP32 Arduino Core 2.x and 3.x.
    String value = String(characteristic->getValue().c_str());
    value.trim();
    if (value.length() > 0) {
      bleIncomingPayload = value;
      blePayloadPending = true;
    }
  }
};

void updateDeviceInfoCharacteristic() {
  if (deviceInfoChar == nullptr) {
    return;
  }

  DynamicJsonDocument doc(256);
  doc["serialNumber"] = DEVICE_SERIAL_NUMBER;
  doc["provisioned"] = hasStoredCredentials();
  doc["deviceId"] = deviceId;
  doc["firmwareVersion"] = FIRMWARE_VERSION;
  doc["popRequired"] = String(DEVICE_SETUP_PIN).length() > 0;
  doc["mode"] = provisioningMode ? "PROVISIONING" : "NORMAL";

  String json;
  serializeJson(doc, json);
  deviceInfoChar->setValue((uint8_t*)json.c_str(), json.length());
}

void notifyBleStatus(const String& status, const String& code, const String& message) {
  if (statusNotifyChar == nullptr) {
    return;
  }

  DynamicJsonDocument doc(384);
  doc["status"] = status;
  if (code.length() > 0) doc["code"] = code;
  if (message.length() > 0) doc["message"] = message;
  if (status == "SUCCESS" && deviceId.length() > 0) {
    doc["deviceId"] = deviceId;
  }

  String json;
  serializeJson(doc, json);
  statusNotifyChar->setValue((uint8_t*)json.c_str(), json.length());
  if (bleClientConnected) {
    statusNotifyChar->notify();
  }
  Serial.printf("BLE status -> %s\n", json.c_str());
}

void startBleProvisioning() {
  if (provisioningMode) {
    return;
  }

  provisioningMode = true;
  blePinFailedAttempts = 0;
  blePayloadPending = false;
  bleIncomingPayload = "";

  // Stop any WebSocket or Wi-Fi radio activity until new credentials are submitted.
  if (wsStarted) {
    wsClient.disconnect();
    wsStarted = false;
    wsConnected = false;
  }
  WiFi.disconnect(true);

  BLEDevice::init("Unslouch");
  BLEDevice::setMTU(517);

  bleServer = BLEDevice::createServer();
  bleServer->setCallbacks(new ProvisionServerCallbacks());

  BLEService* service = bleServer->createService(BLE_SERVICE_UUID);

  deviceInfoChar = service->createCharacteristic(
    BLE_CHAR_DEVICE_INFO_UUID,
    BLECharacteristic::PROPERTY_READ
  );
  updateDeviceInfoCharacteristic();

  provisionWriteChar = service->createCharacteristic(
    BLE_CHAR_PROVISION_UUID,
    BLECharacteristic::PROPERTY_WRITE
  );
  provisionWriteChar->setCallbacks(new ProvisionWriteCallbacks());

  statusNotifyChar = service->createCharacteristic(
    BLE_CHAR_STATUS_NOTIFY_UUID,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  statusNotifyChar->addDescriptor(new BLE2902());
  notifyBleStatus("READY", "", "Waiting for provisioning payload");

  service->start();

  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(BLE_SERVICE_UUID);
  advertising->setScanResponse(true);
  BLEDevice::startAdvertising();

  Serial.printf(
    "BLE provisioning active. Advertising as 'Unslouch' (serial: %s).\n",
    DEVICE_SERIAL_NUMBER
  );
}

void stopBleProvisioning() {
  if (!provisioningMode) {
    return;
  }
  provisioningMode = false;
  BLEDevice::stopAdvertising();
  BLEDevice::deinit(true);
  bleServer = nullptr;
  deviceInfoChar = nullptr;
  provisionWriteChar = nullptr;
  statusNotifyChar = nullptr;
  Serial.println("BLE provisioning stopped.");
}

void processBleProvisioningPayload() {
  if (!blePayloadPending) {
    return;
  }

  const String rawPayload = bleIncomingPayload;
  bleIncomingPayload = "";
  blePayloadPending = false;

  DynamicJsonDocument doc(1024);
  const DeserializationError err = deserializeJson(doc, rawPayload);
  if (err) {
    notifyBleStatus("ERROR", "INVALID_JSON", "Provisioning payload is not valid JSON.");
    return;
  }

  String payloadSerial = doc["serialNumber"] | "";
  payloadSerial.trim();
  payloadSerial.toUpperCase();

  String expectedSerial = String(DEVICE_SERIAL_NUMBER);
  expectedSerial.trim();
  expectedSerial.toUpperCase();

  if (payloadSerial != expectedSerial) {
    notifyBleStatus("ERROR", "SERIAL_MISMATCH", "Serial number does not match this device.");
    return;
  }

  String expectedPin = String(DEVICE_SETUP_PIN);
  expectedPin.trim();
  if (expectedPin.length() > 0) {
    if (blePinFailedAttempts >= BLE_MAX_PIN_ATTEMPTS) {
      notifyBleStatus("ERROR", "PIN_LOCKED", "Too many invalid setup PIN attempts. Restart provisioning.");
      return;
    }
    String nextSetupPin = doc["setupPin"] | "";
    nextSetupPin.trim();
    if (nextSetupPin != expectedPin) {
      blePinFailedAttempts++;
      notifyBleStatus("ERROR", "INVALID_SETUP_PIN", "Setup PIN did not match this band.");
      return;
    }
    blePinFailedAttempts = 0;
  }

  String nextSsid = doc["wifiSsid"] | "";
  String nextPass = doc["wifiPassword"] | "";
  String nextClaimToken = doc["claimToken"] | "";
  String nextDeviceId = doc["deviceId"] | "";
  String nextDeviceSecret = doc["deviceSecret"] | "";
  String nextApiBaseUrl = doc["apiBaseUrl"] | apiBaseUrl;

  nextSsid.trim();
  nextClaimToken.trim();
  nextDeviceId.trim();
  nextDeviceSecret.trim();
  nextApiBaseUrl.trim();
  if (nextApiBaseUrl.length() == 0) {
    nextApiBaseUrl = apiBaseUrl;
  }

  if (nextSsid.length() == 0) {
    notifyBleStatus("ERROR", "MISSING_FIELDS", "wifiSsid is required.");
    return;
  }

  // In Wi-Fi-change mode on an already-paired device, allow omitting claimToken
  // and keeping existing NVS credentials while switching Wi-Fi networks.
  const bool useClaimFlow = nextClaimToken.length() > 0;
  if (!useClaimFlow) {
    if (nextDeviceId.length() == 0 && nextDeviceSecret.length() == 0 &&
        deviceId.length() > 0 && deviceSecret.length() > 0) {
      nextDeviceId = deviceId;
      nextDeviceSecret = deviceSecret;
    }

    if (nextDeviceId.length() == 0 || nextDeviceSecret.length() == 0) {
      notifyBleStatus(
        "ERROR",
        "MISSING_FIELDS",
        "claimToken (or existing device credentials) and wifiSsid are required."
      );
      return;
    }
  }

  notifyBleStatus("CONNECTING_WIFI", "", "Connecting to Wi-Fi network...");
  if (!connectWiFiWith(nextSsid, nextPass, 15000)) {
    WiFi.disconnect(true);
    notifyBleStatus("ERROR", "WIFI_FAILED", "Could not connect to the specified Wi-Fi network.");
    return;
  }

  // Hand off HTTPS claim/verification to Wi-Fi-only boot mode so BLE frees ~100 KB DRAM
  // before mbedTLS connects to https:// endpoints.
  if (useClaimFlow) {
    notifyBleStatus("CLAIMING", "", "Wi-Fi joined! Restarting to claim band over HTTPS...");
    savePendingClaimProvisioning(nextSsid, nextPass, nextClaimToken, nextApiBaseUrl);
    notifyBleStatus("SUCCESS", "", "Wi-Fi verified! Completing cloud claim...");
  } else {
    saveActiveProvisioning(nextSsid, nextPass, nextDeviceId, nextDeviceSecret, nextApiBaseUrl);
    notifyBleStatus("SUCCESS", "", "Wi-Fi updated! Reconnecting in Wi-Fi mode.");
  }

  delay(600);
  stopBleProvisioning();
  ESP.restart();
}

// ---------- Clock & Batch Helpers ----------
String createBatchId() {
  const uint32_t randomPart = esp_random();
  return "esp32-" + deviceId + "-" + String(millis()) + "-" + String(randomPart, HEX);
}

void configureClock() {
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  struct tm timeInfo;

  for (int attempt = 0; attempt < 20; attempt++) {
    if (getLocalTime(&timeInfo)) {
      Serial.println("Clock synchronized.");
      return;
    }
    delay(500);
  }
  Serial.println("Clock synchronization failed.");
}

String isoTimestampNow() {
  struct tm timeInfo;
  if (!getLocalTime(&timeInfo)) {
    return "";
  }

  char timestamp[30];
  strftime(timestamp, sizeof(timestamp), "%Y-%m-%dT%H:%M:%S.000Z", &timeInfo);
  return String(timestamp);
}

bool ensureClockSynchronized() {
  if (isoTimestampNow().length() > 0) {
    return true;
  }

  static uint32_t lastClockRetryAt = 0;
  if (
    WiFi.status() == WL_CONNECTED &&
    (lastClockRetryAt == 0 || millis() - lastClockRetryAt >= CLOCK_RETRY_MS)
  ) {
    Serial.println("Retrying NTP clock synchronization...");
    lastClockRetryAt = millis();
    configureClock();
  }

  return isoTimestampNow().length() > 0;
}

// ---------- Session & Calibration HTTP Calls ----------
ActiveSessionInfo getActiveSession() {
  ActiveSessionInfo result;
  result.sessionId = "";
  result.status = "";
  result.finishRequested = false;
  result.hasCalibration = false;

  connectWiFi();
  if (WiFi.status() != WL_CONNECTED || !hasStoredCredentials()) {
    return result;
  }

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  if (!beginApiHttp(http, plainClient, secureClient, apiBaseUrl + "/api/device/sessions/active")) {
    return result;
  }
  http.addHeader("Authorization", deviceAuthorizationHeader());
  http.setTimeout(10000);

  const int statusCode = http.GET();
  const String responseBody = http.getString();
  http.end();

  if (statusCode != 200) {
    Serial.printf("Could not retrieve active session -> HTTP %d\n", statusCode);
    Serial.println(responseBody);
    if (statusCode == 401) {
      consecutiveAuthFailures++;
      if (consecutiveAuthFailures >= 2) {
        Serial.println("Device unpaired or credential revoked (HTTP 401 x2). Clearing credentials and restarting into BLE mode...");
        preferences.begin("unslouch", false);
        preferences.clear();
        preferences.end();
        delay(300);
        ESP.restart();
      }
    }
    return result;
  }

  consecutiveAuthFailures = 0;

  DynamicJsonDocument document(2048);
  if (deserializeJson(document, responseBody)) {
    Serial.println("Could not parse active-session response.");
    return result;
  }

  JsonVariant session = document["data"]["session"];
  if (session.isNull()) {
    return result;
  }

  result.sessionId = session["sessionId"].as<String>();
  result.status = session["status"].as<String>();
  result.finishRequested = session["finishRequested"] | false;

  JsonVariant cal = session["calibration"];
  if (!cal.isNull()) {
    result.calibrationId = cal["calibrationId"].as<String>();
    result.baselinePitch = cal["baselinePitch"] | 0.0f;
    result.baselineRoll = cal["baselineRoll"] | 0.0f;
    result.hasCalibration = result.calibrationId.length() > 0;
  } else {
    result.calibrationId = "";
    result.baselinePitch = 0.0f;
    result.baselineRoll = 0.0f;
    result.hasCalibration = false;
  }

  return result;
}

bool getNextCalibrationCommand(CalibrationCommand& outCommand) {
  outCommand.commandId = "";
  outCommand.sampleCount = 0;
  outCommand.samplingRateHz = 0;
  outCommand.requiredPose = "";

  connectWiFi();
  if (WiFi.status() != WL_CONNECTED || !hasStoredCredentials()) {
    return false;
  }

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  if (!beginApiHttp(http, plainClient, secureClient, apiBaseUrl + "/api/device/calibration-requests/next")) {
    return false;
  }
  http.addHeader("Authorization", deviceAuthorizationHeader());
  http.setTimeout(10000);

  const int statusCode = http.GET();
  const String responseBody = http.getString();
  http.end();

  if (statusCode != 200) {
    Serial.printf("Could not check calibration requests -> HTTP %d\n", statusCode);
    Serial.println(responseBody);
    if (statusCode == 401) {
      consecutiveAuthFailures++;
      if (consecutiveAuthFailures >= 2) {
        Serial.println("Device unpaired or credential revoked (HTTP 401 x2). Clearing credentials and restarting into BLE mode...");
        preferences.begin("unslouch", false);
        preferences.clear();
        preferences.end();
        delay(300);
        ESP.restart();
      }
    }
    return false;
  }

  consecutiveAuthFailures = 0;

  DynamicJsonDocument document(1536);
  if (deserializeJson(document, responseBody)) {
    Serial.println("Could not parse calibration-request response.");
    return false;
  }

  JsonVariant command = document["data"]["command"];
  if (command.isNull()) {
    return false;
  }

  outCommand.commandId = command["commandId"].as<String>();
  outCommand.sampleCount = command["sampleCount"] | 300;
  outCommand.samplingRateHz = command["samplingRateHz"] | 50;
  outCommand.requiredPose = command["requiredPose"] | "NEUTRAL_UPRIGHT_STANDING";

  if (outCommand.commandId.length() == 0) {
    return false;
  }

  if (outCommand.sampleCount < 100 || outCommand.sampleCount > MAX_CALIBRATION_SAMPLES) {
    Serial.printf("Unsupported calibration sampleCount: %d\n", outCommand.sampleCount);
    return false;
  }

  if (outCommand.samplingRateHz < 20 || outCommand.samplingRateHz > 200) {
    Serial.printf("Unsupported calibration samplingRateHz: %d\n", outCommand.samplingRateHz);
    return false;
  }

  return true;
}

bool submitCalibrationResult(
  const CalibrationCommand& command,
  float baselinePitch,
  float baselineRoll,
  float pitchStdDev,
  float rollStdDev,
  bool& outPermanentRejection
) {
  outPermanentRejection = false;
  connectWiFi();
  if (WiFi.status() != WL_CONNECTED) {
    return false;
  }

  if (!ensureClockSynchronized()) {
    Serial.println("Cannot submit calibration: NTP clock unavailable.");
    return false;
  }

  DynamicJsonDocument document(512);
  document["commandId"] = command.commandId;
  document["baselinePitch"] = baselinePitch;
  document["baselineRoll"] = baselineRoll;
  document["sampleCount"] = command.sampleCount;
  document["samplingRateHz"] = command.samplingRateHz;
  document["pitchStdDev"] = pitchStdDev;
  document["rollStdDev"] = rollStdDev;
  document["algorithmVersion"] = CALIBRATION_ALGO_VERSION;
  document["capturedAt"] = isoTimestampNow();

  String body;
  serializeJson(document, body);

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  if (!beginApiHttp(http, plainClient, secureClient, apiBaseUrl + "/api/device/calibrations")) {
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", deviceAuthorizationHeader());
  http.setTimeout(10000);

  const int statusCode = http.POST(body);
  const String responseBody = http.getString();
  http.end();

  Serial.printf("Submit calibration %s -> HTTP %d\n", command.commandId.c_str(), statusCode);

  if (statusCode == 200 || statusCode == 201) {
    return true;
  }

  if (statusCode >= 400 && statusCode < 500) {
    outPermanentRejection = true;
  }

  Serial.println(responseBody);
  return false;
}

void reportCalibrationFailure(const String& commandId) {
  if (commandId.length() == 0) {
    return;
  }
  connectWiFi();
  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  if (!beginApiHttp(http, plainClient, secureClient, apiBaseUrl + "/api/device/calibration-requests/" + commandId + "/fail")) {
    return;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", deviceAuthorizationHeader());
  http.setTimeout(5000);
  const int statusCode = http.POST("{}");
  http.end();
  Serial.printf("Reported calibration failure %s -> HTTP %d\n", commandId.c_str(), statusCode);
}

void updateWelford(double value, int count, double& mean, double& m2) {
  const double delta = value - mean;
  mean += delta / count;
  const double delta2 = value - mean;
  m2 += delta * delta2;
}

void handleCalibrationStep() {
  if (calibrationState == CALIB_COLLECTING) {
    if ((int32_t)(micros() - calibNextSampleUs) < 0) {
      return;
    }
    calibNextSampleUs += calibIntervalUs;

    float ax, ay, az, gx, gy, gz;
    if (!readMpuSample(ax, ay, az, gx, gy, gz)) {
      Serial.println("Calibration aborted: MPU6050 read failed.");
      reportCalibrationFailure(pendingCalibration.commandId);
      pendingCalibration.commandId = "";
      calibrationState = CALIB_FAILED;
      calibrationFailedAt = millis();
      return;
    }

    // Matches ml/code/features.py (+X points up the spine)
    const double pitch = atan2((double)-az, (double)ax) * (180.0 / PI); // fwd_lean
    const double roll  = atan2((double)ay,  (double)ax) * (180.0 / PI); // side_lean

    calibSamplesCollected++;
    updateWelford(pitch, calibSamplesCollected, calibMeanPitch, calibM2Pitch);
    updateWelford(roll, calibSamplesCollected, calibMeanRoll, calibM2Roll);

    if (calibSamplesCollected < pendingCalibration.sampleCount) {
      return;
    }

    const float baselinePitch = (float)calibMeanPitch;
    const float baselineRoll = (float)calibMeanRoll;
    const float pitchStdDev = (calibSamplesCollected > 1)
      ? (float)sqrt(calibM2Pitch / (calibSamplesCollected - 1))
      : 0.0f;
    const float rollStdDev = (calibSamplesCollected > 1)
      ? (float)sqrt(calibM2Roll / (calibSamplesCollected - 1))
      : 0.0f;

    Serial.printf(
      "Calibration stats -> pitch=%.2f (sd=%.2f), roll=%.2f (sd=%.2f)\n",
      baselinePitch, pitchStdDev, baselineRoll, rollStdDev
    );

    if (
      isnan(baselinePitch) || isnan(baselineRoll) ||
      isnan(pitchStdDev) || isnan(rollStdDev) ||
      pitchStdDev > CALIB_MAX_STD_DEV_DEG ||
      rollStdDev > CALIB_MAX_STD_DEV_DEG
    ) {
      Serial.println("Calibration rejected locally: movement was excessive. Hold still and retry.");
      reportCalibrationFailure(pendingCalibration.commandId);
      pendingCalibration.commandId = "";
      calibrationState = CALIB_FAILED;
      calibrationFailedAt = millis();
      return;
    }

    calibrationState = CALIB_SUBMITTING;
    bool permanentRejection = false;
    const bool accepted = submitCalibrationResult(
      pendingCalibration,
      baselinePitch,
      baselineRoll,
      pitchStdDev,
      rollStdDev,
      permanentRejection
    );

    if (accepted) {
      Serial.println("Calibration stored and activated on backend.");
      pendingCalibration.commandId = "";
      calibrationState = CALIB_IDLE;
    } else {
      Serial.println("Calibration submission failed.");
      if (permanentRejection) {
        reportCalibrationFailure(pendingCalibration.commandId);
      }
      pendingCalibration.commandId = "";
      calibrationState = CALIB_FAILED;
      calibrationFailedAt = millis();
    }

    nextSample = millis();
    return;
  }

  if (calibrationState == CALIB_FAILED) {
    if (millis() - calibrationFailedAt >= CALIBRATION_RETRY_COOLDOWN_MS) {
      pendingCalibration.commandId = "";
      calibrationState = CALIB_IDLE;
    }
  }
}

// ---------- LittleFS Offline Queue ----------
String batchFilePath(const String& batchId) {
  return "/batch-" + batchId + ".json";
}

String normalizedFilePath(File& file) {
  String path = file.name();
  if (!path.startsWith("/")) {
    path = "/" + path;
  }
  return path;
}

bool isQueuedBatchFile(const String& path) {
  return path.startsWith("/batch-") && path.endsWith(".json");
}

int queuedBatchCount() {
  File root = LittleFS.open("/");
  if (!root || !root.isDirectory()) {
    return 0;
  }

  int count = 0;
  File file = root.openNextFile();
  while (file) {
    const String path = normalizedFilePath(file);
    if (!file.isDirectory() && isQueuedBatchFile(path)) {
      count++;
    }
    file = root.openNextFile();
  }
  return count;
}

bool hasQueuedBatches() {
  return queuedBatchCountCache > 0;
}

bool queueCurrentBatch(const String& sessionId) {
  if (batchCount == 0) {
    return true;
  }

  if (queuedBatchCountCache >= MAX_QUEUED_BATCHES) {
    Serial.println("Offline queue is full. Sampling is paused.");
    return false;
  }

  DynamicJsonDocument document(24576);
  document["sessionId"] = sessionId;
  document["batchId"] = currentBatchId;
  document["samplingRateHz"] = 20;
  document["startedAt"] = currentBatchStartedAt;

  JsonArray samples = document.createNestedArray("samples");
  for (int index = 0; index < batchCount; index++) {
    JsonObject sample = samples.createNestedObject();
    sample["index"] = index;
    sample["offsetMs"] = batch[index].offsetMs;
    sample["ax"] = batch[index].ax;
    sample["ay"] = batch[index].ay;
    sample["az"] = batch[index].az;
    sample["gx"] = batch[index].gx;
    sample["gy"] = batch[index].gy;
    sample["gz"] = batch[index].gz;
  }

  const String finalPath = batchFilePath(currentBatchId);
  const String temporaryPath = finalPath + ".tmp";
  LittleFS.remove(temporaryPath);

  File file = LittleFS.open(temporaryPath, FILE_WRITE);
  if (!file) {
    Serial.printf("Could not create offline batch file: %s\n", temporaryPath.c_str());
    Serial.printf(
      "LittleFS usage: %u / %u bytes\n",
      (unsigned int)LittleFS.usedBytes(),
      (unsigned int)LittleFS.totalBytes()
    );
    return false;
  }

  serializeJson(document, file);
  file.close();

  if (LittleFS.exists(finalPath)) {
    Serial.println("Refusing to overwrite an existing queued batch.");
    LittleFS.remove(temporaryPath);
    return false;
  }

  if (!LittleFS.rename(temporaryPath, finalPath)) {
    Serial.println("Could not finalize offline batch file.");
    return false;
  }

  Serial.printf("Saved batch %s to flash.\n", currentBatchId.c_str());
  queuedBatchCountCache++;
  batchCount = 0;
  currentBatchId = "";
  currentBatchStartedAt = "";
  return true;
}

bool uploadOneQueuedBatch() {
  connectWiFi();
  if (WiFi.status() != WL_CONNECTED) {
    return false;
  }

  File root = LittleFS.open("/");
  if (!root) {
    return false;
  }

  File file = root.openNextFile();
  while (file) {
    const String path = normalizedFilePath(file);
    if (!file.isDirectory() && isQueuedBatchFile(path)) {
      const String body = file.readString();
      file.close();

      WiFiClient plainClient;
      WiFiClientSecure secureClient;
      HTTPClient http;
      if (!beginApiHttp(http, plainClient, secureClient, apiBaseUrl + "/api/telemetry/batches")) {
        return false;
      }
      http.addHeader("Content-Type", "application/json");
      http.addHeader("Authorization", deviceAuthorizationHeader());
      http.setTimeout(10000);

      const int statusCode = http.POST(body);
      const String responseBody = http.getString();
      http.end();

      Serial.printf("Queued batch %s -> HTTP %d\n", path.c_str(), statusCode);

      if (statusCode == 200 || statusCode == 201) {
        if (LittleFS.remove(path) && queuedBatchCountCache > 0) {
          queuedBatchCountCache--;
        }
        return true;
      }

      Serial.println(responseBody);
      if (statusCode == 400 || statusCode == 404 || statusCode == 409) {
        Serial.printf("Discarding permanently rejected batch %s (HTTP %d).\n", path.c_str(), statusCode);
        if (LittleFS.remove(path) && queuedBatchCountCache > 0) {
          queuedBatchCountCache--;
        }
      }
      return false;
    }
    file = root.openNextFile();
  }

  queuedBatchCountCache = 0;
  return true;
}

bool finalizeSession(const String& sessionId) {
  connectWiFi();
  if (WiFi.status() != WL_CONNECTED) {
    return false;
  }

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  const String url = apiBaseUrl + "/api/device/sessions/" + sessionId + "/finalize";
  if (!beginApiHttp(http, plainClient, secureClient, url)) {
    return false;
  }
  http.addHeader("Authorization", deviceAuthorizationHeader());
  http.setTimeout(10000);

  const int statusCode = http.POST("");
  const String responseBody = http.getString();
  http.end();

  Serial.printf("Finalize session %s -> HTTP %d\n", sessionId.c_str(), statusCode);

  if (statusCode == 200) {
    return true;
  }

  Serial.println(responseBody);
  return false;
}

// ---------- Re-provisioning Trigger Checks ----------
bool checkReprovisionTrigger(bool canEnterNow) {
  static uint32_t btnPressedAt = 0;

  // 1. Physical BOOT button hold (GPIO 0 LOW for 3 seconds)
  if (digitalRead(REPROVISION_BTN_PIN) == LOW) {
    if (btnPressedAt == 0) {
      btnPressedAt = millis();
    } else if (canEnterNow && millis() - btnPressedAt >= REPROVISION_HOLD_MS) {
      btnPressedAt = 0;
      Serial.println("Re-provisioning triggered via BOOT button.");
      return true;
    }
  } else {
    btnPressedAt = 0;
  }

  // 2. Non-blocking Serial Monitor command reader (never blocks 20 Hz / 50 Hz sampling)
  static String serialLineBuf = "";
  while (Serial.available() > 0) {
    const char c = (char)Serial.read();
    if (c == '\r') {
      continue;
    }
    if (c != '\n') {
      if (serialLineBuf.length() < 64) {
        serialLineBuf += c;
      }
      continue;
    }

    String cmd = serialLineBuf;
    serialLineBuf = "";
    cmd.trim();
    cmd.toUpperCase();

    if (cmd == "STATUS") {
      Serial.printf(
        "Status -> serial=%s, provisioned=%s, deviceId=%s, api=%s, wifi=%d, calibState=%d, queued=%d\n",
        DEVICE_SERIAL_NUMBER,
        hasStoredCredentials() ? "yes" : "no",
        deviceId.c_str(),
        apiBaseUrl.c_str(),
        (int)WiFi.status(),
        (int)calibrationState,
        queuedBatchCountCache
      );
    } else if ((cmd == "REPROVISION" || cmd == "BLE") && canEnterNow) {
      Serial.println("Re-provisioning triggered via Serial.");
      return true;
    } else if (cmd == "CLEAR_CREDS" && canEnterNow) {
      preferences.begin("unslouch", false);
      preferences.clear();
      preferences.end();
      Serial.println("Credentials cleared. Restarting into BLE provisioning...");
      delay(200);
      ESP.restart();
    }
  }

  return false;
}

void parseApiHostAndPort(const String& url, String& outHost, uint16_t& outPort) {
  String clean = url;
  clean.replace("http://", "");
  clean.replace("https://", "");
  int slashIdx = clean.indexOf('/');
  if (slashIdx >= 0) clean = clean.substring(0, slashIdx);

  int colonIdx = clean.indexOf(':');
  if (colonIdx >= 0) {
    outHost = clean.substring(0, colonIdx);
    outPort = (uint16_t)clean.substring(colonIdx + 1).toInt();
  } else {
    outHost = clean;
    outPort = url.startsWith("https://") ? 443 : 80;
  }
}

void onWsEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_CONNECTED:
      wsConnected = true;
      Serial.println("Device WebSocket connected.");
      break;
    case WStype_DISCONNECTED:
      wsConnected = false;
      Serial.println("Device WebSocket disconnected.");
      break;
    case WStype_TEXT:
      Serial.printf("WS <- %.*s\n", (int)length, (const char*)payload);
      break;
    default:
      break;
  }
}

void ensureDeviceWebSocket() {
  if (wsStarted || WiFi.status() != WL_CONNECTED || !hasStoredCredentials()) {
    return;
  }

  String host;
  uint16_t port = 5001;
  parseApiHostAndPort(apiBaseUrl, host, port);

  String extraHeader = "Authorization: " + deviceAuthorizationHeader();
  wsClient.setExtraHeaders(extraHeader.c_str());

  if (apiBaseUrl.startsWith("https://")) {
    wsClient.beginSSL(host, port, "/ws/device");
  } else {
    wsClient.begin(host, port, "/ws/device");
  }

  wsClient.onEvent(onWsEvent);
  wsClient.setReconnectInterval(3000);
  wsClient.enableHeartbeat(15000, 3000, 2); // detects half-open/dead sockets
  wsStarted = true;
}

float clampDeviation(float deg) {
  if (deg > 90.0f) return 90.0f;
  if (deg < -90.0f) return -90.0f;
  return deg;
}

void updateAndSendLivePosture(const ActiveSessionInfo& session, float ax, float ay, float az) {
  static String lastLiveSessionId = "";
  if (session.sessionId != lastLiveSessionId) {
    lastLiveSessionId = session.sessionId;
    liveFilterInitialized = false;
    lastLiveStatusSentAt = 0;
  }

  const float fwdLean = atan2f(-az, ax) * (180.0f / PI);
  const float sideLean = atan2f(ay, ax) * (180.0f / PI);

  if (!liveFilterInitialized) {
    smoothedFwdLean = fwdLean;
    smoothedSideLean = sideLean;
    liveFilterInitialized = true;
  } else {
    smoothedFwdLean = LIVE_EMA_ALPHA * fwdLean + (1.0f - LIVE_EMA_ALPHA) * smoothedFwdLean;
    smoothedSideLean = LIVE_EMA_ALPHA * sideLean + (1.0f - LIVE_EMA_ALPHA) * smoothedSideLean;
  }

  if (!wsConnected || !session.hasCalibration || millis() - lastLiveStatusSentAt < LIVE_STATUS_INTERVAL_MS) {
    return;
  }

  const String observedAt = isoTimestampNow();
  if (observedAt.length() == 0) {
    return;
  }

  lastLiveStatusSentAt = millis();

  const float pitchDev = clampDeviation(smoothedFwdLean - session.baselinePitch);
  const float rollDev = clampDeviation(smoothedSideLean - session.baselineRoll);
  const bool isUnfavorable =
    (pitchDev >= LIVE_FWD_SLOUCH_DEG) || (fabsf(rollDev) >= LIVE_SIDE_LEAN_DEG);

  DynamicJsonDocument doc(384);
  doc["type"] = "posture_status";
  doc["sessionId"] = session.sessionId;
  doc["calibrationId"] = session.calibrationId;
  doc["status"] = isUnfavorable ? "UNFAVORABLE" : "NEUTRAL";
  doc["pitchDeviation"] = roundf(pitchDev * 10.0f) / 10.0f;
  doc["rollDeviation"] = roundf(rollDev * 10.0f) / 10.0f;
  doc["observedAt"] = observedAt;

  String json;
  serializeJson(doc, json);
  wsClient.sendTXT(json);
}


void setup() {
  Serial.begin(115200);
  Serial.setTimeout(10);
  pinMode(REPROVISION_BTN_PIN, INPUT_PULLUP);

  if (!LittleFS.begin(true)) {
    Serial.println("LittleFS mount failed.");
  } else {
    queuedBatchCountCache = queuedBatchCount();
    Serial.printf("LittleFS mounted. Pending batches: %d\n", queuedBatchCountCache);
  }

  Wire.begin(25, 26);                   // SDA = GPIO25, SCL = GPIO26
  writeReg(0x6B, 0x00);                 // wake the sensor
  writeReg(0x1C, 0x10);                 // accelerometer range +-8 g
  writeReg(0x1B, 0x08);                 // gyroscope range +-500 deg/s

  loadStoredConfig();

  // Complete a queued cloud claim after rebooting out of BLE mode so mbedTLS
  // has full Wi-Fi-only heap (~150+ KB) for HTTPS requests.
  if (!hasStoredCredentials() && pendingClaimToken.length() > 0 && wifiSsid.length() > 0) {
    Serial.println("Completing pending cloud claim in Wi-Fi-only mode...");
    WiFi.mode(WIFI_STA);
    connectWiFi();

    if (WiFi.status() == WL_CONNECTED) {
      Serial.printf("Free heap before backend claim: %u bytes\n", ESP.getFreeHeap());
      String claimedId;
      String claimedSecret;
      String claimErr;
      bool claimed = false;
      for (int attempt = 1; attempt <= 3 && !claimed; attempt++) {
        claimed = claimDeviceWithBackend(
          apiBaseUrl,
          DEVICE_SERIAL_NUMBER,
          pendingClaimToken,
          claimedId,
          claimedSecret,
          claimErr
        );
        if (!claimed && attempt < 3) {
          delay(1000);
        }
      }

      if (claimed) {
        saveActiveProvisioning(wifiSsid, wifiPassword, claimedId, claimedSecret, apiBaseUrl);
        Serial.printf("Device claimed! deviceId=%s\n", deviceId.c_str());
      } else {
        Serial.printf("Pending cloud claim failed: %s\n", claimErr.c_str());
        clearPendingClaimToken();
      }
    } else {
      Serial.println("Wi-Fi reconnect failed during pending claim; returning to BLE provisioning.");
      clearPendingClaimToken();
    }
  }

  // Note: Do not sample GPIO 0 (BOOT) at startup—GPIO 0 is a strapping pin for
  // the ESP32 ROM bootloader. Use the 3-second BOOT hold in loop() instead.
  if (!hasStoredCredentials()) {
    Serial.println("No stored credentials found. Entering BLE provisioning mode.");
    startBleProvisioning();
    return;
  }

  Serial.printf("Loaded credentials for deviceId=%s\n", deviceId.c_str());
  WiFi.mode(WIFI_STA);
  connectWiFi();
  configureClock();
  nextSample = millis();
}

void loop() {
  // BLE provisioning mode: BLE setup only, no telemetry or calibration.
  if (provisioningMode) {
    processBleProvisioningPayload();
    delay(20);
    return;
  }

  if (calibrationState != CALIB_COLLECTING) {
    ensureDeviceWebSocket();
    if (wsStarted) {
      wsClient.loop();
    }
  }

  static ActiveSessionInfo activeSession;
  static uint32_t lastSessionCheckAt = 0;
  static uint32_t lastFinalizeAttemptAt = 0;
  static bool hasPolledSession = false;

  // Do not block re-provisioning on queued LittleFS batches: queued batches stay
  // safe in flash across restart and upload once the new Wi-Fi is provisioned.
  const bool idleForReprovision =
    activeSession.sessionId.length() == 0 &&
    batchCount == 0 &&
    calibrationState == CALIB_IDLE;

  if (checkReprovisionTrigger(idleForReprovision)) {
    startBleProvisioning();
    return;
  }

  // Priority 1a: Flush LittleFS queue first when idle or between batches
  // (before polling sessions or starting calibration).
  if (
    hasQueuedBatches() &&
    batchCount == 0 &&
    activeSession.status != "FINISHING" &&
    !activeSession.finishRequested
  ) {
    if (millis() - lastUploadAttemptAt >= UPLOAD_RETRY_MS) {
      lastUploadAttemptAt = millis();
      if (uploadOneQueuedBatch()) {
        nextSample = millis();
      }
    }
    return;
  }

  // Poll active session only between batches and never while calibrating.
  const bool safeToPollSession =
    batchCount == 0 &&
    !hasQueuedBatches() &&
    calibrationState == CALIB_IDLE;

  if (
    safeToPollSession &&
    (!hasPolledSession || millis() - lastSessionCheckAt >= SESSION_POLL_MS)
  ) {
    activeSession = getActiveSession();
    lastSessionCheckAt = millis();
    hasPolledSession = true;
    nextSample = millis();
  }

  // Priority 2: If a tracking session is ACTIVE or FINISHING, handle session work
  // (calibration never runs while an ACTIVE/FINISHING session exists).
  if (activeSession.sessionId.length() > 0) {
    if (activeSession.status == "FINISHING" || activeSession.finishRequested) {
      // 1. Drain any already-queued batches first (also frees flash space)
      if (hasQueuedBatches()) {
        if (millis() - lastUploadAttemptAt >= UPLOAD_RETRY_MS) {
          lastUploadAttemptAt = millis();
          uploadOneQueuedBatch();
        }
        return;
      }

      // 2. Now queue the final partial batch (if any) and upload it on the next cycle
      if (batchCount > 0) {
        if (!queueCurrentBatch(activeSession.sessionId)) {
          Serial.println("Final batch was not saved. Session will not be finalized yet.");
          delay(1000);
        }
        return;
      }

      // 3. Every batch was accepted. Finalize the session once.
      if (millis() - lastFinalizeAttemptAt >= UPLOAD_RETRY_MS) {
        lastFinalizeAttemptAt = millis();
        if (finalizeSession(activeSession.sessionId)) {
          Serial.println("Session finalized. Backend will begin ML analysis.");
          activeSession.sessionId = "";
          liveFilterInitialized = false;
          activeSession.status = "";
          activeSession.finishRequested = false;
        }
      }
      return;
    }

    if (activeSession.status != "ACTIVE") {
      return;
    }

    // Flush queued batches before resuming sampling.
    if (hasQueuedBatches()) {
      if (millis() - lastUploadAttemptAt >= UPLOAD_RETRY_MS) {
        lastUploadAttemptAt = millis();
        if (uploadOneQueuedBatch()) {
          nextSample = millis();
        }
      }
      return;
    }

    // Guard against full RAM batch that could not be saved to LittleFS yet.
    if (batchCount >= BATCH_SIZE) {
      if (queueCurrentBatch(activeSession.sessionId)) {
        lastUploadAttemptAt = millis();
        if (uploadOneQueuedBatch()) {
          nextSample = millis();
        }
      } else {
        Serial.println("Full batch is still waiting to be saved to flash.");
        delay(1000);
      }
      return;
    }

    // Maintain 20 Hz telemetry sampling.
    if ((int32_t)(millis() - nextSample) < 0) {
      return;
    }
    nextSample += SAMPLE_MS;

    float ax, ay, az, gx, gy, gz;
    if (!readMpuSample(ax, ay, az, gx, gy, gz)) {
      Serial.println("MPU6050 read failed or returned incomplete data.");
      nextSample = millis();
      return;
    }

    if (batchCount == 0) {
      batchStartedAt = millis();
      currentBatchId = createBatchId();
      currentBatchStartedAt = isoTimestampNow();

      if (currentBatchStartedAt.length() == 0) {
        Serial.println("Clock is unavailable.");
        ensureClockSynchronized();
        nextSample = millis() + 1000;
        return;
      }
    }

    batch[batchCount].offsetMs = millis() - batchStartedAt;
    batch[batchCount].ax = ax;
    batch[batchCount].ay = ay;
    batch[batchCount].az = az;
    batch[batchCount].gx = gx;
    batch[batchCount].gy = gy;
    batch[batchCount].gz = gz;
    batchCount++;

    updateAndSendLivePosture(activeSession, ax, ay, az);

    if (batchCount >= BATCH_SIZE) {
      if (queueCurrentBatch(activeSession.sessionId)) {
        lastUploadAttemptAt = millis();
        if (uploadOneQueuedBatch()) {
          nextSample = millis();
        }
      }
    }
    return;
  }

  // Priority 3 & 4: No active session exists -> check for calibration command
  // and collect/submit calibration samples.
  if (calibrationState != CALIB_IDLE) {
    handleCalibrationStep();
    return;
  }

  if (millis() - lastCalibrationPollAt >= CALIBRATION_POLL_MS) {
    lastCalibrationPollAt = millis();

    CalibrationCommand cmd;
    if (getNextCalibrationCommand(cmd)) {
      pendingCalibration = cmd;
      calibSamplesCollected = 0;
      calibMeanPitch = 0.0;
      calibM2Pitch = 0.0;
      calibMeanRoll = 0.0;
      calibM2Roll = 0.0;
      calibIntervalUs = (uint32_t)(1000000UL / cmd.samplingRateHz);
      calibNextSampleUs = micros();
      calibrationState = CALIB_COLLECTING;

      Serial.printf(
        "Calibration started: commandId=%s, pose=%s, samples=%d @ %d Hz. Hold upright and still!\n",
        cmd.commandId.c_str(),
        cmd.requiredPose.c_str(),
        cmd.sampleCount,
        cmd.samplingRateHz
      );
      return;
    }

    nextSample = millis();
  }

  // Priority 5: Remain idle until next poll.
}
