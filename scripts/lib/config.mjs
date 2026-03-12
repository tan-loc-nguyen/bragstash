import fs from 'node:fs/promises';
import { load as yamlLoad, CORE_SCHEMA } from 'js-yaml';
import { dataPath, repoRoot } from './paths.mjs';
import { validateProfile, validateRubric } from './schema.mjs';
import { join } from 'node:path';

// CORE_SCHEMA keeps dates such as 2025-01-01 as strings instead of Date objects.
const YAML_OPTS = { schema: CORE_SCHEMA };

export const SETUP_HINT = 'bragstash is not set up — run /bragstash:setup';

export class NotSetUpError extends Error {
  constructor() {
    super(SETUP_HINT);
    this.name = 'NotSetUpError';
  }
}

// Splits `---` YAML frontmatter from the body. Tolerates a BOM and CRLF line endings.
export function parseFrontmatter(text) {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = t.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/);
  if (!m) return { meta: {}, body: t };
  return { meta: yamlLoad(m[1], YAML_OPTS) ?? {}, body: m[2] };
}

async function readIfExists(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function loadYaml(name, validate) {
  const text = await readIfExists(dataPath(name));
  if (text === null) throw new NotSetUpError();
  const value = yamlLoad(text.replace(/^\uFEFF/, ''), YAML_OPTS);
  const { ok, errors } = validate(value);
  if (!ok) throw new Error(`${name} is invalid: ${errors.join('; ')}`);
  return value;
}

export const loadProfile = () => loadYaml('profile.yml', validateProfile);
export const loadRubric = () => loadYaml('rubric.yml', validateRubric);

// data/templates/<name>.md wins over the built-in templates/<name>.md.
export async function loadTemplate(name) {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(name)) throw new Error(`invalid template name: ${name}`);
  for (const file of [dataPath('templates', `${name}.md`), join(repoRoot(), 'templates', `${name}.md`)]) {
    const text = await readIfExists(file);
    if (text !== null) return parseFrontmatter(text);
  }
  throw new Error(`template not found: ${name}`);
}
