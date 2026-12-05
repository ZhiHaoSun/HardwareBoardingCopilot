import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SKILLS_DIR = path.resolve(__dirname, '..', 'skills');
const AGENT_REGISTRY_API = 'https://agentregistry.googleapis.com/v1';
const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
const SYNC_TTL_MS = 15 * 60 * 1000;

function parseScalar(rawVal) {
  const val = String(rawVal || '').trim();
  if (val.startsWith('[') && val.endsWith(']')) {
    return val
      .slice(1, -1)
      .split(',')
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
  }
  const unquoted = val.replace(/^['"]|['"]$/g, '');
  if (/^\d+$/.test(unquoted)) {
    return Number(unquoted);
  }
  return unquoted;
}

/**
 * Parses standard Agent Skills Spec YAML frontmatter, supporting both top-level keys
 * and one-level nested blocks such as `metadata:`.
 */
export function parseFrontmatter(raw) {
  const match = String(raw || '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: String(raw || '').trim() };
  }
  const [, yamlBlock, body] = match;
  const meta = {};
  let currentBlock = null;

  for (const line of yamlBlock.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const isIndented = /^\s+/.test(line);
    const trimmed = line.trim();
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;

    const key = trimmed.slice(0, colonIdx).trim();
    const rawVal = trimmed.slice(colonIdx + 1).trim();

    if (!isIndented) {
      if (rawVal === '') {
        meta[key] = {};
        currentBlock = key;
      } else {
        currentBlock = null;
        meta[key] = parseScalar(rawVal);
      }
    } else if (currentBlock && typeof meta[currentBlock] === 'object') {
      meta[currentBlock][key] = parseScalar(rawVal);
    }
  }

  return { meta, body: body.trim() };
}

function normalizeTags(rawTags) {
  if (Array.isArray(rawTags)) {
    return rawTags.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof rawTags === 'string') {
    return rawTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Zero-dependency ZIP extractor for reading SKILL.md from Google Cloud Agent Registry
 * `?alt=media` skill revision archives using the Central Directory + built-in `node:zlib`.
 */
export function extractFileFromZip(buf, targetFile = 'SKILL.md') {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Invalid ZIP archive buffer');
  }
  // Locate End of Central Directory signature (0x06054b50) scanning backwards
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ZIP EOCD signature not found');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  let cdOffset = buf.readUInt32LE(eocdOffset + 16);

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cdOffset + 46 > buf.length || buf.readUInt32LE(cdOffset) !== 0x02014b50) {
      break;
    }
    const compressionMethod = buf.readUInt16LE(cdOffset + 10);
    const compressedSize = buf.readUInt32LE(cdOffset + 20);
    const fileNameLen = buf.readUInt16LE(cdOffset + 28);
    const extraLen = buf.readUInt16LE(cdOffset + 30);
    const commentLen = buf.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = buf.readUInt32LE(cdOffset + 42);
    const fileName = buf.subarray(cdOffset + 46, cdOffset + 46 + fileNameLen).toString('utf8');

    if (fileName === targetFile || fileName.endsWith(`/${targetFile}`)) {
      if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error(`Invalid local file header for ${fileName}`);
      }
      const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressedData = buf.subarray(dataStart, dataStart + compressedSize);

      if (compressionMethod === 0) {
        return compressedData.toString('utf8');
      }
      if (compressionMethod === 8) {
        return zlib.inflateRawSync(compressedData).toString('utf8');
      }
      throw new Error(`Unsupported ZIP compression method: ${compressionMethod}`);
    }

    cdOffset += 46 + fileNameLen + extraLen + commentLen;
  }

  throw new Error(`${targetFile} not found inside ZIP archive`);
}

/**
 * Obtains a Google Cloud OAuth2 access token:
 * 1) Cloud Run / GCE Metadata Server (instant, zero external dependencies)
 * 2) Application Default Credentials via `google-auth-library` (transitive dep of `@google/genai`)
 */
