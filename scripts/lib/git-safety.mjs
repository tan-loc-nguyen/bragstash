import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { promisify } from 'node:util';
import { repoRoot } from './paths.mjs';

const run = promisify(execFile);

// Runs git in `root`, but only when `root` is the top of its own checkout. An installed plugin is copied into
// ~/.claude/plugins/cache/..., which may sit inside some other repository (a dotfiles repo, say); git must never
// read or change that repository on bragstash's behalf.
async function gitHere(root, args) {
  const { stdout } = await run('git', ['rev-parse', '--show-toplevel'], { cwd: root }).catch(() => ({ stdout: '' }));
  const top = stdout.trim();
  if (!top || (await realpath(top)) !== (await realpath(root))) throw new Error(`not a git checkout: ${root}`);
  return run('git', args, { cwd: root });
}

// Files under data/ that git tracks. Should always be [] (data/.gitkeep is allowed).
export async function trackedDataFiles({ root = repoRoot() } = {}) {
  const { stdout } = await gitHere(root, ['ls-files', '--', 'data/']);
  return stdout.split('\n').map((l) => l.trim()).filter((l) => l && l !== 'data/.gitkeep');
}

// Points git at the repo's Node-based hooks. Returns the hooks path that was set.
export async function installGitHooks({ root = repoRoot() } = {}) {
  await gitHere(root, ['config', 'core.hooksPath', '.githooks']);
  return '.githooks';
}

// core.hooksPath of this checkout ('' when unset). Throws outside the plugin's own checkout.
export async function currentHooksPath({ root = repoRoot() } = {}) {
  try {
    return (await gitHere(root, ['config', '--get', 'core.hooksPath'])).stdout.trim();
  } catch (err) {
    if (err.code === 1) return ''; // the key is not set
    throw err;
  }
}
