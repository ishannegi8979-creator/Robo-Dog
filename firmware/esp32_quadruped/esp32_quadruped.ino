/*
 * KINETIC-8 ESP32 Quadruped Controller Firmware
 * --------------------------------------------------------------------------
 * Real WebSocket JSON control server matching the KINETIC-8 React platform.
 * Supports PCA9685 I2C PWM driver (recommended) or direct ESP32 GPIO PWM.
 * Includes physical E-Stop pin, command watchdog, input validation, rate
 * limiting, optional battery ADC divider, and session token auth.
 */

#include <Arduino.h>
#include <WiFi.h>
#include <Wire.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <ArduinoJson.h>
#include <string.h>

#include "config.h"
#include "robot_config.h"
#include "gait_engine.h"

#if SERVO_DRIVER_MODE == DRIVER_PCA9685
  #include <Adafruit_PWMServoDriver.h>
  Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(PCA_I2C_ADDR);
#else
  #include <ESP32Servo.h>
  Servo directServos[NUM_JOINTS];
#endif

AsyncWebServer server(HTTP_PORT);
AsyncWebSocket ws(WS_PATH);

bool driverReady = false;
bool estopActive = false;
bool physicalEstopTriggered = false;
bool torqueReleased = false;
bool manualServoMode = false;

String currentMovement = "stand";
String currentGait = "trot";
float currentSpeed = 50.0f;
float gaitPhase = 0.0f;

float commandedAngles[NUM_JOINTS];
float targetAngles[NUM_JOINTS];

uint32_t lastLoopMs = 0;
uint32_t lastCommandMs = 0;
uint32_t lastTelemetryMs = 0;
uint32_t rateWindowStartMs = 0;
uint16_t rateWindowCount = 0;

// Simple per-client auth table (max 4 concurrent WS clients) with IP cooldown & 5s auth deadline
struct ClientAuth {
  uint32_t id;
  bool authed;
  uint8_t failedAuthAttempts;
  uint32_t connectedAtMs;
  IPAddress remoteIp;
};
ClientAuth clientAuths[4];
static const uint8_t MAX_WS_AUTH_ATTEMPTS = 3;
static const uint32_t WS_AUTH_DEADLINE_MS = 5000;
static const uint32_t IP_COOLDOWN_MS = 60000;

struct IpCooldown {
  IPAddress ip;
  uint32_t blockedUntilMs;
};
IpCooldown ipCooldowns[4];

bool isIpBlocked(IPAddress ip) {
  uint32_t now = millis();
  for (int i = 0; i < 4; i++) {
    if (ipCooldowns[i].blockedUntilMs > now && ipCooldowns[i].ip == ip) {
      return true;
    }
  }
  return false;
}

void blockIpCooldown(IPAddress ip) {
  uint32_t until = millis() + IP_COOLDOWN_MS;
  for (int i = 0; i < 4; i++) {
    if (ipCooldowns[i].blockedUntilMs <= millis() || ipCooldowns[i].ip == ip) {
      ipCooldowns[i].ip = ip;
      ipCooldowns[i].blockedUntilMs = until;
      return;
    }
  }
}

void resetClientAuth(uint32_t id, bool state, IPAddress ip) {
  for (int i = 0; i < 4; i++) {
    if (clientAuths[i].id == id || clientAuths[i].id == 0) {
      clientAuths[i].id = id;
      clientAuths[i].authed = state;
      clientAuths[i].failedAuthAttempts = 0;
      clientAuths[i].connectedAtMs = millis();
      clientAuths[i].remoteIp = ip;
      return;
    }
  }
}

void removeClientAuth(uint32_t id) {
  for (int i = 0; i < 4; i++) {
    if (clientAuths[i].id == id) {
      clientAuths[i].id = 0;
      clientAuths[i].authed = false;
      clientAuths[i].failedAuthAttempts = 0;
      clientAuths[i].connectedAtMs = 0;
    }
  }
}

uint8_t bumpClientAuthFail(uint32_t id, IPAddress& outIp) {
  for (int i = 0; i < 4; i++) {
    if (clientAuths[i].id == id) {
      clientAuths[i].failedAuthAttempts++;
      outIp = clientAuths[i].remoteIp;
      return clientAuths[i].failedAuthAttempts;
    }
  }
  return MAX_WS_AUTH_ATTEMPTS;
}

