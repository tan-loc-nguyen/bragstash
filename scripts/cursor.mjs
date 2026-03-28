import { runCli, UsageError } from './lib/cli.mjs';
import { loadProfile } from './lib/config.mjs';
import { loadCursors, sinceFor } from './lib/cursors.mjs';

runCli(async () => {
  const [cmd, source, scope, ...rest] = process.argv.slice(2);
  if (cmd !== 'since' || !source || !scope || rest.length) throw new UsageError('usage: node scripts/cursor.mjs since <source> <scope>');
  const profile = await loadProfile();
  return { source, scope, since: sinceFor(await loadCursors(), source, scope, profile.collect_from) };
});
