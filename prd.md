# Product Requirements Document (PRD): Hardware Boarding Copilot

**Product Name:** Hardware Boarding Copilot (`esp32-programming-studio`)  
**Version:** 1.0  
**Last Updated:** 2026-12-05  
**Target Platforms:** Modern Desktop Web (Chrome / Edge required for physical WebSerial; all desktop browsers supported via Virtual Board mode)  

---

## 1. Product Overview & Vision

Hardware Boarding Copilot is an AI-native 3D hardware prototyping studio that unifies circuit planning, electrical validation, real-time behavioral simulation, spatial wire routing, firmware generation, BOM sourcing, and USB flashing into a single browser workspace.

### Core Problem
Building an embedded prototype normally requires stitching together five disconnected tools—pinout PDFs, breadboard diagrammers, power-budget calculators, local firmware IDEs/toolchains, and serial debuggers—resulting in slow iteration (2–4 hours per prototype) and frequent hardware errors (driving ESP32 input-only pins, overloading Arduino Uno's 50 mA 3.3V LDO, or tangled wiring).

### Product Goal
Reduce **Idea → Electrically Validated 3D Circuit + Synced Firmware + Sourcing BOM** to **under 2 minutes** through a closed-loop visual, conversational, and voice-enabled 3D workbench.

---

## 2. Target Personas & Jobs-to-be-Done

| Persona | Primary Goal | Key Friction Removed | Primary Entry Workflow |
| :--- | :--- | :--- | :--- |
| **IoT / Hardware Prototyper** | Validate multi-peripheral pinouts, power rails, and firmware across target MCUs before ordering or soldering | Manual datasheet lookups, pin conflicts, stock-outs, and cross-board porting (`ESP32` ↔ `Arduino Uno` ↔ `ESP32-S3-BOX`) | Voice/text Copilot → Optimize wires → Export Build Pack ZIP / Flash USB |
| **STEM Student / Educator** | Learn embedded programming safely without frying hardware or fighting local IDE driver installs | Zero-driver Chromebook/browser workflow, instant visual cause-and-effect, safe electrical guardrails | 3D Workbench Presets → Sensors & Button interaction → Virtual Board Mode |
| **Silicon Vendor / Dev-Kit Buyer** | Evaluate a dev kit's real capabilities (e.g., ESP32-S3-BOX LCD & Pmods) and buy compatible parts | Static PDF datasheets and unclear accessory compatibility | Switch board profile → Inspect 3D Pin HUD → Bill of Materials & Buy Links |

---

## 3. Information Architecture & Workspace Layout

The application is structured around a **single-viewport dark ESD workbench** (`h-dvh w-screen`) with one persistent top header bar and three primary workspace tabs:

### 3.1 Global Top Header Bar (Persistent)
- **Left Group:** Active studio title + **Board Selector** (`ESP32 DevKit V1`, `Arduino Uno R3`, `ESP32-S3-BOX`).
- **Center Group (`tablist`):**
  1. `3D Workbench` (default active view)
  2. `Code & Serial`
  3. `Bill of Materials`
- **Right Group:**
  - **Demo Case Selector:** `Dino Arcade` · `Color Light Show` · `Jingle Bells`
  - **Board Cost Readout:** Live `$XX.XX` total (clickable shortcut to `Bill of Materials`)
  - **Connection Pill:** `Connect <Board>` / `USB connected` / `Virtual <Board>` (opens `Code & Serial` and initiates WebSerial or Virtual Board fallback)

---

## 4. End-to-End User Experience Flows

### 4.1 Flow Overview

```mermaid
flowchart TD
    Entry["1. Land on 3D Workbench<br/>(ESP32 DevKit V1 · Dino Arcade)"] --> Interact["2. Play & Inspect<br/>Spacebar / 3D Button / Hover Pins / Sensors"]
    Interact --> Modify{"3. Modify Hardware or Logic"}
    Modify -- "Drag / Click Pin" --> Validate["Electrical Pin Validator<br/>+ 3D Collision Avoidance"]
    Validate -- "Invalid Pin" --> Reroute["Guardrail Banner + 1-Click Auto-Reroute"]
    Modify -- "Voice or Text Copilot" --> Gate["Stage 1: Gemini Decisions Gate<br/>(0 out tokens, >=75% off-topic block)"]
    Gate -- "Off-Topic" --> Filtered["Helpful Hardware Scope Prompt"]
    Gate -- "Hardware Intent" --> Stream["Stage 2: Cloud Skills + Gemini 4 Neon SSE<br/>Live Thinking + Ops / SongConfig"]
    Stream --> Apply["4. Real-Time Workbench Update<br/>3D Meshes, Parallel Wires, Power Meter, Firmware"]
    Apply --> Optimize["5. Spatial Wire Untangling<br/>('Optimize wires' -> 0 crossings)"]
    Optimize --> Handoff{"6. Deploy & Source"}
    Handoff -- "Code & Serial Tab" --> Flash["WebSerial Raw REPL Flash / Virtual Sim<br/>+ Gemini Serial Debugger"]
    Handoff -- "Bill of Materials Tab" --> BOM["Itemized BOM + Gemini Swaps<br/>+ Build Pack ZIP + Buy Links"]
```

---

### 4.2 Flow 1 — First-Run Exploration & Instant Simulation (`3D Workbench`)

1. **Initial State:**
   - User lands directly on the `3D Workbench` with **ESP32 DevKit V1** and the **Dino Arcade** preset loaded (`OLED Screen`, `Ring Bell`, `Light Bulb`, `Push Button`).
   - Left **Gemini Chat** drawer starts collapsed (`chatOpen = false`) so the 3D PCB and components occupy full focus.
2. **Immediate Interactive Feedback:**
   - Pressing `Space` (or clicking the 3D `Push Button` or bottom-right `OLED mirror` action button) makes the Dino jump on the angled 3D OLED, plays a Web Audio piezo chirp with expanding 3D acoustic rings on the `Ring Bell`, and illuminates the `Light Bulb` with a 3D `PointLight`.
   - Switching the top-right **Demo Case Selector** transitions the entire workbench:
     - **Dino Arcade:** Interactive Chrome T-Rex runner (`on_jump`, `on_game_over`, `on_milestone`, LDR day/night invert).
     - **Color Light Show:** 4 multi-color bulbs (`flash_wave_1..4`) synced to a 4-bar OLED/LCD spectrum visualizer cycling `CHASE`, `SPARKLE`, `STROBE`, and `BREATHE`.
     - **Jingle Bells:** 3 festive bulbs + piezo buzzer + pixel-art OLED/LCD animation (`christmas` default, dynamically switchable via Copilot).
3. **Inspecting Hardware in 3D:**
   - Hovering any header pin, onboard component (USB-C, Wi-Fi shield, regulator, BOOT/RST buttons), or peripheral updates the **Bottom-Left Precision Hover Inspector HUD** with pin voltage, capabilities, input-only/strapping warnings, wired component names, or reactive behavior description.
   - Top-right **Workbench Utility Bar** toggles:
     - **Power & Safety Meter (`XX mA`):** Live `3.3V`, `5V`, and `Total USB` rail bars with color-coded thresholds (`safe` green, `caution >= 80%` amber, `overload > 100%` rose) and electrical advisories (e.g., HC-SR04 5V ECHO warning on 3.3V MCUs).
     - **Audio / Muted:** Global Web Audio piezo toggle.
     - **Sensors:** Simulated sliders for **Ambient Light** (Day/Night lux), **Ultrasonic Distance** (`5–80 cm`, `< 15 cm` triggers near/jump), **Rotary Speed** (`0.5x–2.0x`), and **Environment** (`10–45°C`, `15–95% RH`).

---

### 4.3 Flow 2 — Manual Circuit Editing, Guardrails & Spatial Dragging

1. **Attaching / Detaching Parts (Bottom Component Dock):**
   - Users can click a component card (or its `+`/`✓` button) to attach/detach any of the 10 catalog modules, or **drag a card from the dock directly onto the 3D PCB**.
   - Auto-assignment validates pins immediately; if a default pin conflicts with an occupied pin, `validatePinAssignment` auto-reroutes to `findNearestSafePin`.
2. **Custom Pin Wiring Mode:**
   - Clicking the **Pin icon** on a component card activates wiring mode (banner: *"Click any 3D header pin to wire \<Component\>"*).
   - Clicking a 3D pin runs real-time electrical validation:
     - **Valid:** Moves the signal wire, updates power/GND routing, regenerates firmware, and exits wiring mode.
     - **Invalid** (e.g., ESP32 `GPIO34` input-only for output/PWM, `GPIO1/3` UART0, `GPIO0/2/5/12/15` strapping warning, Arduino Uno non-PWM pin for a Light Bulb/Servo, or `POWER`/`GND`/`RESET` pin): Highlights the offending 3D pin and displays an **Electrical Guardrail Banner** with a **1-click `Auto-reroute to <SafePin>`** action.
3. **3D Positioning & Collision Avoidance:**
   - Users can drag peripherals anywhere on the workbench plane (or drag the PCB itself); `resolvePeripheralPosition` enforces an exclusion zone around the active board footprint so parts slide cleanly along the perimeter without overlapping the PCB.
   - Dragging components across sides lets users observe live crossing counts update in real time.

---

### 4.4 Flow 3 — Voice & Text Hardware Copilot (2-Stage AI Pipeline)

1. **Opening the Copilot:**
   - User expands the left **Gemini Chat** panel. The telemetry bar shows the active board (`ESP32` / `Uno R3` / `S3-BOX`), current crossing status (`0 crossings · Clean layout` or `N crossings · M cross-PCB`), and a 1-click **`Optimize wires`** button.
   - Empty state offers 4 case-tailored starter prompts for zero-typing onboarding.
2. **Voice Input Flow (`Voice` → `Stop & send`):**
   - Clicking **Voice** requests microphone access and displays a live timer + **10-bar Web Audio waveform** meter.
   - Clicking **Stop & send** checks client-side peak RMS (`< 0.012` rejects empty clips locally to prevent hallucinated transcripts).
   - Valid audio is sent to `POST /api/gemini/transcribe` (`gemini-3-flash-preview` with `gemini-3.5-flash-lite` fallback), returning the transcript, detected language, and latency badge, then automatically submits the prompt to the Copilot stream.
3. **Stage 1 Relevance Gate (`gemini-decision-1`):**
   - Before invoking the flagship reasoning model, `POST /api/gemini/chat-stream` calls the Gemini Decisions API (`0` output tokens).
   - **If `P("not hardware") >= 75%`:** Returns a `Filtered` response card showing the exact off-topic percentage and `0 out tok`, plus hardware prompt suggestions—never hitting `gemini-4-neon`.
   - **If `P("not hardware") < 75%`:** Proceeds to Stage 2 and surfaces the `Decision API passed` telemetry row.
4. **Stage 2 Skill Selection & Streaming Reasoning (`gemini-4-neon`):**
   - Server selects active specs from Google Cloud Skill Registry (active board skill + catalog skill + spatial skill when crossings/layout intent exist) and streams SSE events:
     - `meta`: Displays active skills badge list and model label.
     - `thought`: Streams chain-of-thought live inside the collapsible `Thinking live...` drawer.
     - `status (applying)` → `done`: Executes structured `operations[]` (`add_instance`, `attach_catalog`, `update_instance`, `remove_instance`, `move_component`, `optimize_wiring`), optional `lightShowPattern`, optional `songConfig` (updating 3D Piezo melody + 3D OLED/LCD theme & lyrics + synced firmware), and optional `updatedCode`.
   - Assistant card summarizes every applied hardware change and provides an **`Inspect updated <filename>`** shortcut straight to `Code & Serial`.

---

### 4.5 Flow 4 — Spatial Wire Untangling (`Optimize wires`)

1. **Trigger:** User drags components so jumper wires cross each other or drape across the PCB, then clicks **`Optimize wires`** (or asks via chat/voice).
2. **Execution:**
   - `analyzeWireLayout` sends crossing pairs, `crossBoardCount`, and left/right pin Z-coordinates to Gemini 4 Neon.
   - `computeOptimalSpatialLayout` balances movable peripherals across left/right safe header pins (preserving capability rules like PWM/ADC/I2C unless `keepPinsFixed` is requested) and sorts 3D positions monotonically by pin Z-order.
   - Paired bus terminals (I2C `SDA/SCL`, HC-SR04 `TRIG/ECHO`, Rotary `CLK/DT`) align to prevent twisted harnesses.
3. **Outcome:** Crossing badge transitions to **`0 crossings · Clean layout`** and firmware pin constants regenerate automatically.

---

### 4.6 Flow 5 — Multi-Board Portability (`ESP32` ↔ `Arduino Uno R3` ↔ `ESP32-S3-BOX`)

1. **Action:** User clicks another board in the top-left **Board Selector** at any point in a project.
2. **Automatic Remapping:**
   - All attached catalog items and extra cloned instances remap to safe, conflict-free pins on the target board (e.g., `GPIO19` → `~D5` PWM on Uno R3 or `GPIO12` Pmod1 on S3-BOX).
   - Component 3D coordinates adjust to clear the new board's footprint.
   - 3D PCB mesh, header geometry, power budget limits (`800 mA` / `50 mA` 3.3V LDO / `900 mA` USB-C), and generated firmware (`main.py` ↔ `sketch.ino`) update simultaneously.
   - On **ESP32-S3-BOX**, the built-in 2.4" 320×240 LCD mirrors the active simulation directly on the 3D device body and generates `BoxLCD` auto-detect firmware for BOX and BOX-3 revisions.

---

### 4.7 Flow 6 — Code Inspection, WebSerial Flashing & AI Serial Debugging (`Code & Serial`)

1. **Firmware Editor (Left 2/3):**
   - Displays syntax-highlighted Monaco editor (`main.py` or `sketch.ino`), synced live with the 3D circuit.
   - Manual edits switch badge from `Synced to <Board> pins` to `Edited manually` with a 1-click **`Resync`** button.
   - Edits to melody arrays/tuples or NeoPixel calls bidirectionally update the 3D Piezo player and 3D NeoPixel Ring behavior (`parseMelodyFromCode`, `detectCodeRingMode`).
   - Action buttons: `Copy`, `Download <filename>`, `Export build pack` (ZIP), and primary flash button.
2. **Serial Monitor & Flashing (Right 1/3):**
   - **No hardware / non-Chrome browser:** User clicks **`Use virtual <Board>`** to simulate MicroPython Raw REPL upload or Arduino `avr-gcc` + `avrdude` STK500 compilation/flashing.
   - **Physical USB (Chrome / Edge desktop over HTTPS or `localhost`):**
     - **ESP32 / MicroPython-flashed S3-BOX:** Clicks **`Connect USB`** → **`Flash to <Board>`** → handshakes Raw REPL (`Ctrl-C → Ctrl-A`), writes `main.py` in 64-byte USB-CDC safe chunks, verifies byte count (`FLASH_VERIFIED`), and soft-reboots (`Ctrl-B → Ctrl-D`).
     - **Arduino Uno R3:** Connects at 115200 baud as a live Serial Monitor (`Verify serial`) and prompts download of `sketch.ino` for `arduino-cli` / Arduino IDE upload.
3. **AI Traceback Debugger:**
   - User can click **`Simulate <Board> error`** (e.g., `GPIO 34`, `D4 PWM`, `GPIO 43 UART`) or capture a real serial exception, then click **`Diagnose with Gemini`** (`POST /api/gemini/debug-serial`).
   - Displays `rootCause`, `offendingPin`, `explanation`, and `fixedCodeSnippet` with a 1-click **`Apply fix and highlight pin in 3D`** button that patches code, highlights the offending pin on the 3D board, and returns to `3D Workbench`.

---

### 4.8 Flow 7 — BOM Sourcing, Supply-Chain Swaps & Handoff (`Bill of Materials`)

1. **Catalog & Multi-Instance Audit:**
   - Displays `All 10 parts` or `Wired only` filter, live `Power budget` (`mA`), `Estimated board cost` (`$XX.XX`), itemized quantities (including extra instances like `Light Bulb #2`), and SKU/protocol/pin mappings.
2. **Gemini Drop-In Alternative Advisor:**
   - Components marked `Out of Stock` (`NeoPixel Ring`, `DHT22`) or `Low Stock` (`SG90 Servo`)—or any other part—feature **`Ask Gemini for swap`** (`POST /api/gemini/suggest-alternative`).
   - Returns recommended SKU, price delta, stock count, compatible pin, and driver hint, with **`Apply swap`** / **`Revert`** buttons that immediately update the 3D mesh, power budget, and firmware driver code.
3. **Sourcing & Export:**
   - Every row and the base board include direct **Amazon** and **Taobao** links.
   - Clicking **`Export build pack`** downloads a zero-dependency ZIP containing:
     - Firmware (`main.py` or `sketch.ino`)
     - `BOM.csv` (items, SKUs, pins, mA draw, USD prices, buy links)
     - `WIRING_GUIDE.md` (pin-by-pin wiring table + power safety audit + flashing steps)
     - `project.json` (structured hardware snapshot)

---

## 5. Non-Functional Requirements, Constraints & Fallback States

| Area | Requirement / Behavior |
| :--- | :--- |
| **Graceful AI Degradation** | If `GOOGLE_CLOUD_PROJECT` / `GEMINI_API_KEY` or network calls fail, Decisions API fails open (6 s timeout), Skill Registry falls back to bundled `skills/*/SKILL.md`, and Copilot/BOM/Debugger switch to deterministic `local-fallback` handlers so the workbench never stalls. |
| **API Abuse Protection** | Public Gemini endpoints enforce an in-memory rate limit of `30 requests / min / IP` (`HTTP 429`) and cap voice payloads at `45s` (`7.5 MB` base64) and JSON bodies at `8 MB`. |
| **Browser & Secure Context** | Physical WebSerial requires a Chromium desktop browser (`navigator.serial`) in a Secure Context (`https://` or `localhost`); unsupported browsers gracefully disable `Connect USB` with an explanatory tooltip while keeping `Virtual Board` mode active. |
| **Visual & Performance** | Single-viewport responsive layout (`100dvh`), smooth 3D `OrbitControls` automatically locked during component/board drag, and quantized/deterministic `CanvasTexture` updates for crisp 128×64 OLED pixel art. |

---

## 6. Success Metrics (KPIs)

- **Time to First Interactive Prototype:** Median time from page load to verified circuit + synced firmware (`< 2 minutes`).
- **Pre-Wire Error Prevention Rate:** % of invalid pin assignments caught and auto-rerouted before flashing (input-only, strapping, non-PWM, LDO overload).
- **Spatial Layout Quality:** % of layouts achieving `0` signal crossings after `Optimize wires`.
- **Stage 1 Gate Efficiency:** % of off-topic requests blocked by `gemini-decision-1` at `0` output tokens (~135 ms).
- **Handoff Conversion:** Build Pack ZIP exports, WebSerial flash completions, and BOM outbound sourcing clicks per active session.
