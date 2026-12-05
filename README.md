# Hardware Boarding Copilot — 3D Multi-Board Hardware Programming Studio

> **An AI-native 3D PCB workbench powered by a two-stage Google Gemini architecture (`gemini-decision-1` + Vertex AI `gemini-4-neon` with live streaming Thinking) on Google Cloud Run.**

**Live Production App (Cloud Run HTTPS):** https://esp32-programming-studio-1018500164537.us-central1.run.app

Hardware Boarding Copilot turns natural-language hardware ideas into **electrically validated 3D circuits, untangled zero-crossing jumper wire layouts, real-time interactive simulations, production BOMs, and flash-ready MicroPython / Arduino C++ firmware** — all in the browser with zero local IDE setup.

---

## Why This Matters (Product Value)

Prototyping embedded hardware normally requires juggling five disconnected tools at once: pinout datasheets, breadboard wiring diagrams, power-budget spreadsheets, a local firmware IDE, and serial debugging consoles. Beginners frequently fry pins or hit silent boot failures (wiring outputs to ESP32 input-only pins, colliding with boot-strapping pins, exceeding Arduino Uno's 50 mA 3.3V LDO, or creating unreadable wire spaghetti).

**Hardware Boarding Copilot closes the entire loop in one 3D workspace:**
- **Design by conversation:** Ask Gemini Copilot in plain English to add parts, change reactive behaviors, switch patterns, or organize wiring — the 3D scene, pin assignments, power budget, BOM, and firmware update together instantaneously.
- **Learn & validate before touching physical hardware:** Every pin assignment is electrically checked against board-specific constraints, every rail's current draw is calculated live, and every demo runs visually and audibly in 3D before flashing.
- **Bridge straight to physical builds:** Export a 1-click **Build Pack ZIP** (`main.py` / `sketch.ino`, `BOM.csv` with Amazon & Taobao links, pin-by-pin `WIRING_GUIDE.md`) or flash physical ESP32 / ESP32-S3-BOX boards directly over HTTPS using Chrome's **WebSerial API**.

---

## Google Technology Used

| Google Technology | Role in Architecture |
| :--- | :--- |
| **Gemini Decisions API (`gemini-decision-1`)** | **Stage 1 Pre-Flight Relevance Gate (`0` output tokens, ~135 ms):** Evaluates calibrated `P("not hardware")` via `type: "noul"`. Prompts with `< 90%` off-topic confidence pass directly to Gemini 4 Neon; unmistakably irrelevant traffic (`≥ 90%`) is short-circuited with a helpful fallback reply before incurring flagship model tokens. |
| **Vertex AI `gemini-4-neon` (`@google/genai`)** | **Stage 2 Hardware Architect & Spatial Wire Optimizer:** Runs with `ThinkingLevel.MEDIUM` and `includeThoughts: true`, streaming live chain-of-thought reasoning over **Server-Sent Events (`POST /api/gemini/chat-stream`)** alongside strict `responseSchema` structured operations (`add_instance`, `attach_catalog`, `update_instance`, `remove_instance`, `move_component`, `optimize_wiring`). |
| **Gemini Flash (`gemini-3-flash-preview` / `gemini-3.5-flash-lite`)** | Powers **Voice Audio Input STT** (`/api/gemini/transcribe` — native multimodal audio transcription tuned for ESP32/Arduino/GPIO/component jargon with Web Audio live waveform meter), **BOM Alternative Advisor** (`/api/gemini/suggest-alternative`), and **Serial Traceback Debugger** (`/api/gemini/debug-traceback`). |
| **Google Cloud Run + Artifact Registry** | Single-container Node.js/Express + React/Vite deployment with zero-config Vertex AI Application Default Credentials (ADC) and automatic `https://*.run.app` TLS — satisfying Chrome's Secure Context requirement for physical **WebSerial** flashing. |

### Two-Stage Gemini Request Pipeline

```mermaid
flowchart LR
    U["User Prompt in 3D Studio"] --> API["Express SSE Endpoint<br/>POST /api/gemini/chat-stream"]
    API --> GATE["Stage 1: Gemini Decisions API<br/>gemini-decision-1 · 0 output tokens"]
    GATE -- "P(not hardware) >= 90%" --> BLOCK["Filtered Fallback Reply<br/>Zero traffic to Neon"]
    GATE -- "P(not hardware) < 90%" --> NEON["Stage 2: Vertex AI gemini-4-neon<br/>ThinkingLevel.MEDIUM + JSON Schema"]
    NEON -- "SSE event: thought" --> UI["Live Thinking Drawer"]
    NEON -- "SSE event: done (operations[])" --> SCENE["3D PCB + Wire Optimizer +<br/>Power Budget + Synced Firmware"]
```

---

## Technical Merit & Engineering Highlights

1. **Live Streaming Gemini 4 Thinking (SSE)**
   - [`server/index.mjs`](./server/index.mjs) streams progressive `event: meta`, `event: thought`, `event: status`, and `event: done` frames directly from `aiClient.models.generateContentStream(...)` into [`GeminiChatPanel.tsx`](./src/components/GeminiChatPanel.tsx), letting users watch Gemini reason about GPIO capabilities, crossing wire pairs, and reactive behaviors in real time.

2. **Planar Spatial Wire-Routing & Anti-Crossing Optimizer**
   - [`src/engine/wireLayoutOptimizer.ts`](./src/engine/wireLayoutOptimizer.ts) computes exact 2D segment-segment intersections (`signalCrossings`), detects cross-PCB wires draped across the MCU (`crossBoardCount`), and feeds live spatial telemetry + left/right header geometry (`boardPinGeometry`) into Gemini 4 Neon.
   - Invoking `optimize_wiring` (via chat or the 1-click **Optimize wires** button) balances movable peripherals across safe left/right header pins (respecting PWM/ADC/I2C/strapping constraints) and arranges components monotonically by pin Z-coordinate for **0 signal crossings**, while [`JumperWires3D.tsx`](./src/components/JumperWires3D.tsx) aligns paired bus terminals (`I2C`, `HC-SR04`, `Rotary`) so wires never twist.

3. **3 Real Microcontroller Profiles with Electrical Guardrails**
   - **ESP32 DevKit V1** (30-pin PCB, MicroPython `main.py`, input-only `GPIO34–39` & strapping pin protection, I2C `GPIO21/22`).
   - **Arduino Uno R3** (ATmega328P, Arduino C++ `sketch.ino`, strict hardware PWM `~D3/D5/D6/D9/D10/D11`, I2C `A4/A5`, 50 mA 3.3V LDO audit).
   - **ESP32-S3-BOX / BOX-3** (2.4" `ILI9342C`/`ST7789` built-in SPI LCD auto-detecting BOX `BL=IO45` vs BOX-3 `BL=IO47` & active-HIGH `RST=IO48`, touch + Pmod1/Pmod2 expansion).

4. **Real-Time Electrical Safety, Export & Physical Flashing**
   - **Live Power Budget Meter** ([`src/engine/powerBudget.ts`](./src/engine/powerBudget.ts)): Computes per-rail mA draw (`3.3V`, `5V`, USB total) and warns on regulator or USB overloads.
   - **1-Click Build Pack ZIP** ([`src/engine/buildPackExporter.ts`](./src/engine/buildPackExporter.ts)): Pure-TypeScript zero-dependency ZIP containing firmware (`main.py` / `sketch.ino`), `BOM.csv` (with Amazon & Taobao links), pin-by-pin `WIRING_GUIDE.md`, and `project.json`.
   - **Verified WebSerial Raw REPL Flashing** ([`src/engine/webSerialBridge.ts`](./src/engine/webSerialBridge.ts)): Verifies `raw REPL` handshake, writes `main.py` in 64-byte USB-CDC safe chunks, confirms flash byte size (`FLASH_VERIFIED`), and soft-reboots.

---

## How to Use (2-Minute Judge Demo Walkthrough)

1. **Explore the 3D Workbench & 3 Instant Presets**
   - Switch between **Dino Arcade** (press `Space` or click the 3D Push Button to jump with Web Audio piezo chirp, OLED animation, and bulb sync), **Color Light Show** (4 multi-color PWM bulbs + OLED visualizer in `CHASE`/`SPARKLE`/`STROBE`/`BREATHE`), and **Christmas Jingle Bells** (~5s melody + pixel-art Christmas tree + beat-synced bulbs).
   - Switch target boards in the top-left selector (**ESP32 DevKit V1**, **Arduino Uno R3**, **ESP32-S3-BOX**) and watch pins, 3D hardware meshes, power budgets, and firmware (`main.py` ↔ `sketch.ino`) remap automatically.

2. **Test the Two-Stage Gemini Copilot (`Gemini Chat` drawer on the left)**
   - **Test Stage 1 (Decisions API Gate):** Send an off-topic message such as `"What is the weather in Tokyo?"` → `gemini-decision-1` blocks it (`≥ 90%` not hardware, `0` output tokens) with a helpful fallback reply before reaching `gemini-4-neon`.
   - **Test Stage 2 (Live Thinking + Circuit Mutation):** Send `"Add a blue bulb that lights up only when Dino hits a barrier"` or `"Build a traffic light"` → watch `gemini-decision-1` pass it (`< 90%` not hardware) and `gemini-4-neon` stream live thinking while adding the 3D bulb, wiring a safe PWM pin, and updating firmware.

3. **Test Spatial Wire Untangling**
   - Drag two peripherals across the PCB so wires cross each other — the Copilot status strip flags live crossing counts (`N crossings · M cross-PCB`).
   - Click **Optimize wires** (or ask *"Optimize my spatial layout so no wires cross"*) → Gemini 4 Neon inspects the exact crossing pairs and untangles the workbench to **0 crossings**.

4. **Inspect Code, Power, BOM & Build Pack**
   - Open **Code & Serial** to inspect auto-synced MicroPython / Arduino C++, click **Export build pack** to download the complete maker ZIP, or click **Connect USB** in Chrome to flash a physical MicroPython board.
   - Open **Bill of Materials** to inspect itemized retail costs (counting multi-instance parts), request Gemini swap alternatives, and open direct **Amazon** / **Taobao** purchase links.

---

## Repository Structure

```text
├── server/
│   └── index.mjs                      # Express API: Gemini Decisions API gate, Vertex AI gemini-4-neon SSE, BOM & debug routes
├── src/
│   ├── App.tsx                        # Workspace state, multi-board switching, Copilot operation executor
│   ├── components/
│   │   ├── Board3D.tsx                # Procedural 3D PCBs (ESP32 DevKit V1, Arduino Uno R3, ESP32-S3-BOX w/ live LCD)
│   │   ├── Peripherals3D.tsx          # Interactive 3D components + drag-on-workbench collision handling
│   │   ├── JumperWires3D.tsx          # Parallel non-twisting 3D wire harness curves
│   │   ├── StudioViewport3D.tsx       # R3F canvas, live OLED simulation ticker, Sensors & Power Budget overlays
│   │   ├── GeminiChatPanel.tsx        # Collapsible SSE Thinking drawer, Decision API telemetry, Optimize wires bar
│   │   ├── CodeStudioView.tsx         # Monaco firmware editor, WebSerial monitor, Gemini traceback debugger
│   │   └── InventoryBomView.tsx       # Itemized multi-instance BOM, Gemini alternative advisor, Amazon/Taobao links
│   ├── data/
│   │   ├── boardProfiles.ts           # Pinouts, electrical capabilities, and 3D coordinates for all 3 boards
│   │   ├── boardCases.ts              # Dino Arcade, Color Light Show, and Christmas Jingle Bells presets
│   │   └── catalog.ts                 # 10 components + Gemini alternatives, pricing, and e-commerce links
│   └── engine/
│       ├── wireLayoutOptimizer.ts     # 2D crossing analyzer & planar zero-crossing spatial layout optimizer
│       ├── pinValidator.ts            # Electrical pin-conflict, strapping, input-only & PWM validator
│       ├── powerBudget.ts             # Live 3.3V / 5V / USB current-draw calculator
│       ├── micropythonGenerator.ts    # Synced MicroPython generator (ESP32 & ESP32-S3-BOX / BOX-3 auto-detect)
│       ├── arduinoCodeGenerator.ts    # Synced Arduino C++ (.ino) generator (Arduino Uno R3)
│       ├── buildPackExporter.ts       # Pure-TS ZIP builder (firmware + BOM.csv + WIRING_GUIDE.md)
│       └── webSerialBridge.ts         # Verified Chrome WebSerial Raw REPL flasher & Virtual Board simulator
├── Dockerfile                         # Multi-stage Node 20 Alpine build & production container
└── scripts/deploy.sh                  # Cloud Run deployment helper
```

---

## Local Development

```bash
npm install

# Terminal 1: Start Express API server on http://localhost:8080
GOOGLE_CLOUD_PROJECT=<your-gcp-project> \
GOOGLE_CLOUD_LOCATION=global \
GEMINI_API_KEY=<your-gemini-decision-api-key> \
npm run dev:server

# Terminal 2: Start Vite frontend on http://localhost:5173 (proxies /api -> :8080)
npm run dev
```

Or build and run the single-container production server locally on port `8080`:

```bash
npm run build
npm start
```

### Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `GOOGLE_CLOUD_PROJECT` | *(required for Vertex AI)* | GCP project hosting Vertex AI `gemini-4-neon` (uses ADC on Cloud Run) |
| `GOOGLE_CLOUD_LOCATION` | `global` | Vertex AI location for `gemini-4-neon` |
| `GEMINI_CHAT_MODEL` | `gemini-4-neon` | Flagship reasoning model for Hardware Copilot SSE |
| `GEMINI_MODEL` | `gemini-3-flash-preview` | Fast model for BOM advisor & serial traceback debugger |
| `GEMINI_API_KEY` | *(optional)* | Authenticates Stage 1 **Gemini Decisions API** (`gemini-decision-1`) |
| `GEMINI_DECISION_CONFIDENCE_THRESHOLD` | `0.9` | Blocks prompts only when `P("not hardware") >= 0.90` |

---

## Deploy to Google Cloud Run

```bash
docker build --platform linux/amd64 \
  -t us-central1-docker.pkg.dev/<PROJECT>/esp32-studio-images/esp32-programming-studio:latest .

docker push us-central1-docker.pkg.dev/<PROJECT>/esp32-studio-images/esp32-programming-studio:latest

gcloud run deploy esp32-programming-studio \
  --project=<PROJECT> \
  --region=us-central1 \
  --image=us-central1-docker.pkg.dev/<PROJECT>/esp32-studio-images/esp32-programming-studio:latest \
  --update-env-vars=GOOGLE_CLOUD_PROJECT=<PROJECT>,GOOGLE_CLOUD_LOCATION=global,GEMINI_API_KEY=<YOUR_KEY> \
  --quiet
```

> **Note:** Cloud Run provides an automatic `https://*.run.app` TLS endpoint, which satisfies Chrome's Secure Context requirement for flashing physical ESP32 / ESP32-S3-BOX boards over the **WebSerial API**.
