import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SKILLS_DIR = path.resolve(__dirname, '..', 'skills');

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: raw.trim() };
  }
  const [, yamlBlock, body] = match;
  const meta = {};
  for (const line of yamlBlock.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    let val = trimmed.slice(colonIdx + 1).trim();
    if (val.startsWith('[') && val.endsWith(']')) {
      meta[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else if (/^\d+$/.test(val)) {
      meta[key] = Number(val);
    } else {
      meta[key] = val.replace(/^['"]|['"]$/g, '');
    }
  }
  return { meta, body: body.trim() };
}

export class HardwareSkillRegistry {
  constructor(skillsDir = DEFAULT_SKILLS_DIR) {
    this.skillsDir = skillsDir;
    this.skills = [];
    this.reload();
  }

  reload() {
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
        this.skills.push({
          name: String(meta.name || entry.name),
          description: String(meta.description || ''),
          scope: String(meta.scope || 'general'),
          boardId: meta.boardId ? String(meta.boardId) : null,
          tags: Array.isArray(meta.tags) ? meta.tags : [],
          priority: typeof meta.priority === 'number' ? meta.priority : 50,
          path: `skills/${entry.name}/SKILL.md`,
          body,
        });
      } catch (err) {
        console.warn(`[skill-registry] Failed to parse ${skillFile}:`, err?.message || err);
      }
    }

    this.skills.sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
    console.log(
      `[skill-registry] Loaded ${this.skills.length} skill(s): ${this.skills.map((s) => s.name).join(', ')}`,
    );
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
      '=== ACTIVATED HARDWARE SKILL REGISTRY SPECIFICATIONS (AUTHORITATIVE) ===';
    const blocks = selectedSkills.map(
      (s) => `--- SKILL: ${s.name} (${s.path}) ---\n${s.body}`,
    );
    return `${header}\n\n${blocks.join('\n\n')}`;
  }
}

export const skillRegistry = new HardwareSkillRegistry();
