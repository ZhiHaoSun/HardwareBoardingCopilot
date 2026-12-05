import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { skillRegistry } from './skillRegistry.mjs';
import { runGoogleSearchGrounding } from './grounding.mjs';
import { contextCacheManager } from './contextCache.mjs';
import { ragEngine } from './ragEngine.mjs';
import { managedAgentClient } from './managedAgent.mjs';
import { runFirmwareSandboxAudit } from './firmwareSandbox.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');

const app = express();
const PORT = Number(process.env.PORT || 8080);
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
const GEMINI_CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || 'gemini-4-neon';
const GEMINI_STT_MODEL = process.env.GEMINI_STT_MODEL || 'gemini-3-flash-preview';
const GEMINI_STT_FALLBACK_MODEL = process.env.GEMINI_STT_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
const GEMINI_GROUNDING_MODEL = process.env.GEMINI_GROUNDING_MODEL || GEMINI_MODEL;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_DECISION_API_KEY = process.env.GEMINI_DECISION_API_KEY || GEMINI_API_KEY;
const GEMINI_DECISION_MODEL = process.env.GEMINI_DECISION_MODEL || 'gemini-decision-1';
const GEMINI_DECISION_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions';
const GEMINI_DECISION_CONFIDENCE_THRESHOLD = Number(
  process.env.GEMINI_DECISION_CONFIDENCE_THRESHOLD || 0.75,
);
const GOOGLE_CLOUD_PROJECT =
  process.env.GOOGLE_CLOUD_PROJECT || process.env.VERTEX_PROJECT || '';
const GOOGLE_CLOUD_LOCATION =
  process.env.GOOGLE_CLOUD_LOCATION || process.env.VERTEX_LOCATION || 'global';

// Prefer Vertex AI for gemini-4-neon when GOOGLE_CLOUD_PROJECT is set so GEMINI_API_KEY
// can independently power the Gemini Decisions API pre-filter & STT fallback without hijacking Vertex AI.
const aiClient = GOOGLE_CLOUD_PROJECT
  ? new GoogleGenAI({
      vertexai: true,
      project: GOOGLE_CLOUD_PROJECT,
      location: GOOGLE_CLOUD_LOCATION,
    })
  : GEMINI_API_KEY
    ? new GoogleGenAI({ apiKey: GEMINI_API_KEY })
    : null;

const apiKeyClient = GEMINI_API_KEY ? new GoogleGenAI({ apiKey: GEMINI_API_KEY }) : null;

const aiBackendMode = GOOGLE_CLOUD_PROJECT
  ? `vertex-ai/${GOOGLE_CLOUD_PROJECT}/${GOOGLE_CLOUD_LOCATION}`
  : GEMINI_API_KEY
    ? 'api-key'
    : 'local-fallback';

app.set('trust proxy', true);
app.use(express.json({ limit: '8mb' }));

// Lightweight in-memory rate limiter for public Cloud Run Gemini endpoints (30 req / min / IP)
const rateBucket = new Map();
function geminiRateLimit(req, res, next) {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const windowMs = 60_000;
  const maxReq = 30;
  const entry = rateBucket.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(ip, { count: 1, resetAt: now + windowMs });
    return next();
  }
  if (entry.count >= maxReq) {
    return res.status(429).json({
      error: 'Too many Gemini requests. Please wait a few seconds and try again.',
    });
  }
  entry.count += 1;
  return next();
}

// Health check endpoint for Cloud Run & smoke tests
app.get('/api/health', (_req, res) => {
  const skillStatus = skillRegistry.getStatus();
  res.json({
    status: 'ok',
    service: 'esp32-programming-studio',
    geminiModel: GEMINI_MODEL,
    geminiChatModel: GEMINI_CHAT_MODEL,
    geminiSttModel: GEMINI_STT_MODEL,
    geminiGroundingModel: GEMINI_GROUNDING_MODEL,
    googleSearchGroundingEnabled: Boolean(aiClient || apiKeyClient),
    geminiConfigured: Boolean(aiClient),
    aiBackendMode,
    decisionApiConfigured: Boolean(GEMINI_DECISION_API_KEY),
    decisionModel: GEMINI_DECISION_MODEL,
    decisionThreshold: GEMINI_DECISION_CONFIDENCE_THRESHOLD,
    skillRegistryCount: skillRegistry.getCount(),
    skillRegistrySource: skillStatus.source,
    skillRegistrySyncedAt: skillStatus.lastSyncedAt,
    skillRegistryError: skillStatus.lastSyncError,
    registeredSkills: skillRegistry.listMetadata().map((s) => s.name),
    contextCache: contextCacheManager.getStatus(),
    ragEngine: ragEngine.getStatus(),
    managedAgent: managedAgentClient.getStatus(),
    firmwareSandbox: {
      isolatedProcess: true,
      envStripped: true,
      nonExecutingStaticAst: true,
    },
    timestamp: new Date().toISOString(),
  });
});

// Inspect registered hardware specification skills (live Google Cloud Agent Registry + local fallback)
app.get('/api/skills', (_req, res) => {
  res.json({
    ...skillRegistry.getStatus(),
    skills: skillRegistry.listMetadata(),
  });
});

// Force-refresh hardware specification skills from Google Cloud Agent Registry / Skill Registry
app.post('/api/skills/sync', async (_req, res) => {
  const status = await skillRegistry.syncFromGoogleCloud({ force: true });
  res.json({
    ...status,
    skills: skillRegistry.listMetadata(),
  });
});

// Async, non-blocking Grounding with Google Search (Vertex AI googleSearch tool)
// Called out-of-band by the UI after primary Copilot / BOM / Debugger responses render.
app.post('/api/gemini/grounding', geminiRateLimit, async (req, res) => {
  const {
    kind = 'chat',
    boardName = 'ESP32 DevKit V1',
    query = '',
    context = '',
  } = req.body || {};

  const cleanQuery = String(query).trim().slice(0, 600);
  if (!cleanQuery) {
    return res.status(400).json({ error: 'Query is required for Google Search grounding.' });
  }

  const allowedKinds = new Set(['chat', 'bom', 'debug']);
  const safeKind = allowedKinds.has(kind) ? kind : 'chat';

  const result = await runGoogleSearchGrounding({
    aiClient,
    fallbackClient: apiKeyClient,
    model: GEMINI_GROUNDING_MODEL,
    fallbackModel: GEMINI_STT_FALLBACK_MODEL,
    kind: safeKind,
    boardName,
    query: cleanQuery,
    context,
  });

  return res.json(result);
});

// Vertex AI Context Caching status & telemetry
app.get('/api/cache/status', (_req, res) => {
  res.json(contextCacheManager.getStatus());
});

// Vertex AI RAG Engine status & on-demand datasheet retrieval endpoint
app.get('/api/rag/status', (_req, res) => {
  res.json(ragEngine.getStatus());
});

app.post('/api/rag/retrieve', geminiRateLimit, async (req, res) => {
  const { query = '', boardId = 'esp32', topK = 3 } = req.body || {};
  const cleanQuery = String(query).trim().slice(0, 600);
  if (!cleanQuery) {
    return res.status(400).json({ error: 'Query is required.' });
  }
  const result = await ragEngine.retrieve({
    aiClient,
    query: cleanQuery,
    boardId: String(boardId || 'esp32'),
    topK: Math.min(6, Math.max(1, Number(topK) || 3)),
  });
  return res.json(result);
});

// Managed Agent Runtime status endpoint (Google Cloud Vertex AI Agent Engine)
app.get('/api/agent/status', (_req, res) => {
  res.json(managedAgentClient.getStatus());
});

// Isolated Firmware Build & Security Audit Sandbox (stripped-env subprocess AST & pin safety check)
app.post('/api/firmware/audit', geminiRateLimit, async (req, res) => {
  const { code = '', boardId = 'esp32', language = null } = req.body || {};
  if (!String(code || '').trim()) {
    return res.status(400).json({ error: 'Firmware code is required for sandbox audit.' });
  }
  try {
    const report = await runFirmwareSandboxAudit({ code, boardId, language });
    return res.json(report);
  } catch (err) {
    return res.status(500).json({
      error: `Sandbox audit failed: ${err?.message || String(err)}`,
    });
  }
});

// 0. Native Multimodal Audio Speech-to-Text (Gemini 3 Flash / 3.5 Flash Lite) tuned for hardware jargon
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
  'audio/flac',
]);

app.post('/api/gemini/transcribe', geminiRateLimit, async (req, res) => {
  const {
    audioBase64 = '',
    mimeType = 'audio/webm',
    activeBoardName = 'ESP32 DevKit V1',
    activeCaseLabel = 'Dino Arcade',
  } = req.body || {};

  const cleanBase64 = String(audioBase64).replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanBase64 || cleanBase64.length < 64) {
    return res.status(400).json({ error: 'Audio recording is empty.' });
  }
  if (cleanBase64.length > 7_500_000) {
    return res.status(413).json({ error: 'Audio clip is too large (keep recordings under 45 seconds).' });
  }

  const baseMime = String(mimeType).split(';')[0].trim().toLowerCase();
  const safeMime = ALLOWED_AUDIO_MIMES.has(baseMime) ? baseMime : 'audio/webm';

  const sttPrompt = [
    'You are an ultra-accurate speech-to-text transcriber for an interactive 3D hardware programming studio.',
    `Active board: ${String(activeBoardName).slice(0, 80)}. Active demo: ${String(activeCaseLabel).slice(0, 80)}.`,
    'Recognize embedded electronics terminology accurately (e.g. ESP32, ESP32-S3-BOX, Arduino Uno R3, GPIO, D3, D5, D6, D9, A0, A4, PWM, I2C, OLED, SSD1306, SH1106, NeoPixel, WS2812B, SG90 servo, DHT22, BME280, HC-SR04 ultrasonic, VL53L0X, LDR, piezo buzzer, light bulb, push button, MicroPython, Dino Arcade, Color Light Show, Jingle Bells, untangle wires).',
    'Transcribe ONLY audible human speech verbatim in the speaker language (English, Chinese, or mixed).',
    'CRITICAL: If the audio is silent, background noise only, or has no intelligible speech, set hasSpeech=false and transcript="". Never invent or guess text.',
  ].join('\n');

  const sttSchema = {
    type: Type.OBJECT,
    properties: {
      hasSpeech: {
        type: Type.BOOLEAN,
        description: 'True if intelligible human speech is present in the audio; false if silent or noise-only.',
      },
      transcript: {
        type: Type.STRING,
        description: 'Exact verbatim transcription of the spoken user request, or empty string if hasSpeech is false.',
      },
      language: {
        type: Type.STRING,
        description: 'Detected ISO language code (e.g. en, zh, es).',
      },
    },
    required: ['hasSpeech', 'transcript', 'language'],
  };

  const candidates = [];
  if (aiClient) {
    candidates.push({ client: aiClient, model: GEMINI_STT_MODEL });
  }
  if (apiKeyClient) {
    candidates.push({ client: apiKeyClient, model: GEMINI_STT_MODEL });
    if (GEMINI_STT_FALLBACK_MODEL !== GEMINI_STT_MODEL) {
      candidates.push({ client: apiKeyClient, model: GEMINI_STT_FALLBACK_MODEL });
    }
  }

  if (candidates.length === 0) {
    return res.status(503).json({
      error: 'Gemini STT model is not configured on this server.',
    });
  }

  const startedAt = Date.now();
  let lastErr = '';
  for (const { client, model } of candidates) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: safeMime, data: cleanBase64 } },
              { text: sttPrompt },
            ],
          },
        ],
        config: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: sttSchema,
        },
      });

      const rawText = response.text || '{}';
      const parsed = JSON.parse(rawText);
      const transcript = parsed.hasSpeech ? String(parsed.transcript || '').trim() : '';

      return res.json({
        hasSpeech: Boolean(parsed.hasSpeech && transcript.length > 0),
        transcript,
        language: String(parsed.language || 'en'),
        model,
        latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      lastErr = err?.message || String(err);
      console.warn(`[transcribe] Model ${model} failed:`, lastErr);
    }
  }

  return res.status(502).json({
    error: `Audio transcription failed: ${lastErr.slice(0, 180)}`,
  });
});

