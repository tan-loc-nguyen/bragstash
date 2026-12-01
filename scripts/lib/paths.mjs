import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolved from this file's location, never from process.cwd().
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function repoRoot() {
  return REPO_ROOT;
}

// Outside the plugin directory by default: an installed plugin lives in a versioned cache folder that
// Claude Code replaces on every update, so data kept there would be lost.
export function dataRoot() {
  const home = process.env.BRAGSTASH_HOME;
  return home ? resolve(home) : join(homedir(), '.bragstash');
}

export function dataPath(...parts) {
  return join(dataRoot(), ...parts);
}
