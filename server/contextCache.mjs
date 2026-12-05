/**
 * Vertex AI Context Caching Manager (`@google/genai` `aiClient.caches.create` + Implicit Prefix Fallback).
 *
 * Strategy:
 * 1. Keeps the static hardware system instruction + Google Cloud Skill Registry specifications
 *    deterministic per (model, boardId) so Vertex AI automatically applies Implicit Context Caching
 *    on every multi-turn Copilot call with ZERO added latency.
 * 2. Asynchronously warms a Vertex AI Explicit Context Cache (`aiClient.caches.create` with 1-hour TTL)
 *    when enabled (`VERTEX_EXPLICIT_CACHE_ENABLED !== 'false'`) and the target model supports it,
 *    never blocking the user's live chat request.
 * 3. Tracks `usageMetadata.cachedContentTokenCount` across requests for transparent observability in
 *    `/api/health`, `/api/cache/status`, and the Copilot UI.
 */

const DEFAULT_TTL_SECONDS = 3600;
const REFRESH_BUFFER_MS = 5 * 60 * 1000;

export class VertexContextCacheManager {
  constructor() {
    this.entries = new Map(); // key: `${model}::${boardId}::${contentHash}`
    this.inFlight = new Map();
    this.unsupportedModels = new Set();
    this.stats = {
      explicitCacheHits: 0,
      implicitCacheHits: 0,
      totalCachedTokensSaved: 0,
      lastCachedTokenCount: 0,
      lastPromptTokenCount: 0,
      lastCacheMode: 'implicit-prefix',
    };
  }

  _hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  /**
   * Returns an active explicit Vertex AI cache name if already warmed and valid, or triggers
   * non-blocking background warming while returning null so the current turn proceeds immediately
   * using deterministic Implicit Prefix Caching.
   */
  getOrWarmCache({ aiClient, model, boardId, staticSystemPrefix, skillsText = '' }) {
    const enabled = process.env.VERTEX_EXPLICIT_CACHE_ENABLED !== 'false';
    const combinedStatic = [staticSystemPrefix, skillsText].filter(Boolean).join('\n\n');
    const hash = this._hashString(combinedStatic);
    const key = `${model}::${boardId}::${hash}`;

    const existing = this.entries.get(key);
    if (existing && existing.expireAtMs - Date.now() > REFRESH_BUFFER_MS) {
      return {
        mode: 'explicit',
        cacheName: existing.name,
        tokenCount: existing.tokenCount,
        expireTime: existing.expireTime,
      };
    }

    // Trigger non-blocking background explicit cache creation when eligible
    if (
      enabled &&
      aiClient &&
      typeof aiClient.caches?.create === 'function' &&
      !this.unsupportedModels.has(model) &&
      !this.inFlight.has(key) &&
      combinedStatic.length >= 2400
    ) {
      const promise = this._createExplicitCache({
        aiClient,
        model,
        boardId,
        key,
        combinedStatic,
      }).finally(() => {
        this.inFlight.delete(key);
      });
      this.inFlight.set(key, promise);
    }

    return {
      mode: 'implicit-prefix',
      cacheName: null,
      tokenCount: Math.ceil(combinedStatic.length / 4),
      expireTime: null,
    };
  }

  async _createExplicitCache({ aiClient, model, boardId, key, combinedStatic }) {
    try {
      const created = await aiClient.caches.create({
        model,
        config: {
          displayName: `hw-studio-${boardId}-${Date.now()}`,
          ttl: `${DEFAULT_TTL_SECONDS}s`,
          systemInstruction: combinedStatic,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Hardware Studio Reference Context loaded for ${boardId}. Use these authoritative specifications, electrical guardrails, component catalog, and spatial wiring rules for all subsequent hardware architecture turns.`,
                },
              ],
            },
          ],
        },
      });

      if (created?.name) {
        const expireAtMs = created.expireTime
          ? Date.parse(created.expireTime)
          : Date.now() + DEFAULT_TTL_SECONDS * 1000;
        const tokenCount = Number(created.usageMetadata?.totalTokenCount || 0);
        this.entries.set(key, {
          name: created.name,
          model,
          boardId,
          expireTime: created.expireTime || new Date(expireAtMs).toISOString(),
          expireAtMs,
          tokenCount,
          createdAt: new Date().toISOString(),
        });
        console.log(
          `[context-cache] Created Vertex AI explicit cache for ${model}/${boardId}: ${created.name} (${tokenCount} tokens)`,
        );
      }
    } catch (err) {
      const msg = err?.message || String(err);
      // Gracefully fall back to Vertex AI Implicit Prefix Caching if model/size doesn't allow explicit cache
      if (
        /not supported|unsupported|minimum|too small|400|404|INVALID_ARGUMENT/i.test(msg)
      ) {
        this.unsupportedModels.add(model);
      }
      console.log(
        `[context-cache] Using Vertex AI implicit prefix caching for ${model}/${boardId} (explicit cache skipped: ${msg.slice(0, 140)})`,
      );
    }
  }

  recordUsage(usageMetadata, cacheMode = 'implicit-prefix', cacheName = null) {
    const cachedTokens = Number(usageMetadata?.cachedContentTokenCount || 0);
    const promptTokens = Number(usageMetadata?.promptTokenCount || 0);
    this.stats.lastCachedTokenCount = cachedTokens;
    this.stats.lastPromptTokenCount = promptTokens;
    this.stats.lastCacheMode = cacheName ? 'explicit' : 'implicit-prefix';

    if (cachedTokens > 0) {
      this.stats.totalCachedTokensSaved += cachedTokens;
      if (cacheName) this.stats.explicitCacheHits += 1;
      else this.stats.implicitCacheHits += 1;
    }

    return {
      mode: cacheName ? 'explicit' : cacheMode,
      cacheName,
      cachedTokens,
      promptTokens,
      cacheHitRatio:
        promptTokens > 0 ? Number((cachedTokens / promptTokens).toFixed(3)) : 0,
    };
  }

  getStatus() {
    const activeCaches = [];
    const now = Date.now();
    for (const entry of this.entries.values()) {
      if (entry.expireAtMs > now) {
        activeCaches.push({
          name: entry.name,
          model: entry.model,
          boardId: entry.boardId,
          tokenCount: entry.tokenCount,
          expireTime: entry.expireTime,
        });
      }
    }
    return {
      explicitCacheEnabled: process.env.VERTEX_EXPLICIT_CACHE_ENABLED !== 'false',
      activeExplicitCaches: activeCaches,
      activeCount: activeCaches.length,
      implicitPrefixCaching: true,
      ...this.stats,
    };
  }
}

export const contextCacheManager = new VertexContextCacheManager();
