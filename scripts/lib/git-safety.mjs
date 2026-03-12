import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { repoRoot } from './paths.mjs';

const run = promisify(execFile);
const git = (args) => run('git', args, { cwd: repoRoot() });

// Files under data/ that git tracks. Should always be [] (data/.gitkeep is allowed).
export async function trackedDataFiles() {
  const { stdout } = await git(['ls-files', '--', 'data/']);
  return stdout.split('\n').map((l) => l.trim()).filter((l) => l && l !== 'data/.gitkeep');
}

// Points git at the repo's Node-based hooks. Returns the hooks path that was set.
export async function installGitHooks() {
  await git(['config', 'core.hooksPath', '.githooks']);
  return '.githooks';
}