void enforceAuthDeadlines() {
  if (!REQUIRE_AUTH) return;
  uint32_t now = millis();
  for (int i = 0; i < 4; i++) {
    if (clientAuths[i].id != 0 && !clientAuths[i].authed &&
        (now - clientAuths[i].connectedAtMs) > WS_AUTH_DEADLINE_MS) {
      AsyncWebSocketClient* c = ws.client(clientAuths[i].id);
      if (c) c->close(4001, "Auth deadline exceeded");
      removeClientAuth(clientAuths[i].id);
    }
  }
}

bool constantTimeEquals(const char* a, const char* b) {
  if (!a || !b) return false;
  size_t lenA = strlen(a);
  size_t lenB = strlen(b);
  if (lenA != lenB) return false;
  uint8_t diff = 0;
  for (size_t i = 0; i < lenA; i++) diff |= (uint8_t)(a[i] ^ b[i]);
  return diff == 0;
}

bool isClientAuthed(uint32_t id) {
  if (!REQUIRE_AUTH) return true;
  for (int i = 0; i < 4; i++) {
    if (clientAuths[i].id == id) return clientAuths[i].authed;
  }
  return false;
}

uint16_t angleToPulseUs(float deg) {
  float clamped = clampRangeF(deg, 0.0f, 180.0f);
  return (uint16_t)(SERVO_MIN_PULSE_US + (clamped / 180.0f) * (SERVO_MAX_PULSE_US - SERVO_MIN_PULSE_US));
}

void writeServoHardware(uint8_t idx, float angleDeg) {
  if (!driverReady || torqueReleased) return;
  float safe = clampAngle(JOINTS[idx], angleDeg);
  commandedAngles[idx] = safe;

#if SERVO_DRIVER_MODE == DRIVER_PCA9685
  // PCA9685 12-bit tick conversion at SERVO_PWM_FREQ_HZ (20,000 us period at 50 Hz)
  float us = (float)angleToPulseUs(safe);
  float periodUs = 1000000.0f / (float)SERVO_PWM_FREQ_HZ;
  uint16_t tick = (uint16_t)((us / periodUs) * 4096.0f);
  pwm.setPWM(JOINTS[idx].pcaChannel, 0, tick);
#else
  directServos[idx].writeMicroseconds(angleToPulseUs(safe));
#endif
}

void releaseAllServoTorque() {
  torqueReleased = true;
#if SERVO_DRIVER_MODE == DRIVER_PCA9685
  for (uint8_t i = 0; i < NUM_JOINTS; i++) {
    pwm.setPWM(JOINTS[i].pcaChannel, 0, 0);
  }
#else
  for (uint8_t i = 0; i < NUM_JOINTS; i++) {
    directServos[i].detach();
  }
#endif
}

void reattachDirectServosIfNeeded() {
  torqueReleased = false;
#if SERVO_DRIVER_MODE == DRIVER_DIRECT_GPIO
  for (uint8_t i = 0; i < NUM_JOINTS; i++) {
    if (!directServos[i].attached()) {
      directServos[i].attach(JOINTS[i].gpioPin, SERVO_MIN_PULSE_US, SERVO_MAX_PULSE_US);
    }
  }
#endif
}

bool readPhysicalEstop() {
  int raw = digitalRead(ESTOP_PIN);
  return ESTOP_ACTIVE_LOW ? (raw == LOW) : (raw == HIGH);
}

void sendJsonToClient(AsyncWebSocketClient* client, JsonDocument& doc) {
  if (!client || !client->canSend()) return;
  String out;
  serializeJson(doc, out);
  client->text(out);
}

void sendError(AsyncWebSocketClient* client, const char* code, const char* msg, int seq = -1, const char* forType = nullptr) {
  JsonDocument doc;
  doc["type"] = "error";
  doc["code"] = code;
  doc["message"] = msg;
  if (seq >= 0) doc["seq"] = seq;
  if (forType) doc["forType"] = forType;
  sendJsonToClient(client, doc);
}

void sendAck(AsyncWebSocketClient* client, const char* forType, int seq, const char* joint = nullptr, float angle = NAN, const char* message = "Applied") {
  JsonDocument doc;
  doc["type"] = "ack";
  doc["forType"] = forType;
  if (seq >= 0) doc["seq"] = seq;
  if (joint) doc["joint"] = joint;
  if (!isnan(angle)) doc["angle"] = angle;
  doc["applied"] = true;
  doc["message"] = message;
  sendJsonToClient(client, doc);
}

