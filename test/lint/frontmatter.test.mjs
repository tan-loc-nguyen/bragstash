import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from '../../scripts/lib/config.mjs';
import { EVIDENCE_FIELDS } from '../../scripts/lib/schema.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const skillFiles = () => {
  const dir = join(root, 'skills');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'SKILL.md')))
    .map((e) => ({ file: join(dir, e.name, 'SKILL.md'), folder: e.name }));
};
const templateFiles = () => {
  const dir = join(root, 'templates');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => ({ file: join(dir, f), folder: null }));
};

const all = [...skillFiles(), ...templateFiles()];

describe('skill and template frontmatter', () => {
  it('passes with zero files', () => {
    expect(Array.isArray(all)).toBe(true);
  });

  for (const { file, folder } of all) {
    const label = file.slice(root.length + 1);
    const text = readFileSync(file, 'utf8');
    const { meta } = parseFrontmatter(text);

    it(`${label}: has name and description`, () => {
      expect(typeof meta.name).toBe('string');
      expect(meta.name).not.toBe('');
      expect(typeof meta.description).toBe('string');
      expect(meta.description).not.toBe('');
    });

    if (folder) {
      it(`${label}: name equals folder name`, () => {
        expect(meta.name).toBe(folder);
      });
    }

    it(`${label}: uses_fields are evidence fields`, () => {
      const used = meta.uses_fields ?? [];
      expect(Array.isArray(used)).toBe(true);
      for (const f of used) expect(EVIDENCE_FIELDS.has(f), `unknown field "${f}"`).toBe(true);
    });

    it(`${label}: referenced scripts exist`, () => {
      for (const m of text.matchAll(/node scripts\/([\w./-]+\.mjs)/g)) {
        expect(existsSync(join(root, 'scripts', m[1])), `scripts/${m[1]}`).toBe(true);
      }
    });
  }
});
