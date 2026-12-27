# KINETIC-8 — Quadruped Robotic Dog Control Platform

A full-stack robotics control platform built specifically for an **8-servo ESP32 quadruped** (two servos per leg: hip and knee across all four legs) referencing your uploaded Fusion 360 CAD design (`dog main body*`).

> **CAD Fidelity Note:** The procedural Three.js model closely mirrors the uploaded Fusion 360 screenshot (`public/reference/cad-reference.jpg`) — warm ivory 3D-printed shells, central charcoal electronics bay with raised lid and horizontal side rib, sloped forehead brow plate with notch, cylindrical snout sensor bezel, droop ear tabs, circular hip servo drums, tapered thighs, inboard slotted shins, and cylindrical puck feet. Because exact CAD dimensions and servo horn directions cannot be read from a single photo, all proportions, neutral angles, limits, and directions remain fully configurable in `shared/robot-config.json` and the Calibration page. You can also import exported `.glb`, `.gltf`, `.obj`, or `.stl` models directly inside **3D Robot Studio**.

## Architecture

- **Frontend (`src/`)**: React 19 + Vite + TypeScript + Tailwind CSS v4 + Framer Motion + Three.js / React Three Fiber / Drei + Zustand + Lucide React.
- **Single Source of Truth (`shared/`)**: `shared/robot-config.json` and `shared/protocol-types.ts` define all 8 joints, limits, neutrals, signs, configurable dimensions, and strict WebSocket JSON schemas.
- **Real Backend (`server/`)**: Node.js + Express + built-in `node:sqlite` (`DatabaseSync`) persistent database providing rate-limited, Zod-validated public reviews and operator accounts (`scrypt` password hashing + HMAC-SHA256 tokens).
- **Optional Production Database (`supabase/`)**: Ready-to-apply `supabase/migrations/001_reviews.sql` schema with Row Level Security policies. Leave `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` empty to use the local Express + SQLite backend.
- **ESP32 Firmware (`firmware/esp32_quadruped/`)**: Complete Arduino/PlatformIO firmware implementing the exact same JSON protocol, 2-DOF inverse kinematics, PCA9685 or direct GPIO servo output, physical E-Stop pin, command watchdog, rate limiter, and real RSSI/heap/optional ADC telemetry.

## Quick Start

```bash
npm install
npm run dev:full   # Runs Vite frontend (:5173) AND Express+SQLite API (:8787)
```

- Frontend: `http://localhost:5173`
- Backend API: `http://127.0.0.1:8787/api/health`
- Default ESP32 WebSocket: `ws://192.168.4.1/ws` (configurable in ESP32 Connection page)

> **Important (HTTPS Mixed Content):** Connect directly to `ws://192.168.4.1/ws` from a local `http://` origin on the robot's Wi-Fi network. Modern browsers block unencrypted `ws://` connections from `https://` websites — remote public access requires a TLS (`wss://`) authenticated gateway or VPN.

## Pages Included (11 Views)

1. **Home** — Animated obsidian/ivory/bronze hero with live interactive 3D quadruped & CAD reference strip.
2. **Dashboard** — Honest telemetry (displays real ESP32 RSSI/voltage/heap when connected, empty when offline), mode badge, 8-servo status grid, recent log.
3. **3D Robot Studio** — Orbit/pan/zoom, Front/Side/Top/3D/Reset camera, fullscreen, grid, live floating joint angles, CAD reference PiP, `.glb/.gltf/.obj/.stl` importer.
4. **Movement Control** — Virtual joystick, hold-to-move D-pad, WASD/Arrows + Space stop, gait modes (`trot`, `walk`, `crawl`), speed/sensitivity, all 10 motions, and large E-Stop override.
5. **Servo Control** — Individual sliders for all 8 joints with hover-to-highlight in 3D and explicit Target vs HW ACK readouts.
6. **ESP32 Connection** — Configurable endpoint, session token, auto-reconnect backoff, timeout, latency & packet counters, mixed-content detection.
7. **Calibration** — Neutral angles, trim offsets, direction invert, safe min/max stops, PCA/GPIO channels, live nudge, JSON export/import, and configurable mechanical dimensions.
8. **Diagnostics** — Real latency chart, hardware counters, offline 28-frame IK/config self-test, physical safety checklist.
9. **Command History** — Searchable/filterable audit trail with expandable JSON payloads and CSV export.
10. **Reviews** — Persistent 5-star public reviews with sorting and rating summary (never fakes localStorage as public reviews).
11. **Settings** — Custom Snow Globe theme toggle (saved in localStorage), reduced motion, particle density, safety rules, API endpoint.

## Verification

```bash
npm test         # Runs Node unit tests (kinematics, protocol, config integrity, TOTP 2FA)
npm run build    # Type-checks TypeScript & builds production Vite bundle
```

## Hidden Team-Only Hardware Mode (Owner-Only RBAC + 2-Step Verification)

Hardware Mode and the **ESP32 Connection** console are hidden from public visitors by default and gated behind server-verified **2-Step Verification (RFC 6238 TOTP)**. Public self-enrollment is **permanently disabled** — **only the primary operator (`admin_operator`) can add or revoke team members**:

1. **Server secrets live strictly in `server/.env`** (gitignored — never in frontend source): `JWT_SECRET`, `TOTP_ENC_KEY`, and `TEAM_CODE` (see [server/.env.example](file:///C:/Users/ASUS/.gemini/antigravity/scratch/quadruped-dog-platform/server/.env.example)).
2. **Start frontend + backend together:** `npm run dev:full` (or provision locally with `npm run team:init`).
3. **Open the stealth gate:** Press **`Ctrl + Shift + H`** (`Cmd + Shift + H` on macOS) or click the top-left `KINETIC-8` logo badge **5 times within 3 seconds**.
   - On a fresh database, use the one-time **Claim Owner** tab with your private `TEAM_CODE` to bind your authenticator app. Once confirmed, that tab **disappears permanently**.
   - After signing in with 2FA as the primary operator, open **ESP32 Connection → Team Members** to add teammates (requires confirming `TEAM_CODE` and generates a private one-time QR code + 8 recovery codes), unlock locked accounts, or instantly revoke access.
4. **Protections enforced:**
   - Server-side RBAC (`admin_operator` vs `team_member`; non-owners get `403`)
   - Legacy `POST /api/team/enroll/start` permanently returns `403`
   - Brute-force lockout after 5 failed attempts (15 min persisted in SQLite)
   - TOTP replay protection (`last_totp_step`) so codes cannot be reused
   - Revocable server-side sessions (`team_sessions`), 2-hour TTL, and 15-minute idle auto-lock returning immediately to Simulation Mode
   - Security audit trail recorded in `security_audit_logs`
   - ESP32 firmware closes WebSocket clients after 3 invalid `auth` tokens (`4003`)

## Security & Safety

- No fabricated ESP32 telemetry, battery readings, or fake public reviews.
- Global E-Stop (`Escape` key or red button) overrides all commands; optional PWM torque release included.
- Automatic movement halt on browser blur, hidden tab, or WebSocket disconnect.
- Never commit `.env` secrets or deploy unauthenticated `ws://` ESP32 endpoints publicly.