/**
 * Stage 1 Pre-Flight Relevance Gate using Gemini Decisions API (gemini-decision-1, 0 output tokens).
 * Evaluates calibrated probability that a prompt is "not hardware" (type: "noul") using a generous
 * hardware/maker/project rubric: as long as P("not hardware") < 75%, the prompt passes straight
 * through to Gemini 4 Neon. Off-topic non-hardware prompts (>= 75% "not hardware") are
 * short-circuited with a fallback answer. Fails open on API/network errors.
 */
async function evaluateHardwareRelevance(ctx, history = []) {
  if (!GEMINI_DECISION_API_KEY) {
    return null;
  }

  const startedAt = Date.now();
  const attachedSummary = (Array.isArray(ctx.boardState) ? ctx.boardState : [])
    .slice(0, 12)
    .map((c) => c.shortName || c.baseId)
    .join(', ');
  const prevUserLine = (Array.isArray(history) ? history : [])
    .filter((m) => m?.role === 'user' && m?.content)
    .slice(-2)
    .map((m) => String(m.content).slice(0, 180))
    .join(' | ');

  const decisionInput = [
    `Context: Interactive 3D Hardware & Electronics Programming Studio (Board: ${ctx.boardName}, Demo: ${
      ctx.activeCase?.label || 'Dino Arcade'
    }, Attached components: ${attachedSummary || 'none'}).`,
    prevUserLine ? `Recent user turns: ${prevUserLine}` : '',
    `User message: ${ctx.cleanMsg}`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await fetch(GEMINI_DECISION_ENDPOINT, {
      method: 'POST',
      headers: {
        'x-goog-api-key': GEMINI_DECISION_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: GEMINI_DECISION_MODEL,
        input: decisionInput,
        questions: {
          not_hardware: {
            type: 'noul',
            instructions:
              'Is this message DEFINITELY NOT related to hardware, electronics, IoT, robotics, microcontrollers, circuits, wiring, components, sensors, lights, sound/melodies on a buzzer, displays/animations, project ideas (like traffic lights, timers, games, alarms, smart home), coding/debugging, BOM/cost, or editing the current 3D studio workbench? Answer yes ONLY if it is unmistakably unrelated to hardware, makers, tech, or building interactive projects (e.g. cooking recipes, movie recommendations, sports scores, travel, weather forecasts, gossip, or general non-tech trivia). When in doubt, lean FALSE (hardware-related).',
          },
        },
      }),
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      console.warn(
        `[decision-api] HTTP ${response.status} (${Date.now() - startedAt}ms): ${errText.slice(0, 200)}`,
      );
      return null;
    }

    const data = await response.json();
    const ans = data?.answers?.not_hardware;
    if (!ans || typeof ans.noul !== 'number') {
      return null;
    }

    const offTopicProbability = Number(ans.noul);
    const hardwareProbability = Math.max(0, Math.min(1, 1 - offTopicProbability));
    const confidence = Number(ans.confidence ?? Math.max(offTopicProbability, hardwareProbability));
    // As long as "not hardware" confidence < 75% (< 0.75), let the question pass into Gemini 4 Neon
    const blocked = offTopicProbability >= GEMINI_DECISION_CONFIDENCE_THRESHOLD;

    return {
      model: GEMINI_DECISION_MODEL,
      choice: blocked ? 'off_topic' : 'hardware_studio',
      offTopicProbability,
      hardwareProbability,
      confidence,
      threshold: GEMINI_DECISION_CONFIDENCE_THRESHOLD,
      blocked,
      outputTokens: Number(data?.usage?.total_output_tokens ?? 0),
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    console.warn(`[decision-api] Request failed (failing open):`, err?.message || err);
    return null;
  }
}

function buildIrrelevantFallbackPayload(ctx, decisionGate) {
  const pct = (decisionGate.offTopicProbability * 100).toFixed(1);
  const caseLabel = ctx.activeCase?.label || 'Dino Arcade';
  return {
    mode: 'filtered',
    model: decisionGate.model,
    thinkingLevel: 'DECISION_GATE',
    decisionGate,
    thinking: `Gemini Decisions API (${decisionGate.model}, 0 output tokens, ${decisionGate.latencyMs}ms) scored "not hardware" at ${pct}% (>= ${(decisionGate.threshold * 100).toFixed(0)}% block threshold). Blocked before reaching ${GEMINI_CHAT_MODEL}.`,
    reply: `I'm your 3D Hardware Copilot for ${ctx.boardName} (${caseLabel}). That question looks outside hardware programming and electronic components, so it was filtered before reaching ${GEMINI_CHAT_MODEL}.\n\nTry asking me to:\n• Add, remove, or swap components (LED bulbs, NeoPixel ring, SG90 servo, DHT22, ultrasonic, OLED, buzzer)\n• Change reactive behaviors (e.g. "light up a blue bulb when Dino hits a barrier")\n• Optimize your 3D spatial wire layout so jumper wires don't cross\n• Update ${ctx.firmwareFilename} firmware or check pin wiring`,
    operations: [],
    lightShowPattern: null,
    updatedCode: null,
  };
}

// Shared Hardware Copilot context builder (supports ESP32, Arduino Uno R3, ESP32-S3-BOX)
function buildHardwareChatContext(body) {
  const {
    message = '',
    activeBoard = null,
    activeCase = null,
    history = [],
    boardState = [],
    wireAnalysis = null,
    boardPinGeometry = null,
    currentCode = '',
    catalog = [],
  } = body || {};

  const cleanMsg = String(message).trim().slice(0, 1200);
  const isArduino = activeBoard?.id === 'arduino-uno';
  const isS3Box = activeBoard?.id === 'esp32-s3-box';
  const boardName =
    activeBoard?.name ||
    (isArduino ? 'Arduino Uno R3' : isS3Box ? 'ESP32-S3-BOX' : 'ESP32 DevKit V1');
  const firmwareLabel =
    activeBoard?.firmwareLabel ||
    (isArduino ? 'Arduino C++' : isS3Box ? 'MicroPython (S3)' : 'MicroPython');
  const firmwareFilename = activeBoard?.firmwareFilename || (isArduino ? 'sketch.ino' : 'main.py');

  const SAFE_PINS = isArduino
    ? ['D3', 'D5', 'D6', 'D9', 'D10', 'D11', 'D2', 'D4', 'D7', 'D8', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3']
    : isS3Box
      ? [
          'GPIO12',
          'GPIO13',
          'GPIO14',
          'GPIO11',
          'GPIO10',
          'GPIO9',
          'GPIO38',
          'GPIO39',
          'GPIO40',
          'GPIO41',
          'GPIO42',
          'GPIO21',
        ]
      : [
          'GPIO13',
          'GPIO25',
          'GPIO26',
          'GPIO27',
          'GPIO14',
          'GPIO16',
          'GPIO17',
          'GPIO32',
          'GPIO33',
          'GPIO23',
          'GPIO19',
          'GPIO18',
          'GPIO4',
        ];
  const SAFE_PWM_PINS = isArduino ? ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'] : SAFE_PINS;

  const occupiedPins = new Set(
    (Array.isArray(boardState) ? boardState : [])
      .flatMap((c) => [c.primaryPin, c.secondaryPin])
      .filter(Boolean),
  );

  const pickFreeSafePin = (preferred, requirePwm = false) => {
    const pool = requirePwm ? SAFE_PWM_PINS : SAFE_PINS;
    if (preferred && !occupiedPins.has(preferred) && pool.includes(preferred)) {
      occupiedPins.add(preferred);
      return preferred;
    }
    for (const pin of pool) {
      if (!occupiedPins.has(pin)) {
        occupiedPins.add(pin);
        return pin;
      }
    }
    for (const pin of SAFE_PINS) {
      if (!occupiedPins.has(pin)) {
        occupiedPins.add(pin);
        return pin;
      }
    }
    return isArduino ? 'D3' : isS3Box ? 'GPIO13' : 'GPIO13';
  };

  const boardRules = isArduino
    ? [
        'Active Target Board: Arduino Uno R3 (ATmega328P @ 16 MHz, 5V logic, Arduino C++ sketch.ino).',
        'Arduino Uno R3 hardware safety rules:',
        '- NEVER assign peripherals to UART0 serial pins D0 (RX) or D1 (TX).',
        '- Hardware PWM (~) is ONLY supported on: D3, D5, D6, D9, D10, D11. Always use one of these for Light Bulbs, PWM buzzers, or Servos.',
        '- Hardware I2C devices share A4 (SDA) and A5 (SCL).',
        '- Analog ADC sensors (LDR, Potentiometer) MUST use A0..A5.',
        '- Digital I/O pins: D2, D3, D4, D5, D6, D7, D8, D9, D10, D11, D12, D13 (and A0..A3 as digital).',
        '- Always use Arduino Uno pin IDs like "D3", "D5", "D6", "D9", "D10", "D11", "D2", "A0", "A4" (NEVER "GPIO*").',
      ]
    : isS3Box
      ? [
          'Active Target Board: ESP32-S3-BOX (ESP32-S3-WROOM-1-N16R8, 3.3V logic, built-in 2.4" 320x240 ILI9342C SPI LCD on GPIO 4/5/6/7/45/48, MicroPython main.py).',
          'ESP32-S3-BOX hardware safety rules:',
          '- NEVER assign external peripherals to internal LCD pins (GPIO4, GPIO5, GPIO6, GPIO7, GPIO45, GPIO48), UART0 (GPIO43, GPIO44), or GPIO22 (does not exist on ESP32-S3).',
          '- Shared Hardware I2C bus is GPIO8 (SDA) and GPIO18 (SCL).',
          '- Wi-Fi-safe ADC1 pins on Pmod1 are GPIO9 and GPIO10.',
          '- Safe Pmod1 & Pmod2 general I/O + PWM pins: GPIO9, GPIO10, GPIO11, GPIO12, GPIO13, GPIO14, GPIO21, GPIO38, GPIO39, GPIO40, GPIO41, GPIO42.',
          '- Built-in BOOT button is on GPIO0 (strapping pin); avoid attaching external outputs to GPIO0.',
          '- Always use valid ESP32-S3-BOX Pmod pin IDs like "GPIO12", "GPIO13", "GPIO38", "GPIO39", "GPIO40".',
        ]
      : [
          'Active Target Board: ESP32 DevKit V1 (30-Pin ESP32-WROOM-32, 3.3V logic, MicroPython main.py).',
          'ESP32 hardware safety rules:',
          '- NEVER assign output, PWM, 1-Wire, or I2C to input-only pins (GPIO34, GPIO35, GPIO36, GPIO39) or UART0 (GPIO1, GPIO3).',
          '- Avoid boot strapping pins (GPIO0, GPIO2, GPIO5, GPIO12, GPIO15) unless explicitly requested.',
          '- I2C devices share GPIO21 (SDA) and GPIO22 (SCL).',
          '- Safe general I/O + PWM pins: GPIO4, GPIO13, GPIO14, GPIO16, GPIO17, GPIO18, GPIO19, GPIO23, GPIO25, GPIO26, GPIO27, GPIO32, GPIO33.',
          '- Always use ESP32 pin IDs like "GPIO13", "GPIO19", "GPIO25" (NEVER "D5").',
        ];

  const systemPrompt = [
    `You are a ${boardName} hardware architect and ${firmwareLabel} firmware engineer inside a 3D interactive workbench.`,
    'Reason carefully before responding. Update BOTH the 3D board layout via structured operations AND firmware behavior.',
    ...boardRules,
    'Supported actions in operations[]:',
    `- "add_instance": spawn an additional copy of a catalog component (e.g., adding a 2nd Light Bulb: baseId="led-bulb", pin="${isArduino ? 'D3' : 'GPIO13'}", behavior="when_button_not_pressed", label="Light Bulb #2", color="#38bdf8").`,
    '- "attach_catalog": attach a catalog component if not yet on board (baseId, optional pin, optional behavior, optional color).',
    '- "update_instance": change behavior, color, or pin of an EXISTING component on the board. ALWAYS pass the exact instanceId from Current 3D Board State!',
    '- "remove_instance": detach an existing instanceId from the board.',
    '- "move_component": relocate an EXISTING component in 3D workbench space using positionX (negative = left of PCB ~ -3.8 to -4.8; positive = right of PCB ~ +3.8 to +4.8) and positionZ (top = -3.8 to bottom = +3.8). If moving a component to the opposite side, also assign a safe pin on that side in `pin` so its wire does not cross the PCB!',
    '- "optimize_wiring": run the studio spatial planar wire-routing optimizer to untangle ALL crossing wires, balance peripherals cleanly on left/right rails matching their pin header side, and sort components monotonically by pin Z so zero signal wires cross. Set baseId="layout", behavior="default", and allowPinReassign=true (or false if the user says "without changing pins"). You can ALSO combine "optimize_wiring" at the end of operations[] after adding/updating components!',
    'Spatial wire layout & anti-crossing guidelines:',
    '- Inspect Wire Layout Telemetry (signalCrossings, crossBoardCount, crossingPairs) and Board Header Pin Geometry (leftSafePins vs rightSafePins with Z coordinates).',
    '- Whenever the user asks to optimize, untangle, organize, tidy, clean up, declutter, or stop wires from crossing, explain the exact crossings/cross-board wires you detected in your thinking & reply, and emit an "optimize_wiring" operation!',
    '- When adding a new component, pick a safe pin on the less-crowded header side (matching board capability rules) so the layout stays balanced and crossing-free.',
    'Supported reactive 3D behaviors (choose the exact enum string that matches the user intent):',
    '- "on_jump": lights up / activates during Dino jump.',
    '- "on_game_over": lights up ONLY when Dino hits a cactus/barrier (Game Over) and stays OFF while Dino is running or idle.',
    '- "when_not_game_over": lights up while Dino is safe/running, turns OFF when Dino hits a barrier.',
    '- "blink_on_game_over": blinks rapidly when Dino hits a barrier, stays OFF otherwise.',
    '- "on_milestone": flashes on every 100-point score milestone.',
    '- "when_button_not_pressed": lights up when push button is NOT pressed and turns off (lights down) while button IS pressed.',
    '- "when_button_pressed": lights up while push button is pressed and turns off when released.',
    '- "when_night": lights up when ambient light is dark (night mode).',
    '- "when_near": lights up when ultrasonic distance < 15 cm.',
    '- "always_on", "always_off", "blink".',
    '- "flash_wave_1", "flash_wave_2", "flash_wave_3", "flash_wave_4": staggered multi-color flash shine synchronized to the Color Light Show OLED visualizer.',
    '- "shimmer": sparkling shimmer flash shine effect.',
    'NOTE for NeoPixel Ring ("neopixel-ring"): it starts completely OFF by default when placed on the board and only lights up & rings when triggered by firmware code/behavior (e.g. "on_milestone", "on_jump", "on_game_over", "when_button_pressed", "always_on", "blink", "shimmer", "flash_wave_1"). Set the matching behavior (and optional hex color) whenever the user asks the NeoPixel Ring to light up or ring.',
    'If the active demo project is Color Light Show (bulb-lightshow), you may also set lightShowPattern to "CHASE", "SPARKLE", "STROBE", or "BREATHE" when requested.',
    'If the active demo project is Christmas Jingle Bells / Melody (jingle-bells) and the user asks to change the song, tune, melody, or OLED song animation (e.g., "Happy Birthday to You", "Twinkle Twinkle Little Star", "Ode to Joy", "Jingle Bells"), YOU MUST populate "songConfig" with accurate musical pitch frequencies (Hz), durations (durMs), gaps (gapMs), matching OLED pixel-art theme ("birthday" for Happy Birthday cake & candles, "christmas" for Jingle Bells tree, "stars" for lullabies/stars, "celebration" for party/ode/victory, "music" for general songs), and short uppercase OLED lyrics (idleBanner, lyricA, lyricB). Leave updatedCode empty ("") when songConfig fully describes the new song so the 3D Piezo Ring Bell, 3D OLED/LCD animation, beat-synced bulbs/NeoPixel Ring, AND firmware all update in real time!',
    'Always be aware of BOTH Active Board and Active Demo Project and tailor your answer, pin choices, and behaviors to them.',
    'Always ensure button-tactile is attached if a behavior depends on pressing a button, and oled-ssd1306 is attached if a behavior depends on Dino game events or the OLED visualizer.',
    'If the user reports a bug (e.g. "the blue bulb still lights up when dino did not hit barrier"), inspect its current behavior in Current 3D Board State and emit an "update_instance" with its exact instanceId and the corrected behavior (e.g. "on_game_over").',
    `Leave updatedCode empty ("") when standard operations fully describe the firmware so the studio auto-generates clean synced ${firmwareLabel} (${firmwareFilename}); only provide full updatedCode if the user requests custom ${firmwareLabel} logic beyond the standard behaviors.`,
  ].join('\n');

  const activeBoardId = activeBoard?.id || 'esp32';
  const activatedSkills = skillRegistry.selectForChat({
    boardId: activeBoardId,
    message: cleanMsg,
    wireAnalysis,
  });
  const activeSkills = activatedSkills.map((s) => s.name);
  const skillsContext = skillRegistry.formatPromptContext(activatedSkills);

  const recentHistory = (Array.isArray(history) ? history : [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${String(m.content || '').slice(0, 400)}`)
    .join('\n');

  const staticSystemPrefix = [systemPrompt, skillsContext].filter(Boolean).join('\n\n');
  const dynamicTurnPrompt = [
    `Active Board: ${boardName} (id=${activeBoardId}, firmware=${firmwareLabel} ${firmwareFilename})`,
    activeCase
      ? `Active Demo Project: ${activeCase.label} (id=${activeCase.id})${
          activeCase.lightShowPattern ? `, current lightShowPattern=${activeCase.lightShowPattern}` : ''
        }${
          activeCase.songTitle ? `, current song="${activeCase.songTitle}" (theme=${activeCase.songTheme || 'christmas'})` : ''
        } - ${activeCase.description}`
      : '',
    `Catalog: ${JSON.stringify(catalog)}`,
    `Current 3D Board State: ${JSON.stringify(boardState)}`,
    wireAnalysis ? `Wire Layout Telemetry: ${JSON.stringify(wireAnalysis)}` : '',
    boardPinGeometry ? `Board Header Pin Geometry (Left vs Right Z order): ${JSON.stringify(boardPinGeometry)}` : '',
    recentHistory ? `Recent Conversation:\n${recentHistory}` : '',
    `Current ${firmwareFilename} (first 2500 chars):\n${String(currentCode).slice(0, 2500)}`,
    `User request: ${cleanMsg}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const promptText = [staticSystemPrefix, dynamicTurnPrompt].filter(Boolean).join('\n\n');

  const schema = {
    type: Type.OBJECT,
    properties: {
      reply: {
        type: Type.STRING,
        description: 'Concise user-facing explanation of the hardware, spatial wire optimization, and firmware changes applied.',
      },
      operations: {
        type: Type.ARRAY,
        description: 'List of minimal, non-duplicate board and spatial layout operations to apply.',
        items: {
          type: Type.OBJECT,
          properties: {
            action: {
              type: Type.STRING,
              enum: [
                'add_instance',
                'attach_catalog',
                'update_instance',
                'remove_instance',
                'move_component',
                'optimize_wiring',
              ],
              description: 'Board or spatial wire-routing action.',
            },
            baseId: {
              type: Type.STRING,
              description: 'Catalog component id (e.g. led-bulb, button-tactile, oled-ssd1306), or "layout" for optimize_wiring.',
            },
            instanceId: {
              type: Type.STRING,
              nullable: true,
              description: 'Exact instanceId from Current 3D Board State when updating, moving, or removing an existing component; null otherwise.',
            },
            label: {
              type: Type.STRING,
              nullable: true,
              description: 'Human-readable label for a newly added component (e.g. Green Bulb, Light Bulb #2), or null if unchanged.',
            },
            pin: {
              type: Type.STRING,
              nullable: true,
              description: isArduino
                ? 'Safe Arduino Uno R3 pin ID (e.g. D3, D5, D6, D9, D10, D11 for PWM; D2, D4, D7, D8, D12, D13; A0..A5), or null if unchanged.'
                : isS3Box
                  ? 'Safe ESP32-S3-BOX Pmod pin ID (e.g. GPIO12, GPIO13, GPIO14, GPIO38, GPIO39, GPIO40, GPIO41, GPIO42, GPIO21, GPIO9, GPIO10), or null if unchanged.'
                  : 'Safe ESP32 GPIO pin ID (e.g. GPIO13, GPIO19, GPIO25), or null if unchanged.',
            },
            behavior: {
              type: Type.STRING,
              enum: [
                'default',
                'on_jump',
                'on_game_over',
                'when_not_game_over',
                'blink_on_game_over',
                'on_milestone',
                'when_night',
                'when_near',
                'always_on',
                'always_off',
                'when_button_pressed',
                'when_button_not_pressed',
                'blink',
                'flash_wave_1',
                'flash_wave_2',
                'flash_wave_3',
                'flash_wave_4',
                'shimmer',
              ],
              description: 'Reactive 3D and firmware behavior rule for the component (use "default" for move_component / optimize_wiring).',
            },
            color: {
              type: Type.STRING,
              nullable: true,
              description: 'Hex color for LEDs/bulbs whenever a color is requested (e.g. #38bdf8 for blue, #f87171 for red, #4ade80 for green, #a855f7 for purple, #fef08a for yellow), or null if unchanged.',
            },
            positionX: {
              type: Type.NUMBER,
              nullable: true,
              description: 'Optional 3D workbench X coordinate for move_component or add_instance (negative = left side ~ -4.0, positive = right side ~ +4.0), or null for automatic.',
            },
            positionZ: {
              type: Type.NUMBER,
              nullable: true,
              description: 'Optional 3D workbench Z coordinate for move_component or add_instance (top = -3.8 to bottom = +3.8), or null for automatic.',
            },
            allowPinReassign: {
              type: Type.BOOLEAN,
              nullable: true,
              description: 'For optimize_wiring: true (default) to also balance safe pins across left/right headers; false to keep existing pins and only rearrange 3D component positions.',
            },
          },
          required: [
            'action',
            'baseId',
            'instanceId',
            'behavior',
            'pin',
            'label',
            'color',
            'positionX',
            'positionZ',
            'allowPinReassign',
          ],
        },
      },
      lightShowPattern: {
        type: Type.STRING,
        nullable: true,
        enum: ['CHASE', 'SPARKLE', 'STROBE', 'BREATHE'],
        description:
          'Optional pattern switch for the Color Light Show project (CHASE, SPARKLE, STROBE, BREATHE), or null to leave unchanged.',
      },
      songConfig: {
        type: Type.OBJECT,
        nullable: true,
        description:
          'Set whenever the user asks to change the melody/song or OLED song animation (e.g. Happy Birthday to You, Twinkle Twinkle Little Star, Ode to Joy, Jingle Bells); null otherwise.',
        properties: {
          title: {
            type: Type.STRING,
            description: 'Short song name, e.g. "Happy Birthday".',
          },
          idleBanner: {
            type: Type.STRING,
            description: 'Short uppercase OLED idle header <= 14 chars, e.g. "HAPPY B-DAY!".',
          },
          lyricA: {
            type: Type.STRING,
            description: 'Short uppercase OLED lyric for first half of melody <= 18 chars, e.g. "HAPPY BIRTHDAY!".',
          },
          lyricB: {
            type: Type.STRING,
            description: 'Short uppercase OLED lyric for second half of melody <= 18 chars, e.g. "TO YOU!!".',
          },
          theme: {
            type: Type.STRING,
            enum: ['christmas', 'birthday', 'stars', 'celebration', 'music'],
            description: 'Matching 3D OLED & LCD pixel-art animation theme.',
          },
          notes: {
            type: Type.ARRAY,
            description: 'Playable sequence of piezo buzzer notes (8 to 32 notes) with accurate musical frequencies in Hz.',
            items: {
              type: Type.OBJECT,
              properties: {
                freq: {
                  type: Type.INTEGER,
                  description: 'Note pitch in Hz (120..3000, e.g. 262=C4, 294=D4, 330=E4, 349=F4, 392=G4, 440=A4, 494=B4, 523=C5, 587=D5, 659=E5, 698=F5, 784=G5).',
                },
                durMs: {
                  type: Type.INTEGER,
                  description: 'Note sound duration in milliseconds (100..1000).',
                },
                gapMs: {
                  type: Type.INTEGER,
                  description: 'Short pause between notes in milliseconds (40..180).',
                },
              },
              required: ['freq', 'durMs', 'gapMs'],
            },
          },
        },
        required: ['title', 'idleBanner', 'lyricA', 'lyricB', 'theme', 'notes'],
      },
      updatedCode: {
        type: Type.STRING,
        description: 'Leave empty string "" when operations[] / songConfig / lightShowPattern fully capture the firmware behavior.',
      },
    },
    required: ['reply', 'operations'],
  };

  const modelsToTry =
    GEMINI_CHAT_MODEL === GEMINI_MODEL
      ? [GEMINI_CHAT_MODEL]
      : [GEMINI_CHAT_MODEL, GEMINI_MODEL];

  return {
    cleanMsg,
    activeBoard,
    activeBoardId,
    activeCase,
    boardState,
    wireAnalysis,
    isArduino,
    isS3Box,
    boardName,
    firmwareLabel,
    firmwareFilename,
    staticSystemPrefix,
    skillsContext,
    dynamicTurnPrompt,
    occupiedPins,
    pickFreeSafePin,
    promptText,
    activeSkills,
    schema,
    modelsToTry,
  };
}

function buildFallbackChatPayload(ctx) {
  const {
    cleanMsg,
    activeCase,
    boardState,
    isArduino,
    isS3Box,
    boardName,
    firmwareFilename,
    occupiedPins,
    pickFreeSafePin,
  } = ctx;

  const lower = cleanMsg.toLowerCase();
  const operations = [];
  const thoughts = [];

  thoughts.push(
    `1. Inspected ${boardName} on project "${activeCase?.label || 'Dino Arcade'}" (${
      boardState.length
    } component(s), occupied pins: ${Array.from(occupiedPins).join(', ') || 'none'}).`,
  );

  let requestedLightShowPattern = null;
  if (lower.includes('sparkle')) requestedLightShowPattern = 'SPARKLE';
  else if (lower.includes('strobe')) requestedLightShowPattern = 'STROBE';
  else if (lower.includes('breathe')) requestedLightShowPattern = 'BREATHE';
  else if (lower.includes('chase')) requestedLightShowPattern = 'CHASE';

  let requestedSongConfig = null;
  if (lower.includes('happy birthday') || lower.includes('birthday')) {
    requestedSongConfig = {
      title: 'Happy Birthday',
      idleBanner: 'HAPPY B-DAY!',
      lyricA: 'HAPPY BIRTHDAY!',
      lyricB: 'TO YOU!!',
      theme: 'birthday',
      notes: [
        { freq: 392, durMs: 190, gapMs: 55 },
        { freq: 392, durMs: 140, gapMs: 55 },
        { freq: 440, durMs: 360, gapMs: 65 },
        { freq: 392, durMs: 360, gapMs: 65 },
        { freq: 523, durMs: 360, gapMs: 65 },
        { freq: 494, durMs: 640, gapMs: 110 },
        { freq: 392, durMs: 190, gapMs: 55 },
        { freq: 392, durMs: 140, gapMs: 55 },
        { freq: 440, durMs: 360, gapMs: 65 },
        { freq: 392, durMs: 360, gapMs: 65 },
        { freq: 587, durMs: 360, gapMs: 65 },
        { freq: 523, durMs: 640, gapMs: 110 },
        { freq: 392, durMs: 190, gapMs: 55 },
        { freq: 392, durMs: 140, gapMs: 55 },
        { freq: 784, durMs: 360, gapMs: 65 },
        { freq: 659, durMs: 360, gapMs: 65 },
        { freq: 523, durMs: 340, gapMs: 65 },
        { freq: 494, durMs: 340, gapMs: 65 },
        { freq: 440, durMs: 520, gapMs: 110 },
        { freq: 698, durMs: 190, gapMs: 55 },
        { freq: 698, durMs: 140, gapMs: 55 },
        { freq: 659, durMs: 360, gapMs: 65 },
        { freq: 523, durMs: 360, gapMs: 65 },
        { freq: 587, durMs: 360, gapMs: 65 },
        { freq: 523, durMs: 720, gapMs: 120 },
      ],
    };
  } else if (lower.includes('twinkle')) {
    requestedSongConfig = {
      title: 'Twinkle Star',
      idleBanner: 'TWINKLE STAR',
      lyricA: 'TWINKLE TWINKLE',
      lyricB: 'LITTLE STAR!',
      theme: 'stars',
      notes: [
        { freq: 262, durMs: 260, gapMs: 65 },
        { freq: 262, durMs: 260, gapMs: 65 },
        { freq: 392, durMs: 260, gapMs: 65 },
        { freq: 392, durMs: 260, gapMs: 65 },
        { freq: 440, durMs: 260, gapMs: 65 },
        { freq: 440, durMs: 260, gapMs: 65 },
        { freq: 392, durMs: 520, gapMs: 100 },
        { freq: 349, durMs: 260, gapMs: 65 },
        { freq: 349, durMs: 260, gapMs: 65 },
        { freq: 330, durMs: 260, gapMs: 65 },
        { freq: 330, durMs: 260, gapMs: 65 },
        { freq: 294, durMs: 260, gapMs: 65 },
        { freq: 294, durMs: 260, gapMs: 65 },
        { freq: 262, durMs: 580, gapMs: 120 },
      ],
    };
  }

  let requestedColor;
  if (lower.includes('blue') || lower.includes('cyan')) requestedColor = '#38bdf8';
  else if (lower.includes('red')) requestedColor = '#f87171';
  else if (lower.includes('green')) requestedColor = '#4ade80';
  else if (lower.includes('purple') || lower.includes('violet')) requestedColor = '#c084fc';
  else if (lower.includes('white')) requestedColor = '#f8fafc';
  else if (lower.includes('yellow') || lower.includes('gold') || lower.includes('warm'))
    requestedColor = '#fef08a';

  const wantsInvertedBtn =
    (lower.includes('not press') ||
      lower.includes("don't press") ||
      lower.includes('unpress') ||
      lower.includes('release') ||
      lower.includes('light down when press') ||
      lower.includes('off when press') ||
      lower.includes('dim when press')) &&
    lower.includes('button');

  const wantsDirectBtn =
    !wantsInvertedBtn &&
    (lower.includes('when press') ||
      lower.includes('when button is press') ||
      lower.includes('while press')) &&
    lower.includes('button');

  const wantsGameOver =
    lower.includes('hit barrier') ||
    lower.includes('hits barrier') ||
    lower.includes('hit a barrier') ||
    lower.includes('hit cactus') ||
    lower.includes('game over') ||
    lower.includes('crash') ||
    lower.includes('collide');

  let requestedBehavior = 'default';
  if (wantsGameOver && lower.includes('blink')) requestedBehavior = 'blink_on_game_over';
  else if (wantsGameOver) requestedBehavior = 'on_game_over';
  else if (wantsInvertedBtn) requestedBehavior = 'when_button_not_pressed';
  else if (wantsDirectBtn) requestedBehavior = 'when_button_pressed';
  else if (lower.includes('shimmer') || lower.includes('sparkle') || lower.includes('shine'))
    requestedBehavior = 'shimmer';
  else if (lower.includes('milestone') || lower.includes('100')) requestedBehavior = 'on_milestone';
  else if (lower.includes('night') || lower.includes('dark')) requestedBehavior = 'when_night';
  else if (lower.includes('blink') || lower.includes('flash')) requestedBehavior = 'blink';
  else if (lower.includes('always on') || lower.includes('stay on')) requestedBehavior = 'always_on';
  else if (lower.includes('turn off') || lower.includes('always off'))
    requestedBehavior = 'always_off';

  const mentionsBulb =
    lower.includes('bulb') ||
    lower.includes('bulk') ||
    lower.includes('led') ||
    lower.includes('lamp') ||
    lower.includes('light');

  const wantsModify =
    lower.includes('change') ||
    lower.includes('update') ||
    lower.includes('fix') ||
    lower.includes('still') ||
    lower.includes('make the') ||
    lower.includes('set the');

  const wantsAnother =
    !wantsModify &&
    (lower.includes('another') ||
      lower.includes('second') ||
      lower.includes('extra') ||
      lower.includes('new') ||
      lower.includes('more') ||
      lower.includes('add a ') ||
      lower.includes('add '));

  const wantsRemove = lower.includes('remove') || lower.includes('delete');

  const existingBulbs = (Array.isArray(boardState) ? boardState : []).filter(
    (c) => c.baseId === 'led-bulb',
  );
  const hasButton = (Array.isArray(boardState) ? boardState : []).some(
    (c) => c.baseId === 'button-tactile',
  );

  const matchedBulbByColor = requestedColor
    ? existingBulbs.find(
        (b) => (b.customColor || '').toLowerCase() === requestedColor.toLowerCase(),
      )
    : undefined;

  if ((wantsInvertedBtn || wantsDirectBtn) && !hasButton) {
    const btnPin = pickFreeSafePin(isArduino ? 'D2' : isS3Box ? 'GPIO14' : 'GPIO4');
    operations.push({
      action: 'attach_catalog',
      baseId: 'button-tactile',
      pin: btnPin,
    });
    thoughts.push(`2. Attached Tactile Push Button on ${btnPin} (required for button-reactive logic).`);
  }

  if (mentionsBulb && !lower.includes('light sensor') && !lower.includes('ldr')) {
    if (wantsRemove && existingBulbs.length > 0) {
      const target = matchedBulbByColor || existingBulbs[existingBulbs.length - 1];
      operations.push({
        action: 'remove_instance',
        instanceId: target.instanceId,
        baseId: 'led-bulb',
      });
      thoughts.push(`2. Removed ${target.shortName || target.instanceId} from ${target.primaryPin}.`);
    } else if (wantsAnother || existingBulbs.length === 0) {
      const nextIndex = existingBulbs.length + 1;
      const pin = pickFreeSafePin(
        isArduino
          ? nextIndex === 1
            ? 'D5'
            : 'D3'
          : isS3Box
            ? nextIndex === 1
              ? 'GPIO12'
              : 'GPIO13'
            : nextIndex === 1
              ? 'GPIO19'
              : 'GPIO13',
        true,
      );
      const label = nextIndex === 1 ? 'Light Bulb' : `Light Bulb #${nextIndex}`;
      operations.push({
        action: existingBulbs.length === 0 ? 'attach_catalog' : 'add_instance',
        baseId: 'led-bulb',
        label,
        pin,
        behavior: requestedBehavior === 'default' ? 'on_jump' : requestedBehavior,
        color: requestedColor,
      });
      thoughts.push(
        `2. Allocated conflict-free safe PWM pin ${pin} on ${boardName} for ${label}.`,
      );
      if (requestedBehavior !== 'default') {
        thoughts.push(`3. Configured ${label} reactive behavior to "${requestedBehavior}".`);
      }
    } else if (existingBulbs.length > 0 && (requestedBehavior !== 'default' || requestedColor)) {
      const target =
        matchedBulbByColor ||
        (lower.includes('first') || lower.includes('#1')
          ? existingBulbs[0]
          : existingBulbs[existingBulbs.length - 1]);
      operations.push({
        action: 'update_instance',
        instanceId: target.instanceId,
        baseId: 'led-bulb',
        behavior: requestedBehavior !== 'default' ? requestedBehavior : target.behavior,
        color: requestedColor || target.customColor,
      });
      thoughts.push(
        `2. Matched ${target.shortName || target.instanceId} on ${target.primaryPin} and updated behavior to "${requestedBehavior}".`,
      );
    }
  }

  const catalogTriggers = isArduino
    ? [
        { keys: ['neopixel', 'rgb ring'], baseId: 'neopixel-ring', pin: 'D6' },
        { keys: ['ultrasonic', 'distance', 'hc-sr04'], baseId: 'ultrasonic-hcsr04', pin: 'D7' },
        { keys: ['servo', 'motor'], baseId: 'servo-sg90', pin: 'D10', pwm: true },
        { keys: ['dht', 'temp', 'humid', 'weather'], baseId: 'dht22', pin: 'D4' },
        { keys: ['rotary', 'knob', 'encoder'], baseId: 'rotary-encoder', pin: 'D12' },
        { keys: ['ldr', 'photoresistor', 'light sensor', 'night'], baseId: 'ldr-sensor', pin: 'A0' },
        { keys: ['buzzer', 'bell'], baseId: 'buzzer-passive', pin: 'D9', pwm: true },
        { keys: ['oled', 'screen', 'display'], baseId: 'oled-ssd1306', pin: 'A4' },
        { keys: ['button'], baseId: 'button-tactile', pin: 'D2' },
      ]
    : isS3Box
      ? [
          { keys: ['neopixel', 'rgb ring'], baseId: 'neopixel-ring', pin: 'GPIO38' },
          { keys: ['ultrasonic', 'distance', 'hc-sr04'], baseId: 'ultrasonic-hcsr04', pin: 'GPIO40' },
          { keys: ['servo', 'motor'], baseId: 'servo-sg90', pin: 'GPIO39', pwm: true },
          { keys: ['dht', 'temp', 'humid', 'weather'], baseId: 'dht22', pin: 'GPIO13' },
          { keys: ['rotary', 'knob', 'encoder'], baseId: 'rotary-encoder', pin: 'GPIO42' },
          { keys: ['ldr', 'photoresistor', 'light sensor', 'night'], baseId: 'ldr-sensor', pin: 'GPIO9' },
          { keys: ['buzzer', 'bell'], baseId: 'buzzer-passive', pin: 'GPIO11', pwm: true },
          { keys: ['oled', 'screen', 'display'], baseId: 'oled-ssd1306', pin: 'GPIO8' },
          { keys: ['button'], baseId: 'button-tactile', pin: 'GPIO14' },
        ]
      : [
          { keys: ['neopixel', 'rgb ring'], baseId: 'neopixel-ring', pin: 'GPIO23' },
          { keys: ['ultrasonic', 'distance', 'hc-sr04'], baseId: 'ultrasonic-hcsr04', pin: 'GPIO27' },
          { keys: ['servo', 'motor'], baseId: 'servo-sg90', pin: 'GPIO25' },
          { keys: ['dht', 'temp', 'humid', 'weather'], baseId: 'dht22', pin: 'GPIO26' },
          { keys: ['rotary', 'knob', 'encoder'], baseId: 'rotary-encoder', pin: 'GPIO16' },
          { keys: ['ldr', 'photoresistor', 'light sensor', 'night'], baseId: 'ldr-sensor', pin: 'GPIO32' },
          { keys: ['buzzer', 'bell'], baseId: 'buzzer-passive', pin: 'GPIO18' },
          { keys: ['oled', 'screen', 'display'], baseId: 'oled-ssd1306', pin: 'GPIO21' },
          { keys: ['button'], baseId: 'button-tactile', pin: 'GPIO4' },
        ];

  for (const item of catalogTriggers) {
    if (item.keys.some((k) => lower.includes(k))) {
      const already = (Array.isArray(boardState) ? boardState : []).find(
        (c) => c.baseId === item.baseId,
      );
      if (wantsRemove && already) {
        operations.push({
          action: 'remove_instance',
          instanceId: already.instanceId,
          baseId: item.baseId,
        });
      } else if (!already && !operations.some((op) => op.baseId === item.baseId)) {
        const assignedPin =
          item.baseId === 'oled-ssd1306'
            ? isArduino
              ? 'A4'
              : isS3Box
                ? 'GPIO8'
                : 'GPIO21'
            : pickFreeSafePin(item.pin, Boolean(item.pwm));
        operations.push({
          action: 'attach_catalog',
          baseId: item.baseId,
          pin: assignedPin,
        });
        thoughts.push(`Attached ${item.baseId} on ${assignedPin}.`);
      }
    }
  }

  const wantsOptimizeWiring =
    lower.includes('untangle') ||
    lower.includes('optimize wire') ||
    lower.includes('optimize wiring') ||
    lower.includes('optimize layout') ||
    lower.includes('spatial layout') ||
    lower.includes('wire crossing') ||
    lower.includes('wires cross') ||
    lower.includes('cross each other') ||
    lower.includes('crossing') ||
    lower.includes('organize wire') ||
    lower.includes('organize wiring') ||
    lower.includes('clean up wire') ||
    lower.includes('tidy') ||
    lower.includes('declutter') ||
    lower.includes('rearrange') ||
    (lower.includes('wire') && (lower.includes('clean') || lower.includes('neat') || lower.includes('optimize') || lower.includes('organize')));

  const keepPinsFixed =
    lower.includes('without changing pin') ||
    lower.includes('keep pin') ||
    lower.includes('same pin') ||
    lower.includes("don't change pin");

  if (wantsOptimizeWiring) {
    const wa = ctx.wireAnalysis;
    if (wa) {
      thoughts.push(
        `3. Detected ${wa.signalCrossings ?? 0} signal wire crossing(s) and ${wa.crossBoardCount ?? 0} cross-board wire(s) across ${boardState.length} component(s).`,
      );
    }
    operations.push({
      action: 'optimize_wiring',
      baseId: 'layout',
      instanceId: null,
      behavior: 'default',
      pin: null,
      label: null,
      color: null,
      positionX: null,
      positionZ: null,
      allowPinReassign: !keepPinsFixed,
    });
    thoughts.push(
      keepPinsFixed
        ? '4. Re-ordered peripheral 3D positions monotonically along left/right pin headers without modifying GPIO pins.'
        : '4. Balanced eligible peripherals across left/right safe headers and aligned 3D positions monotonically by pin Z for zero signal crossings.',
    );
  }

  thoughts.push(`5. Synchronized 3D ${boardName} meshes, jumper wires, and ${firmwareFilename}.`);

  let reply = `Updated the 3D ${boardName} layout and regenerated ${firmwareFilename} to match your request.`;
  if (requestedSongConfig && operations.length === 0) {
    reply = `Switched the melody to "${requestedSongConfig.title}" (${requestedSongConfig.notes.length} notes) with the ${requestedSongConfig.theme} OLED pixel-art animation, beat-synced bulbs/NeoPixel ring, and updated ${firmwareFilename}.`;
  } else if (operations.length === 0) {
    reply =
      'I kept the current layout unchanged. Try asking me to add another bulb, optimize and untangle the wire layout, or attach sensors like a NeoPixel ring or ultrasonic module.';
  } else if (wantsOptimizeWiring && operations.length === 1) {
    reply = keepPinsFixed
      ? `Reorganized the 3D spatial layout on ${boardName} while keeping your current pin assignments intact — components are now grouped on the same side as their pins in monotonic Z-order so signal wires do not cross.`
      : `Optimized the 3D spatial layout and pin assignments on ${boardName} — peripherals are balanced cleanly on the left and right rails matching their pin headers in top-to-bottom order so jumper wires run parallel without crossing, and ${firmwareFilename} is updated.`;
  } else if (wantsInvertedBtn) {
    const bulbOp = operations.find((op) => op.baseId === 'led-bulb');
    reply = `Added ${bulbOp?.label || 'the Light Bulb'} on ${
      bulbOp?.pin || (isArduino ? 'D3' : 'GPIO13')
    } with inverted button control: it lights up while the push button is not pressed, and turns off when you press and hold the 3D Push Button or Spacebar. Both the 3D preview and ${firmwareFilename} are updated.`;
  }

  return {
    mode: 'local-fallback',
    model: GEMINI_CHAT_MODEL,
    thinkingLevel: 'MEDIUM',
    thinking: thoughts.join('\n'),
    reply,
    operations,
    lightShowPattern: requestedLightShowPattern,
    songConfig: requestedSongConfig,
    updatedCode: null,
  };
}

// 0A. Live Streaming Hardware Copilot Chat via SSE (Decision API pre-filter + Gemini 4 Neon Medium Thinking)
app.post('/api/gemini/chat-stream', geminiRateLimit, async (req, res) => {
  const ctx = buildHardwareChatContext(req.body);
  if (!ctx.cleanMsg) {
    return res.status(400).json({ error: 'Message is required.' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (eventName, payload) => {
    if (res.writableEnded) return;
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  // Stage 1: Gemini Decisions API relevance gate (>= 75% off-topic confidence blocks before Gemini 4 Neon)
  const decisionGate = await evaluateHardwareRelevance(ctx, req.body?.history);
  if (decisionGate?.blocked) {
    const filtered = buildIrrelevantFallbackPayload(ctx, decisionGate);
    sendEvent('meta', {
      mode: 'filtered',
      model: filtered.model,
      thinkingLevel: filtered.thinkingLevel,
      decisionGate,
    });
    sendEvent('done', filtered);
    res.end();
    return;
  }

  // Stage 1.5: Vertex AI RAG Engine datasheet & errata retrieval (fast fail-open, non-blocking)
  const ragResult = await ragEngine.retrieve({
    aiClient,
    query: ctx.cleanMsg,
    boardId: ctx.activeBoardId,
    topK: 3,
  });
  const ragPromptBlock = ragEngine.formatPromptContext(ragResult);
  const ragContextSummary =
    ragResult?.chunks?.length > 0
      ? {
          engine: ragResult.engine,
          latencyMs: ragResult.latencyMs,
          chunks: ragResult.chunks.map((c) => ({
            id: c.id,
            title: c.title,
            source: c.source,
            score: c.score,
          })),
        }
      : null;
  const dynamicContentsWithRag = [ragPromptBlock, ctx.dynamicTurnPrompt].filter(Boolean).join('\n\n');

  // Stage 2A: Route through Google Cloud Managed Agent Runtime (Vertex AI Agent Engine) when configured
  if (managedAgentClient.isConfigured()) {
    sendEvent('meta', {
      mode: 'live',
      model: GEMINI_CHAT_MODEL,
      agentRuntime: 'vertex-ai-agent-engine',
      thinkingLevel: 'MEDIUM',
      decisionGate,
      activeSkills: ctx.activeSkills,
      ragContext: ragContextSummary,
    });

    const managedRes = await managedAgentClient.streamCopilotTurn({
      userId: req.ip || 'studio-user',
      message: ctx.cleanMsg,
      boardContext: {
        boardId: ctx.activeBoardId,
        boardName: ctx.boardName,
        activeCase: ctx.activeCase,
        boardState: ctx.boardState,
        wireAnalysis: ctx.wireAnalysis,
        activeSkills: ctx.activeSkills,
        ragContext: ragContextSummary,
      },
      onThoughtDelta: (delta) => sendEvent('thought', { delta }),
      onStatusPhase: (phase) => sendEvent('status', { phase }),
    });

    if (managedRes?.parsed) {
      const updatedCode =
        typeof managedRes.parsed.updatedCode === 'string' &&
        managedRes.parsed.updatedCode.trim().length > 20
          ? managedRes.parsed.updatedCode
          : null;
      const firmwareAudit = updatedCode
        ? await runFirmwareSandboxAudit({ code: updatedCode, boardId: ctx.activeBoardId }).catch(() => null)
        : null;
      sendEvent('done', {
        mode: 'live',
        model: GEMINI_CHAT_MODEL,
        agentRuntime: 'vertex-ai-agent-engine',
        agentSessionId: managedRes.sessionId,
        thinkingLevel: 'MEDIUM',
        decisionGate,
        activeSkills: ctx.activeSkills,
        ragContext: ragContextSummary,
        thinking:
          managedRes.thinking ||
          `Managed Agent Runtime evaluated ${ctx.boardName} constraints and generated structured hardware actions.`,
        reply:
          managedRes.parsed.reply ||
          `Updated the 3D ${ctx.boardName} layout and ${ctx.firmwareFilename}.`,
        operations: Array.isArray(managedRes.parsed.operations) ? managedRes.parsed.operations : [],
        lightShowPattern: managedRes.parsed.lightShowPattern || null,
        songConfig: managedRes.parsed.songConfig || null,
        updatedCode,
        firmwareAudit,
      });
      res.end();
      return;
    }
  }

  if (aiClient) {
    for (const modelName of ctx.modelsToTry) {
      let thoughtText = '';
      let jsonText = '';
      let enteredApplyPhase = false;
      let lastUsageMetadata = null;
      const cacheRef = contextCacheManager.getOrWarmCache({
        aiClient,
        model: modelName,
        boardId: ctx.activeBoardId,
        staticSystemPrefix: ctx.staticSystemPrefix,
        skillsText: '',
      });
      try {
        sendEvent('meta', {
          mode: 'live',
          model: modelName,
          thinkingLevel: 'MEDIUM',
          decisionGate,
          activeSkills: ctx.activeSkills,
          ragContext: ragContextSummary,
          contextCache: {
            mode: cacheRef.mode,
            cacheName: cacheRef.cacheName,
          },
        });

        const streamConfig = {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MEDIUM,
            includeThoughts: true,
          },
          responseMimeType: 'application/json',
          responseSchema: ctx.schema,
          ...(cacheRef.cacheName
            ? { cachedContent: cacheRef.cacheName }
            : { systemInstruction: ctx.staticSystemPrefix }),
        };

        const stream = await aiClient.models.generateContentStream({
          model: modelName,
          contents: dynamicContentsWithRag,
          config: streamConfig,
        });

        for await (const chunk of stream) {
          if (chunk.usageMetadata) {
            lastUsageMetadata = chunk.usageMetadata;
          }
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (!part?.text) continue;
            if (part.thought) {
              thoughtText += part.text;
              sendEvent('thought', { delta: part.text });
            } else {
              if (!enteredApplyPhase) {
                enteredApplyPhase = true;
                sendEvent('status', { phase: 'applying' });
              }
              jsonText += part.text;
            }
          }
        }

        const parsed = JSON.parse(jsonText.trim() || '{}');
        const cacheTelemetry = contextCacheManager.recordUsage(
          lastUsageMetadata,
          cacheRef.mode,
          cacheRef.cacheName,
        );
        sendEvent('done', {
          mode: 'live',
          model: modelName,
          thinkingLevel: 'MEDIUM',
          decisionGate,
          activeSkills: ctx.activeSkills,
          ragContext: ragContextSummary,
          contextCache: cacheTelemetry,
          thinking:
            thoughtText.trim() ||
            `Evaluated ${ctx.boardName} pin constraints and mapped "${ctx.cleanMsg}" to board operations and ${ctx.firmwareLabel} logic.`,
          reply: parsed.reply || `Updated the 3D ${ctx.boardName} layout and ${ctx.firmwareFilename}.`,
          operations: Array.isArray(parsed.operations) ? parsed.operations : [],
          lightShowPattern: parsed.lightShowPattern || null,
          songConfig: parsed.songConfig || null,
          updatedCode:
            typeof parsed.updatedCode === 'string' && parsed.updatedCode.trim().length > 20
              ? parsed.updatedCode
              : null,
        });
        res.end();
        return;
      } catch (err) {
        console.error(`[chat-stream] Model ${modelName} stream failed:`, err?.message || err);
      }
    }
  }

  // Fallback: stream deterministic reasoning lines cleanly so the UI never stalls
  const fallback = buildFallbackChatPayload(ctx);
  sendEvent('meta', {
    mode: fallback.mode,
    model: fallback.model,
    thinkingLevel: fallback.thinkingLevel,
    decisionGate,
    activeSkills: ctx.activeSkills,
  });
  for (const line of fallback.thinking.split('\n')) {
    sendEvent('thought', { delta: `${line}\n` });
  }
  sendEvent('status', { phase: 'applying' });
  sendEvent('done', { ...fallback, decisionGate, activeSkills: ctx.activeSkills });
  res.end();
});

// 0B. Non-streaming Hardware Copilot Chat (kept for direct JSON clients / health checks)
app.post('/api/gemini/chat', geminiRateLimit, async (req, res) => {
  const ctx = buildHardwareChatContext(req.body);
  if (!ctx.cleanMsg) {
    return res.status(400).json({ error: 'Message is required.' });
  }

  // Stage 1: Gemini Decisions API relevance gate (>= 75% off-topic confidence blocks before Gemini 4 Neon)
  const decisionGate = await evaluateHardwareRelevance(ctx, req.body?.history);
  if (decisionGate?.blocked) {
    return res.json(buildIrrelevantFallbackPayload(ctx, decisionGate));
  }

  const ragResult = await ragEngine.retrieve({
    aiClient,
    query: ctx.cleanMsg,
    boardId: ctx.activeBoardId,
    topK: 3,
  });
  const ragPromptBlock = ragEngine.formatPromptContext(ragResult);
  const ragContextSummary =
    ragResult?.chunks?.length > 0
      ? {
          engine: ragResult.engine,
          latencyMs: ragResult.latencyMs,
          chunks: ragResult.chunks.map((c) => ({
            id: c.id,
            title: c.title,
            source: c.source,
            score: c.score,
          })),
        }
      : null;
  const dynamicContentsWithRag = [ragPromptBlock, ctx.dynamicTurnPrompt].filter(Boolean).join('\n\n');

  // Stage 2A: Route through Google Cloud Managed Agent Runtime (Vertex AI Agent Engine) when configured
  if (managedAgentClient.isConfigured()) {
    const managedRes = await managedAgentClient.streamCopilotTurn({
      userId: req.ip || 'studio-user',
      message: ctx.cleanMsg,
      boardContext: {
        boardId: ctx.activeBoardId,
        boardName: ctx.boardName,
        activeCase: ctx.activeCase,
        boardState: ctx.boardState,
        wireAnalysis: ctx.wireAnalysis,
        activeSkills: ctx.activeSkills,
        ragContext: ragContextSummary,
      },
    });

    if (managedRes?.parsed) {
      const updatedCode =
        typeof managedRes.parsed.updatedCode === 'string' &&
        managedRes.parsed.updatedCode.trim().length > 20
          ? managedRes.parsed.updatedCode
          : null;
      const firmwareAudit = updatedCode
        ? await runFirmwareSandboxAudit({ code: updatedCode, boardId: ctx.activeBoardId }).catch(() => null)
        : null;
      return res.json({
        mode: 'live',
        model: GEMINI_CHAT_MODEL,
        agentRuntime: 'vertex-ai-agent-engine',
        agentSessionId: managedRes.sessionId,
        thinkingLevel: 'MEDIUM',
        decisionGate,
        activeSkills: ctx.activeSkills,
        ragContext: ragContextSummary,
        thinking:
          managedRes.thinking ||
          `Managed Agent Runtime evaluated ${ctx.boardName} constraints and generated structured hardware actions.`,
        reply:
          managedRes.parsed.reply ||
          `Updated the 3D ${ctx.boardName} layout and ${ctx.firmwareFilename}.`,
        operations: Array.isArray(managedRes.parsed.operations) ? managedRes.parsed.operations : [],
        lightShowPattern: managedRes.parsed.lightShowPattern || null,
        songConfig: managedRes.parsed.songConfig || null,
        updatedCode,
        firmwareAudit,
      });
    }
  }

  if (aiClient) {
    for (const modelName of ctx.modelsToTry) {
      const cacheRef = contextCacheManager.getOrWarmCache({
        aiClient,
        model: modelName,
        boardId: ctx.activeBoardId,
        staticSystemPrefix: ctx.staticSystemPrefix,
        skillsText: '',
      });
      try {
        const response = await aiClient.models.generateContent({
          model: modelName,
          contents: dynamicContentsWithRag,
          config: {
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.MEDIUM,
              includeThoughts: true,
            },
            responseMimeType: 'application/json',
            responseSchema: ctx.schema,
            ...(cacheRef.cacheName
              ? { cachedContent: cacheRef.cacheName }
              : { systemInstruction: ctx.staticSystemPrefix }),
          },
        });

        const parts = response.candidates?.[0]?.content?.parts ?? [];
        const thoughtText = parts
          .filter((p) => p.thought && p.text)
          .map((p) => p.text)
          .join('\n')
          .trim();

        const jsonText =
          parts
            .filter((p) => !p.thought && p.text)
            .map((p) => p.text)
            .join('')
            .trim() || response.text || '{}';

        const parsed = JSON.parse(jsonText);
        const cacheTelemetry = contextCacheManager.recordUsage(
          response.usageMetadata,
          cacheRef.mode,
          cacheRef.cacheName,
        );
        return res.json({
          mode: 'live',
          model: modelName,
          thinkingLevel: 'MEDIUM',
          decisionGate,
          activeSkills: ctx.activeSkills,
          ragContext: ragContextSummary,
          contextCache: cacheTelemetry,
          thinking:
            thoughtText ||
            `Evaluated ${ctx.boardName} pin constraints and mapped "${ctx.cleanMsg}" to board operations and ${ctx.firmwareLabel} logic.`,
          reply: parsed.reply || `Updated the 3D ${ctx.boardName} layout and ${ctx.firmwareFilename}.`,
          operations: Array.isArray(parsed.operations) ? parsed.operations : [],
          lightShowPattern: parsed.lightShowPattern || null,
          songConfig: parsed.songConfig || null,
          updatedCode:
            typeof parsed.updatedCode === 'string' && parsed.updatedCode.trim().length > 20
              ? parsed.updatedCode
              : null,
        });
      } catch (err) {
        console.error(`[chat] Model ${modelName} call failed:`, err?.message || err);
      }
    }
  }

  return res.json({ ...buildFallbackChatPayload(ctx), decisionGate });
});

// 1. Vibe-Wire: Natural language -> structured ESP32 component & pin plan
app.post('/api/gemini/vibe-wire', geminiRateLimit, async (req, res) => {
  const { prompt = '', attachedIds = [], catalog = [] } = req.body || {};
  const cleanPrompt = String(prompt).trim().slice(0, 500);
  if (!cleanPrompt) {
    return res.status(400).json({ error: 'Prompt is required.' });
  }

  if (aiClient) {
    try {
      const response = await aiClient.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          'You are an ESP32 DevKit V1 hardware architect.',
          'Given the user request and supported catalog, choose which components to attach or detach using safe ESP32 GPIO pins.',
          'NEVER assign output/PWM/1-Wire/I2C to input-only pins (GPIO34, GPIO35, GPIO36, GPIO39) or UART0 (GPIO1, GPIO3).',
          'I2C devices share GPIO21 (SDA) and GPIO22 (SCL).',
          `Currently attached IDs: ${JSON.stringify(attachedIds)}`,
          `Catalog: ${JSON.stringify(catalog)}`,
          `User request: ${cleanPrompt}`,
        ].join('\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              attach: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    componentId: { type: Type.STRING },
                    pin: { type: Type.STRING },
                  },
                  required: ['componentId'],
                },
              },
              detach: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['summary', 'attach', 'detach'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      return res.json({
        mode: 'live',
        model: GEMINI_MODEL,
        summary: parsed.summary || 'Wired requested peripherals.',
        attach: Array.isArray(parsed.attach) ? parsed.attach : [],
        detach: Array.isArray(parsed.detach) ? parsed.detach : [],
      });
    } catch (err) {
      console.error('[vibe-wire] Gemini live call failed, using fallback:', err?.message || err);
    }
  }

  // Deterministic local fallback when GEMINI_API_KEY is not mounted
  const lower = cleanPrompt.toLowerCase();
  const attach = [];
  const detach = [];

  if (lower.includes('dino') || lower.includes('arcade') || lower.includes('oled')) {
    attach.push(
      { componentId: 'oled-ssd1306', pin: 'GPIO21' },
      { componentId: 'buzzer-passive', pin: 'GPIO18' },
      { componentId: 'led-bulb', pin: 'GPIO19' },
      { componentId: 'button-tactile', pin: 'GPIO4' },
    );
  }
  if (lower.includes('ultrasonic') || lower.includes('hands-free') || lower.includes('distance')) {
    attach.push({ componentId: 'ultrasonic-hcsr04', pin: 'GPIO27' });
  }
  if (lower.includes('night') || lower.includes('light sensor') || lower.includes('ldr') || lower.includes('ambient')) {
    attach.push({ componentId: 'ldr-sensor', pin: 'GPIO32' });
  }
  if (lower.includes('ring') || lower.includes('neopixel') || lower.includes('rgb')) {
    attach.push({ componentId: 'neopixel-ring', pin: 'GPIO23' });
  }
  if (lower.includes('servo') || lower.includes('wave') || lower.includes('motor')) {
    attach.push({ componentId: 'servo-sg90', pin: 'GPIO25' });
  }
  if (lower.includes('temp') || lower.includes('humid') || lower.includes('dht') || lower.includes('weather')) {
    attach.push({ componentId: 'dht22', pin: 'GPIO26' });
  }
  if (lower.includes('knob') || lower.includes('rotary') || lower.includes('speed')) {
    attach.push({ componentId: 'rotary-encoder', pin: 'GPIO16' });
  }
  if (lower.includes('remove') && lower.includes('buzzer')) {
    detach.push('buzzer-passive');
  }
  if (attach.length === 0 && detach.length === 0) {
    attach.push(
      { componentId: 'oled-ssd1306', pin: 'GPIO21' },
      { componentId: 'buzzer-passive', pin: 'GPIO18' },
      { componentId: 'led-bulb', pin: 'GPIO19' },
      { componentId: 'ldr-sensor', pin: 'GPIO32' },
    );
  }

  return res.json({
    mode: 'local-fallback',
    model: GEMINI_MODEL,
    summary: `Wired ${attach.map((a) => a.componentId).join(', ')} on safe ESP32 GPIOs.`,
    attach,
    detach,
  });
});

// 2. Suggest-Alternative: Supply-chain / BOM drop-in replacement advisor
app.post('/api/gemini/suggest-alternative', geminiRateLimit, async (req, res) => {
  const {
    activeBoard = null,
    componentId,
    componentName,
    unitPriceUsd,
    stockCount,
    protocol,
    defaultPin,
    catalogAlternative,
    attachedPins = [],
  } = req.body || {};

  const boardName = activeBoard?.name || 'ESP32 DevKit V1';
  const firmwareLabel = activeBoard?.firmwareLabel || 'MicroPython';
  const logicVoltage = activeBoard?.logicVoltage || '3.3V';

  if (aiClient) {
    try {
      const response = await aiClient.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          `You are an embedded hardware supply-chain engineer for ${boardName} (${firmwareLabel}, ${logicVoltage} logic).`,
          `Target component: ${componentName} (id=${componentId}, price=$${unitPriceUsd}, stock=${stockCount}, protocol=${protocol}, pin=${defaultPin}).`,
          `Preferred in-stock catalog alternative: ${JSON.stringify(catalogAlternative || {})}`,
          `Currently occupied pins: ${JSON.stringify(attachedPins)}`,
          `Recommend the best drop-in replacement, explaining electrical compatibility on ${boardName}, cost delta, and the ${firmwareLabel} driver adjustment.`,
        ].join('\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedName: { type: Type.STRING },
              sku: { type: Type.STRING },
              unitPriceUsd: { type: Type.NUMBER },
              priceDeltaUsd: { type: Type.NUMBER },
              stockCount: { type: Type.NUMBER },
              compatiblePin: { type: Type.STRING },
              driverChangeSummary: { type: Type.STRING },
              rationale: { type: Type.STRING },
            },
            required: [
              'recommendedName',
              'sku',
              'unitPriceUsd',
              'priceDeltaUsd',
              'stockCount',
              'compatiblePin',
              'driverChangeSummary',
              'rationale',
            ],
          },
        },
      });

      const suggestion = JSON.parse(response.text || '{}');
      return res.json({
        mode: 'live',
        model: GEMINI_MODEL,
        componentId,
        suggestion,
      });
    } catch (err) {
      console.error('[suggest-alternative] Gemini live call failed, using fallback:', err?.message || err);
    }
  }

  const alt = catalogAlternative || {
    name: 'SK6812 8-LED RGBW Ring',
    sku: 'LED-SK6812-R8W',
    unitPriceUsd: 7.95,
    stockCount: 94,
    primaryPin: defaultPin || 'GPIO23',
    driverHint: 'neopixel.NeoPixel(Pin(23), 8, bpp=4)',
    note: 'Pin-compatible drop-in replacement in stock.',
  };

  const priceDelta = Number(((alt.unitPriceUsd ?? 7.95) - Number(unitPriceUsd ?? 8.95)).toFixed(2));
  return res.json({
    mode: 'local-fallback',
    model: GEMINI_MODEL,
    componentId,
    suggestion: {
      recommendedName: alt.name,
      sku: alt.sku,
      unitPriceUsd: alt.unitPriceUsd,
      priceDeltaUsd: priceDelta,
      stockCount: alt.stockCount ?? 80,
      compatiblePin: alt.primaryPin || defaultPin || 'GPIO21',
      driverChangeSummary: alt.driverHint || 'Drop-in pin-compatible MicroPython driver',
      rationale: alt.note || 'In-stock pin-compatible replacement verified for ESP32 3.3V logic.',
    },
  });
});

