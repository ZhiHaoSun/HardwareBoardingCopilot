# Hardware Boarding Copilot — Technical Architecture & Implementation Plan

**Supported Hardware:** ESP32 DevKit V1 (`ESP32-WROOM-32`), Arduino Uno R3 (`ATmega328P`), ESP32-S3-BOX / BOX-3 (`ESP32-S3` + 2.4" SPI LCD)  
**AI & Cloud Stack:** Gemini Decisions API (`gemini-decision-1`), Vertex AI `gemini-4-neon` (live streaming Thinking), Gemini 3 Flash (`gemini-3-flash-preview` / `gemini-3.5-flash-lite`), Google Cloud Agent Registry / Skill Registry (`agentregistry.googleapis.com`), Google Cloud Run & Artifact Registry  
**Live Deployment (HTTPS / WebSerial):** https://esp32-programming-studio-1018500164537.us-central1.run.app  
**Target Demo Duration:** 3 Minutes (see full script in [`docs/HACKATHON_DEMO_TRANSCRIPT.md`](./HACKATHON_DEMO_TRANSCRIPT.md))

---

## 1. System & Google Cloud Architecture

Deploying as a single containerized service on **Google Cloud Run** solves three production requirements at once:
1. **Zero-Config Cloud Identity (ADC):** Cloud Run authenticates directly to **Vertex AI (`gemini-4-neon`)** and **Google Cloud Agent Registry / Skill Registry (`agentregistry.googleapis.com`)** using the GCE Metadata Server service account (`roles/aiplatform.user` + `roles/agentregistry.viewer`), while `GEMINI_API_KEY` stays server-side for the Stage 1 **Gemini Decisions API** (`gemini-decision-1`).
2. **Cost-Controlled Multi-Model Routing:** Every Copilot turn passes through a fast `0`-output-token **Decisions API pre-flight gate** (~135 ms, `≥ 75%` off-topic threshold) before invoking flagship `gemini-4-neon`, and injects only the active board + catalog (+ spatial) skills synced from **Google Cloud Skill Registry**.
3. **Browser WebSerial HTTPS Secure Context:** Chrome's `navigator.serial` API requires HTTPS. Cloud Run provides automatic managed TLS (`https://*.run.app`), enabling direct USB flashing of physical ESP32 / ESP32-S3-BOX hardware straight from the browser.

```mermaid
flowchart TB
    User["Browser (Chrome/Edge)<br/>React Three Fiber 3D + Web Audio + Mic STT + WebSerial"]
    HW["Physical Hardware (USB 115200 Baud)<br/>ESP32 DevKit V1 / ESP32-S3-BOX / Arduino Uno"]

    subgraph GCP["Google Cloud Platform (Project: academic-no-cheat)"]
        subgraph CR["Google Cloud Run (us-central1, Port 8080, HTTPS)"]
            Express["Express API + Vite SPA (server/index.mjs)<br/>• GET /api/health · GET /api/skills · POST /api/skills/sync<br/>• POST /api/gemini/transcribe (Voice Audio STT)<br/>• POST /api/gemini/chat-stream (SSE Thinking + JSON Ops)<br/>• POST /api/gemini/suggest-alternative · /api/gemini/debug-traceback"]
            SRClient["Skill Registry Client (server/skillRegistry.mjs)<br/>Metadata ADC + Zero-Dep zlib ZIP Extractor + Local Fallback"]
        end
        DEC["Stage 1: Gemini Decisions API<br/>gemini-decision-1 (type: noul, 0 output tokens, >=75% block)"]
        REG["Google Cloud Skill Registry<br/>agentregistry.googleapis.com/v1<br/>5 STATE_ACTIVE Private Hardware Skills"]
        NEON["Stage 2: Vertex AI gemini-4-neon<br/>ThinkingLevel.MEDIUM + includeThoughts + responseSchema"]
        FLASH["Gemini 3 Flash / 3.5 Flash Lite<br/>Audio STT · BOM Swaps · Traceback Debugger"]
        AR["Artifact Registry<br/>linux/amd64 Multi-Stage Docker Images"]
    end

    User <-->|HTTPS + SSE| Express
    User <-->|WebSerial Raw REPL| HW
    Express <-->|Pre-Flight Relevance| DEC
    Express --- SRClient
    SRClient <-->|ADC + ?alt=media ZIP| REG
    Express <-->|Streaming Thoughts + Structured Ops| NEON
    Express <-->|Multimodal Audio + Fast JSON| FLASH
    AR --> CR
```

---

## 2. Multi-Model Gemini & Google Cloud Skill Registry Pipeline

### 2.1 Voice Audio Input STT (`POST /api/gemini/transcribe`)
- Captures browser microphone audio via `MediaRecorder` with a live 10-bar Web Audio `AnalyserNode` waveform meter in [`src/components/GeminiChatPanel.tsx`](../src/components/GeminiChatPanel.tsx).
- Applies a client-side peak RMS silence gate (`peakRms < 0.012`) plus server-side `hasSpeech` JSON schema validation (`temperature: 0`) to prevent silence hallucinations.
- Uses **`gemini-3-flash-preview`** (with automatic **`gemini-3.5-flash-lite`** fallback) prompted with embedded electronics vocabulary (`ESP32`, `ESP32-S3-BOX`, `Arduino Uno R3`, `GPIO`, `PWM`, `I2C`, `SSD1306`, `NeoPixel`, `SG90`, `DHT22`, `HC-SR04`, etc.).

### 2.2 Stage 1 Relevance Gate (`gemini-decision-1`)
- Calls `https://generativelanguage.googleapis.com/v1beta/decisions` (`type: "noul"`, `0` output tokens, ~135 ms latency) to compute calibrated `P("not hardware")`.
- **Threshold:** `GEMINI_DECISION_CONFIDENCE_THRESHOLD = 0.75` (75%).
  - `< 75%` off-topic → passes into Stage 2 (`gemini-4-neon`), surfacing a green Decision API telemetry badge in chat.
  - `≥ 75%` off-topic → short-circuits immediately with a helpful hardware-focused fallback reply without consuming flagship model tokens.

### 2.3 Google Cloud Skill Registry (`agentregistry.googleapis.com`)
All 5 hardware specification skills are packaged as Agent Skills Spec ZIP archives (`SKILL.md` with YAML frontmatter `name`, `description`, `license`, `metadata: { scope, boardId, priority, tags }`), security-scanned (`ENABLED_BLOCKING`), and activated (`STATE_ACTIVE`) in project `academic-no-cheat` (`locations/global`):

| Skill Name | Cloud Resource ID (`locations/global/skills/...`) | Scope & Dynamic Selection Rule |
| :--- | :--- | :--- |
| `board-esp32-devkit-v1` | `private-board-esp32-devkit-v1` | Injected whenever active board is `esp32`. |
| `board-arduino-uno-r3` | `private-board-arduino-uno-r3` | Injected whenever active board is `arduino-uno`. |
| `board-esp32-s3-box` | `private-board-esp32-s3-box` | Injected whenever active board is `esp32-s3-box`. |
| `hardware-components-catalog` | `private-hardware-components-catalog` | Always injected (10 parts, mA draw, retail prices, alternatives, behaviors). |
| `spatial-wiring-and-layout` | `private-spatial-wiring-and-layout` | Injected automatically when `signalCrossings > 0`, `crossBoardCount > 0`, or prompt mentions wiring/layout/moving/adding. |

- [`server/skillRegistry.mjs`](../server/skillRegistry.mjs) syncs live revisions at server startup (non-blocking) and on demand via `POST /api/skills/sync`, fetching `?alt=media` ZIP archives and extracting `SKILL.md` with a zero-dependency `node:zlib` Central Directory parser, falling back seamlessly to bundled `skills/*/SKILL.md` if GCP auth/network is unavailable.

### 2.4 Stage 2 Reasoning & Structured Operations (`gemini-4-neon`)
- Streams live chain-of-thought (`ThinkingLevel.MEDIUM`, `includeThoughts: true`) over SSE (`event: meta`, `event: thought`, `event: status`, `event: done`).
- Enforces strict JSON `responseSchema` returning:
  - `operations[]`: `add_instance`, `attach_catalog`, `update_instance`, `remove_instance`, `move_component`, `optimize_wiring` (with pin, color, 3D coordinates, and reactive `behavior`).
  - `lightShowPattern`: optional `'CHASE' | 'SPARKLE' | 'STROBE' | 'BREATHE'`.
  - `songConfig`: optional structured melody (`title`, `idleBanner`, `lyricA`, `lyricB`, `theme: 'christmas' | 'birthday' | 'stars' | 'celebration' | 'music'`, `notes: [{ freq, durMs, gapMs }]`) driving live 3D Piezo audio, 3D OLED/LCD animations, and firmware simultaneously.
  - `updatedCode`: optional custom firmware override (left empty when structured ops/songConfig fully specify the synced firmware).

---

## 3. Multi-Board Hardware Profiles & Electrical Guardrails

Defined in [`src/data/boardProfiles.ts`](../src/data/boardProfiles.ts) and enforced live by [`src/engine/pinValidator.ts`](../src/engine/pinValidator.ts) and [`src/engine/powerBudget.ts`](../src/engine/powerBudget.ts):

| Board Profile | MCU / Logic | Firmware Output | Key Electrical & Pin Guardrails | Base Kit Cost |
| :--- | :--- | :--- | :--- | :---: |
| **ESP32 DevKit V1** (30-Pin) | `ESP32-WROOM-32` @ 240 MHz (3.3V) | MicroPython (`main.py`) | Blocks outputs on input-only `GPIO34–39`; warns on strapping `GPIO0/2/5/12/15`; protects `UART0` (`GPIO1/3`); standard I2C `GPIO21/22`; 600 mA 3.3V LDO / 500 mA USB audit. | $22.50 |
| **Arduino Uno R3** | `ATmega328P` @ 16 MHz (5V) | Arduino C++ (`sketch.ino`) | Enforces strict hardware PWM on `~D3/D5/D6/D9/D10/D11`; protects `D0/D1` UART; I2C on `A4/A5`; warns when external 3.3V load exceeds `50 mA` LP2985 LDO limit. | $27.60 |
| **ESP32-S3-BOX / BOX-3** | `ESP32-S3` Dual-Core + Built-in 2.4" `ILI9342C`/`ST7789` LCD (3.3V) | MicroPython (`main.py`) | Reserves internal SPI LCD pins (`IO4–IO7`, `IO45`, `IO47`, `IO48`); `BoxLCD` firmware auto-detects BOX (`BL=IO45`, active-LOW `RST`) vs BOX-3 (`BL=IO47`, active-HIGH `RST=IO48`); exposes Pmod1/Pmod2 headers. | $49.95 |

---

## 4. Curated Component Gallery & Reactive 3D Behaviors

Defined in [`src/data/catalog.ts`](../src/data/catalog.ts) and rendered interactively in [`src/components/Peripherals3D.tsx`](../src/components/Peripherals3D.tsx):

| # | Component (`baseId`) | Protocol | Rail / Draw | 3D Visual & Simulation Behavior | Retail USD | Demo Stock | Gemini Drop-In Alternative |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| **1** | **0.96" OLED Display (`oled-ssd1306`)** | I2C (`0x3C`) | 3.3V · 20 mA | Angled toward camera (`[0.28, -0.25, 0]`); live 128×64 `CanvasTexture` (Dino, Light Show, multi-theme Song animations) | $9.95 | In Stock (42) | 1.3" SH1106 OLED ($8.95) |
| **2** | **Ring Bell (`buzzer-passive`)** | PWM | 3.3V · 15 mA | Web Audio piezo synth (jump chirp, milestone chime, dynamic melodies) + expanding 3D acoustic rings | $3.50 | In Stock (120) | Active 3.3V Buzzer ($2.75) |
| **3** | **Light Bulb (`led-bulb`)** | PWM | 3.3V · 20 mA | Custom-colored glass bulb + emissive aura + 3D `PointLight` with 18 reactive behaviors | $2.95 | In Stock (250) | WS2812B Single NeoPixel ($3.95) |
| **4** | **Tactile Push Button (`button-tactile`)** | GPIO In | 3.3V · 1 mA | Clickable 3D spring cap / Spacebar trigger (supports hold state & inverted button logic) | $2.50 | In Stock (300) | TTP223 Capacitive Touch ($3.45) |
| **5** | **WS2812B 8-LED RGB Ring (`neopixel-ring`)** | 1-Wire | 5V · 220 mA | **Unlit by default when placed**; fires chasing 8-LED RGB sweep + expanding 3D luminous halo + `PointLight` only when firmware code/behavior triggers it | $8.95 | **Out of Stock (0)** | **SK6812 RGBW Ring ($7.95, In Stock)** |
| **6** | **SG90 Micro Servo (`servo-sg90`)** | PWM (50 Hz) | 5V · 220 mA | 3D rotating horn waving on milestones & song beats | $6.50 | Low Stock (3) | MG90S Metal Gear Servo ($9.50) |
| **7** | **DHT22 Temp/Humidity (`dht22`)** | 1-Wire | 3.3V · 2.5 mA | Interactive simulated temperature & humidity sliders | $9.95 | **Out of Stock (0)** | **BME280 I2C Sensor ($8.50, In Stock)** |
| **8** | **HC-SR04 Ultrasonic (`ultrasonic-hcsr04`)** | 2× GPIO | 5V · 15 mA | Interactive distance slider (`< 15 cm` triggers jump / `when_near` lighting) | $4.95 | In Stock (65) | VL53L0X ToF I2C ($11.95) |
| **9** | **KY-040 Rotary Encoder (`rotary-encoder`)** | 2× GPIO | 3.3V · 5 mA | Rotating 3D knob tuning Dino speed / Light Show speed | $4.95 | In Stock (50) | 10kΩ Potentiometer ($2.95) |
| **10** | **Photoresistor LDR (`ldr-sensor`)** | ADC1 | 3.3V · 2 mA | Ambient lux slider toggles OLED night invert & `when_night` behaviors | $3.25 | In Stock (88) | BH1750 I2C Lux Sensor ($5.50) |

- Every component supports itemized multi-instance BOM quantities, real-time total calculation, Gemini alternative advice, and direct **Amazon** / **Taobao** purchase links in [`src/components/InventoryBomView.tsx`](../src/components/InventoryBomView.tsx).

---

## 5. Live 3D Simulation, Dynamic Song Engine & Spatial Wire Optimizer

### 5.1 Three Built-In Demo Presets & Dynamic Song Engine
1. **Dino Arcade (`dino-arcade`):** 128×64 Chrome T-Rex runner ([`dinoEngine.ts`](../src/engine/dinoEngine.ts)) with jump chirps, obstacle collisions (`on_game_over` / `blink_on_game_over`), 100-pt milestone bursts (`on_milestone`), and day/night LDR inversion.
2. **Color Light Show (`bulb-lightshow`):** 4 multi-color PWM bulbs (`flash_wave_1..4`) synced to a 4-bar OLED/LCD spectrum visualizer ([`lightShowOled.ts`](../src/engine/lightShowOled.ts)) cycling `CHASE`, `SPARKLE`, `STROBE`, and `BREATHE`.
3. **Christmas Jingle Bells → Dynamic Melody Studio (`jingle-bells`):**
   - [`audioEngine.ts`](../src/engine/audioEngine.ts) supports arbitrary `MelodyConfig` note arrays (`playMelody(notes, ...)`) plus automatic `parseMelodyFromCode(...)` extraction if notes are edited manually in Monaco.
   - [`christmasOled.ts`](../src/engine/christmasOled.ts) renders 5 live beat-synced 128×64 pixel-art themes (`christmas` tree & snow, `birthday` 2-tier cake with 3 flickering candles + balloon + confetti, `stars` crescent moon & starfield, `celebration` fireworks, `music` 5-bar equalizer) with custom header lyrics (`idleBanner`, `lyricA`, `lyricB`).
   - Asking Gemini Copilot *"Change the song of Jingle Bells into Happy Birthday to You"* immediately unlocks Web Audio, plays all 25 notes on the 3D Piezo Ring Bell, swaps the OLED/S3-BOX LCD animation to the Birthday Cake, syncs all bulbs & NeoPixel Ring, and regenerates matching MicroPython / Arduino C++ firmware.

### 5.2 Planar Spatial Wire-Routing & Anti-Crossing Optimizer
- [`src/engine/wireLayoutOptimizer.ts`](../src/engine/wireLayoutOptimizer.ts) computes exact 2D segment-segment crossings (`signalCrossings`) and wires draped across the PCB body (`crossBoardCount`), surfacing live crossing counts in the Copilot telemetry bar and feeding exact crossing pairs + header pin Z-coordinates to Gemini 4 Neon.
- Executing `optimize_wiring` balances movable peripherals across left/right safe pins (preserving PWM/ADC/I2C/strapping safety) and aligns components monotonically by pin Z-coordinate for **0 signal crossings**.
- [`src/components/JumperWires3D.tsx`](../src/components/JumperWires3D.tsx) aligns paired peripheral terminals (`I2C`, `HC-SR04`, `Rotary`) to board pin Z-order so multi-wire harnesses curve smoothly in parallel without twisting.

---

## 6. Code Generation, Build Pack Export & Physical Hardware Flashing

- **Auto-Synced Firmware Generators:**
  - [`src/engine/micropythonGenerator.ts`](../src/engine/micropythonGenerator.ts) generates runnable `main.py` for **ESP32 DevKit V1** and **ESP32-S3-BOX / BOX-3** (with safe optional I2C driver imports, `BoxLCD` BOX/BOX-3 auto-detect, `clear_ring()` / `update_ring()`, and dynamic `MELODY_NOTES`).
  - [`src/engine/arduinoCodeGenerator.ts`](../src/engine/arduinoCodeGenerator.ts) generates compile-ready `sketch.ino` for **Arduino Uno R3** (`Adafruit_SSD1306`, `Adafruit_NeoPixel`, `Servo`, `DHT`, `clearRing()` / `updateRing()`, dynamic `MELODY_FREQ`/`MELODY_DUR`).
- **1-Click Maker Build Pack ZIP ([`src/engine/buildPackExporter.ts`](../src/engine/buildPackExporter.ts)):** Pure-TypeScript zero-dependency ZIP containing firmware (`main.py` or `sketch.ino`), `BOM.csv` (with Amazon & Taobao links), pin-by-pin `WIRING_GUIDE.md`, and `project.json`.
- **Verified Chrome WebSerial Raw REPL Bridge ([`src/engine/webSerialBridge.ts`](../src/engine/webSerialBridge.ts)):** Confirms `raw REPL` handshake, writes `main.py` in 64-byte USB-CDC safe chunks, verifies written byte length (`FLASH_VERIFIED`), soft-reboots, and pipes serial tracebacks to `/api/gemini/debug-serial` for 1-click root-cause diagnosis & pin highlighting.

---

## 7. Google Cloud Run Packaging & Deployment

- **Multi-Stage [`Dockerfile`](../Dockerfile) (`node:20-alpine`):**
  - `builder` stage runs `npm ci` + `npm run build` (`tsc -b && vite build` → `dist/`).
  - `runner` stage runs `npm ci --omit=dev`, copies `dist/`, `server/`, and `skills/` (local fallback), exposes `PORT=8080`, and runs as non-root `USER node`.
- **Artifact Registry & Cloud Run:**
  - Image registry: `us-central1-docker.pkg.dev/academic-no-cheat/esp32-studio-images/esp32-programming-studio:<tag>` (`--platform linux/amd64`).
  - Service: `esp32-programming-studio` (`us-central1`, `https://esp32-programming-studio-1018500164537.us-central1.run.app`).
  - Service account IAM roles: `roles/aiplatform.user` (Vertex AI `gemini-4-neon` & `gemini-3-flash-preview`) + `roles/agentregistry.viewer` (read-only live pull from Google Cloud Skill Registry).

---

## 8. Implementation Status (Completed Milestones)

- **Phase 0–2 (Core Studio & 3D PCBs):** ✅ React + TypeScript + R3F workbench, 3 procedural 3D PCBs (`ESP32`, `Arduino Uno R3`, `ESP32-S3-BOX` w/ live LCD), 10 interactive peripherals, hover HUD, electrical pin validator, and collision-free dragging.
- **Phase 3 (Simulations, Audio & Firmware Sync):** ✅ Chrome Dino 128×64 OLED, Color Light Show, Dynamic Melody & Multi-Theme OLED Engine, code-driven unlit-by-default NeoPixel Ring, viewer-angled OLED, MicroPython & Arduino C++ generators, and verified Chrome WebSerial Raw REPL flashing.
- **Phase 4 (Spatial Wiring & Maker Export):** ✅ 2D crossing analyzer, planar 0-crossing layout optimizer, non-twisting wire harnesses, live `3.3V`/`5V`/USB Power Budget Meter, itemized multi-instance BOM with Amazon/Taobao links, and 1-click Build Pack ZIP.
- **Phase 5 (Multi-Model Gemini Stack):** ✅ Stage 1 `gemini-decision-1` relevance gate (`75%` threshold, 0 output tokens), Stage 2 Vertex AI `gemini-4-neon` SSE live Thinking + structured operations & `songConfig`, and `gemini-3-flash-preview` Voice STT with live 10-bar waveform + BOM & Traceback advisors.
- **Phase 6 (Google Cloud Skill Registry, Grounding, Context Cache & RAG):** ✅ All 5 hardware skills security-scanned & `STATE_ACTIVE` on `agentregistry.googleapis.com` (synced live on Cloud Run), async non-blocking **Vertex AI Grounding with Google Search** (`POST /api/gemini/grounding`), **Vertex AI Context Caching** (`server/contextCache.mjs`), and 3-tier **Vertex AI RAG Engine** (`server/ragEngine.mjs` + `datasheets/hardware-rag-corpus.json`).

### Future Roadmap (Post-Hackathon)
- **Phase 7 — Google Cloud Managed Agents (Vertex AI Agent Engine + ADK):**
  - Move the agent loop from Express into **Google Managed Agents** with persistent cross-session memory, native binding to the 5 `STATE_ACTIVE` **Agent Registry** skills, and built-in **Cloud Trace** / agent evaluations.
  - Register `validate_pins`, `compute_power_budget`, `analyze_wire_crossings`, `optimize_wiring`, `rag_retrieve`, and `google_search` as managed agent tools for an **autonomous multi-step self-verifying loop** (automatically resolving pin conflicts or 3.3V/5V regulator overloads before replying).
  - Decompose into a **Coordinator + 3 Specialist Sub-Agents**: *Circuit & Spatial Architect* (`gemini-4-neon`), *BOM Sourcing Agent* (`googleSearch`), and *Serial Traceback Debugger* (`RAG Engine`).
- **Phase 8 — Multimodal Vision (`Photo / Sketch → 3D Circuit`) & Bidirectional Voice:**
  - Add image upload/paste to Gemini Copilot so `gemini-4-neon` reconstructs physical breadboard photos or napkin sketches directly into the 3D studio.
  - Scale Vertex AI RAG Engine to 10,000+ distributor SKUs/PDF datasheets and add **Gemini Live API** hands-free spoken wiring guidance.

---

## 9. 3-Minute Hackathon Demo Plan (Run-of-Show)

Full word-for-word narration is maintained in [`docs/HACKATHON_DEMO_TRANSCRIPT.md`](./HACKATHON_DEMO_TRANSCRIPT.md):

| Timestamp | Segment | Live On-Screen Demo & Google Tech Proof Point |
| :--- | :--- | :--- |
| **0:00 – 0:20** | **Hook & 3D Workbench** | Live Cloud Run HTTPS app on **ESP32 DevKit V1 / Dino Arcade**; press Spacebar to show 3D Piezo acoustic rings, angled OLED animation, and synced bulb. |
| **0:20 – 0:45** | **Stage 1 Decisions API Gate** | Open **Gemini Chat** → send `"What is the weather in Tokyo tomorrow?"` → `gemini-decision-1` blocks at `≥ 75%` not-hardware (`0` output tokens, ~135 ms). |
| **0:45 – 1:25** | **Voice STT + Cloud Skill Registry + Gemini 4 Neon Thinking** | Click **Voice** (10-bar waveform) → speak *"Add a red bulb that lights up only when Dino hits a barrier, and add a NeoPixel ring that rings on game over."* Show **Gemini 3 Flash** STT, **Google Cloud Skill Registry** badges, live streaming **Gemini 4 Neon** Thinking, dark-by-default NeoPixel Ring, and instant trigger on Dino collision. |
| **1:25 – 1:55** | **Dynamic Song & OLED Synthesis** | Switch to **Christmas Jingle Bells** → ask Copilot *"Change the song of Jingle Bells into Happy Birthday to You."* Hear all 25 notes play on the 3D Piezo Ring Bell while the 3D OLED switches to a **2-tier Birthday Cake with flickering candles** and beat-synced bulbs. |
| **1:55 – 2:20** | **Spatial Wire Untangling & 3 Boards** | Drag peripherals to cross wires → click **Optimize wires** (untangles to **0 crossings**); switch **ESP32 → Arduino Uno R3 → ESP32-S3-BOX** (live power budget, pinout remap, built-in 2.4" color LCD). |
| **2:20 – 2:45** | **Code, BOM & Physical Flashing** | Open **Code & Serial** (synced firmware, WebSerial Raw REPL over Cloud Run HTTPS, Build Pack ZIP) and **Bill of Materials** (multi-instance retail totals, Gemini drop-in swap, Amazon/Taobao buy links). |
| **2:45 – 3:00** | **Architecture Recap & Close** | Recap all 5 Google technologies (`gemini-3-flash-preview`, `gemini-decision-1`, **Google Cloud Skill Registry**, Vertex AI `gemini-4-neon`, **Cloud Run**) and close. |
