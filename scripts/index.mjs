import { runCli, UsageError } from './lib/cli.mjs';
import { dataPath } from './lib/paths.mjs';
import { writeJsonAtomic } from './lib/fsx.mjs';
import { listRecords } from './lib/evidence-read.mjs';
import { loadRubric } from './lib/config.mjs';

runCli(async () => {
  if (process.argv.length > 2) throw new UsageError('usage: node scripts/index.mjs');
  await loadRubric(); // a fresh clone exits 3 with the setup hint
  const records = await listRecords();
  const by_dimension = {};
  const by_kind = {};
  for (const r of records) {
    for (const d of r.dimensions) by_dimension[d] = (by_dimension[d] ?? 0) + 1;
    by_kind[r.kind] = (by_kind[r.kind] ?? 0) + 1;
  }
  const counts = { records: records.length, by_dimension, by_kind };
  await writeJsonAtomic(dataPath('state', 'index.json'), {
    generated_at: new Date().toISOString(),
    records: records.map((r) => ({
      id: r.id, source: r.source, scope: r.scope, kind: r.kind, role: r.role, date: r.date,
      dimensions: r.dimensions, related_keys: r.related_keys ?? [], employer: r.employer, title: r.title,
    })),
    counts,
  });
  return counts;
});