async function getGoogleCloudAccessToken() {
  // 1. Try GCE / Cloud Run Metadata Server first
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const resp = await fetch(METADATA_TOKEN_URL, {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = await resp.json();
      if (data?.access_token) {
        return { token: data.access_token, authSource: 'gce-metadata' };
      }
    }
  } catch {
    // Not running on GCE/Cloud Run; fall through to ADC
  }

  // 2. Fall back to google-auth-library ADC (local dev / workload identity)
  try {
    const { GoogleAuth } = await import('google-auth-library');
    const auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    });
    const client = await auth.getClient();
    const tokenResp = await client.getAccessToken();
    const token = typeof tokenResp === 'string' ? tokenResp : tokenResp?.token;
    if (token) {
      return { token, authSource: 'google-auth-adc' };
    }
  } catch {
    // No ADC configured
  }

  return null;
}

export class HardwareSkillRegistry {
  constructor(skillsDir = DEFAULT_SKILLS_DIR) {
    this.skillsDir = skillsDir;
    this.skills = [];
    this.cloudProject =
      process.env.GOOGLE_CLOUD_PROJECT || process.env.VERTEX_PROJECT || '';
    this.cloudLocation = process.env.GCP_SKILL_REGISTRY_LOCATION || 'global';
    this.source = 'local';
    this.lastSyncedAt = null;
    this.lastSyncError = null;
    this.syncInFlight = null;
    this.reloadLocal();
  }

  reloadLocal() {
    this.skills = [];
    if (!fs.existsSync(this.skillsDir)) {
      console.warn(`[skill-registry] Skills directory not found: ${this.skillsDir}`);
      return;
    }

    const entries = fs.readdirSync(this.skillsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillFile = path.join(this.skillsDir, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      try {
        const raw = fs.readFileSync(skillFile, 'utf8');
        const { meta, body } = parseFrontmatter(raw);
        const nested = meta.metadata && typeof meta.metadata === 'object' ? meta.metadata : {};
        const scope = String(nested.scope || meta.scope || 'general');
        const boardId = nested.boardId || meta.boardId || null;
        const rawPriority = nested.priority ?? meta.priority ?? 50;
        const priority = Number.isFinite(Number(rawPriority)) ? Number(rawPriority) : 50;
        const tags = normalizeTags(nested.tags ?? meta.tags);

        this.skills.push({
          name: String(meta.name || entry.name),
          description: String(meta.description || ''),
          license: String(meta.license || 'Apache-2.0'),
          scope,
          boardId: boardId ? String(boardId) : null,
          tags,
          priority,
          path: `skills/${entry.name}/SKILL.md`,
          source: 'local',
          cloudResourceName: null,
          cloudUrn: null,
          cloudRevision: null,
          cloudState: null,
          updatedAt: null,
          body,
        });
      } catch (err) {
        console.warn(`[skill-registry] Failed to parse ${skillFile}:`, err?.message || err);
      }
    }

    this.skills.sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
    this.source = 'local';
    console.log(
      `[skill-registry] Loaded ${this.skills.length} local skill(s): ${this.skills.map((s) => s.name).join(', ')}`,
    );
  }

  /**
   * Synchronizes live active skills from Google Cloud Agent Registry / Skill Registry
   * (`agentregistry.googleapis.com`), downloading each active revision's SKILL.md archive
   * and transparently falling back to local `skills/<name>/SKILL.md` on auth or network errors.
   */
  async syncFromGoogleCloud({ force = false } = {}) {
    if (!this.cloudProject) {
      this.lastSyncError = 'GOOGLE_CLOUD_PROJECT not set; using local skill bundle.';
      return this.getStatus();
    }

    if (
      !force &&
      this.lastSyncedAt &&
      this.source === 'gcp-agent-registry' &&
      Date.now() - Date.parse(this.lastSyncedAt) < SYNC_TTL_MS
    ) {
      return this.getStatus();
    }

    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    this.syncInFlight = this._doCloudSync()
      .catch((err) => {
        this.lastSyncError = err?.message || String(err);
        console.warn(`[skill-registry] Google Cloud Skill Registry sync failed: ${this.lastSyncError}`);
        return this.getStatus();
      })
      .finally(() => {
        this.syncInFlight = null;
      });

    return this.syncInFlight;
  }

  async _fetchCloudJson(url, token, authSource) {
    const headers = { Authorization: `Bearer ${token}` };
    // User ADC credentials may require x-goog-user-project for quota billing;
    // Cloud Run default service accounts already belong to the project.
    if (authSource !== 'gce-metadata') {
      headers['x-goog-user-project'] = this.cloudProject;
    }
    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status} from ${url}: ${errText.slice(0, 220)}`);
    }
    return resp.json();
  }

  async _downloadSkillMarkdown(defaultRevision, token, authSource) {
    const url = `${AGENT_REGISTRY_API}/${defaultRevision}?alt=media`;
    const headers = { Authorization: `Bearer ${token}` };
    if (authSource !== 'gce-metadata') {
      headers['x-goog-user-project'] = this.cloudProject;
    }
    const resp = await fetch(url, { headers, redirect: 'follow' });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status} downloading ${defaultRevision}: ${errText.slice(0, 180)}`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    return extractFileFromZip(buf, 'SKILL.md');
  }

