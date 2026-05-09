import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCli, UsageError } from './lib/cli.mjs';
import { dataRoot, repoRoot } from './lib/paths.mjs';
import { installGitHooks } from './lib/git-safety.mjs';

const DIRS = ['evidence', 'inbox/done', 'inbox/quarantine', 'inbox/drafts', 'inputs', 'templates', 'output', 'state'];
const EXAMPLES = ['profile.yml', 'rubric.yml'];

// Creates the data/ layout and copies the example profile and rubric only when absent.
// Safe to run again: it never overwrites a file.
export async function initData({ installHooks = installGitHooks } = {}) {
  const root = dataRoot();
  const created = [];
  for (const d of DIRS) {
    const dir = join(root, ...d.split('/'));
    const existed = await fs.stat(dir).then(() => true, () => false);
    await fs.mkdir(dir, { recursive: true });
    if (!existed) created.push(d);
  }
  for (const f of EXAMPLES) {
    try {
      await fs.copyFile(join(repoRoot(), 'examples', f), join(root, f), constants.COPYFILE_EXCL);
      created.push(f);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  let hooks_path = null;
  try {
    hooks_path = await installHooks();
  } catch {
    // Not a git checkout (for example a plugin-cache install): doctor reports it.
  }
  return { created, hooks_path };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli(async () => {
    if (process.argv.length > 2) throw new UsageError('usage: node scripts/init-data.mjs');
    return initData();
  });
}
