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

// Allow-list for git staging. A `git add`/`stage` or `commit -a` is denied unless it is provably
// harmless; over-blocking is acceptable. See the conditions in checkGit.
const OPENERS = /^[("'`$]+/;
const CLOSERS = /[)"'`]+$/;
const SAFE_PATH = /^[A-Za-z0-9._/-]+$/;
const SAFE_ADD_FLAGS = new Set(['-f', '--force', '-n', '--dry-run', '-v', '--verbose', '--']);
const gitBasename = (t) => posix.basename(t.replace(/\\/g, '/')).toLowerCase();

function splitSegments(command) {
  return command.split(/&&|\|\||;|\||\n/).map((seg) => seg.trim().split(/\s+/).filter(Boolean));
}

function pathspecOk(arg) {
  if (!SAFE_PATH.test(arg) || arg.startsWith('/')) return false;
  const p = posix.normalize(arg).replace(/\/+$/, '').toLowerCase();
  return p !== '.' && p !== '..' && !p.startsWith('../') && p !== 'data' && !p.startsWith('data/');
}

function checkGit(tokens, gi, ctx) {
  // `bash -c "git add x"` leaves an opener on the git token and a closer on the last token.
  const opened = OPENERS.test(tokens[gi]);
  const args0 = tokens.slice(gi + 1);
  if (opened && args0.length) args0[args0.length - 1] = args0[args0.length - 1].replace(CLOSERS, '');
  let i = 0;
  let badGlobal = false;
  while (i < args0.length && args0[i].startsWith('-')) {
    if (args0[i] === '-c') i += 2;
    else {
      badGlobal = true;
      i += ['-C', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env'].includes(args0[i]) ? 2 : 1;
    }
  }
  const sub = args0[i];
  const args = args0.slice(i + 1);
  if (sub === 'add' || sub === 'stage') {
    const bad =
      badGlobal || ctx.cdSeen || ctx.xargs ||
      args.some((a) => (a.startsWith('-') ? !SAFE_ADD_FLAGS.has(a) : a !== '--' && !pathspecOk(a)));
    if (bad) deny('git add/stage is only allowed for explicit, plain repo paths outside data/ (no -A, ., globs, variables, cd or -C).');
  } else if (sub === 'commit') {
    if (args.some((a) => a === '--all' || a === '--include' || /^-[a-zA-Z]*[ai][a-zA-Z]*$/.test(a))) {
      deny('git commit -a/--include could stage data/. Stage explicit non-data paths instead.');
    }
  }
}

function checkBash(input) {
  const command = input.command;
  if (typeof command !== 'string') return;

  // Shell writes into evidence/ are denied; only the plain ingest command may mention it.
  const folded = command.replace(/\\/g, '/').toLowerCase();
  const evidenceAbs = resolve(dataRoot(), 'evidence').replace(/\\/g, '/').toLowerCase();
  if (folded.includes('data/evidence') || folded.includes(evidenceAbs)) {
    const ingest = /^\s*(?:\S*node(?:\.exe)?\s+)?\S*scripts\/ingest\.mjs\s+[\w./:-]+\s*$/i;
    if (!ingest.test(command.replace(/\\/g, '/'))) deny('data/evidence/ is written only by scripts/ingest.mjs.');
  }

  const ctx = { cdSeen: false, xargs: /\bxargs\b/.test(command) };
  for (const tokens of splitSegments(command)) {
    tokens.forEach((raw, idx) => {
      const tok = raw.replace(OPENERS, '');
      if (tok === 'cd' || tok === 'pushd') ctx.cdSeen = true;
      if (['git', 'git.exe'].includes(gitBasename(tok))) checkGit(tokens, idx, ctx);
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
