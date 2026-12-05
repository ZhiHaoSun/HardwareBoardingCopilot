/**
 * Google Cloud Vertex AI Managed Agent Runtime Adapter (`aiplatform.googleapis.com`).
 *
 * When `VERTEX_AGENT_ENGINE_RESOURCE` is configured
 * (e.g. `projects/<project>/locations/<region>/reasoningEngines/<id>`),
 * routes Gemini Copilot turns through Google Cloud's Managed Agent Engine (`:streamQuery` / `:query`)
 * with managed sessions and Cloud Run ADC authentication.
 *
 * When `VERTEX_AGENT_ENGINE_RESOURCE` is not set (or unreachable), transparently reports
 * fallback mode so `server/index.mjs` serves the direct Vertex AI `gemini-4-neon` pipeline.
 */

const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

async function getAccessToken() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const resp = await fetch(METADATA_TOKEN_URL, {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = await resp.json();
      if (data?.access_token) return data.access_token;
    }
  } catch {
    // Not on GCE/Cloud Run; fall through to ADC
  }

  try {
    const { GoogleAuth } = await import('google-auth-library');
    const auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    });
    const client = await auth.getClient();
    const tokenResp = await client.getAccessToken();
    return typeof tokenResp === 'string' ? tokenResp : tokenResp?.token || null;
  } catch {
    return null;
  }
}

function parseLocationFromResource(resourceName) {
  const match = String(resourceName || '').match(/locations\/([^/]+)\/reasoningEngines\//);
  return match ? match[1] : 'us-central1';
}

export class ManagedAgentRuntimeClient {
  constructor() {
    this.resourceName = String(process.env.VERTEX_AGENT_ENGINE_RESOURCE || '').trim();
    this.location =
      process.env.VERTEX_AGENT_ENGINE_LOCATION ||
      parseLocationFromResource(this.resourceName) ||
      'us-central1';
    this.sessions = new Map(); // clientSessionKey -> managedSessionId
    this.stats = {
      requestsSent: 0,
      requestsSucceeded: 0,
      lastLatencyMs: null,
      lastError: null,
    };
  }

  isConfigured() {
    return Boolean(this.resourceName);
  }

  getStatus() {
    return {
      configured: this.isConfigured(),
      runtime: this.isConfigured() ? 'vertex-ai-agent-engine' : 'vertex-direct-fallback',
      resourceName: this.resourceName || null,
      location: this.location,
      activeSessions: this.sessions.size,
      ...this.stats,
    };
  }

  async _ensureSession(userId, token) {
    const existing = this.sessions.get(userId);
    if (existing) return existing;

    const queryUrl = `https://${this.location}-aiplatform.googleapis.com/v1beta1/${this.resourceName}:query`;
    const resp = await fetch(queryUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        class_method: 'create_session',
        input: { user_id: userId },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      return null;
    }
    const data = await resp.json().catch(() => null);
    const sessionId = data?.output?.id || data?.id || null;
    if (sessionId) {
      if (this.sessions.size > 200) {
        const oldest = this.sessions.keys().next().value;
        if (oldest) this.sessions.delete(oldest);
      }
      this.sessions.set(userId, sessionId);
    }
    return sessionId;
  }

  /**
   * Streams a turn through Google Cloud Vertex AI Managed Agent Engine (`:streamQuery`),
   * forwarding thought deltas and returning the parsed structured hardware copilot JSON payload.
   */
  async streamCopilotTurn({
    userId = 'studio-user',
    message = '',
    boardContext = {},
    onThoughtDelta = null,
    onStatusPhase = null,
  }) {
    if (!this.isConfigured()) return null;
    const startedAt = Date.now();
    this.stats.requestsSent += 1;

    try {
      const token = await getAccessToken();
      if (!token) {
        throw new Error('No Google Cloud ADC or Metadata Server access token available.');
      }

      const sessionId = await this._ensureSession(userId, token);
      const streamUrl = `https://${this.location}-aiplatform.googleapis.com/v1beta1/${this.resourceName}:streamQuery?alt=sse`;
      const resp = await fetch(streamUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          class_method: 'stream_query',
          input: {
            user_id: userId,
            ...(sessionId ? { session_id: sessionId } : {}),
            message: JSON.stringify({ message, ...boardContext }),
          },
        }),
        signal: AbortSignal.timeout(45_000),
      });

      if (!resp.ok || !resp.body) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`Agent Engine HTTP ${resp.status}: ${errText.slice(0, 200)}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let thoughtText = '';
      let finalText = '';
      let enteredApply = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || line.startsWith(':')) continue;
          const payloadStr = line.startsWith('data:') ? line.slice(5).trim() : line;
          let evt;
          try {
            evt = JSON.parse(payloadStr);
          } catch {
            continue;
          }

          const parts = evt?.content?.parts || evt?.output?.content?.parts || [];
          for (const part of parts) {
            if (!part?.text) continue;
            if (part.thought) {
              thoughtText += part.text;
              onThoughtDelta?.(part.text);
            } else {
              if (!enteredApply) {
                enteredApply = true;
                onStatusPhase?.('applying');
              }
              finalText += part.text;
            }
          }
        }
      }

      const jsonMatch = finalText.trim().match(/\{[\s\S]*\}$/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : finalText.trim() || '{}');

      this.stats.requestsSucceeded += 1;
      this.stats.lastLatencyMs = Date.now() - startedAt;
      this.stats.lastError = null;

      return {
        parsed,
        thinking: thoughtText.trim(),
        sessionId,
        runtime: 'vertex-ai-agent-engine',
        latencyMs: this.stats.lastLatencyMs,
      };
    } catch (err) {
      this.stats.lastError = err?.message || String(err);
      this.stats.lastLatencyMs = Date.now() - startedAt;
      console.warn(`[managed-agent] Stream query failed (falling back): ${this.stats.lastError}`);
      return null;
    }
  }
}

export const managedAgentClient = new ManagedAgentRuntimeClient();
