// The scheduled job runs a copy of this file that `schedule.mjs on` puts in <data root>/state/, never a file in the
// plugin folder: Claude Code installs every plugin update into a new versioned folder and deletes the old one.
// It finds the current plugin folder and hands over to its run-scheduled.mjs. Node built-ins only, because the
// plugin's own modules are what it is looking for.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const state = path.dirname(fileURLToPath(import.meta.url));
const runner = (root) => path.join(root, 'scripts', 'run-scheduled.mjs');
const usable = (root) => typeof root === 'string' && fs.existsSync(runner(root));

// The folder the last Claude Code session ran (written by the record-root SessionStart hook and by `schedule on`).
function recorded() {
  try {
    return JSON.parse(fs.readFileSync(path.join(state, 'plugin-root.json'), 'utf8')).root;
  } catch {
    return null;
  }
}

// After an update the recorded version folder can be gone before a session records the new one. Versions sit side
// by side (~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/); the newest one not marked .orphaned_at is live.
function newestSibling(root) {
  if (typeof root !== 'string') return null;
  const parent = path.dirname(root);
  let names;
  try {
    names = fs.readdirSync(parent);
  } catch {
    return null;
  }
  return names
    .map((n) => path.join(parent, n))
    .filter((dir) => usable(dir) && !fs.existsSync(path.join(dir, '.orphaned_at')))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] ?? null;
}

const last = recorded();
const root = usable(last) ? last : newestSibling(last);
if (!root) {
  process.stderr.write(`bragstash plugin not found (last seen at ${last ?? 'an unknown folder'}). If you uninstalled it, remove this job: reinstall bragstash and run /bragstash:schedule off, or /bragstash:uninstall.\n`);
  process.exit(1);
}
process.env.BRAGSTASH_HOME ||= path.dirname(state);
const { cli } = await import(pathToFileURL(runner(root)).href);
await cli(process.argv.slice(2));
