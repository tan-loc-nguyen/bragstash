import { describe, it, expect, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { repoRoot, dataRoot, dataPath } from '../../scripts/lib/paths.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const saved = process.env.BRAGSTASH_HOME;
afterEach(() => {
  if (saved === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = saved;
});

describe('paths', () => {
  it('dataRoot equals BRAGSTASH_HOME when set', () => {
    process.env.BRAGSTASH_HOME = join(root, 'somewhere', 'else');
    expect(dataRoot()).toBe(join(root, 'somewhere', 'else'));
  });

  it('dataRoot defaults to ~/.bragstash, outside the plugin directory', () => {
    delete process.env.BRAGSTASH_HOME;
    expect(dataRoot()).toBe(join(homedir(), '.bragstash'));
    expect(dataRoot().startsWith(repoRoot())).toBe(false);
    expect(repoRoot()).toBe(root);
  });

  it('dataPath joins under dataRoot', () => {
    process.env.BRAGSTASH_HOME = join(root, 'h');
    expect(dataPath('state', 'cursors.json')).toBe(join(root, 'h', 'state', 'cursors.json'));
  });

  it('repoRoot is correct when cwd is /', () => {
    const url = pathToFileURL(join(root, 'scripts', 'lib', 'paths.mjs')).href;
    const out = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', `import {repoRoot} from ${JSON.stringify(url)}; console.log(repoRoot())`],
      { cwd: process.platform === 'win32' ? 'C:\\' : '/', encoding: 'utf8' },
    );
    expect(out.trim()).toBe(root);
  });
});
