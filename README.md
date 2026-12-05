# Hardware Boarding Copilot — AI-Native 3D Multi-Board Hardware Studio

> **Turn voice or natural language into electrically validated 3D circuits, untangled zero-crossing wiring, interactive audio/OLED simulations, itemized BOMs, and flash-ready MicroPython / Arduino C++ firmware — powered by Google's multi-model Gemini stack (`gemini-decision-1` + `gemini-3-flash-preview` + Vertex AI `gemini-4-neon`), Google Cloud Skill Registry, and Cloud Run.**

- **Live Production App (HTTPS / WebSerial-ready):** https://esp32-programming-studio-1018500164537.us-central1.run.app
- **Live Cloud Skill Registry Feed (`agentregistry.googleapis.com`):** [`/api/skills`](https://esp32-programming-studio-1018500164537.us-central1.run.app/api/skills)
- **Live System Health & Multi-Model Telemetry:** [`/api/health`](https://esp32-programming-studio-1018500164537.us-central1.run.app/api/health)
- **3-Minute Hackathon Demo Script & Voiceover:** [`docs/HACKATHON_DEMO_TRANSCRIPT.md`](./docs/HACKATHON_DEMO_TRANSCRIPT.md)

---

## Executive Summary & Business Value

### The Problem
Building embedded hardware still forces engineers, makers, and students to stitch together **five disconnected workflows**: PDF pinout datasheets, breadboard wiring tools, power-budget spreadsheets, local firmware IDEs (with USB driver setup), and serial debuggers. One mistake—driving an output on an ESP32 input-only pin (`GPIO34–39`), pulling a boot-strapping pin (`GPIO12`), overloading an Arduino Uno's `50 mA` 3.3V regulator, or tangling jumper wires—causes silent boot failures or damaged boards.

### Why It Wins Commercially (Target Markets & Monetization)

| Segment | Pain Point Solved | Business Value / Go-to-Market |
| :--- | :--- | :--- |
| **STEM Education & Universities** | Zero local IDE/driver friction; prevents students from frying physical boards before testing logic. | **Classroom SaaS seats** running 100% in Chrome/Chromebooks with instant virtual & WebSerial flashing. |
| **IoT Startups & Rapid Prototyping Teams** | Compresses concept → verified wiring → working firmware from **2–4 hours to < 2 minutes**, with instant cross-board portability (`ESP32` ↔ `Arduino Uno` ↔ `ESP32-S3-BOX`). | **Team Pro subscriptions** + shared Build Pack exports (`firmware`, `BOM.csv`, `WIRING_GUIDE.md`) and custom enterprise Skill Registry catalogs. |
| **Silicon Vendors & Distributors** *(Espressif, Arduino, Seeed, Adafruit, DigiKey)* | Static PDF datasheets have high drop-off and slow dev-kit adoption. | **Embeddable "Try Board in 3D" Copilot & Affiliate BOM Commerce** — converts hardware exploration directly into verified parts carts (already integrated with retail pricing, Gemini drop-in swaps, and Amazon/Taobao purchase links). |

### Quantifiable Impact & Unit Economics

| Dimension | Traditional Workflow | Hardware Boarding Copilot |
| :--- | :--- | :--- |
| **Idea → Working Circuit + Firmware** | 2–4 hours across 5 tools | **< 2 minutes** via voice or text in 1 browser tab |
| **Electrical & Pin Safety** | Manual datasheet lookup; discovered after wiring | **Automated pre-wire validation** (pin conflicts, strapping/input-only guards, live `3.3V`/`5V`/USB mA power meter) |
| **AI Inference Cost Control** | Every prompt hits expensive flagship model with huge static prompt | **2-Stage Routing + Modular Skills:** `gemini-decision-1` blocks off-topic prompts (`≥ 75%`) at **0 output tokens (~135 ms)**; **Google Cloud Skill Registry** loads only the active board + catalog skills |
| **Hardware-to-Physical Handoff** | Manual copy-paste & hand-drawn wiring notes | **1-Click Build Pack ZIP** + **Direct HTTPS WebSerial Raw REPL Flashing** |

### Differentiation (Why Not Just ChatGPT + a Static Simulator?)

| Capability | Generic LLM Chat | Traditional Circuit Simulators | **Hardware Boarding Copilot** |
| :--- | :---: | :---: | :---: |
| Voice / Natural-Language Hardware Design | Partial (text only) | No | **Yes (Gemini 3 Flash STT + Gemini 4 Neon)** |
| Live 3D Circuit, Audio & OLED Simulation | No | Manual drag/wire | **Yes (3D PCB, Web Audio Piezo, Dynamic OLED/LCD, Code-Driven NeoPixel)** |
| Planar Zero-Crossing Spatial Wire Optimizer | No | No | **Yes (2D crossing telemetry → 0-crossing auto-layout)** |
| Cloud-Managed Board & Component Skill Registry | Static prompt | Hardcoded | **Yes (Live Google Cloud `agentregistry.googleapis.com`)** |
| Direct Browser-to-Board USB Flashing + BOM | No | Rare | **Yes (Verified WebSerial Raw REPL + Priced BOM & Swaps)** |

---

## Google Technology Architecture

| Google Technology | Role in Production Architecture |
| :--- | :--- |
| **Gemini Decisions API (`gemini-decision-1`)** | **Stage 1 Pre-Flight Relevance Gate (`0` output tokens, ~135 ms):** Evaluates calibrated `P("not hardware")` via `type: "noul"`. Prompts `< 75%` off-topic pass to Gemini 4 Neon; off-topic traffic (`≥ 75%`) is short-circuited with a helpful fallback reply before spending flagship reasoning tokens. |
| **Google Cloud Agent Registry / Skill Registry (`agentregistry.googleapis.com`)** | **Live Versioned Hardware Knowledge (`STATE_ACTIVE`):** Hosts 5 security-scanned Agent Skills (`private-board-esp32-devkit-v1`, `private-board-arduino-uno-r3`, `private-board-esp32-s3-box`, `private-hardware-components-catalog`, `private-spatial-wiring-and-layout`), synced live on Cloud Run via Metadata Server ADC with automatic local `skills/*/SKILL.md` fallback. |
| **Vertex AI `gemini-4-neon` (`@google/genai`)** | **Stage 2 Hardware Architect, Spatial Wire Optimizer & Song Composer:** Runs with `ThinkingLevel.MEDIUM` and `includeThoughts: true`, streaming live chain-of-thought reasoning over **SSE (`POST /api/gemini/chat-stream`)** alongside strict `responseSchema` outputs (`operations[]`, `lightShowPattern`, `songConfig`, `updatedCode`). |
| **Gemini Flash (`gemini-3-flash-preview` / `gemini-3.5-flash-lite`)** | Powers **Hardware-Tuned Voice STT** (`POST /api/gemini/transcribe` with live 10-bar Web Audio waveform & RMS silence gating), **BOM Drop-In Alternative Advisor** (`/api/gemini/suggest-alternative`), and **Serial Traceback Debugger** (`/api/gemini/debug-serial`). |
| **Vertex AI Grounding with Google Search (`tools: [{ googleSearch: {} }]`)** | **Async Non-Blocking Fact & Price Grounding (`POST /api/gemini/grounding`):** Runs out-of-band after primary Copilot, BOM, and Serial Debugger responses render—hydrating clickable Google Search datasheet, errata, and live retail pricing citations (`groundingMetadata.groundingChunks`) with 10-minute caching and zero UI blocking. |
| **Vertex AI Context Caching (`server/contextCache.mjs`)** | **Explicit + Implicit Prefix Caching (`GET /api/cache/status`):** Separates static board specs & Skill Registry instructions into a deterministic prefix for automatic Vertex AI implicit KV caching while warming explicit 1-hour `aiClient.caches.create(...)` caches in the background and tracking `cachedContentTokenCount` hits. |
| **Vertex AI RAG Engine (`server/ragEngine.mjs`)** | **3-Tier Datasheet & Errata Retrieval (`GET /api/rag/status`, `POST /api/rag/retrieve`):** Queries managed Vertex AI RAG Engine (`:retrieveContexts` via `VERTEX_RAG_CORPUS`) → Vertex AI `text-embedding-005` vector retrieval over [`datasheets/hardware-rag-corpus.json`](./datasheets/hardware-rag-corpus.json) (16 curated electrical/errata chunks) → sub-2ms lexical fallback. |
| **Vertex AI Managed Agent Runtime (`server/managedAgent.mjs` + `agents/hardware_copilot_agent.py`)** | **Managed Agent Engine Integration (`GET /api/agent/status`):** Routes Gemini Copilot turns through Google Cloud's Managed Agent Runtime (`:streamQuery` / `:query` with managed sessions when `VERTEX_AGENT_ENGINE_RESOURCE` is configured) backed by an ADK agent definition with hardware verification tools, falling back cleanly to direct Vertex AI `gemini-4-neon`. |
| **Isolated Firmware Build & Security Audit Sandbox (`server/firmwareSandbox.mjs`)** | **Pre-Flash Security & Syntax Sandbox (`POST /api/firmware/audit`):** Validates MicroPython (`python3 -I -B` non-executing AST compiler) and Arduino C++ (`node --disallow-code-generation-from-strings`) inside an ephemeral, stripped-environment child process (zero host/GCP secrets exposed, 3s timeout) to block unsafe `eval`/`exec`/filesystem calls, hardcoded secrets, and dangerous pin/PWM errors before flashing. |
| **Google Cloud Run + Artifact Registry** | Single-container Node.js/Express + React/Vite deployment with zero-config ADC for Vertex AI & Agent Registry, plus automatic `https://*.run.app` TLS satisfying Chrome's Secure Context requirement for physical **WebSerial** flashing. |

### Multi-Model Gemini, Managed Agent, Skill Registry, RAG & Sandbox Pipeline

```mermaid
flowchart LR
    U["Text or Voice Input<br/>(Mic + 10-Bar Waveform)"] --> STT["Gemini Audio STT<br/>gemini-3-flash-preview<br/>POST /api/gemini/transcribe"]
    U --> API["Express SSE Endpoint<br/>POST /api/gemini/chat-stream"]
    STT --> API
    API --> GATE["Stage 1: Gemini Decisions API<br/>gemini-decision-1 · 0 output tokens"]
    GATE -- "P(not hardware) >= 75%" --> BLOCK["Filtered Fallback Reply<br/>Zero traffic to Neon"]
    GATE -- "P(not hardware) < 75%" --> SKILLS["Google Cloud Skill Registry +<br/>Vertex AI RAG Engine (Datasheets)"]
    SKILLS --> CACHE["Vertex AI Context Cache<br/>(Explicit + Implicit Prefix)"]
    CACHE --> NEON["Stage 2: Managed Agent Runtime /<br/>Vertex AI gemini-4-neon (SSE Thinking)"]
    NEON -- "SSE event: thought" --> UI["Live Thinking Drawer"]
    NEON -- "SSE event: done (ops + songConfig)" --> SCENE["3D PCB + Wire Optimizer +<br/>Live Piezo/OLED + Synced Firmware"]
    SCENE --> SANDBOX["Isolated Firmware Audit Sandbox<br/>POST /api/firmware/audit<br/>(Stripped-Env AST + Pin Safety)"]
    SCENE -. "Async non-blocking<br/>POST /api/gemini/grounding" .-> GS["Vertex AI Google Search Grounding<br/>Live Datasheet & Price Citations"]
```

---

## Technical Merit & Engineering Highlights

1. **Live Google Cloud Skill Registry Integration (`agentregistry.googleapis.com` + [`server/skillRegistry.mjs`](./server/skillRegistry.mjs))**
   - Replaces monolithic prompt engineering with 5 versioned, security-scanned Agent Skills hosted in Google Cloud (`GET /api/skills`, `POST /api/skills/sync`) and mirrored in `skills/*/SKILL.md` for zero-downtime local fallback:
     - `board-esp32-devkit-v1` — ESP32-WROOM-32 pinout, input-only/strapping guardrails, ADC1 Wi-Fi safety, `800 mA` 3.3V / `500 mA` USB power budget
     - `board-arduino-uno-r3` — ATmega328P strict hardware PWM (`~D3/D5/D6/D9/D10/D11`), 50 mA 3.3V LDO limit, `A4/A5` I2C
     - `board-esp32-s3-box` — 2.4" `ILI9342C`/`ST7789` LCD reserved pins, BOX vs BOX-3 `BL`/`RST` differences, Pmod1/Pmod2
     - `hardware-components-catalog` — 10 components + 10 Gemini alternatives, mA current draw, retail pricing, reactive behaviors
     - `spatial-wiring-and-layout` — 2D crossing elimination, left/right rail balancing, monotonic Z-ordering
   - Cloud Run authenticates via GCE Metadata Server ADC, extracts live `SKILL.md` ZIP revisions (`?alt=media`) with a zero-dependency Node `zlib` extractor, injects only the active board + catalog (+ spatial) skills per turn, and surfaces active skill badges in the UI.

2. **Voice Audio Input with Hardware-Tuned Gemini STT (`POST /api/gemini/transcribe`)**
   - Built-in **Voice** button in [`GeminiChatPanel.tsx`](./src/components/GeminiChatPanel.tsx) records via `MediaRecorder` with a live 10-bar Web Audio `AnalyserNode` waveform meter and client-side peak RMS silence gating (`< 0.012` prevents empty-clip hallucinations).
   - Accurately transcribes embedded terminology (`ESP32-S3-BOX`, `GPIO13`, `SSD1306`, `NeoPixel`, `SG90`, `DHT22`, `PWM`, `I2C`) using **`gemini-3-flash-preview`** (with `gemini-3.5-flash-lite` fallback).

3. **Live Streaming Gemini 4 Neon Thinking & Closed-Loop 3D Simulation**
   - [`server/index.mjs`](./server/index.mjs) streams progressive `event: meta`, `event: thought`, `event: status`, and `event: done` SSE frames directly from `aiClient.models.generateContentStream(...)` into the collapsible Thinking drawer.
   - **Dynamic Melody & Multi-Theme OLED/LCD Engine** ([`audioEngine.ts`](./src/engine/audioEngine.ts), [`christmasOled.ts`](./src/engine/christmasOled.ts)): Ask Copilot to change *Jingle Bells* into *Happy Birthday to You* (or *Twinkle Twinkle Little Star*, *Ode to Joy*, etc.) and Gemini 4 Neon returns structured `songConfig` (`notes[]` pitch frequencies + `theme` + OLED lyrics) that immediately plays on the 3D Piezo Ring Bell, animates a Birthday Cake with flickering candles on the 3D OLED/S3-BOX LCD, pulses the bulbs/NeoPixel ring, and regenerates synced firmware.
   - **Realistic Code-Driven NeoPixel Ring** ([`Peripherals3D.tsx`](./src/components/Peripherals3D.tsx)): Starts unlit when placed on the workbench and only fires its 8-LED chasing sweep + expanding 3D luminous halo when triggered by firmware code or reactive behavior.

4. **Planar Spatial Wire-Routing & Anti-Crossing Optimizer**
   - [`src/engine/wireLayoutOptimizer.ts`](./src/engine/wireLayoutOptimizer.ts) computes exact 2D segment-segment intersections (`signalCrossings`), detects wires draped across the MCU (`crossBoardCount`), and feeds live spatial telemetry + header pin geometry into Gemini 4 Neon.
   - Invoking `optimize_wiring` (via chat or the 1-click **Optimize wires** button) balances peripherals across safe left/right header pins in monotonic Z-order for **0 signal crossings**, while [`JumperWires3D.tsx`](./src/components/JumperWires3D.tsx) aligns paired bus terminals (`I2C`, `HC-SR04`, `Rotary`) so harnesses never twist.

5. **3 Real Microcontroller Profiles, Electrical Safety & Physical / Virtual Flashing**
   - **ESP32 DevKit V1** (MicroPython `main.py`, `800 mA` 3.3V / `500 mA` USB), **Arduino Uno R3** (Arduino C++ `sketch.ino`, `50 mA` 3.3V LDO / `500 mA` USB), and **ESP32-S3-BOX / BOX-3** (2.4" color SPI LCD auto-detecting BOX `BL=IO45` vs BOX-3 `BL=IO47` & active-HIGH `RST=IO48`, `500 mA` 3.3V / `900 mA` USB-C).
   - **Live Power Budget Meter** ([`powerBudget.ts`](./src/engine/powerBudget.ts)) audits `3.3V`, `5V`, and USB host current limits in real time, plus **3D Collision Physics** ([`collision3D.ts`](./src/engine/collision3D.ts)) and **Interactive Sensor Sliders** (ambient lux, ultrasonic distance, rotary speed, temperature/humidity).
   - **1-Click Build Pack ZIP** ([`buildPackExporter.ts`](./src/engine/buildPackExporter.ts)) exports firmware + `BOM.csv` (Amazon & Taobao links) + `WIRING_GUIDE.md` + `project.json`.
   - **Verified WebSerial Raw REPL & Virtual Board Mode** ([`webSerialBridge.ts`](./src/engine/webSerialBridge.ts)) writes `main.py` in 64-byte USB-CDC safe chunks, verifies written byte count (`FLASH_VERIFIED`), and soft-reboots physical MicroPython boards (ESP32 DevKit V1 and MicroPython-flashed ESP32-S3-BOX) directly from Chrome/Edge desktop over HTTPS. Physical Arduino Uno R3 connects as a live 115200-baud Serial Monitor (with `sketch.ino` download for `arduino-cli` / Arduino IDE), while **Virtual Board mode** simulates flashing (`main.py` and `avr-gcc`/`avrdude` `sketch.ino`) in-browser with zero hardware.

---

## How to Use (2-Minute Judge Walkthrough)

1. **Explore the 3D Workbench & 3 Presets**
   - Press `Space` (or click the 3D Push Button) in **Dino Arcade** to jump with Web Audio piezo chirp, angled OLED animation, and bulb sync. Switch to **Color Light Show** (`CHASE`/`SPARKLE`/`STROBE`/`BREATHE`) or **Christmas Jingle Bells**.
   - Switch target boards in the top-left selector (**ESP32 DevKit V1**, **Arduino Uno R3**, **ESP32-S3-BOX**) and watch 3D PCBs, pinouts, power budgets, and firmware (`main.py` ↔ `sketch.ino`) remap automatically.

2. **Test Stage 1 Decisions API Gate + Stage 2 Voice Input & Skill Registry (`Gemini Chat`)**
   - **Stage 1 Block (`≥ 75%`):** Send `"What is the weather in Tokyo?"` → blocked by `gemini-decision-1` (`0` output tokens, ~135 ms) before reaching `gemini-4-neon`.
   - **Stage 2 Voice + Skill Registry + Code-Driven NeoPixel:** Click **Voice**, speak `"Add a red bulb that lights up only when Dino hits a barrier, and add a NeoPixel ring that rings on game over"`, and click **Stop & send**. Watch Gemini 3 Flash transcribe, Decisions API pass (`< 75%`), Google Cloud Skill Registry badges load, and Gemini 4 Neon stream live Thinking. Notice the NeoPixel Ring stays unlit until Dino hits a cactus!

3. **Test Live Song & OLED Animation Synthesis**
   - Switch to **Christmas Jingle Bells**, then ask Copilot: `"Change the song of Jingle Bells into Happy Birthday to You"` → hear the 3D Piezo Ring Bell immediately play all 25 notes while the 3D OLED switches to an animated Birthday Cake with flickering candles.

4. **Test Spatial Wire Untangling, BOM & Physical Flashing**
   - Drag two peripherals across the PCB so wires cross, then click **Optimize wires** → Gemini 4 Neon untangles the layout to **0 crossings**.
   - Open **Code & Serial** to inspect synced firmware (with bidirectional melody & NeoPixel code-to-sim sync), export a **Build Pack ZIP**, or click **Connect USB** in Chrome/Edge desktop to flash an ESP32 / MicroPython S3-BOX (or use **Virtual Board mode** with zero hardware); open **Bill of Materials** for multi-instance retail pricing, Gemini drop-in swaps, and Amazon/Taobao links.

---

## Repository Structure

```text
├── docs/
│   ├── HACKATHON_DEMO_TRANSCRIPT.md         # 3-minute hackathon demo video script & voiceover
│   └── TECHNICAL_PLAN.md                    # Architecture & implementation plan
├── skills/
│   ├── board-esp32-devkit-v1/SKILL.md       # ESP32 DevKit V1 electrical & pinout skill (synced w/ GCP)
│   ├── board-arduino-uno-r3/SKILL.md        # Arduino Uno R3 PWM, 50mA LDO & pinout skill (synced w/ GCP)
│   ├── board-esp32-s3-box/SKILL.md          # ESP32-S3-BOX / BOX-3 LCD & Pmod skill (synced w/ GCP)
│   ├── hardware-components-catalog/SKILL.md # 10 components, alternatives, power & behaviors (synced w/ GCP)
│   └── spatial-wiring-and-layout/SKILL.md   # Planar zero-crossing spatial routing rules (synced w/ GCP)
├── server/
│   ├── index.mjs                            # Express API: Audio STT, Decision API gate, Vertex AI gemini-4-neon SSE
│   └── skillRegistry.mjs                    # Live Google Cloud Agent Registry sync + local SKILL.md fallback
├── src/
│   ├── App.tsx                              # Workspace state, multi-board switching, Copilot operation & song executor
│   ├── components/
│   │   ├── Board3D.tsx                      # Procedural 3D PCBs (ESP32 DevKit V1, Arduino Uno R3, ESP32-S3-BOX LCD)
│   │   ├── Peripherals3D.tsx                # Interactive 3D components, code-driven NeoPixel Ring, angled OLED
│   │   ├── JumperWires3D.tsx                # Parallel non-twisting 3D wire harness curves
│   │   ├── StudioViewport3D.tsx             # R3F canvas, live OLED/melody ticker, Sensors & Power Budget overlays
│   │   ├── GeminiChatPanel.tsx              # Voice STT waveform, Decisions telemetry, Skill badges, SSE Thinking drawer
│   │   ├── CodeStudioView.tsx               # Monaco firmware editor, WebSerial monitor, Gemini traceback debugger
│   │   └── InventoryBomView.tsx             # Itemized multi-instance BOM, Gemini alternative advisor, buy links
│   ├── data/
│   │   ├── boardProfiles.ts                 # Pinouts, electrical capabilities, and 3D coordinates for all 3 boards
│   │   ├── boardCases.ts                    # Dino Arcade, Color Light Show, and Christmas Jingle Bells presets
│   │   └── catalog.ts                       # 10 components + Gemini alternatives, pricing, and e-commerce links
│   └── engine/
│       ├── audioEngine.ts                   # Dynamic Web Audio piezo synthesizer & code-to-melody parser
│       ├── christmasOled.ts                 # Multi-theme 128×64 OLED pixel-art renderer (Christmas, Birthday, Stars, etc.)
│       ├── wireLayoutOptimizer.ts           # 2D crossing analyzer & planar zero-crossing spatial layout optimizer
│       ├── pinValidator.ts                  # Electrical pin-conflict, strapping, input-only & PWM validator
│       ├── powerBudget.ts                   # Live 3.3V / 5V / USB current-draw calculator
│       ├── micropythonGenerator.ts          # Synced MicroPython generator (ESP32 & ESP32-S3-BOX / BOX-3 auto-detect)
│       ├── arduinoCodeGenerator.ts          # Synced Arduino C++ (.ino) generator (Arduino Uno R3)
│       ├── buildPackExporter.ts             # Pure-TS ZIP builder (firmware + BOM.csv + WIRING_GUIDE.md)
│       └── webSerialBridge.ts               # Verified Chrome WebSerial Raw REPL flasher & Virtual Board simulator
├── Dockerfile                               # Multi-stage Node 20 Alpine build & production container
└── scripts/deploy.sh                        # Cloud Run deployment helper
```

---

## Local Development & Deployment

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

### Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `GOOGLE_CLOUD_PROJECT` | *(required for Vertex AI & Skill Registry)* | GCP project hosting Vertex AI `gemini-4-neon` & `agentregistry.googleapis.com` |
| `GOOGLE_CLOUD_LOCATION` | `global` | Vertex AI location for `gemini-4-neon` |
| `GEMINI_CHAT_MODEL` | `gemini-4-neon` | Flagship reasoning model for Hardware Copilot SSE (`POST /api/gemini/chat-stream` & `/api/gemini/chat`) |
| `GEMINI_MODEL` | `gemini-3-flash-preview` | Fast multimodal model for `vibe-wire`, BOM advisor & `/api/gemini/debug-serial` |
| `GEMINI_STT_MODEL` | `gemini-3-flash-preview` | Primary speech-to-text model for `/api/gemini/transcribe` (falls back to `GEMINI_STT_FALLBACK_MODEL`, default `gemini-3.5-flash-lite`) |
| `GEMINI_API_KEY` | *(optional)* | Authenticates Stage 1 **Gemini Decisions API** (`gemini-decision-1`) & API-key fallback (can also be overridden via `GEMINI_DECISION_API_KEY`) |
| `GEMINI_DECISION_CONFIDENCE_THRESHOLD` | `0.75` | Blocks off-topic prompts when `P("not hardware") >= 0.75` |
| `GCP_SKILL_REGISTRY_LOCATION` | `global` | Google Cloud Agent Registry region for live `SKILL.md` sync |
| `VERTEX_AGENT_ENGINE_RESOURCE` | *(optional)* | Vertex AI Managed Agent Engine resource (`projects/.../locations/.../reasoningEngines/...`) for Gemini Copilot runtime |
| `VERTEX_RAG_CORPUS` | *(optional)* | Managed Vertex AI RAG Engine corpus resource (`projects/.../locations/.../ragCorpora/...`) |
| `VERTEX_EXPLICIT_CACHE_ENABLED` | `true` | Enables background 1-hour explicit Vertex AI context cache warming alongside implicit prefix caching |

### Deploy to Google Cloud Run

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

> **Note:** Grant `roles/agentregistry.viewer` to the Cloud Run service account so `server/skillRegistry.mjs` pulls live `STATE_ACTIVE` skills directly from Google Cloud Agent Registry (`agentregistry.googleapis.com`). Cloud Run automatically serves HTTPS (`https://*.run.app`), satisfying Chrome's Secure Context requirement for physical **WebSerial** flashing.
