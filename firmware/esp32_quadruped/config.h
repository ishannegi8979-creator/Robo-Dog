#pragma once

// ============================================================================
// KINETIC-8 ESP32 Quadruped Hardware & Network Configuration
// ============================================================================

// --- Servo Driver Selection ---
// 1 = PCA9685 16-channel I2C PWM driver (recommended for 8 servos)
// 2 = Direct ESP32 GPIO PWM via ESP32Servo library
#define DRIVER_PCA9685      1
#define DRIVER_DIRECT_GPIO  2
#define SERVO_DRIVER_MODE   DRIVER_PCA9685

// --- PCA9685 I2C Settings ---
#define PCA_I2C_SDA         21
#define PCA_I2C_SCL         22
#define PCA_I2C_ADDR        0x40
#define SERVO_PWM_FREQ_HZ   50
// Calibrate pulse widths (microseconds) for your exact servos (e.g., MG90S / MG996R)
#define SERVO_MIN_PULSE_US  500
#define SERVO_MAX_PULSE_US  2400

// --- Physical Emergency Stop Input ---
// Wire a latching NO/NC hardware kill switch from ESTOP_PIN to GND (active LOW).
// Also wire a physical power disconnect inline with your servo 5-6V power rail!
#define ESTOP_PIN           4
#define ESTOP_ACTIVE_LOW    true

// --- Optional Battery Voltage Divider ADC Pin ---
// Leave as -1 if NO resistor voltage divider is wired (firmware emits null instead of fake data).
#define BATTERY_ADC_PIN     -1
#define BATTERY_DIVIDER_RATIO 3.2f   // Example: 22k / 10k divider for 2S LiPo (8.4V max)
#define BATTERY_MIN_V       6.4f     // 2S empty voltage (3.2V/cell)
#define BATTERY_MAX_V       8.4f     // 2S full voltage (4.2V/cell)

// --- Wi-Fi Mode ---
// Set USE_SOFT_AP = true to broadcast robot's own AP at ws://192.168.4.1/ws
// Set USE_SOFT_AP = false to join your local router (STA mode)
#define USE_SOFT_AP         true
#define AP_SSID             "KINETIC-8-DOG"
#define AP_PASSWORD         "ChangeMeBeforeUse!"  // Min 8 chars WPA2
#define STA_SSID            "YOUR_LOCAL_WIFI"
#define STA_PASSWORD        "YOUR_WIFI_PASSWORD"

// --- WebSocket Security & Safety Watchdog ---
// Strongly recommended: keep REQUIRE_AUTH = true and change AUTH_TOKEN before operation.
// Never expose an unauthenticated ws:// endpoint to the public internet.
#define REQUIRE_AUTH            true
#define AUTH_TOKEN              "REPLACE_WITH_LONG_RANDOM_TOKEN"
#define WS_PATH                 "/ws"
#define HTTP_PORT               80
#define MAX_WS_MESSAGE_BYTES    4096

// Automatically halt continuous walking if browser stops sending heartbeat pings / commands
#define COMMAND_TIMEOUT_MS      1800
#define TELEMETRY_INTERVAL_MS   400
#define MAX_CMDS_PER_SECOND     35
