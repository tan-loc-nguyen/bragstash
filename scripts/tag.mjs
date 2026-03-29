import { runCli, UsageError } from './lib/cli.mjs';
import { retagAll } from './lib/ingest-core.mjs';

runCli(async () => {
  if (process.argv.length > 2) throw new UsageError('usage: node scripts/tag.mjs');
  return retagAll();
});
