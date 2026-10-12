import { runCli, UsageError } from './lib/cli.mjs';
import { loadProfile } from './lib/config.mjs';
import { loadCursors, sinceFor, coveredFor } from './lib/cursors.mjs';

const USAGE = 'usage: node scripts/cursor.mjs since <source> <scope> | now';

runCli(async () => {
  const [cmd, source, scope, ...rest] = process.argv.slice(2);
  // The clock for collection runs: scheduled runs cannot call `date` (denied under dontAsk).
  if (cmd === 'now' && !source) return { now: new Date().toISOString() };
  if (cmd !== 'since' || !source || !scope || rest.length) throw new UsageError(USAGE);
  const profile = await loadProfile();
  const cursors = await loadCursors();
  return { source, scope, since: sinceFor(cursors, source, scope, profile.collect_from), covered_to: coveredFor(cursors, source, scope) };
});
