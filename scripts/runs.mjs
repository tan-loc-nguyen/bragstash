import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { runCli, UsageError } from './lib/cli.mjs';
import * as runs from './lib/runs-log.mjs';
import { LockedError } from './lib/lock.mjs';

const STATUSES = ['ok', 'partial', 'skipped', 'failed'];
const COUNTS = ['new', 'updated', 'redactions', 'quarantined'];

function parse(argv, options) {
  try {
    return parseArgs({ args: argv, options, allowPositionals: true, strict: true });
  } catch (err) {
    throw new UsageError(err.message);
  }
}

export async function main(argv) {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case 'begin': {
      const { values } = parse(rest, { mode: { type: 'string' } });
      if (values.mode !== 'interactive' && values.mode !== 'scheduled') throw new UsageError('begin needs --mode interactive|scheduled');
      try {
        return await runs.begin(values.mode);
      } catch (err) {
        if (!(err instanceof LockedError)) throw err;
        process.exitCode = 1;
        return { locked: true, held_by: err.heldBy };
      }
    }
    case 'source': {
      const { values, positionals } = parse(rest, {
        status: { type: 'string' }, error: { type: 'string' },
        ...Object.fromEntries(COUNTS.map((c) => [c, { type: 'string' }])),
      });
      const [runId, name] = positionals;
      if (!runId || !name) throw new UsageError('usage: source <run_id|current> <source> --status ok|partial|skipped|failed');
      if (!STATUSES.includes(values.status)) throw new UsageError(`--status must be one of ${STATUSES.join(', ')}`);
      const fields = { status: values.status };
      for (const c of COUNTS) {
        if (values[c] === undefined) continue;
        const n = Number(values[c]);
        if (!Number.isInteger(n) || n < 0) throw new UsageError(`--${c} must be a non-negative integer`);
        fields[c] = n;
      }
      if (values.error !== undefined) fields.error = values.error;
      try {
        await runs.source(runId, name, fields);
      } catch (err) {
        if (/^no (open|such) run/.test(err.message)) throw new UsageError(err.message);
        throw err;
      }
      return { ok: true };
    }
    case 'end': {
      const { positionals } = parse(rest, {});
      if (!positionals[0]) throw new UsageError('usage: end <run_id>');
      try {
        return { run: await runs.end(positionals[0]) };
      } catch (err) {
        if (/^no such run/.test(err.message)) throw new UsageError(err.message);
        throw err;
      }
    }
    case 'list': {
      const { values } = parse(rest, { last: { type: 'string' } });
      const n = values.last === undefined ? 10 : Number(values.last);
      if (!Number.isInteger(n) || n < 1) throw new UsageError('--last must be a positive integer');
      return { runs: await runs.list(n) };
    }
    case 'unacked':
      return { runs: await runs.unacked() };
    case 'ack':
      return runs.ack();
    default:
      throw new UsageError('usage: runs.mjs begin|source|end|list|unacked|ack');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runCli(() => main(process.argv.slice(2)));
}
