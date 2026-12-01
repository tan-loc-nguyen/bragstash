import { runCli, UsageError } from './lib/cli.mjs';
import { loadProfile, loadRubric } from './lib/config.mjs';
import { dataRoot, dataPath } from './lib/paths.mjs';
import { loadCursors, sinceFor, coveredFor, coveredFromFor, olderRangeFor, sixMonthsBefore } from './lib/cursors.mjs';
import { localDate } from './lib/select-core.mjs';

const USAGE = 'usage: node scripts/cursor.mjs since <source> <scope> | now | paths | default-from';

runCli(async () => {
  const [cmd, source, scope, ...rest] = process.argv.slice(2);
  // The clock for collection runs: scheduled runs cannot call `date` (denied under dontAsk).
  if (cmd === 'now' && !source) return { now: new Date().toISOString() };
  // Where the data folder is, so an agent never has to guess (printenv/echo are denied in scheduled runs).
  // Never throws and never exits 3: safe before setup.
  if (cmd === 'paths' && !source) return await describePaths();
  // The collect_from setup offers when the user picks no date: six months back, counted by code, not by the agent.
  if (cmd === 'default-from' && !source) return { collect_from: sixMonthsBefore(localDate()) };
  if (cmd !== 'since' || !source || !scope || rest.length) throw new UsageError(USAGE);
  const profile = await loadProfile();
  const cursors = await loadCursors();
  return {
    source, scope,
    since: sinceFor(cursors, source, scope, profile.collect_from),
    covered_to: coveredFor(cursors, source, scope),
    covered_from: coveredFromFor(cursors, source, scope),
    older: olderRangeFor(cursors, source, scope, profile.collect_from),
  };
});

async function describePaths() {
  let profile = null;
  let profileOk = false;
  let rubricOk = false;
  try { profile = await loadProfile(); profileOk = true; } catch { /* missing or invalid */ }
  try { await loadRubric(); rubricOk = true; } catch { /* missing or invalid */ }
  return {
    data_root: dataRoot(),
    set_up: profileOk && rubricOk,
    profile: dataPath('profile.yml'),
    rubric: dataPath('rubric.yml'),
    inbox: dataPath('inbox'),
    drafts: dataPath('inbox', 'drafts'),
    output: dataPath('output'),
    sources: profileOk ? (profile.sources ?? []).map((s) => ({ source: s.source, scopes: s.scopes ?? [] })) : [],
  };
}
