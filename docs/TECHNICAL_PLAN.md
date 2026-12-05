# ESP32 3D Hardware Programming Studio — Technical Plan (Cloud Run Edition)

**Target Hardware:** ESP32 DevKit V1 (30-Pin `ESP32-WROOM-32`) running MicroPython  
**AI Engine:** Gemini 4 (via `@google/genai` SDK on Node/Express backend)  
**Deployment Target:** Google Cloud Run (single containerized service, HTTPS on port `8080`)  
**Target Demo Duration:** 5 Minutes  

---

## 1. System & Cloud Run Deployment Architecture

Deploying on **Google Cloud Run** solves two critical requirements at once:
1. **API Key Security:** The Node/Express backend inside the Cloud Run container calls Gemini 4 using a key mounted from **Google Secret Manager** (`--set-secrets`), so no API key is ever exposed in the browser bundle.
2. **Browser WebSerial HTTPS Requirement:** Chrome's `navigator.serial` (WebSerial API) requires a **Secure Context (HTTPS)**. Cloud Run automatically provides a managed `https://*.run.app` TLS endpoint out of the box—allowing users to plug in a real ESP32 over USB and flash MicroPython directly from the live Cloud Run URL.

```mermaid
flowchart TB
    User["Browser (Chrome/Edge)\nWebGL 3D + WebSerial API"]
    HW["Real ESP32 DevKit V1\n(USB Cable — 115200 Baud)"]

    subgraph GCP["Google Cloud Platform"]
        subgraph CR["Google Cloud Run (Port 8080, HTTPS, min=0, max=5)"]
            Express["Express Server (server/index.mjs)\n• Serves Vite SPA static build (/dist)\n• /api/health\n• /api/gemini/vibe-wire\n• /api/gemini/suggest-alternative\n• /api/gemini/debug-serial"]
        end
        SM["Secret Manager\n(GEMINI_API_KEY)"]
        AR["Artifact Registry\n(Git-SHA Docker Images)"]
        CB["Cloud Build\n(Multi-stage Dockerfile)"]
        G4["Gemini 4 API\n(@google/genai Structured Outputs)"]
    end

    User <-->|HTTPS| Express
    User <-->|WebSerial Raw REPL| HW
    SM -.->|Mounted Secret Env| Express
    Express <-->|Structured JSON RPC| G4
    CB --> AR --> CR
```

---

## 2. Target Hardware Model: ESP32 DevKit V1 (30-Pin)

### 2.1 Hoverable Onboard Components (3D Raycast Targets)
- **`ESP32-WROOM-32` RF Module:** Dual-core Xtensa LX6 @ 240 MHz, 520 KB SRAM, 4 MB Flash, Wi-Fi + BLE 4.2, 3.3V logic.
- **`CP2102` USB-to-UART Bridge:** USB 2.0 ↔ UART0 bridge up to 1 Mbps for MicroPython Raw REPL.
- **`AMS1117-3.3` Voltage Regulator:** 5V USB → 3.3V regulated output (800 mA max).
- **USB-C / Micro-USB Port:** 5V power + live WebSerial connection indicator.
- **`EN` (Reset) & `BOOT` (GPIO 0) Buttons** + onboard Red Power LED & Blue `GPIO 2` LED.

### 2.2 ESP32 Pinout & Electrical Validation Rules
| Pin Group | GPIO Numbers | Capabilities & Guardrail Rule |
| :--- | :--- | :--- |
| **Default I2C Bus** | `GPIO 21` (SDA), `GPIO 22` (SCL) | Shared I2C bus for OLED displays & I2C sensors (BME280, VL53L0X). |
| **Safe General I/O + PWM** | `GPIO 4, 13, 14, 16, 17, 18, 19, 23, 25, 26, 27, 32, 33` | Safe for LEDs, Buzzers (PWM), Servos, Buttons, NeoPixels, DHT22, HC-SR04. |
| **ADC1 (Wi-Fi Safe)** | `GPIO 32, 33, 34, 35, 36 (VP), 39 (VN)` | 12-bit analog input (0–4095); safe alongside Wi-Fi. |
| **Input-Only Pins** | `GPIO 34, 35, 36, 39` | Cannot output signals/PWM and have no internal pull-ups. Triggers red warning + auto-reroute. |
| **Strapping Pins** | `GPIO 0, 2, 5, 12, 15` | Sampled at boot; displays amber caution badge on hover. |
| **Power Rails** | `3V3`, `VIN (5V)`, `GND` | Auto-routed power/ground wires when a component is snapped to a signal pin. |

