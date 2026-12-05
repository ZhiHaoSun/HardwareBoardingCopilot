import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_CORPUS_PATH = path.resolve(__dirname, '..', 'datasheets', 'hardware-rag-corpus.json');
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
    // Fall through to ADC
  }

  try {
    const { GoogleAuth } = await import('google-auth-library');
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
    const client = await auth.getClient();
    const tokenResp = await client.getAccessToken();
    return typeof tokenResp === 'string' ? tokenResp : tokenResp?.token || null;
  } catch {
    return null;
  }
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.\-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Hybrid Vertex AI RAG Engine for Embedded Hardware Datasheets & Errata:
 *  Tier 1 (Live Vertex AI RAG Engine): Calls `:retrieveContexts` against `VERTEX_RAG_CORPUS`
 *         when configured (`projects/<proj>/locations/<region>/ragCorpora/<id>`).
 *  Tier 2 (Vertex AI Embeddings Vector RAG): Uses Vertex AI `text-embedding-005` via `@google/genai`
 *         to embed `datasheets/hardware-rag-corpus.json` lazily in the background and perform
 *         cosine-similarity retrieval with zero startup blocking.
 *  Tier 3 (Instant Lexical Fallback): Deterministic weighted keyword/tag retrieval (<2 ms)
 *         so retrieval is always fast, accurate, and non-blocking even offline or while warming.
 */
export class VertexHardwareRagEngine {
  constructor(corpusPath = DEFAULT_CORPUS_PATH) {
    this.corpusPath = corpusPath;
    this.corpus = [];
    this.embeddings = new Map(); // chunkId -> number[]
    this.embeddingModel = process.env.VERTEX_EMBEDDING_MODEL || 'text-embedding-005';
    this.ragCorpusResource = process.env.VERTEX_RAG_CORPUS || '';
    this.ragLocation =
      process.env.VERTEX_RAG_LOCATION ||
      this._parseLocationFromCorpus(this.ragCorpusResource) ||
      'us-central1';
    this.project = process.env.GOOGLE_CLOUD_PROJECT || process.env.VERTEX_PROJECT || '';
    this.warmingEmbeddings = false;
    this.embeddingsReady = false;
    this.lastEngineUsed = this.ragCorpusResource ? 'vertex-rag-engine' : 'local-lexical-rag';
    this.loadCorpus();
  }

