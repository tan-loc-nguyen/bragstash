import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'guard.mjs');
const home = mkdtempSync(join(tmpdir(), 'bragstash-guard-f9-'));
const run = (command) => spawnSync(process.execPath, [guard], {
  input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }), encoding: 'utf8', env: { ...process.env, BRAGSTASH_HOME: home },
});

describe('F9 globbed evidence paths glued to a redirection or with empty segments', () => {
  it.each([
    'echo x >d?ta/e*/y',
    'echo x >>d?ta/e*/y',
    'echo x 2>d?ta/e*/y',
    'cat <d?ta/e*/y',
    'echo x >d?ta/evidence/y',
    'echo x >d*/e*/y',
    'echo x &>d?ta/e*/y',
    'echo x >|d?ta/e*/y',
    'echo x d?ta//e*/y',
    'echo x d?ta/./e*/y',
    'echo x >d?ta/./e*//y',
  ])('denies %s', (cmd) => {
    expect(run(cmd).status).toBe(2);
  });
  it.each([
    'echo x >notes/out.txt',
    'ls d?ta',
    'echo x 2>/dev/null',
    'cat <package.json',
  ])('still allows %s', (cmd) => {
    expect(run(cmd).status).toBe(0);
  });
});