void broadcastTelemetry() {
  if (ws.count() == 0) return;

  JsonDocument doc;
  doc["type"] = "telemetry";
  doc["source"] = "esp32";
  doc["uptimeMs"] = millis();
  doc["wifiRssi"] = USE_SOFT_AP ? JsonVariant() : JsonVariant(WiFi.RSSI());
  doc["freeHeapBytes"] = ESP.getFreeHeap();
  doc["currentMovement"] = currentMovement;
  doc["gait"] = currentGait;
  doc["speed"] = currentSpeed;
  doc["estopActive"] = estopActive;
  doc["physicalEstopTriggered"] = physicalEstopTriggered;
  doc["servoDriverReady"] = driverReady;
  doc["servoDriverType"] = (SERVO_DRIVER_MODE == DRIVER_PCA9685) ? "pca9685" : "gpio";
  doc["feedbackAvailable"] = false; // Standard PWM servos are open-loop without encoders

  // Honest battery telemetry: emit null when no voltage divider is wired!
#if BATTERY_ADC_PIN >= 0
  int rawAdc = analogRead(BATTERY_ADC_PIN);
  float vPin = ((float)rawAdc / 4095.0f) * 3.3f;
  float vPack = vPin * BATTERY_DIVIDER_RATIO;
  float pct = clampRangeF((vPack - BATTERY_MIN_V) / (BATTERY_MAX_V - BATTERY_MIN_V) * 100.0f, 0.0f, 100.0f);
  doc["batteryVoltage"] = roundf(vPack * 100.0f) / 100.0f;
  doc["batteryPercent"] = roundf(pct);
#else
  doc["batteryVoltage"] = nullptr;
  doc["batteryPercent"] = nullptr;
#endif

  JsonObject cmdObj = doc["commandedAngles"].to<JsonObject>();
  for (uint8_t i = 0; i < NUM_JOINTS; i++) {
    cmdObj[JOINTS[i].id] = roundf(commandedAngles[i] * 10.0f) / 10.0f;
  }

  String out;
  serializeJson(doc, out);
  ws.textAll(out);
}

bool checkRateLimit() {
  uint32_t now = millis();
  if (now - rateWindowStartMs >= 1000) {
    rateWindowStartMs = now;
    rateWindowCount = 0;
  }
  rateWindowCount++;
  return rateWindowCount <= MAX_CMDS_PER_SECOND;
}

