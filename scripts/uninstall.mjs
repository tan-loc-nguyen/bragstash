import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { runCli, UsageError } from './lib/cli.mjs';
import { dataRoot, repoRoot } from './lib/paths.mjs';
import { listRecords } from './lib/evidence-read.mjs';
import { main as schedule } from './schedule.mjs';

// Claude Code runs nothing when a plugin is uninstalled, and the data root is outside the plugin folder, so this is
// the step that removes what bragstash leaves behind. It always removes the scheduled job. It deletes the data root
// only when asked with --delete-data and --confirm naming that exact folder, and only if it looks like a stash.
const USAGE = 'usage: node scripts/uninstall.mjs [--delete-data --confirm <data root>]';
const MARKERS = ['profile.yml', 'rubric.yml', 'evidence', 'inbox', 'state'];
const contains = (parent, child) => {
  const rel = path.relative(parent, child);
  return rel === '' || !(rel.startsWith('..') || path.isAbsolute(rel));
};
const exists = (p) => fs.access(p).then(() => true, () => false);

async function refusal(root, confirm) {
  if (path.resolve(confirm) !== root) return `--confirm ${path.resolve(confirm)} does not match the data root ${root}`;
  if (path.parse(root).root === root) return 'the data root is the filesystem root';
  if (contains(root, os.homedir())) return 'the data root is your home folder or contains it';
  if (contains(root, repoRoot())) return 'the data root contains the bragstash plugin itself';
  for (const m of MARKERS) if (await exists(path.join(root, m))) return null;
  return `${root} holds no bragstash data (no ${MARKERS.join(', ')})`;
}

// deps.scheduler is injectable for tests, as in schedule.mjs.
export async function main(argv, deps = {}) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { 'delete-data': { type: 'boolean' }, confirm: { type: 'string' } }, strict: true }));
  } catch (err) {
    throw new UsageError(`${err.message}\n${USAGE}`);
  }
  const del = values['delete-data'] === true;
  if (del !== (values.confirm !== undefined)) throw new UsageError(`--delete-data and --confirm go together\n${USAGE}`);

  await schedule(['off'], deps); // first, so no job is left pointing at a deleted folder
  const root = dataRoot();
  const out = { schedule_removed: true, data_root: root, data_deleted: false, records: (await listRecords()).length };
  if (!del) return out;
  if (!(await exists(root))) return { ...out, note: 'the data root does not exist; nothing to delete' };

  const reason = await refusal(root, values.confirm);
  if (reason) {
    process.exitCode = 1;
    return { ...out, refused: reason };
  }
  await fs.rm(root, { recursive: true, force: true });
  return { ...out, data_deleted: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runCli(() => main(process.argv.slice(2)));
}
