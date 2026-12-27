# KINETIC-8 ESP32 Firmware Setup

Real WebSocket firmware for an **8-servo quadruped robotic dog** using the exact same joint IDs, limits, neutrals, and 2-DOF inverse kinematics as the React frontend.

## Required Arduino Libraries

Install via Arduino Library Manager or PlatformIO:
- `ESPAsyncWebServer` (me-no-dev / mathieucarbou fork)
- `AsyncTCP`
- `ArduinoJson` (v7+)
- `Adafruit PWM Servo Driver Library` (when `SERVO_DRIVER_MODE == DRIVER_PCA9685`)
- `ESP32Servo` (when `SERVO_DRIVER_MODE == DRIVER_DIRECT_GPIO`)

## Default Joint Wiring (Matches `shared/robot-config.json`)

| Joint ID | Leg / Role | PCA9685 Channel | Direct ESP32 GPIO |
|---|---|---|---|
| `front_left_hip` | Front Left Hip | CH 0 | GPIO 13 |
| `front_left_knee` | Front Left Knee | CH 1 | GPIO 12 |
| `front_right_hip` | Front Right Hip | CH 2 | GPIO 14 |
| `front_right_knee` | Front Right Knee | CH 3 | GPIO 27 |
| `rear_left_hip` | Rear Left Hip | CH 4 | GPIO 26 |
| `rear_left_knee` | Rear Left Knee | CH 5 | GPIO 25 |
| `rear_right_hip` | Rear Right Hip | CH 6 | GPIO 33 |
| `rear_right_knee` | Rear Right Knee | CH 7 | GPIO 32 |

## Safety First

1. **Separate servo power rail:** Use an external 5–6 V buck converter (≥ 6–10 A peak) for the 8 servos; never power servos off the ESP32 5 V pin. Connect servo GND and ESP32 GND together.
2. **Physical E-Stop switch:** Wire a latching kill switch inline with servo power AND connect a dry contact to `ESTOP_PIN` (default GPIO 4, active-LOW to GND).
3. **Authentication & credentials:** Update `AP_PASSWORD` and `AUTH_TOKEN` inside `config.h` before flashing. Never expose an unauthenticated `ws://` endpoint to the public internet.
4. **First calibration:** Suspend the robot chassis off the ground before powering servos so horns do not stall against mechanical stops.
5. **Battery telemetry:** `BATTERY_ADC_PIN` defaults to `-1`, so the firmware reports `null` instead of fabricated battery voltages until you wire a real resistor divider and calibrate `BATTERY_DIVIDER_RATIO`.
