import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const hooks = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.githooks');
let repo;
const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'bragstash-hook-'));
  git('init', '-q');
  git('config', 'user.email', 't@northwind.test');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', hooks);
});
afterAll(async () => { await rm(repo, { recursive: true, force: true }); });

async function put(rel, content) {
  await mkdir(dirname(join(repo, rel)), { recursive: true });
  await writeFile(join(repo, rel), content);
}

describe('pre-commit hook', () => {
  it('blocks a force-added data file', async () => {
    await put('data/evidence/x.json', '{}');
    git('add', '-f', 'data/evidence/x.json');
    const r = git('commit', '-m', 'bad');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/data\//);
    git('reset', '-q');
  });
  it('allows data/.gitkeep', async () => {
    await put('data/.gitkeep', '');
    git('add', '-f', 'data/.gitkeep');
    expect(git('commit', '-m', 'keep').status).toBe(0);
  });
  it('allows a clean source file', async () => {
    await put('src/a.mjs', 'export const a = 1;\n');
    git('add', 'src/a.mjs');
    expect(git('commit', '-m', 'ok').status).toBe(0);
  });
  it('blocks a staged file containing a secret, without echoing it', async () => {
    const token = 'gh' + 'p_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
    await put('src/b.mjs', `const t = "${token}";\n`);
    git('add', 'src/b.mjs');
    const r = git('commit', '-m', 'leak');
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).not.toContain(token);
    git('reset', '-q');
  });
  it('still scans negative fixtures and clean rule files', async () => {
    const token = 'gh' + 'p_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
    for (const rel of ['test/fixtures/secrets/negative/x.txt', 'scripts/lib/secret-rules/entropy.mjs']) {
      await put(rel, token + '\n');
      git('add', rel);
      expect(git('commit', '-m', 'leak').status).not.toBe(0);
      git('reset', '-q');
    }
  });
  it('warns about a skipped binary file', async () => {
    await put('src/blob.bin', Buffer.from([1, 0, 2, 0]));
    git('add', 'src/blob.bin');
    const r = git('commit', '-m', 'bin');
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/skipped.*src\/blob\.bin/s);
  });
});
