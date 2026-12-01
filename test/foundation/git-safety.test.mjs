import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { trackedDataFiles, installGitHooks } from '../../scripts/lib/git-safety.mjs';
import { scanText } from '../../scripts/lib/secrets.mjs';

describe('git-safety', () => {
  it('trackedDataFiles excludes data/.gitkeep (nothing else is tracked here)', async () => {
    expect(await trackedDataFiles()).toEqual([]);
  });

  // An installed plugin is copied into ~/.claude/plugins/cache/..., which may itself sit inside a dotfiles repo.
  it('never touches a parent repository when the plugin directory is not its own checkout', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'bragstash-parent-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: parent });
      const plugin = path.join(parent, 'plugins', 'cache', 'bragstash');
      await fs.mkdir(plugin, { recursive: true });
      await expect(installGitHooks({ root: plugin })).rejects.toThrow(/not a git checkout/);
      await expect(trackedDataFiles({ root: plugin })).rejects.toThrow(/not a git checkout/);
      const hooks = spawnSync('git', ['config', '--get', 'core.hooksPath'], { cwd: parent, encoding: 'utf8' });
      expect(hooks.stdout.trim()).toBe(''); // the parent repo's config is untouched
    } finally {
      await fs.rm(parent, { recursive: true, force: true });
    }
  });
});

describe('secrets stub', () => {
  it('returns text unchanged with no findings', async () => {
    expect(await scanText('hello')).toEqual({ redacted: 'hello', findings: [], unredactable: false });
  });
});