  _parseLocationFromCorpus(resource) {
    const m = String(resource || '').match(/locations\/([^/]+)\/ragCorpora\//);
    return m ? m[1] : '';
  }

  loadCorpus() {
    try {
      if (!fs.existsSync(this.corpusPath)) {
        console.warn(`[rag-engine] Corpus file not found: ${this.corpusPath}`);
        this.corpus = [];
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(this.corpusPath, 'utf8'));
      this.corpus = Array.isArray(parsed) ? parsed : [];
      console.log(`[rag-engine] Loaded ${this.corpus.length} hardware datasheet RAG chunks.`);
    } catch (err) {
      console.warn(`[rag-engine] Failed to load corpus:`, err?.message || err);
      this.corpus = [];
    }
  }

  /**
   * Warms Vertex AI `text-embedding-005` vector index for all datasheet chunks asynchronously
   * in the background without blocking server boot or user requests.
   */
  warmEmbeddingsAsync(aiClient) {
    if (!aiClient || this.warmingEmbeddings || this.embeddingsReady || this.corpus.length === 0) {
      return;
    }
    this.warmingEmbeddings = true;
    void this._buildEmbeddingIndex(aiClient).finally(() => {
      this.warmingEmbeddings = false;
    });
  }

  async _buildEmbeddingIndex(aiClient) {
    try {
      const texts = this.corpus.map(
        (c) => `${c.title} (${c.boardId}, ${c.category}). ${c.content} Tags: ${(c.tags || []).join(', ')}`,
      );
      const resp = await aiClient.models.embedContent({
        model: this.embeddingModel,
        contents: texts,
      });
      const vectors = resp?.embeddings || (resp?.embedding ? [resp.embedding] : []);
      if (vectors.length === this.corpus.length) {
        this.corpus.forEach((chunk, idx) => {
          const vals = vectors[idx]?.values;
          if (Array.isArray(vals) && vals.length > 0) {
            this.embeddings.set(chunk.id, vals);
          }
        });
        if (this.embeddings.size > 0) {
          this.embeddingsReady = true;
          console.log(
            `[rag-engine] Indexed ${this.embeddings.size} datasheet chunks with Vertex AI ${this.embeddingModel}.`,
          );
        }
      }
    } catch (err) {
      console.log(
        `[rag-engine] Vertex AI ${this.embeddingModel} warmup skipped (lexical RAG active): ${String(
          err?.message || err,
        ).slice(0, 140)}`,
      );
    }
  }

  async _retrieveFromManagedVertexRag(query, topK = 3) {
    if (!this.ragCorpusResource || !this.project) return null;
    const token = await getAccessToken();
    if (!token) return null;

    const url = `https://${this.ragLocation}-aiplatform.googleapis.com/v1beta1/projects/${this.project}/locations/${this.ragLocation}:retrieveContexts`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        vertexRagStore: {
          ragResources: [{ ragCorpus: this.ragCorpusResource }],
        },
        query: {
          text: String(query).slice(0, 600),
          similarityTopK: topK,
        },
      }),
      signal: AbortSignal.timeout(1500),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Vertex RAG HTTP ${resp.status}: ${errText.slice(0, 160)}`);
    }

    const data = await resp.json();
    const contexts = data?.contexts?.contexts || [];
    if (!Array.isArray(contexts) || contexts.length === 0) return null;

    return contexts.slice(0, topK).map((ctx, idx) => ({
      id: `vertex-rag-${idx + 1}`,
      title: ctx.sourceDisplayName || `Vertex RAG Context #${idx + 1}`,
      source: ctx.sourceUri || this.ragCorpusResource,
      score: Number((1 - Number(ctx.distance ?? 0.25)).toFixed(3)),
      content: String(ctx.text || '').trim().slice(0, 520),
    }));
  }

  async _retrieveWithVertexEmbeddings(aiClient, query, boardId, topK = 3) {
    if (!aiClient || !this.embeddingsReady || this.embeddings.size === 0) return null;

    const resp = await aiClient.models.embedContent({
      model: this.embeddingModel,
      contents: `Board: ${boardId}. ${String(query).slice(0, 500)}`,
    });
    const qVec = resp?.embeddings?.[0]?.values || resp?.embedding?.values;
    if (!Array.isArray(qVec) || qVec.length === 0) return null;

    const scored = [];
    for (const chunk of this.corpus) {
      if (chunk.boardId !== 'all' && chunk.boardId !== boardId) continue;
      const vec = this.embeddings.get(chunk.id);
      if (!vec) continue;
      const sim = cosineSimilarity(qVec, vec);
      scored.push({ chunk, score: sim });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored
      .slice(0, topK)
      .filter((s) => s.score >= 0.35)
      .map(({ chunk, score }) => ({
        id: chunk.id,
        title: chunk.title,
        source: chunk.source,
        score: Number(score.toFixed(3)),
        content: chunk.content,
      }));
  }

  _retrieveLexical(query, boardId, topK = 3) {
    const qTokens = new Set(tokenize(query));
    const scored = [];

    for (const chunk of this.corpus) {
      if (chunk.boardId !== 'all' && chunk.boardId !== boardId) continue;
      let score = chunk.boardId === boardId ? 0.18 : 0.05;
      const tagSet = new Set((chunk.tags || []).map((t) => t.toLowerCase()));
      const bodyTokens = tokenize(`${chunk.title} ${chunk.content}`);

      for (const tok of qTokens) {
        if (tagSet.has(tok)) score += 0.32;
        else if (bodyTokens.includes(tok)) score += 0.14;
      }

      if (score > 0.2) {
        scored.push({ chunk, score: Math.min(0.99, score) });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK).map(({ chunk, score }) => ({
      id: chunk.id,
      title: chunk.title,
      source: chunk.source,
      score: Number(score.toFixed(3)),
      content: chunk.content,
    }));
  }

  async retrieve({ aiClient = null, query = '', boardId = 'esp32', topK = 3 } = {}) {
    const startedAt = Date.now();
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      return { engine: 'none', chunks: [], latencyMs: 0 };
    }

    // Tier 1: Managed Vertex AI RAG Engine Corpus (when VERTEX_RAG_CORPUS is set)
    if (this.ragCorpusResource) {
      try {
        const managedChunks = await this._retrieveFromManagedVertexRag(cleanQuery, topK);
        if (managedChunks && managedChunks.length > 0) {
          this.lastEngineUsed = 'vertex-rag-engine';
          return {
            engine: 'vertex-rag-engine',
            corpus: this.ragCorpusResource,
            chunks: managedChunks,
            latencyMs: Date.now() - startedAt,
          };
        }
      } catch (err) {
        console.warn(`[rag-engine] Managed Vertex RAG fallback:`, err?.message || err);
      }
    }

    // Tier 2: Vertex AI text-embedding-005 Vector RAG (non-blocking warmup if not ready yet)
    if (aiClient) {
      this.warmEmbeddingsAsync(aiClient);
      if (this.embeddingsReady) {
        try {
          const vecChunks = await Promise.race([
            this._retrieveWithVertexEmbeddings(aiClient, cleanQuery, boardId, topK),
            new Promise((resolve) => setTimeout(() => resolve(null), 1200)),
          ]);
          if (vecChunks && vecChunks.length > 0) {
            this.lastEngineUsed = 'vertex-embeddings-rag';
            return {
              engine: 'vertex-embeddings-rag',
              embeddingModel: this.embeddingModel,
              chunks: vecChunks,
              latencyMs: Date.now() - startedAt,
            };
          }
        } catch (err) {
          console.warn(`[rag-engine] Vector retrieval fallback:`, err?.message || err);
        }
      }
    }

    // Tier 3: Instant lexical RAG over datasheet corpus (<2 ms)
    const lexicalChunks = this._retrieveLexical(cleanQuery, boardId, topK);
    this.lastEngineUsed = 'local-lexical-rag';
    return {
      engine: 'local-lexical-rag',
      chunks: lexicalChunks,
      latencyMs: Date.now() - startedAt,
    };
  }

  formatPromptContext(ragResult) {
    if (!ragResult?.chunks || ragResult.chunks.length === 0) return '';
    const blocks = ragResult.chunks.map(
      (c) => `[${c.title} | Source: ${c.source} | score=${c.score}]\n${c.content}`,
    );
    return `=== RETRIEVED HARDWARE DATASHEET RAG CONTEXT (${ragResult.engine}) ===\n${blocks.join('\n\n')}`;
  }

  getStatus() {
    return {
      configuredVertexRagCorpus: this.ragCorpusResource || null,
      ragLocation: this.ragLocation,
      embeddingModel: this.embeddingModel,
      corpusChunkCount: this.corpus.length,
      embeddingsIndexed: this.embeddings.size,
      embeddingsReady: this.embeddingsReady,
      activeEngine: this.ragCorpusResource
        ? 'vertex-rag-engine'
        : this.embeddingsReady
          ? 'vertex-embeddings-rag'
          : 'local-lexical-rag',
      lastEngineUsed: this.lastEngineUsed,
    };
  }
}

export const ragEngine = new VertexHardwareRagEngine();
