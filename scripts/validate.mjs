import fs from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCli, UsageError } from './lib/cli.mjs';
import { dataRoot } from './lib/paths.mjs';
import { validateRecord } from './lib/schema.mjs';
import { fileNameForId } from './lib/ids.mjs';
import { loadRubric } from './lib/config.mjs';
import { scanText } from './lib/secrets.mjs';
import { trackedDataFiles } from './lib/git-safety.mjs';

const SKIP = new Set(['inbox/done', 'inbox/quarantine']);

async function* walk(dir, root) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  for (const e of entries) {
    const full = join(dir, e.name);
    const rel = relative(root, full).split(sep).join('/');
    if (e.isDirectory()) {
      if (!SKIP.has(rel) && e.name !== '.git') yield* walk(full, root);
    } else if (e.isFile()) yield { full, rel };
  }
}

export async function validateStash({ scan = scanText, tracked = trackedDataFiles } = {}) {
  const root = dataRoot();
  const known = new Set((await loadRubric()).dimensions.map((d) => d.id)); // throws NotSetUpError on a fresh clone

  const errors = [];
  let secretFindings = 0;
  for await (const { full, rel } of walk(root, root)) {
    const buf = await fs.readFile(full);
    if (buf.includes(0)) continue; // binary
    const text = buf.toString('utf8');

    const res = await scan(text);
    secretFindings += res.findings.length + (res.unredactable ? 1 : 0);

    if (/^evidence\/[^/]+\/[^/]+\.json$/.test(rel)) {
      const problems = [];
      let rec;
      try {
        rec = JSON.parse(text.replace(/^﻿/, ''));
      } catch (err) {
        problems.push(`invalid JSON: ${err.message}`);
      }
      if (rec) {
        problems.push(...validateRecord(rec).errors);
        if (typeof rec.id === 'string') {
          if (rel.split('/')[2] !== fileNameForId(rec.id)) problems.push('file name does not match the record id');
          if (rel.split('/')[1] !== rec.source) problems.push('file is not under its source directory');
        }
        if (Array.isArray(rec.dimensions)) {
          for (const d of rec.dimensions) if (!known.has(d)) problems.push(`dimension not in rubric: ${d}`);
        }
      }
      if (problems.length) errors.push({ path: rel, problems });
    }
  }

  // A plugin-cache install has no .git: git safety cannot be checked there, which is a warning, not a failure.
  let tracked_data_files = [];
  const warnings = [];
  try {
    tracked_data_files = await tracked();
  } catch {
    warnings.push('not a git checkout: git safety not checked');
  }
  return {
    ok: errors.length === 0 && secretFindings === 0 && tracked_data_files.length === 0,
    errors,
    secret_findings: secretFindings,
    tracked_data_files,
    ...(warnings.length ? { warnings } : {}),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli(async () => {
    if (process.argv.length > 2) throw new UsageError('usage: node scripts/validate.mjs');
    const result = await validateStash();
    if (!result.ok) process.exitCode = 1;
    return result;
  });
}
