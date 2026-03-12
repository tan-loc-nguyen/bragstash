import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { loadProfile, loadRubric, loadTemplate, parseFrontmatter, NotSetUpError } from '../../scripts/lib/config.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HINT = 'bragstash is not set up — run /bragstash:setup';
const saved = process.env.BRAGSTASH_HOME;
let home;

beforeEach(async () => {
  home = await fs.mkdtemp(join(os.tmpdir(), 'bragstash-cfg-'));
  process.env.BRAGSTASH_HOME = home;
});
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

const PROFILE = `name: Alex Rivera
role: Software Engineer
level: L3
employer: northwind
collect_from: 2025-01-01
sources:
  - { source: github, scopes: [northwind/api], connector: mcp__github }
`;
const RUBRIC = `company: northwind
levels: [L3, L4]
dimensions:
  - id: technical-decision-making
    name: Technical decision-making
    criteria: { L3: "a", L4: "b" }
`;

describe('config', () => {
  it('missing config gives setup hint', async () => {
    await expect(loadProfile()).rejects.toBeInstanceOf(NotSetUpError);
    await expect(loadRubric()).rejects.toBeInstanceOf(NotSetUpError);
    await expect(loadRubric()).rejects.toThrow(HINT);

    const script = join(home, 'cli-fixture.mjs');
    const u = (p) => pathToFileURL(join(root, 'scripts', 'lib', p)).href;
    await fs.writeFile(
      script,
      `import { runCli } from ${JSON.stringify(u('cli.mjs'))};
       import { loadRubric } from ${JSON.stringify(u('config.mjs'))};
       runCli(async () => { await loadRubric(); return { ok: true }; });`,
    );
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: home } });
    expect(r.status).toBe(3);
    const out = JSON.parse(r.stdout);
    expect(JSON.stringify(out)).toContain(HINT);
    expect(r.stderr).not.toMatch(/\n\s+at /);
  });

  it('loads a valid profile and rubric', async () => {
    await fs.writeFile(join(home, 'profile.yml'), PROFILE);
    await fs.writeFile(join(home, 'rubric.yml'), RUBRIC);
    const p = await loadProfile();
    expect(p.name).toBe('Alex Rivera');
    expect(p.collect_from).toBe('2025-01-01');
    expect((await loadRubric()).levels).toEqual(['L3', 'L4']);
  });

  it('rejects an invalid profile with a readable message', async () => {
    await fs.writeFile(join(home, 'profile.yml'), 'name: x\n');
    await expect(loadProfile()).rejects.toThrow(/profile\.yml/);
  });

  it('loadTemplate prefers data/templates over built-in templates', async () => {
    await fs.mkdir(join(home, 'templates'));
    await fs.writeFile(join(home, 'templates', 'digest.md'), '---\nname: digest\ndescription: mine\n---\nBODY\n');
    const t = await loadTemplate('digest');
    expect(t.meta.description).toBe('mine');
    expect(t.body.trim()).toBe('BODY');
  });

  it('loadTemplate rejects path-like names', async () => {
    await expect(loadTemplate('../profile')).rejects.toThrow();
  });

  it('parseFrontmatter handles BOM and CRLF', () => {
    const { meta, body } = parseFrontmatter('\uFEFF---\r\nname: a\r\ndescription: b\r\n---\r\nhello\r\n');
    expect(meta).toEqual({ name: 'a', description: 'b' });
    expect(body.trim()).toBe('hello');
  });
});
