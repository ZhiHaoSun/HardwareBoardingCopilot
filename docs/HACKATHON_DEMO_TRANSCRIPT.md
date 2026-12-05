# Hardware Boarding Copilot — 3-Minute Hackathon Demo Video Script & Transcript

**Live App URL (Google Cloud Run HTTPS):** https://esp32-programming-studio-1018500164537.us-central1.run.app  
**Target Duration:** 3 minutes (180 seconds)

---

## Pre-Recording Checklist
- Open Chrome at **1920×1080 (100% zoom)** on **ESP32 DevKit V1** → **Dino Arcade**.
- Ensure **system audio is unmuted** (so judges hear the 3D Piezo Buzzer chirp and melody playback) and **microphone permission is granted**.
- Start with the **Gemini Chat** drawer collapsed so the 3D PCB fills the frame.
- Optional: keep a second tab open to `/api/skills` to briefly flash `"source": "gcp-agent-registry"` showing live Google Cloud Agent Registry / Skill Registry integration.

---

## Beat-by-Beat Flow & Spoken Transcript

### 0:00 – 0:20 | The Hook & Problem (20s)
**On-Screen Action:**
- Full-screen 3D **ESP32 DevKit V1** workbench running **Dino Arcade**.
- Press **Spacebar** twice so the Dino jumps, the Piezo Ring Bell chirps with expanding 3D acoustic rings, and the Light Bulb flashes.
- Slowly orbit the 3D PCB once.

**Transcript:**
> "Prototyping embedded hardware normally means juggling pinout datasheets, breadboard wiring diagrams, power-budget spreadsheets, a local IDE, and serial debugging—and one wrong GPIO pin can silently break your boot. Meet **Hardware Boarding Copilot**: an AI-native 3D hardware studio on Google Cloud Run that turns natural language—or your voice—into electrically validated 3D circuits, untangled wiring, live interactive simulations, and flash-ready firmware."

---

### 0:20 – 0:45 | Stage 1 Pre-Flight Gate: Gemini Decisions API (`gemini-decision-1`) (25s)
**On-Screen Action:**
- Click **Gemini Chat** on the left to expand Copilot.
- Type `"What is the weather in Tokyo tomorrow?"` and send.
- Hover briefly on the amber **Decision API** badge showing `≥ 75% not hardware · 0 output tokens · ~135 ms`.

**Transcript:**
> "Before touching our flagship reasoning model, every prompt hits **Stage 1: Google's Gemini Decisions API (`gemini-decision-1`)** with zero output tokens. Because 'Tokyo weather' scores above our 75% off-topic threshold, it's short-circuited in around 135 milliseconds—protecting both cost and latency while keeping the assistant focused on hardware."

---

### 0:45 – 1:25 | Stage 2: Voice Input + Google Cloud Skill Registry + Live Gemini 4 Neon Thinking (40s)
**On-Screen Action:**
1. Click **Voice** (highlight the live 10-bar Web Audio waveform meter) and speak:
   > *"Add a red bulb that lights up only when Dino hits a barrier, and add a NeoPixel ring that rings on game over."*
2. Click **Stop & send** → **Gemini 3 Flash** transcribes the embedded terminology accurately.
3. **Decisions API** passes (`< 75%`). Point out the active **Google Cloud Skill Registry** badges (`board-esp32-devkit-v1`, `hardware-components-catalog`, `spatial-wiring-and-layout` synced live from `agentregistry.googleapis.com`).
4. Keep the **Thinking drawer** open for 4–5 seconds as **Vertex AI `gemini-4-neon`** streams its live pin-safety reasoning (`GPIO34–39` input-only avoidance, safe PWM/RMT pin assignment).
5. Both peripherals snap onto the 3D board—point out that the **NeoPixel Ring starts completely dark/unlit**.
6. Let Dino hit a cactus → both the **Red Bulb** and the **NeoPixel Ring** (chasing RGB sweep + expanding 3D halo) fire simultaneously.

**Transcript:**
> "Now let's try **Voice Input** powered by **Gemini 3 Flash** speech-to-text. Our prompt passes the Decisions gate, injects live versioned hardware specs from **Google Cloud Agent Registry / Skill Registry**, and streams **Vertex AI `gemini-4-neon`** thinking live over Server-Sent Events. Notice that the NeoPixel Ring stays realistically unlit until our firmware code triggers it—the instant Dino hits a barrier, both the red bulb and the NeoPixel ring light up and ring in sync."

---

