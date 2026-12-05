import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');

const app = express();
const PORT = Number(process.env.PORT || 8080);
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

app.use(express.json({ limit: '1mb' }));

// Health check endpoint for Cloud Run & smoke tests
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'esp32-programming-studio',
    geminiModel: GEMINI_MODEL,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

// Skeleton Gemini 4 endpoints (to be wired to @google/genai in Phase 5)
app.post('/api/gemini/suggest-alternative', (req, res) => {
  const { componentId } = req.body || {};
  res.json({
    status: 'skeleton',
    model: GEMINI_MODEL,
    componentId,
    suggestion: {
      recommendedName: 'SK6812 8-LED RGBW Ring (In Stock)',
      priceDeltaUsd: -0.3,
      note: 'Pin-compatible drop-in replacement on GPIO 23. Wire @google/genai in Phase 5 for live Gemini 4 reasoning.',
    },
  });
});

app.post('/api/gemini/vibe-wire', (req, res) => {
  const { prompt } = req.body || {};
  res.json({
    status: 'skeleton',
    model: GEMINI_MODEL,
    prompt,
    message: 'Vibe-wiring endpoint ready. Connect @google/genai structured outputs in Phase 5.',
  });
});

app.post('/api/gemini/debug-serial', (req, res) => {
  const { traceback } = req.body || {};
  res.json({
    status: 'skeleton',
    model: GEMINI_MODEL,
    traceback,
    message: 'Serial debugger endpoint ready. Connect @google/genai in Phase 5.',
  });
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
  console.log(`[esp32-programming-studio] Listening on http://0.0.0.0:${PORT}`);
});
