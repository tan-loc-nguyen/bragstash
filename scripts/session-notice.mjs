import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { dataPath } from './lib/paths.mjs';
import { unacked } from './lib/runs-log.mjs';

// SessionStart hook: surfaces a missed or failed unattended run in the next session (spec §9).
// Prints nothing when there is nothing to say. It never throws and always exits 0, so it can never block a session.
// Only source names and counts are printed, never error text from the log.
const safeName = (s) => String(s).replace(/[^\w.-]/g, '').slice(0, 40);

async function quarantineCount() {
  try {
    return (await fs.readdir(dataPath('inbox', 'quarantine'))).filter((f) => f.endsWith('.json')).length;
  } catch {
    return 0;
  }
}

export async function buildNotice() {
  const runs = await unacked();
  if (!runs.length) return '';
  const failed = [...new Set(runs.flatMap((r) => Object.entries(r.per_source ?? {}).filter(([, s]) => s.status === 'failed').map(([n]) => safeName(n))))].filter(Boolean);
  const missed = runs.filter((r) => r.missed?.action === 'notified').length;
  const parts = [];
  if (failed.length) parts.push(`failed sources: ${failed.join(', ')}`);
  if (missed) parts.push(`${missed} missed scheduled run${missed === 1 ? '' : 's'}`);
  const q = await quarantineCount();
  if (q) parts.push(`${q} record${q === 1 ? '' : 's'} in quarantine`);
  return `bragstash: ${runs.length} scheduled collection run${runs.length === 1 ? '' : 's'} need${runs.length === 1 ? 's' : ''} attention (${parts.join('; ') || 'see the run log'}). Run /bragstash:runs to review and acknowledge, then /bragstash:collect to catch up.`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const text = await buildNotice();
    if (text) process.stdout.write(text + '\n');
  } catch { /* a notice must never break a session */ }
  process.exitCode = 0;
}
