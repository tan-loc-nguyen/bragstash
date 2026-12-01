import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { dataPath, repoRoot } from './lib/paths.mjs';
import { readJson, writeJsonAtomic } from './lib/fsx.mjs';

// SessionStart hook: records which plugin folder this session runs, so the scheduled job's launcher
// (scripts/launcher.mjs) follows plugin updates. Writes nothing until setup has created the data root, prints
// nothing, never throws and always exits 0, so it can never block a session.
export async function recordRoot() {
  const state = dataPath('state');
  if (!(await fs.stat(state).then((s) => s.isDirectory(), () => false))) return;
  const file = dataPath('state', 'plugin-root.json');
  if ((await readJson(file, null))?.root === repoRoot()) return;
  await writeJsonAtomic(file, { root: repoRoot() });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await recordRoot();
  } catch { /* never block a session */ }
  process.exitCode = 0;
}