// 3. Debug-Serial: Diagnose MicroPython / Arduino error -> highlight offending 3D pin + 1-click fix
app.post('/api/gemini/debug-serial', geminiRateLimit, async (req, res) => {
  const { activeBoard = null, traceback = '', code = '', attachedComponents = [] } = req.body || {};
  const cleanTrace = String(traceback).slice(0, 2000);
  const isArduino = activeBoard?.id === 'arduino-uno';
  const isS3Box = activeBoard?.id === 'esp32-s3-box';
  const boardName =
    activeBoard?.name ||
    (isArduino ? 'Arduino Uno R3' : isS3Box ? 'ESP32-S3-BOX' : 'ESP32 DevKit V1');
  const firmwareLabel =
    activeBoard?.firmwareLabel ||
    (isArduino ? 'Arduino C++' : isS3Box ? 'MicroPython (S3)' : 'MicroPython');
  const firmwareFilename = activeBoard?.firmwareFilename || (isArduino ? 'sketch.ino' : 'main.py');

  if (aiClient) {
    try {
      const response = await aiClient.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          `You are a ${boardName} (${firmwareLabel}) hardware debugger.`,
          `Inspect the serial output/error, code, and attached peripherals. Identify the offending pin (format like ${
            isArduino ? '"D4" or "A0"' : isS3Box ? '"GPIO43"' : '"GPIO34"'
          }, or null) and return a concise 1-click fix.`,
          `Attached peripherals: ${JSON.stringify(attachedComponents)}`,
          `Serial output / error:\n${cleanTrace}`,
          `Current ${firmwareFilename}:\n${String(code).slice(0, 3500)}`,
        ].join('\n\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rootCause: { type: Type.STRING },
              offendingPin: { type: Type.STRING, nullable: true },
              severity: { type: Type.STRING },
              explanation: { type: Type.STRING },
              fixedCodeSnippet: { type: Type.STRING },
              suggestedPinReroute: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  fromPin: { type: Type.STRING },
                  toPin: { type: Type.STRING },
                },
              },
            },
            required: ['rootCause', 'severity', 'explanation', 'fixedCodeSnippet'],
          },
        },
      });

      const diagnosis = JSON.parse(response.text || '{}');
      return res.json({
        mode: 'live',
        model: GEMINI_MODEL,
        diagnosis,
      });
    } catch (err) {
      console.error('[debug-serial] Gemini live call failed, using fallback:', err?.message || err);
    }
  }

  // Deterministic fallback parser for common ESP32 & Arduino Uno R3 hardware errors
  if (isArduino) {
    const unoPinMatch = cleanTrace.match(/\bD(\d+)\b|analogWrite\(\s*(\d+)/i);
    const unoPinNum = unoPinMatch ? unoPinMatch[1] || unoPinMatch[2] : null;
    const isNonPwm = unoPinNum && ['2', '4', '7', '8', '12', '13'].includes(unoPinNum);
    if (isNonPwm) {
      return res.json({
        mode: 'local-fallback',
        model: GEMINI_MODEL,
        diagnosis: {
          rootCause: `Pin D${unoPinNum} lacks hardware PWM (~) on Arduino Uno R3`,
          offendingPin: `D${unoPinNum}`,
          severity: 'error',
          explanation: `ATmega328P only supports hardware analogWrite() PWM on ~D3, ~D5, ~D6, ~D9, ~D10, and ~D11. Move this component from D${unoPinNum} to ~D5.`,
          fixedCodeSnippet: `const int PIN_LAMP = 5;  // Re-routed from non-PWM D${unoPinNum} to hardware PWM ~D5`,
          suggestedPinReroute: { fromPin: `D${unoPinNum}`, toPin: 'D5' },
        },
      });
    }
  }

  if (isS3Box) {
    const s3UartMatch = cleanTrace.match(/Pin\((43|44)\)|GPIO\s*(43|44)/i);
    const s3PinNum = s3UartMatch ? s3UartMatch[1] || s3UartMatch[2] : null;
    if (s3PinNum) {
      return res.json({
        mode: 'local-fallback',
        model: GEMINI_MODEL,
        diagnosis: {
          rootCause: `GPIO ${s3PinNum} is reserved for UART0 on ESP32-S3-BOX Pmod2`,
          offendingPin: `GPIO${s3PinNum}`,
          severity: 'error',
          explanation: `ESP32-S3-BOX routes UART0 TX/RX to GPIO 43/44 on Pmod2. Re-route this peripheral to safe Pmod PWM pin GPIO 12.`,
          fixedCodeSnippet: `lamp = PWM(Pin(12), freq=1000, duty=0)  # Re-routed from UART0 GPIO ${s3PinNum}`,
          suggestedPinReroute: { fromPin: `GPIO${s3PinNum}`, toPin: 'GPIO12' },
        },
      });
    }
  }

  const pinMatch = cleanTrace.match(/Pin\((\d+)\)|GPIO\s*(\d+)/i);
  const pinNum = pinMatch ? pinMatch[1] || pinMatch[2] : null;
  const isInputOnly = pinNum && ['34', '35', '36', '39'].includes(pinNum);
  const isI2cErr = /ENODEV|I2C|ssd1306|sh1106/i.test(cleanTrace);

  if (isInputOnly) {
    return res.json({
      mode: 'local-fallback',
      model: GEMINI_MODEL,
      diagnosis: {
        rootCause: `GPIO ${pinNum} is an Input-Only pin on ESP32 DevKit V1`,
        offendingPin: `GPIO${pinNum}`,
        severity: 'error',
        explanation: `ESP32 GPIO 34–39 have no output driver or PWM hardware. Move this peripheral to safe output/PWM pin GPIO 19.`,
        fixedCodeSnippet: `lamp = PWM(Pin(19), freq=1000, duty=0)  # Re-routed from input-only GPIO ${pinNum}`,
        suggestedPinReroute: { fromPin: `GPIO${pinNum}`, toPin: 'GPIO19' },
      },
    });
  }

  if (isI2cErr) {
    return res.json({
      mode: 'local-fallback',
      model: GEMINI_MODEL,
      diagnosis: {
        rootCause: 'I2C Device Not Found (OSError: ENODEV on 0x3C)',
        offendingPin: 'GPIO21',
        severity: 'error',
        explanation: 'Verify SDA is connected to GPIO 21, SCL to GPIO 22, and OLED VCC is powered from 3V3.',
        fixedCodeSnippet: 'i2c = SoftI2C(scl=Pin(22), sda=Pin(21), freq=400000)\nprint("I2C scan:", i2c.scan())',
        suggestedPinReroute: { fromPin: 'GPIO21', toPin: 'GPIO21' },
      },
    });
  }

  return res.json({
    mode: 'local-fallback',
    model: GEMINI_MODEL,
    diagnosis: {
      rootCause: pinNum ? `Hardware Pin Configuration Issue on GPIO ${pinNum}` : 'No Fatal Serial Traceback Detected',
      offendingPin: pinNum ? `GPIO${pinNum}` : null,
      severity: pinNum ? 'warning' : 'info',
      explanation: pinNum
        ? `Check wiring continuity and 3.3V logic level on GPIO ${pinNum}.`
        : 'Click "Simulate GPIO 34 Traceback" or flash real hardware to inspect live ESP32 exceptions.',
      fixedCodeSnippet: 'from machine import Pin\nprint("ESP32 GPIO diagnostics OK")',
      suggestedPinReroute: null,
    },
  });
});

// Explicit JSON 404 for unknown /api/* routes (before SPA catch-all)
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

// Serve built Vite frontend in production (Cloud Run single-container mode)
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).send('ESP32 Programming Studio API running. Run `npm run build` or `npm run dev` for the frontend.');
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[esp32-programming-studio] Listening on http://0.0.0.0:${PORT} (AI: ${aiBackendMode}, Chat: ${GEMINI_CHAT_MODEL})`,
  );
  // Sync live active skills from Google Cloud Agent Registry / Skill Registry in the background
  void skillRegistry.syncFromGoogleCloud();
  // Warm Vertex AI text-embedding-005 datasheet RAG index asynchronously in the background
  ragEngine.warmEmbeddingsAsync(aiClient);
});