void handleIncomingJson(AsyncWebSocketClient* client, const uint8_t* data, size_t len) {
  if (len == 0 || len > MAX_WS_MESSAGE_BYTES) {
    sendError(client, "PAYLOAD_SIZE", "Message empty or exceeds 4KB limit.");
    return;
  }

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, data, len);
  if (err) {
    sendError(client, "BAD_JSON", "Malformed JSON frame.");
    return;
  }

  const char* type = doc["type"] | "";
  int seq = doc["seq"].is<int>() ? doc["seq"].as<int>() : -1;

  // Always allow emergency_stop regardless of rate limit
  if (strcmp(type, "emergency_stop") == 0) {
    estopActive = true;
    currentMovement = "stop";
    bool release = doc["releaseTorque"] | false;
    if (release) releaseAllServoTorque();
    sendAck(client, "emergency_stop", seq, nullptr, NAN, release ? "E-Stop engaged & torque released" : "E-Stop engaged");
    broadcastTelemetry();
    return;
  }

  if (strcmp(type, "auth") == 0) {
    const char* token = doc["token"] | "";
    bool ok = (!REQUIRE_AUTH) || constantTimeEquals(token, AUTH_TOKEN);
    if (ok) {
      resetClientAuth(client->id(), true, client->remoteIP());
      JsonDocument res;
      res["type"] = "auth_result";
      res["authenticated"] = true;
      res["authRequired"] = REQUIRE_AUTH;
      res["message"] = "Authenticated";
      sendJsonToClient(client, res);
    } else {
      IPAddress failIp;
      uint8_t fails = bumpClientAuthFail(client->id(), failIp);
      JsonDocument res;
      res["type"] = "auth_result";
      res["authenticated"] = false;
      res["authRequired"] = REQUIRE_AUTH;
      res["message"] = (fails >= MAX_WS_AUTH_ATTEMPTS)
        ? "Too many invalid tokens — IP cooldown engaged"
        : "Invalid session token";
      sendJsonToClient(client, res);
      if (fails >= MAX_WS_AUTH_ATTEMPTS) {
        blockIpCooldown(failIp);
        client->close(4003, "Auth lockout");
      }
    }
    return;
  }

  if (strcmp(type, "ping") == 0) {
    lastCommandMs = millis();
    JsonDocument pong;
    pong["type"] = "pong";
    pong["timestamp"] = doc["timestamp"] | 0;
    pong["serverTimeMs"] = millis();
    if (seq >= 0) pong["seq"] = seq;
    sendJsonToClient(client, pong);
    return;
  }

  if (!isClientAuthed(client->id())) {
    sendError(client, "UNAUTHORIZED", "Authenticate with valid session token first.", seq, type);
    return;
  }

  if (!checkRateLimit()) {
    sendError(client, "RATE_LIMIT", "Command rate limit exceeded.", seq, type);
    return;
  }

  lastCommandMs = millis();

  if (strcmp(type, "reset_estop") == 0) {
    if (physicalEstopTriggered) {
      sendError(client, "PHYSICAL_ESTOP", "Release physical hardware E-Stop switch first.", seq, type);
      return;
    }
    estopActive = false;
    reattachDirectServosIfNeeded();
    sendAck(client, "reset_estop", seq, nullptr, NAN, "E-Stop cleared");
    broadcastTelemetry();
    return;
  }

  if (estopActive) {
    sendError(client, "ESTOP_LOCKED", "Emergency Stop active — reset before sending motion commands.", seq, type);
    return;
  }

  if (strcmp(type, "movement") == 0) {
    const char* cmd = doc["command"] | "stop";
    const char* gait = doc["gait"] | "trot";
    float speed = doc["speed"] | 50.0f;
    currentMovement = String(cmd);
    currentGait = String(gait);
    currentSpeed = clampRangeF(speed, 0.0f, 100.0f);
    manualServoMode = false;
    sendAck(client, "movement", seq, nullptr, NAN, "Movement updated");
    return;
  }

  if (strcmp(type, "servo") == 0) {
    const char* jointId = doc["joint"] | "";
    int idx = findJointIndex(jointId);
    if (idx < 0 || !doc["angle"].is<float>()) {
      sendError(client, "INVALID_SERVO", "Unknown joint id or invalid angle.", seq, type);
      return;
    }
    float safe = clampAngle(JOINTS[idx], doc["angle"].as<float>());
    manualServoMode = true;
    targetAngles[idx] = safe;
    writeServoHardware(idx, safe);
    sendAck(client, "servo", seq, jointId, safe, "Servo target applied");
    return;
  }

  if (strcmp(type, "pose") == 0) {
    JsonObject angles = doc["angles"].as<JsonObject>();
    if (angles.isNull()) {
      sendError(client, "INVALID_POSE", "Missing angles object.", seq, type);
      return;
    }
    manualServoMode = true;
    for (JsonPair kv : angles) {
      int idx = findJointIndex(kv.key().c_str());
      if (idx >= 0 && kv.value().is<float>()) {
        float safe = clampAngle(JOINTS[idx], kv.value().as<float>());
        targetAngles[idx] = safe;
        writeServoHardware(idx, safe);
      }
    }
    sendAck(client, "pose", seq, nullptr, NAN, "Pose applied");
    return;
  }

  if (strcmp(type, "calibration") == 0) {
    const char* jointId = doc["joint"] | "";
    int idx = findJointIndex(jointId);
    if (idx < 0) {
      sendError(client, "INVALID_JOINT", "Unknown joint for calibration.", seq, type);
      return;
    }
    float minA = clampRangeF(doc["minAngle"] | JOINTS[idx].minAngle, 0.0f, 175.0f);
    float maxA = clampRangeF(doc["maxAngle"] | JOINTS[idx].maxAngle, minA + 5.0f, 180.0f);
    JOINTS[idx].minAngle = minA;
    JOINTS[idx].maxAngle = maxA;
    JOINTS[idx].neutralAngle = clampRangeF(doc["neutralAngle"] | JOINTS[idx].neutralAngle, minA, maxA);
    JOINTS[idx].direction = (doc["direction"] | 1) < 0 ? -1 : 1;
    JOINTS[idx].calibrationOffset = clampRangeF(doc["calibrationOffset"] | 0.0f, -35.0f, 35.0f);
    sendAck(client, "calibration", seq, jointId, JOINTS[idx].neutralAngle, "Calibration updated in RAM");
    return;
  }

  sendError(client, "UNSUPPORTED_TYPE", "Unsupported WebSocket message type.", seq, type);
}