  async _doCloudSync() {
    const authInfo = await getGoogleCloudAccessToken();
    if (!authInfo) {
      this.lastSyncError = 'No Google Cloud ADC or Cloud Run metadata token available; using local bundle.';
      console.log(`[skill-registry] ${this.lastSyncError}`);
      return this.getStatus();
    }

    const { token, authSource } = authInfo;
    const skillNames = this.skills.map((s) => s.name);
    const base = `${AGENT_REGISTRY_API}/projects/${this.cloudProject}/locations/${this.cloudLocation}/skills`;

    const results = await Promise.allSettled(
      skillNames.map(async (localName) => {
        const cloudSkillId = `private-${localName}`;
        const metaJson = await this._fetchCloudJson(`${base}/${cloudSkillId}`, token, authSource);
        const defaultRev = metaJson.defaultRevision;
        if (!defaultRev) {
          throw new Error(`No defaultRevision on ${cloudSkillId}`);
        }
        const rawMarkdown = await this._downloadSkillMarkdown(defaultRev, token, authSource);
        const { meta, body } = parseFrontmatter(rawMarkdown);
        const fm = metaJson.frontmatter || {};
        const fmMeta = fm.metadata || meta.metadata || {};

        return {
          localName,
          skill: {
            name: String(fm.name || meta.name || localName),
            description: String(fm.description || metaJson.description || meta.description || ''),
            license: String(fm.license || meta.license || 'Apache-2.0'),
            scope: String(fmMeta.scope || meta.scope || 'general'),
            boardId: fmMeta.boardId || meta.boardId ? String(fmMeta.boardId || meta.boardId) : null,
            tags: normalizeTags(fmMeta.tags ?? meta.tags),
            priority: Number.isFinite(Number(fmMeta.priority ?? meta.priority))
              ? Number(fmMeta.priority ?? meta.priority)
              : 50,
            path: `gcp://agentregistry/${this.cloudProject}/${this.cloudLocation}/${cloudSkillId}`,
            source: 'gcp-agent-registry',
            cloudResourceName: metaJson.name || null,
            cloudUrn: metaJson.skillId || null,
            cloudRevision: defaultRev.split('/').pop() || null,
            cloudState: metaJson.state || null,
            updatedAt: metaJson.updateTime || null,
            body,
          },
        };
      }),
    );

    let syncedCount = 0;
    const errors = [];

    for (const res of results) {
      if (res.status === 'fulfilled') {
        const { localName, skill } = res.value;
        const idx = this.skills.findIndex((s) => s.name === localName);
        if (idx >= 0) {
          this.skills[idx] = skill;
        } else {
          this.skills.push(skill);
        }
        syncedCount += 1;
      } else {
        errors.push(res.reason?.message || String(res.reason));
      }
    }

    this.skills.sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));

    if (syncedCount === skillNames.length && syncedCount > 0) {
      this.source = 'gcp-agent-registry';
      this.lastSyncedAt = new Date().toISOString();
      this.lastSyncError = null;
      console.log(
        `[skill-registry] Synced ${syncedCount}/${skillNames.length} live skills from Google Cloud Skill Registry (${this.cloudProject}/${this.cloudLocation}, auth=${authSource})`,
      );
    } else if (syncedCount > 0) {
      this.source = 'gcp-agent-registry-partial';
      this.lastSyncedAt = new Date().toISOString();
      this.lastSyncError = errors[0] || null;
      console.warn(
        `[skill-registry] Partially synced ${syncedCount}/${skillNames.length} skills from Google Cloud Skill Registry: ${errors[0]}`,
      );
    } else {
      this.source = 'local-fallback';
      this.lastSyncError = errors[0] || 'Unable to fetch skills from Google Cloud Skill Registry.';
      console.warn(
        `[skill-registry] Falling back to local skills (${this.skills.length} loaded): ${this.lastSyncError}`,
      );
    }

    return this.getStatus();
  }

  getStatus() {
    return {
      source: this.source,
      cloudProject: this.cloudProject || null,
      cloudLocation: this.cloudLocation,
      cloudRegistryApi: AGENT_REGISTRY_API,
      lastSyncedAt: this.lastSyncedAt,
      lastSyncError: this.lastSyncError,
      count: this.skills.length,
    };
  }

  listMetadata() {
    return this.skills.map(({ body: _body, ...rest }) => rest);
  }

  getCount() {
    return this.skills.length;
  }

  /**
   * Dynamically selects the minimal, highest-relevance set of hardware skills for a Gemini 4 Neon turn:
   *  - Exact active board specification skill (esp32 | arduino-uno | esp32-s3-box)
   *  - Hardware components & power catalog skill
   *  - Spatial wiring & anti-crossing skill (when crossings exist or layout/wiring keywords appear)
   */
  selectForChat({ boardId = 'esp32', message = '', wireAnalysis = null } = {}) {
    const selected = [];
    const lower = String(message).toLowerCase();

    // 1. Active target board specification
    const boardSkill = this.skills.find(
      (s) => s.scope === 'board' && s.boardId === boardId,
    );
    if (boardSkill) selected.push(boardSkill);

    // 2. Hardware components & reactive behaviors catalog
    const compSkill = this.skills.find((s) => s.scope === 'components');
    if (compSkill) selected.push(compSkill);

    // 3. Spatial wiring & anti-crossing rules (triggered on wire crossings or layout/move intent)
    const hasCrossings = Boolean(
      wireAnalysis &&
        (Number(wireAnalysis.signalCrossings || 0) > 0 ||
          Number(wireAnalysis.crossBoardCount || 0) > 0),
    );
    const mentionsSpatial =
      /(wire|wiring|untangle|cross|layout|spatial|organize|tidy|clean|arrange|move|left|right|balance|neat|add )/.test(
        lower,
      );
    if (hasCrossings || mentionsSpatial) {
      const spatialSkill = this.skills.find((s) => s.scope === 'spatial');
      if (spatialSkill) selected.push(spatialSkill);
    }

    return selected;
  }

  selectForBoardAndComponents(boardId = 'esp32') {
    return this.skills.filter(
      (s) =>
        (s.scope === 'board' && s.boardId === boardId) ||
        s.scope === 'components',
    );
  }

  formatPromptContext(selectedSkills) {
    if (!Array.isArray(selectedSkills) || selectedSkills.length === 0) {
      return '';
    }
    const header =
      '=== ACTIVATED GOOGLE CLOUD SKILL REGISTRY SPECIFICATIONS (AUTHORITATIVE) ===';
    const blocks = selectedSkills.map(
      (s) =>
        `--- SKILL: ${s.name} (${s.cloudResourceName || s.path}${s.cloudRevision ? `@${s.cloudRevision}` : ''}) ---\n${s.body}`,
    );
    return `${header}\n\n${blocks.join('\n\n')}`;
  }
}

export const skillRegistry = new HardwareSkillRegistry();
