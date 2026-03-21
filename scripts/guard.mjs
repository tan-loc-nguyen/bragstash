// PreToolUse hook (defense in depth). Reads hook JSON on stdin; exit 2 + reason on stderr denies.
// Malformed input or an internal error exits 0 with a warning: this must never brick the session.
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { dataRoot } from './lib/paths.mjs';
import { scanText } from './lib/secrets.mjs';

const deny = (reason) => {
  process.stderr.write(`bragstash guard: ${reason}\n`);
  process.exit(2);
};

const caseFold = process.platform === 'win32' || process.platform === 'darwin';
const norm = (p) => (caseFold ? p.toLowerCase() : p);

// Returns the path relative to dataRoot (forward slashes), or null when outside it.
function relToData(file, cwd) {
  const abs = resolve(cwd || process.cwd(), file);
  const rel = relative(norm(dataRoot()), norm(abs));
  if (rel === '') return '';
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return rel.split(sep).join('/');
}

async function checkWrite(input, cwd) {
  const file = input.file_path;
  if (typeof file !== 'string') return;
  const rel = relToData(file, cwd);
  if (rel === null) return;
  if (rel === 'evidence' || rel.startsWith('evidence/')) {
    deny('data/evidence/ is written only by scripts/ingest.mjs. Write a batch file to data/inbox/ instead.');
  }
  const content = [input.content, input.new_string].filter((s) => typeof s === 'string').join('\n');
  if (!content) return;
  const { findings, unredactable } = await scanText(content);
  if (findings.length || unredactable) {
    const rules = [...new Set(findings.map((f) => f.rule))].join(', ') || 'unmappable match';
    deny(`content for ${file} looks like it contains a secret (${rules}). Remove or redact it before writing.`);
  }
}

function checkBash(input) {
  const command = input.command;
  if (typeof command !== 'string') return;
  const dataAbs = dataRoot().split(sep).join('/');
  for (const segment of command.split(/&&|\|\||;|\||\n/)) {
    const tokens = segment.trim().split(/\s+/).filter(Boolean);
    const gi = tokens.indexOf('git');
    if (gi === -1) continue;
    const rest = tokens.slice(gi + 1).filter((t) => !t.startsWith('-C') && t !== '-c');
    const sub = rest.find((t) => !t.startsWith('-'));
    const args = rest.slice(rest.indexOf(sub) + 1);
    if (sub === 'add' || sub === 'stage') {
      const unquote = (t) => t.replace(/^['"]|['"]$/g, '');
      const hit = args.map(unquote).some((a) => {
        if (a === '.' || a === '*' || a === ':/' || a === '-A' || a === '--all') return true;
        if (a.startsWith('-')) return false;
        const p = a.replace(/\\/g, '/').replace(/^\.\//, '');
        return p === 'data' || p.startsWith('data/') || p.startsWith(dataAbs);
      });
      if (hit) deny('git add/stage would include data/, which must never be committed.');
    } else if (sub === 'commit') {
      const all = args.some((a) => a === '--all' || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(a));
      if (all) deny('git commit -a could stage data/. Stage explicit non-data paths instead.');
    }
  }
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    process.stderr.write('bragstash guard: warning: could not parse hook input, allowing\n');
    return;
  }
  const input = payload?.tool_input ?? {};
  if (payload?.tool_name === 'Write' || payload?.tool_name === 'Edit') await checkWrite(input, payload.cwd);
  else if (payload?.tool_name === 'Bash') checkBash(input);
}

try {
  await main();
} catch (err) {
  process.stderr.write(`bragstash guard: warning: internal error (${err?.message ?? err}), allowing\n`);
}
