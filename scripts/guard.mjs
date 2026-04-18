// PreToolUse hook (defense in depth). Reads hook JSON on stdin; exit 2 + reason on stderr denies.
// Malformed input or an internal error exits 0 with a warning: this must never brick the session.
import { resolve, relative, isAbsolute, sep, posix } from 'node:path';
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
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return null;
  return rel.split(sep).join('/');
}

async function checkWrite(input, cwd) {
  const file = input.file_path ?? input.notebook_path;
  if (typeof file !== 'string') return;
  const rel = relToData(file, cwd);
  if (rel === null) return;
  if (rel === 'evidence' || rel.startsWith('evidence/')) {
    deny('data/evidence/ is written only by scripts/ingest.mjs. Write a batch file to data/inbox/ instead.');
  }
  const edits = Array.isArray(input.edits) ? input.edits.map((e) => e?.new_string) : [];
  const content = [input.content, input.new_string, input.new_source, ...edits].filter((s) => typeof s === 'string').join('\n');
  if (!content) return;
  const { findings, unredactable } = await scanText(content);
  if (findings.length || unredactable) {
    const rules = [...new Set(findings.map((f) => f.rule))].join(', ') || 'unmappable match';
    deny(`content for ${file} looks like it contains a secret (${rules}). Remove or redact it before writing.`);
  }
}

// git global options that take a value as the next token (their `=` forms are a single token).
const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env']);

// Quotes and subshell punctuation become spaces, so `bash -c "git add ."` and `$(git add .)` are
// seen as plain command words. This over-matches (e.g. a commit message mentioning git add) on purpose.
function commandSegments(command) {
  return command
    .replace(/["'`(){}]/g, ' ')
    .split(/&&|\|\||;|\||\n/)
    .map((seg) => seg.trim().split(/\s+/).filter(Boolean));
}

function pathspecHitsData(arg, dataAbs) {
  if (/[*?[]/.test(arg) || arg.startsWith(':')) return true; // globs and pathspec magic could match data/
  const p = posix.normalize(arg.replace(/\\/g, '/')).replace(/\/+$/, '') || '.';
  return p === '.' || p === '..' || p === 'data' || p.startsWith('data/') || p.startsWith(dataAbs);
}

function checkBash(input) {
  const command = input.command;
  if (typeof command !== 'string') return;
  const dataAbs = dataRoot().split(sep).join('/');
  for (const tokens of commandSegments(command)) {
    tokens.forEach((tok, gi) => {
      if (tok !== 'git') return;
      let i = gi + 1;
      while (i < tokens.length && tokens[i].startsWith('-')) i += GIT_VALUE_OPTS.has(tokens[i]) ? 2 : 1;
      const sub = tokens[i];
      const args = tokens.slice(i + 1);
      if (sub === 'add' || sub === 'stage') {
        const hit = args.some((a) => a === '-A' || a === '--all' || (!a.startsWith('-') && pathspecHitsData(a, dataAbs)));
        if (hit) deny('git add/stage would include data/, which must never be committed.');
      } else if (sub === 'commit') {
        if (args.some((a) => a === '--all' || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(a))) {
          deny('git commit -a could stage data/. Stage explicit non-data paths instead.');
        }
      }
    });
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
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(payload?.tool_name)) await checkWrite(input, payload.cwd);
  else if (payload?.tool_name === 'Bash') checkBash(input);
}

try {
  await main();
} catch (err) {
  process.stderr.write(`bragstash guard: warning: internal error (${err?.message ?? err}), allowing\n`);
}
