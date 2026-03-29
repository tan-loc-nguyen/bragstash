import { runCli, UsageError } from './lib/cli.mjs';
import { ingestBatch } from './lib/ingest-core.mjs';

runCli(async () => {
  const [batchPath, ...rest] = process.argv.slice(2);
  if (!batchPath || rest.length) throw new UsageError('usage: node scripts/ingest.mjs <batch-file>');
  return ingestBatch(batchPath);
});