---

## 3. Curated Component Gallery (Bottom Horizontal Dock)

| # | Component | Interface | Default Pin(s) | 3D Visual & Simulation Effect | Unit Price | Demo Stock | Gemini 4 Drop-In Alternative |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **0.96" OLED Display (SSD1306)** | I2C | `GPIO 21/22` | Live 128×64 Chrome Dino Runner on 3D OLED | $4.50 | In Stock (42) | 1.3" SH1106 OLED ($3.80) |
| **2** | **Ring Bell (Passive Piezo Buzzer)** | PWM | `GPIO 18` | Retro Web Audio jump chirp + 3D acoustic rings | $1.20 | In Stock (120) | Active 3.3V Buzzer ($0.85) |
| **3** | **Light Bulb (High-Bright LED)** | GPIO / PWM | `GPIO 19` | Emissive glow + dynamic 3D PointLight on jump | $0.80 | In Stock (250) | WS2812B Single NeoPixel ($1.10) |
| **4** | **Tactile Push Button** | GPIO Input | `GPIO 4` | Click in 3D (or Spacebar) to trigger Dino jump | $0.50 | In Stock (300) | TTP223 Capacitive Touch ($0.95) |
| **5** | **WS2812B 8-LED RGB Ring** | 1-Wire | `GPIO 23` | Animated RGB ring pulsing on score milestones | $3.20 | **Out of Stock (0)** | **SK6812 RGBW Ring ($2.90, In Stock)** |
| **6** | **SG90 Micro Servo Motor** | PWM | `GPIO 25` | 3D rotating horn waving on high score | $3.50 | Low Stock (3) | MG90S Metal Gear Servo ($4.80) |
| **7** | **DHT22 Temp/Humidity Sensor** | 1-Wire | `GPIO 26` | Interactive simulated temp/humidity telemetry | $5.20 | **Out of Stock (0)** | **BME280 I2C Sensor ($4.10, In Stock)** |
| **8** | **HC-SR04 Ultrasonic Distance** | 2× GPIO | `GPIO 27/14` | Proximity slider triggers hands-free Dino jump | $1.80 | In Stock (65) | VL53L0X ToF I2C ($3.90) |
| **9** | **KY-040 Rotary Encoder** | 2× GPIO | `GPIO 16/17` | Rotatable 3D knob tuning Dino speed / brightness | $1.90 | In Stock (50) | 10kΩ Potentiometer ($0.75) |
| **10** | **Photoresistor (LDR) Module** | ADC1 | `GPIO 32` | Ambient light slider toggles Dino Day/Night mode | $1.10 | In Stock (88) | BH1750 I2C Light Sensor ($1.95) |

*Base Board Cost:* ESP32 DevKit V1 ($5.50) + Carrier/Jumpers ($2.00) = **$7.50** base + attached components.

---

## 4. Chrome Dino Live 3D Simulation Engine
- **128×64 Offscreen Canvas:** Runs pixel-art Chrome T-Rex Dino Runner at 30 FPS and projects it onto the 3D OLED mesh via `THREE.CanvasTexture`.
- **Synchronized Jump Effects:**
  - **Ring Bell (Buzzer):** Plays square-wave chirp (`660 Hz → 880 Hz`, 90 ms) via Web Audio API + animated 3D sound rings.
  - **Light Bulb (LED):** Pulses emissive glow + casts a live 3D `PointLight` across the PCB during every jump arc (~380 ms).
  - **Controls:** Auto-Play Demo Mode (hands-free while rotating the 3D PCB) or manual jump via `Spacebar` / clicking the 3D Push Button.

---

