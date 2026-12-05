/**
 * Async, non-blocking Grounding with Google Search (`googleSearch` tool in Vertex AI @google/genai).
 * Designed to run out-of-band after primary UI updates complete so user interactions
 * (3D viewport, Copilot SSE, BOM swaps, Serial debugging) are NEVER blocked.
 */

const CACHE_TTL_MS = 10 * 60 * 1000;
const groundingCache = new Map();

function extractDomain(uri) {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function buildGroundingPrompt({ kind = 'chat', boardName = 'ESP32 DevKit V1', query = '', context = '' }) {
  const safeBoard = String(boardName || 'ESP32 DevKit V1').slice(0, 80);
  const safeQuery = String(query || '').slice(0, 600);
  const safeContext = String(context || '').slice(0, 800);

  if (kind === 'bom') {
    return [
      `Use Google Search to verify live retail pricing, availability, and electrical/datasheet compatibility for this embedded hardware component on ${safeBoard}.`,
      `Component & alternative: ${safeQuery}`,
      safeContext ? `Extra context: ${safeContext}` : '',
      'Respond in 2 concise sentences: (1) typical current retail price range and availability, (2) key datasheet verification (voltage, protocol, or pin compatibility). Plain text only, no markdown headings.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (kind === 'debug') {
    return [
      `Use Google Search to find official documentation, pinout errata, or MicroPython/Arduino references explaining this ${safeBoard} hardware error.`,
      `Error / diagnosis: ${safeQuery}`,
      safeContext ? `Context: ${safeContext}` : '',
      'Respond in 2 concise sentences citing the official hardware limitation or fix guidance. Plain text only, no markdown headings.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  // Default: 'chat'
  return [
    `Use Google Search to verify official datasheet electrical facts, pin constraints, or component specs relevant to this ${safeBoard} hardware copilot interaction.`,
    `User request: ${safeQuery}`,
    safeContext ? `Copilot action summary: ${safeContext}` : '',
    'Respond in 1-2 crisp, factual sentences confirming key datasheet specs or practical wiring tips. Plain text only, no markdown headings or bullet lists.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function runGoogleSearchGrounding({
  aiClient,
  fallbackClient = null,
  model = 'gemini-3-flash-preview',
  fallbackModel = 'gemini-3.5-flash-lite',
  kind = 'chat',
  boardName = 'ESP32 DevKit V1',
  query = '',
  context = '',
}) {
  const startedAt = Date.now();
  const cacheKey = `${kind}::${boardName}::${String(query).trim().toLowerCase().slice(0, 200)}`;
  const cached = groundingCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return {
      ...cached.value,
      cached: true,
      latencyMs: Date.now() - startedAt,
    };
  }

  const prompt = buildGroundingPrompt({ kind, boardName, query, context });
  const candidates = [];
  if (aiClient) {
    candidates.push({ client: aiClient, model });
    if (fallbackModel && fallbackModel !== model) {
      candidates.push({ client: aiClient, model: fallbackModel });
    }
  }
  if (fallbackClient && fallbackClient !== aiClient) {
    candidates.push({ client: fallbackClient, model });
  }

  let lastErr = '';
  for (const cand of candidates) {
    try {
      const response = await cand.client.models.generateContent({
        model: cand.model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          temperature: 0.2,
          maxOutputTokens: 220,
        },
      });

      const candidate0 = response.candidates?.[0];
      const gm = candidate0?.groundingMetadata || {};
      const rawChunks = Array.isArray(gm.groundingChunks) ? gm.groundingChunks : [];
      const seen = new Set();
      const sources = [];

      for (const chunk of rawChunks) {
        const web = chunk?.web;
        if (!web?.uri) continue;
        const key = web.uri;
        if (seen.has(key)) continue;
        seen.add(key);
        sources.push({
          title: String(web.title || extractDomain(web.uri) || 'Web source').slice(0, 120),
          uri: String(web.uri),
          domain: extractDomain(web.uri),
        });
        if (sources.length >= 5) break;
      }

      const searchQueries = Array.isArray(gm.webSearchQueries)
        ? gm.webSearchQueries.map((q) => String(q)).filter(Boolean).slice(0, 4)
        : [];

      const text = String(response.text || '')
        .replace(/\*\*/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 420);

      const grounded = sources.length > 0 || searchQueries.length > 0;
      const result = {
        grounded,
        mode: 'live',
        model: cand.model,
        kind,
        summary: text,
        sources,
        searchQueries,
        cached: false,
        latencyMs: Date.now() - startedAt,
      };

      if (grounded || text) {
        if (groundingCache.size > 150) {
          const oldestKey = groundingCache.keys().next().value;
          if (oldestKey) groundingCache.delete(oldestKey);
        }
        groundingCache.set(cacheKey, { ts: Date.now(), value: result });
      }
      return result;
    } catch (err) {
      lastErr = err?.message || String(err);
      console.warn(`[google-grounding] Model ${cand.model} failed:`, lastErr);
    }
  }

  return {
    grounded: false,
    mode: 'unavailable',
    model,
    kind,
    summary: '',
    sources: [],
    searchQueries: [],
    cached: false,
    error: lastErr ? lastErr.slice(0, 180) : 'Vertex AI / Gemini client not configured.',
    latencyMs: Date.now() - startedAt,
  };
}