void onWsEvent(AsyncWebSocket* srv, AsyncWebSocketClient* client, AwsEventType type, void* arg, uint8_t* data, size_t len) {
  switch (type) {
    case WS_EVT_CONNECT:
      if (isIpBlocked(client->remoteIP())) {
        client->close(4003, "IP cooldown active");
        return;
      }
      resetClientAuth(client->id(), !REQUIRE_AUTH, client->remoteIP());
      lastCommandMs = millis();
      break;
    case WS_EVT_DISCONNECT:
      removeClientAuth(client->id());
      if (srv->count() == 0 && currentMovement != "stop" && currentMovement != "stand") {
        currentMovement = "stop";
      }
      break;
    case WS_EVT_DATA: {
      AwsFrameInfo* info = (AwsFrameInfo*)arg;
      if (info->final && info->index == 0 && info->len == len && info->opcode == WS_TEXT) {
        handleIncomingJson(client, data, len);
      }
      break;
    }
    default:
      break;
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(ESTOP_PIN, ESTOP_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);

#if SERVO_DRIVER_MODE == DRIVER_PCA9685
  Wire.begin(PCA_I2C_SDA, PCA_I2C_SCL);
  pwm.begin();
  pwm.setOscillatorFrequency(27000000);
  pwm.setPWMFreq(SERVO_PWM_FREQ_HZ);
  driverReady = true;
#else
  ESP32PWM::allocateTimer(0);
  ESP32PWM::allocateTimer(1);
  ESP32PWM::allocateTimer(2);
  ESP32PWM::allocateTimer(3);
  for (uint8_t i = 0; i < NUM_JOINTS; i++) {
    directServos[i].setPeriodHertz(SERVO_PWM_FREQ_HZ);
    directServos[i].attach(JOINTS[i].gpioPin, SERVO_MIN_PULSE_US, SERVO_MAX_PULSE_US);
  }
  driverReady = true;
#endif

  // Initialize neutral stance safely
  for (uint8_t i = 0; i < NUM_JOINTS; i++) {
    float initA = clampAngle(JOINTS[i], JOINTS[i].neutralAngle + JOINTS[i].calibrationOffset);
    commandedAngles[i] = initA;
    targetAngles[i] = initA;
    writeServoHardware(i, initA);
  }

  // Wi-Fi bring-up
#if USE_SOFT_AP
  WiFi.mode(WIFI_AP);
  WiFi.softAP(AP_SSID, AP_PASSWORD);
  Serial.print("[KINETIC-8] SoftAP ready at ws://");
  Serial.print(WiFi.softAPIP());
  Serial.println(WS_PATH);
#else
  WiFi.mode(WIFI_STA);
  WiFi.begin(STA_SSID, STA_PASSWORD);
  Serial.print("[KINETIC-8] Connecting to Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(400);
    Serial.print(".");
  }
  Serial.print("\n[KINETIC-8] STA ready at ws://");
  Serial.print(WiFi.localIP());
  Serial.println(WS_PATH);
#endif

  ws.onEvent(onWsEvent);
  server.addHandler(&ws);
  server.on("/health", HTTP_GET, [](AsyncWebServerRequest* req) {
    req->send(200, "application/json", "{\"ok\":true,\"device\":\"kinetic8-esp32\"}");
  });
  server.begin();

  lastLoopMs = millis();
  lastCommandMs = millis();
}

void loop() {
  ws.cleanupClients();
  enforceAuthDeadlines();
  uint32_t now = millis();
  float dt = fminf(0.05f, (float)(now - lastLoopMs) / 1000.0f);
  lastLoopMs = now;

  // Poll physical hardware E-Stop pin on every tick
  physicalEstopTriggered = readPhysicalEstop();
  if (physicalEstopTriggered && !estopActive) {
    estopActive = true;
    currentMovement = "stop";
    releaseAllServoTorque();
    broadcastTelemetry();
  }

  // Command watchdog: stop continuous gait if no heartbeat received within timeout
  if (ws.count() > 0 && (now - lastCommandMs) > COMMAND_TIMEOUT_MS) {
    if (currentMovement != "stop" && currentMovement != "stand" && currentMovement != "sit" && currentMovement != "crouch") {
      currentMovement = "stop";
    }
  }

  // Non-blocking 8-servo gait update
  if (!estopActive && !manualServoMode && currentMovement != "stop") {
    float freq = getCycleFrequencyHz(currentMovement, currentGait, currentSpeed);
    if (freq > 0.0f) {
      gaitPhase = fmodf(gaitPhase + dt * freq, 1.0f);
    }
    evaluateGait(currentMovement, currentGait, gaitPhase, currentSpeed, targetAngles);

    float alpha = 1.0f - expf(-dt * 12.0f);
    for (uint8_t i = 0; i < NUM_JOINTS; i++) {
      float next = commandedAngles[i] + (targetAngles[i] - commandedAngles[i]) * alpha;
      writeServoHardware(i, next);
    }
  }

  // Periodic real telemetry broadcast
  if (now - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryMs = now;
    broadcastTelemetry();
  }

  delay(10);
}
