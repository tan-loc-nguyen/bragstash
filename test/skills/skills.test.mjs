import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { validateBatch, validateRecord } from '../../scripts/lib/schema.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const skillsDir = join(root, 'skills');
const MINE = ['setup', 'schedule', 'tag', 'log', 'story', 'generate', 'assess', 'doctor', 'runs', 'import-review', 'help', 'uninstall'];
const read = (name) => readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8');

describe('skills', () => {
  it('has exactly the 13 skill folders (collect belongs to another phase)', () => {
    const dirs = readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    for (const s of MINE) expect(dirs, s).toContain(s);
    expect(dirs.filter((d) => !MINE.includes(d) && d !== 'collect')).toEqual([]);
  });

  it('generate runs check-output, 3 revisions, then --save or --save --force', () => {
    const t = read('generate');
    expect(t).toContain('check-output.mjs');
    expect(t).toMatch(/3 revisions/);
    expect(t).toContain('--save --force');
    expect(t).toContain('select.mjs');
    expect(t).toContain('--concerns');
    expect(t).toContain('inbox/drafts');
  });

  it('setup writes headless.json and shows the overhead note', () => {
    const t = read('setup');
    expect(t).toContain('headless.json');
    expect(t).toContain('mapped_servers');
    expect(t).toMatch(/overhead/i);
    expect(t).toContain('init-data.mjs');
    expect(t).toMatch(/keep every existing `mapping`/);
    expect(t).toContain('schedule.mjs" on');
    expect(t).toMatch(/never write an empty `rule: \{\}`/i);
  });

  it('schedule explains --on-missed with notify and catch-up', () => {
    const t = read('schedule');
    expect(t).toContain('--on-missed');
    expect(t).toContain('notify');
    expect(t).toContain('catch-up');
    expect(t).toContain('02:00');
  });

  it('tag uses op updates with both origins', () => {
    const t = read('tag');
    expect(t).toMatch(/"op":\s*"updates"/);
    expect(t).toContain('"origin": "ai"');
    expect(t).toContain('"origin": "manual"');
  });

  it('uninstall asks before deleting, deletes only through the script with the exact path, then hands over', () => {
    const t = read('uninstall');
    expect(t).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/uninstall.mjs"');
    expect(t).toContain('--delete-data --confirm');
    expect(t).toMatch(/keep.*default/i);
    expect(t).toMatch(/never delete .* yourself/i);
    expect(t).toContain('claude plugin uninstall bragstash@bragstash');
    expect(read('help')).toContain('/bragstash:uninstall');
  });

  it('doctor runs doctor.mjs, runs shows list and ack, help shows unacked', () => {
    expect(read('doctor')).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.mjs"');
    expect(read('runs')).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/runs.mjs" list');
    expect(read('runs')).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/runs.mjs" ack');
    expect(read('help')).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/runs.mjs" unacked');
  });

  it('no skill writes to data/evidence', () => {
    for (const s of MINE) {
      for (const line of read(s).split('\n')) {
        if (/data\/evidence/.test(line)) expect(line, `${s}: ${line}`).toMatch(/never|only|not|read|Never|must not/i);
      }
    }
  });
});

describe('review round 1 skill text', () => {
  it('setup excludes write verbs, handles missing/auth/blocked connectors, asks both schedule questions', () => {
    const t = read('setup');
    for (const w of ['create', 'update', 'delete', 'merge', 'archive', 'transition', 'upload']) expect(t).toContain(w);
    expect(t).toMatch(/even if it also contains/i);
    expect(t).toMatch(/add now/i);
    expect(t).toMatch(/re-authenticate/i);
    expect(t).toMatch(/retry/i);
    expect(t).toMatch(/skipping a source never stalls setup/i);
    expect(t).toContain('02:00');
    expect(t).toContain('--on-missed');
    expect(t).toMatch(/replace `company`/);
    expect(t).toMatch(/never copies? (the )?example/i);
  });
  it('generate says which file supersedes the earlier one', () => {
    expect(read('generate')).toMatch(/supersedes/);
  });
});

describe('batch examples in skills', () => {
  const blocks = (name) => [...read(name).matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));
  it('tag and log examples are valid batches', () => {
    for (const name of ['tag', 'log']) {
      const found = blocks(name).filter((b) => b.op);
      expect(found.length, name).toBeGreaterThan(0);
      for (const b of found) expect(validateBatch(b), `${name}: ${JSON.stringify(b)}`).toMatchObject({ ok: true });
    }
  });
  it('the log example record is a valid record once placeholders are filled', () => {
    const [batch] = blocks('log').filter((b) => b.op === 'records');
    const rec = { ...batch.records[0], employer: 'northwind', collected_at: '2025-11-30T08:00:00Z' };
    expect(validateRecord({ ...rec, dimensions: [] })).toMatchObject({ ok: true });
  });
});

describe('example rubric', () => {
  it('never carries an empty rule, which would match every record', () => {
    const rubric = load(readFileSync(join(root, 'examples', 'rubric.yml'), 'utf8'));
    for (const d of rubric.dimensions) if ('rule' in d) expect(Object.keys(d.rule).length, d.id).toBeGreaterThan(0);
    expect(existsSync(join(root, 'examples', 'rubric.yml'))).toBe(true);
  });
});

describe('how far back to collect', () => {
  it('setup asks the choice, names the 6-month default plainly, and gets the date from the script', () => {
    const t = read('setup');
    expect(t).toMatch(/since (they|you) joined/i);
    expect(t).toContain('node "${CLAUDE_PLUGIN_ROOT}/scripts/cursor.mjs" default-from');
    expect(t).toMatch(/if (the user|they) (do not|don't|does not|doesn't) pick[^.]*6 months/i);
    expect(t).toMatch(/go further back later/i);
    expect(t).not.toMatch(/widen it later/i);
  });
  it('collect fetches the older range newest window first, before the usual collection', () => {
    const t = read('collect');
    expect(t).toContain('`older`');
    expect(t).toMatch(/newest window first/i);
    expect(t).toMatch(/`older\.to`/);
  });
  it('the collector agent follows the same older-range rule', () => {
    const t = readFileSync(join(root, 'agents', 'collector.md'), 'utf8');
    expect(t).toContain('`older`');
    expect(t).toMatch(/newest window first/i);
  });
});
