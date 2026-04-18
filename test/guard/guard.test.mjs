import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'guard.mjs');
let home;
beforeAll(async () => { home = await mkdtemp(join(tmpdir(), 'bragstash-guard-')); });
afterAll(async () => { await rm(home, { recursive: true, force: true }); });

function run(input, raw) {
  return spawnSync(process.execPath, [guard], {
    input: raw ?? JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, BRAGSTASH_HOME: home },
  });
}
const token = () => 'gh' + 'p_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';

describe('guard Write/Edit', () => {
  it('denies writes under evidence/', () => {
    const r = run({ tool_name: 'Write', tool_input: { file_path: join(home, 'evidence', 'x.json'), content: '{}' } });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/evidence/);
  });
  it('denies Edit under evidence/', () => {
    const r = run({ tool_name: 'Edit', tool_input: { file_path: join(home, 'evidence', 'github', 'x.json'), new_string: 'a' } });
    expect(r.status).toBe(2);
  });
  it('allows clean inbox writes', () => {
    const r = run({ tool_name: 'Write', tool_input: { file_path: join(home, 'inbox', 'b.json'), content: '{"ok":true}' } });
    expect(r.status).toBe(0);
  });
  it('denies a secret in content under data/ without echoing it', () => {
    const r = run({ tool_name: 'Write', tool_input: { file_path: join(home, 'inbox', 'b.json'), content: `{"s":"${token()}"}` } });
    expect(r.status).toBe(2);
    expect(r.stderr).not.toContain(token());
  });
  it('denies a secret in an Edit new_string', () => {
    const r = run({ tool_name: 'Edit', tool_input: { file_path: join(home, 'inbox', 'b.json'), new_string: token() } });
    expect(r.status).toBe(2);
  });
  it('ignores writes outside the data root', () => {
    const r = run({ tool_name: 'Write', tool_input: { file_path: join(tmpdir(), 'elsewhere.txt'), content: token() } });
    expect(r.status).toBe(0);
  });
});

describe('guard Bash', () => {
  const bash = (command) => run({ tool_name: 'Bash', tool_input: { command } }).status;
  it.each(['git add .', 'git add -A', 'git add --all', 'git add data/', 'git add -f data/evidence/x.json', 'git stage .', 'git commit -am "x"', 'git commit -a -m x', 'cd repo && git add .'])(
    'denies %s', (c) => expect(bash(c)).toBe(2));
  it.each([
    'git -C . add .', 'git -c core.x=1 add -A', 'git add ./', 'git add data*', 'git add d*', 'git add a/..',
    'bash -c "git add ."', "sh -c 'git add -A'", 'zsh -c "echo hi; git stage ."', 'echo x | git add .',
    'git --git-dir=.git add .', 'git --work-tree . add .', 'git add ./data', 'git add :/', 'git add "d?ta"',
  ])('denies bypass form %s', (c) => expect(bash(c)).toBe(2));
  it.each(['git -C . add src/a.mjs', 'git -c core.x=1 add src/a.mjs', 'bash -c "git add src/a.mjs"', 'git add ./src/a.mjs'])(
    'allows %s', (c) => expect(bash(c)).toBe(0));
  it.each(['git add src/a.mjs', 'git add src/data/x.mjs', 'git commit -m "add data docs"', 'git status', 'ls data'])(
    'allows %s', (c) => expect(bash(c)).toBe(0));
});

describe('guard MultiEdit and NotebookEdit', () => {
  it('denies MultiEdit under evidence/', () => {
    expect(run({ tool_name: 'MultiEdit', tool_input: { file_path: join(home, 'evidence', 'x.json'), edits: [{ new_string: 'a' }] } }).status).toBe(2);
  });
  it('denies a secret in any MultiEdit edit', () => {
    const edits = [{ new_string: 'fine' }, { new_string: token() }];
    expect(run({ tool_name: 'MultiEdit', tool_input: { file_path: join(home, 'inbox', 'b.json'), edits } }).status).toBe(2);
  });
  it('allows clean MultiEdit', () => {
    expect(run({ tool_name: 'MultiEdit', tool_input: { file_path: join(home, 'inbox', 'b.json'), edits: [{ new_string: 'ok' }] } }).status).toBe(0);
  });
  it('denies a secret in NotebookEdit new_source and a notebook under evidence/', () => {
    expect(run({ tool_name: 'NotebookEdit', tool_input: { notebook_path: join(home, 'inbox', 'n.ipynb'), new_source: token() } }).status).toBe(2);
    expect(run({ tool_name: 'NotebookEdit', tool_input: { notebook_path: join(home, 'evidence', 'n.ipynb'), new_source: 'x' } }).status).toBe(2);
  });
});

describe('guard robustness', () => {
  it('exits 0 with a warning on malformed stdin', () => {
    const r = run(null, '{not json');
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/warn/i);
  });
  it('exits 0 on empty stdin and unknown tools', () => {
    expect(run(null, '').status).toBe(0);
    expect(run({ tool_name: 'Read', tool_input: { file_path: join(home, 'evidence', 'x') } }).status).toBe(0);
  });
});
