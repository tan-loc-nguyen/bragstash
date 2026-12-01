import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = promisify(execFile);

const GITIGNORE_LINES = [
  'data/*',
  '!data/.gitkeep',
  'node_modules/',
  '.env*',
  '.superpowers/',
  'docs/superpowers/',
  '.claude/settings.local.json',
  '*.local.*',
  'coverage/',
  '*.log',
  '.DS_Store',
  'Thumbs.db',
];

describe('repo files', () => {
  it('.gitignore contains every spec 5.5 line verbatim', () => {
    const lines = readFileSync(join(root, '.gitignore'), 'utf8').split(/\r?\n/);
    for (const l of GITIGNORE_LINES) expect(lines).toContain(l);
  });

  it('git ignores data/x.json but not data/.gitkeep', async () => {
    await expect(run('git', ['check-ignore', 'data/x.json'], { cwd: root })).resolves.toBeTruthy();
    await expect(run('git', ['check-ignore', 'data/.gitkeep'], { cwd: root })).rejects.toMatchObject({ code: 1 });
  });

  it('git checks out text files with LF line endings on every platform', async () => {
    // A CRLF checkout on Windows broke the PIP disclaimer line check in check-output.
    const { stdout } = await run('git', ['check-attr', 'eol', '--', 'templates/pip-response.md'], { cwd: root });
    expect(stdout.trim()).toBe('templates/pip-response.md: eol: lf');
  });

  it('plugin.json name is bragstash', () => {
    const p = JSON.parse(readFileSync(join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
    expect(p.name).toBe('bragstash');
  });

  it('package.json requires node >=24', () => {
    const p = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(p.engines.node).toBe('>=24');
    expect(p.type).toBe('module');
  });
});
