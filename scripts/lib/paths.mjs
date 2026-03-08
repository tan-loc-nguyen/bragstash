import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolved from this file's location, never from process.cwd().
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function repoRoot() {
  return REPO_ROOT;
}

export function dataRoot() {
  const home = process.env.BRAGSTASH_HOME;
  return home ? resolve(home) : join(REPO_ROOT, 'data');
}

export function dataPath(...parts) {
  return join(dataRoot(), ...parts);
}