### 1:25 – 1:55 | Dynamic Melody & OLED Animation (*Jingle Bells* → *Happy Birthday*) (30s)
**On-Screen Action:**
1. Switch the Demo Case selector to **Christmas Jingle Bells** (let ~2 seconds of Jingle Bells + the Christmas tree OLED animation play).
2. In Gemini Chat, type or speak:
   > *"Change the song of Jingle Bells into Happy Birthday to You."*
3. Watch **Gemini 4 Neon** return structured `songConfig` (25 musical notes + `birthday` theme):
   - The **3D Piezo Ring Bell** immediately plays *Happy Birthday to You* out loud with expanding 3D acoustic rings.
   - The **3D OLED screen** (angled cleanly toward the viewer) and OLED Mirror HUD switch to a **2-tier Birthday Cake with 3 flickering candles, confetti, and `"HAPPY BIRTHDAY!"`**.
   - The Red, Green, and Gold bulbs dance to the new beat.

**Transcript:**
> "Copilot doesn't just edit code text—it drives the live 3D hardware simulation. Ask it to turn Christmas Jingle Bells into Happy Birthday to You, and `gemini-4-neon` synthesizes all 25 pitch frequencies, switches the OLED animation to a birthday cake with flickering candles, syncs the bulbs and piezo buzzer, and regenerates the firmware simultaneously."

---

### 1:55 – 2:20 | Planar 3D Spatial Wire Untangling & Multi-Board Switching (25s)
**On-Screen Action:**
1. Drag two peripherals across the PCB so their jumper wires visibly cross (highlight the live crossing counter: `N crossings · M cross-PCB`).
2. Click **Optimize wires** → Gemini 4 Neon balances safe pins across left/right headers and reorders components monotonically to **0 crossings**.
3. Switch boards in the top-left selector: **ESP32 DevKit V1** → **Arduino Uno R3** (show PWM `~D3–D11` pin remapping & live Power Budget checking the 50 mA 3.3V LDO) → **ESP32-S3-BOX** (show the live built-in 2.4" color LCD).

**Transcript:**
> "When wiring gets tangled, our 2D intersection analyzer feeds live crossing telemetry into Gemini 4 Neon—one click untangles the entire board to zero crossings. And switching boards—from ESP32 to Arduino Uno R3 to ESP32-S3-BOX with its built-in 2.4-inch color LCD—remaps every pin, recalculates the live power budget, and switches between MicroPython and Arduino C++ automatically."

---

### 2:20 – 2:45 | From 3D Twin to Real Hardware: Code, BOM & WebSerial (25s)
**On-Screen Action:**
1. Click **Code & Serial** tab: briefly scroll the synced firmware (`MELODY_NOTES`, `update_ring`, `BoxLCD` auto-detect) and point to **Connect USB** (Chrome WebSerial Raw REPL over Cloud Run HTTPS) and **Export Build Pack**.
2. Click **Bill of Materials** tab: show live itemized retail pricing, click **Suggest Alternative** on one part (**Gemini 3 Flash** recommends a pin-saving/lower-cost drop-in swap), and hover over the **Amazon / Taobao** purchase links.

**Transcript:**
> "Everything stays 100% synchronized in **Code & Serial**—ready to flash straight to physical hardware over Chrome WebSerial via Cloud Run HTTPS, or export as a maker Build Pack ZIP. In **Bill of Materials**, you get multi-instance retail pricing, Gemini drop-in swap recommendations, and direct purchase links."

---

### 2:45 – 3:00 | Google Cloud Architecture Recap & Close (15s)
**On-Screen Action:**
- Show the architecture diagram from [README.md](../README.md) highlighting all five Google technologies:
  1. **Gemini 3 Flash (`gemini-3-flash-preview`)** — Hardware-tuned Voice STT, BOM Advisor & Traceback Debugger
  2. **Gemini Decisions API (`gemini-decision-1`)** — Stage 1 75% zero-token pre-flight relevance gate
  3. **Google Cloud Agent Registry / Skill Registry (`agentregistry.googleapis.com`)** — 5 live `STATE_ACTIVE` hardware specification skills
  4. **Vertex AI `gemini-4-neon`** — Stage 2 live streaming Thinking (`ThinkingLevel.MEDIUM`) + structured 3D/firmware operations
  5. **Google Cloud Run + Artifact Registry** — Zero-config ADC & HTTPS Secure Context for WebSerial flashing

**Transcript:**
> "Powered by Gemini 3 Flash, the Gemini Decisions API, Google Cloud Skill Registry, Vertex AI Gemini 4 Neon, and Cloud Run—**Hardware Boarding Copilot** turns anyone's idea into electrically verified, flash-ready hardware in seconds. Thank you!"