## 5. Python Code View & Real ESP32 WebSerial Bridge
- **Auto-Synced MicroPython Generator:** Generates runnable MicroPython code with exact attached GPIO pins (`ssd1306`, `machine.PWM`, `machine.Pin`, `neopixel`, `dht`) including the hardware Chrome Dino loop.
- **WebSerial Bridge (115200 baud):** Uses Chrome `navigator.serial` over Cloud Run HTTPS to enter MicroPython Raw REPL (`Ctrl-C` → `Ctrl-A`), flash `main.py` to your real ESP32, run live, and stream serial logs.
- **Gemini 4 Live Debugger:** Captures serial tracebacks → calls `/api/gemini/debug-serial` → highlights offending GPIO pin in 3D and suggests a 1-click code fix.

---

## 6. Google Cloud Run Deployment Specification

### 6.1 Single-Container Packaging (`Dockerfile`)
- **Stage 1 (`builder` — `node:20-alpine`):** Installs dependencies and compiles Vite React/TypeScript frontend into `dist/`.
- **Stage 2 (`runner` — `node:20-alpine`):** Installs production-only server dependencies, copies `dist/` and `server/`, sets `ENV PORT=8080`, `EXPOSE 8080`, and runs as non-root `USER node`.

### 6.2 Reproducible Deployment (`scripts/deploy.sh`)
1. Validates `gcloud` auth, `PROJECT`, and required APIs (`run.googleapis.com`, `artifactregistry.googleapis.com`, `cloudbuild.googleapis.com`).
2. Requires least-privilege `SERVICE_ACCOUNT` (with explicit `ALLOW_DEFAULT_SA=1` opt-in only for throwaway demos).
3. Creates Artifact Registry Docker repository if absent, builds via Cloud Build, and pushes an image tagged with the **git short SHA** (never `:latest`).
4. Deploys to Cloud Run (`--port 8080 --memory 512Mi --cpu 1 --min-instances 0 --max-instances 5 --allow-unauthenticated`).
5. Mounts `GEMINI_API_KEY` from Secret Manager (`--set-secrets`) rather than plaintext env vars or baked `.env` files.
6. Runs an automated `/api/health` smoke test and provides `scripts/teardown.sh` for 1-command cleanup.

---

## 7. Phased Build Roadmap
1. **Phase 0 (Skeleton — Current):** Minimal React + TypeScript + Tailwind UI shell (3 left tabs + bottom component dock + cost summary), Express backend with stubbed Gemini 4 routes, multi-stage Cloud Run `Dockerfile`, and `scripts/deploy.sh` / `scripts/teardown.sh`.
2. **Phase 1:** Full ESP32 pinout validation engine & interactive drag-and-drop wiring state.
3. **Phase 2:** Procedural 3D ESP32 PCB, hover HUD, 3D peripherals & curved jumper wires (React Three Fiber).
4. **Phase 3:** Chrome Dino 128×64 3D OLED texture + Web Audio Ring Bell + 3D Light Bulb jump sync.
5. **Phase 4:** Monaco MicroPython editor + live code sync + Chrome WebSerial Raw REPL flasher.
6. **Phase 5:** Live Gemini 4 structured-output integration & Cloud Run deployment verification.

---

## 8. 5-Minute Hackathon Demo Run-of-Show
- **0:00 – 0:45:** Open Cloud Run HTTPS URL; rotate 3D ESP32 PCB and hover over chips & pins.
- **0:45 – 1:45:** Drag OLED, Ring Bell, Light Bulb, and Push Button from bottom gallery onto valid ports (demonstrate red input-only guardrail on `GPIO 34`).
- **1:45 – 2:45:** Click **Play 3D Demo** — Chrome Dino jumps on the 3D OLED while the Ring Bell rings and Light Bulb lights up the PCB.
- **2:45 – 3:55:** Switch to **Coding View** → view auto-generated MicroPython → connect & flash physical ESP32 via WebSerial over HTTPS.
- **3:55 – 4:45:** Switch to **Stock & BOM** → inspect live total cost → swap Out-of-Stock WS2812B Ring using Gemini 4 recommendation → cost, 3D model, and Python driver update automatically.
- **4:45 – 5:00:** Closing recap.
