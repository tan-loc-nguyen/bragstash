import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const read = (...p) => fs.readFileSync(join(root, ...p), 'utf8');
const node = (...args) => spawnSync(process.execPath, [join(root, 'scripts', 'cursor.mjs'), ...args], { encoding: 'utf8' });

describe('F1 clock source', () => {
  it('cursor.mjs now prints the current time as ISO', () => {
    const before = Date.now();
    const r = node('now');
    expect(r.status).toBe(0);
    const { now } = JSON.parse(r.stdout);
    expect(now).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(Date.parse(now)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(now)).toBeLessThanOrEqual(Date.now() + 1000);
  });
  it('cursor.mjs now takes no arguments', () => {
    expect(node('now', 'extra').status).toBe(2);
  });
  it('the collect skill and collector agent use cursor.mjs now and never date', () => {
    for (const text of [read('skills', 'collect', 'SKILL.md'), read('agents', 'collector.md')]) {
      expect(text).toContain('node scripts/cursor.mjs now');
      expect(text).toMatch(/never (guess|call `date`)/i);
      expect(text).toContain('never call `date`');
    }
  });
});

describe('F12 collect runs from the repo root', () => {
  it('collect/SKILL.md says to run every command from the repo root', () => {
    expect(read('skills', 'collect', 'SKILL.md')).toMatch(/run every `node scripts\/\.\.\.` command from the repo root/i);
  });
});

describe('F2/F3/F10 docs', () => {
  const skill = read('skills', 'collect', 'SKILL.md');
  it('the SKILL example no longer uses <since> as window.from', () => {
    expect(skill).not.toMatch(/"from": "<since>"/);
    expect(skill).toContain('<collect_from>T00:00:00Z');
  });
  it('the SKILL explains future_window and applicable', () => {
    expect(skill).toContain('cursor.future_window');
    expect(skill).toContain('cursor.applicable');
  });
  it('no guide says the first window starts at <since>', () => {
    for (const f of fs.readdirSync(join(root, 'skills', 'collect', 'sources'))) {
      expect(read('skills', 'collect', 'sources', f), f).not.toMatch(/first window starts at `<since>`/);
    }
  });
});
