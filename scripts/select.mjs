#!/usr/bin/env node
import fs from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { runCli, UsageError } from './lib/cli.mjs';
import { loadProfile, loadRubric, loadTemplate } from './lib/config.mjs';
import { listRecords } from './lib/evidence-read.mjs';
import { selectForType } from './lib/select-core.mjs';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function parse() {
  try {
    return parseArgs({
      options: {
        type: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, level: { type: 'string' },
        dimension: { type: 'string' }, concerns: { type: 'string' }, limit: { type: 'string' },
      },
      allowPositionals: false,
    }).values;
  } catch (err) {
    throw new UsageError(err.message);
  }
}

runCli(async () => {
  const args = parse();
  if (!args.type) throw new UsageError('--type is required');
  for (const k of ['from', 'to']) if (args[k] && !DATE.test(args[k])) throw new UsageError(`--${k} must be YYYY-MM-DD`);
  const limit = args.limit === undefined ? 40 : Number(args.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new UsageError('--limit must be a positive integer');

  let meta;
  try {
    ({ meta } = await loadTemplate(args.type));
  } catch (err) {
    if (/template not found|invalid template name/.test(err.message)) throw new UsageError(err.message);
    throw err;
  }
  const profile = await loadProfile();
  const rubric = await loadRubric();

  let concerns = [];
  if (meta.group_by === 'concern') {
    if (!args.concerns) throw new UsageError(`--concerns <file> is required for type ${args.type}`);
    let text;
    try {
      text = await fs.readFile(args.concerns, 'utf8');
    } catch {
      throw new UsageError(`cannot read concerns file: ${args.concerns}`);
    }
    concerns = text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  }
  if (args.dimension && !rubric.dimensions.some((d) => d.id === args.dimension)) throw new UsageError(`unknown dimension: ${args.dimension}`);

  const level = args.level ?? (meta.level === 'target' ? profile.target_level : meta.level === 'current' ? profile.level : undefined);
  if (args.level && !rubric.levels.includes(args.level)) throw new UsageError(`unknown level: ${args.level}`);

  return selectForType(meta, await listRecords(), {
    from: args.from ?? profile.collect_from,
    to: args.to ?? new Date().toISOString().slice(0, 10),
    level, dimension: args.dimension, concerns, limit, rubric,
  });
});
