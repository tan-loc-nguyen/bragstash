import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = [
  ...readdirSync(join(root, 'skills'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join('skills', e.name, 'SKILL.md')),
  join('agents', 'collector.md'),
];
const read = (f) => readFileSync(join(root, f), 'utf8');

describe('data-folder discovery text', () => {
  for (const f of files) {
    it(`${f}: mentions of data files imply cursor.mjs paths`, () => {
      const t = read(f);
      if (/profile\.yml|rubric\.yml|inbox\/|output\//.test(t)) expect(t).toContain('cursor.mjs" paths');
    });
  }
  for (const s of ['collect', 'generate', 'setup', 'log', 'story', 'tag', 'import-review', 'assess', 'doctor', 'help']) {
    it(`${s} tells the agent to use paths and never guess`, () => {
      const t = read(join('skills', s, 'SKILL.md'));
      expect(t).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" paths');
      expect(t).toMatch(/never use `printenv`/i);
    });
  }
  it('collector agent uses paths', () => {
    const t = read('agents/collector.md');
    expect(t).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" paths');
    expect(t).toMatch(/never use `printenv`/i);
  });
});

describe('collect: zero sources is not "not set up"', () => {
  const t = read('skills/collect/SKILL.md');
  it('not-set-up branch keyed on paths.set_up', () => {
    expect(t).toMatch(/`set_up` is false/);
    expect(t).toContain('--error "not set up"');
  });
  it('set up with empty sources ends cleanly, nothing failed, suggests setup', () => {
    expect(t).toMatch(/`sources` is empty/);
    expect(t).toMatch(/nothing to collect/i);
    expect(t).toMatch(/report nothing as failed/i);
    expect(t).toMatch(/suggest `\/bragstash:setup`/);
  });
});

describe('example drive records agree', () => {
  it('the user flagged the gap; the author added the rollback step', () => {
    const b = JSON.parse(read('examples/batches/google-drive.json'));
    const plan = b.records.find((r) => r.id === 'google-drive:pricing-launch-plan');
    const comment = b.records.find((r) => r.id === 'google-drive:pricing-launch-plan#comment-3');
    expect(comment.summary).toMatch(/flagged/i);
    expect(comment.summary).toMatch(/author added/i);
    expect(plan.summary).not.toMatch(/^Added the rollout/);
    expect(plan.summary).toMatch(/flagged/i);
    expect(plan.summary).toMatch(/author added/i);
  });
});

// An installed plugin runs from a cache folder, not the user's working directory, so every script or file the
// agent is told to use must be addressed through ${CLAUDE_PLUGIN_ROOT}, which Claude Code fills into skill text.
describe('skills and agents address plugin files through ${CLAUDE_PLUGIN_ROOT}', () => {
  for (const f of files) {
    it(`${f}: no bare node scripts/... command`, () => {
      expect(read(f)).not.toMatch(/node scripts\//);
    });
    it(`${f}: no repo-relative skills/, examples/ or templates/ path`, () => {
      expect(read(f)).not.toMatch(/`(skills|examples|templates)\//);
    });
    it(`${f}: does not tell the agent to run from the repo root`, () => {
      expect(read(f)).not.toMatch(/repo root/i);
    });
  }
});

describe('templates name scripts without a runnable relative path', () => {
  const dir = join(root, 'templates');
  for (const t of readdirSync(dir).filter((n) => n.endsWith('.md'))) {
    it(`templates/${t}: no node scripts/... command`, () => {
      expect(readFileSync(join(dir, t), 'utf8')).not.toMatch(/node scripts\//);
    });
  }
});
