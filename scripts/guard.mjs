// PreToolUse hook (defense in depth). Reads hook JSON on stdin; exit 2 + reason on stderr denies.
// Malformed input or an internal error exits 0 with a warning: this must never brick the session.
import { resolve, relative, isAbsolute, sep, posix, basename } from 'node:path';
import { homedir } from 'node:os';
import { dataRoot, repoRoot } from './lib/paths.mjs';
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

// Scope note: this is defense in depth, not a sandbox. Indirection such as `alias g=git` or `$G add`
// is out of scope; `.gitignore` and the pre-commit hook remain the backstops. Likewise out of scope:
// variable and command indirection: `e=ev; ${e}idence`, `G=git; $G add`, `$PWD`, `$(pwd)`,
// backtick substitution and brace expansion.
//
// Every Bash check runs on a normalized command (quotes and backslashes removed, whitespace
// collapsed) so quote-splitting like `g""it` or `"core.worktree"` cannot hide a name; the raw form
// is checked as well.
//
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

const KNOWN_SUBS = new Set(('status diff log show add commit rm restore branch checkout switch fetch pull push merge rebase stash tag remote init clone worktree blame grep ls-files rev-parse describe reset config cherry-pick revert').split(' '));
const READ_ONLY_SUBS = new Set(['status', 'diff', 'log', 'show']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const DANGEROUS_CONFIG = /^(?:alias\.|core\.worktree$|core\.hookspath$|include)/i;

// The ways a command can name the data root: its absolute path, its `~` and `$HOME` forms when it is under
// the home folder, and its folder name when that is a hidden folder such as the default `.bragstash`.
function dataRootForms() {
  const root = dataRoot();
  const fwd = (p) => p.replace(/\\/g, '/');
  const forms = [fwd(root)];
  const rel = relative(homedir(), root);
  if (rel && !rel.startsWith('..') && !isAbsolute(rel)) for (const h of ['~', '$HOME', '${HOME}']) forms.push(`${h}/${fwd(rel)}`);
  return forms.map(norm);
}
const hiddenRootName = () => (basename(dataRoot()).startsWith('.') ? norm(basename(dataRoot())) : null);

function mentionsDataRoot(command) {
  // Both readings of a backslash: a Windows separator, or a shell escape hiding a name (`.brag\stash`).
  const variants = [command.replace(/["']/g, '').replace(/\\/g, '/'), command.replace(/["'\\]/g, '')].map(norm);
  const name = hiddenRootName();
  return variants.some((c) => dataRootForms().some((f) => c.includes(f)) || (name !== null && c.split(/[\s/=;&|<>()]+/).some((seg) => seg === name)));
}

const inside = (child, parent) => {
  const rel = relative(norm(resolve(parent)), norm(resolve(child)));
  return rel === '' || !(rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel));
};

function checkGit(tokens, gi, ctx) {
  // Env-var prefixes (`GIT_WORK_TREE=data git add x`, `env X=1 git ...`) can redirect git.
  for (const t of tokens.slice(0, gi)) {
    const c = t.replace(OPENERS, '');
    if (ASSIGNMENT.test(c) || c === 'env') deny('git commands may not be prefixed with environment assignments or env.');
  }
  // `bash -c "git add x"` leaves an opener on the git token and a closer on the last token.
  const opened = OPENERS.test(tokens[gi]);
  const args0 = tokens.slice(gi + 1);
  if (opened && args0.length) args0[args0.length - 1] = args0[args0.length - 1].replace(CLOSERS, '');
  let i = 0;
  let hasGlobal = false;
  while (i < args0.length && args0[i].startsWith('-')) {
    hasGlobal = true;
    i += ['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env'].includes(args0[i]) ? 2 : 1;
  }
  const sub = args0[i];
  const args = args0.slice(i + 1);
  if (sub === undefined) return;
  if (!KNOWN_SUBS.has(sub)) deny(`git ${sub} is not on the guard's allow-list (aliases and index plumbing are denied).`);
  if (hasGlobal && !READ_ONLY_SUBS.has(sub)) deny('git global options (-c, -C, --git-dir, --work-tree, ...) are denied.');
  if (sub === 'config' && args.some((a) => DANGEROUS_CONFIG.test(a))) {
    deny('git config alias.*, core.worktree, core.hooksPath and include.* may not be set.');
  }
  if (sub === 'add' || sub === 'stage' || sub === 'commit') {
    if (ctx.cwd && (inside(ctx.cwd, dataRoot()) || !inside(ctx.cwd, repoRoot()))) {
      deny('staging or committing is only allowed from inside the repo and outside the data root.');
    }
  }
  if (sub === 'add') {
    const bad =
      ctx.cdSeen || ctx.xargs ||
      args.some((a) => (a.startsWith('-') ? !SAFE_ADD_FLAGS.has(a) : a !== '--' && !pathspecOk(a)));
    if (bad) deny('git add is only allowed for explicit, plain repo paths outside data/ (no -A, ., globs, variables, cd or -C).');
  } else if (sub === 'commit') {
    if (args.some((a) => a === '--all' || a === '--include' || /^-[a-zA-Z]*[ai][a-zA-Z]*$/.test(a))) {
      deny('git commit -a/--include could stage data/. Stage explicit non-data paths instead.');
    }
  }
}

// The Bash checks protect this repo and the data root. An installed plugin's hook runs in every session, so in
// the user's other projects they apply only to a command that names the data root. A command run from the repo,
// from inside the data root or from a folder that contains it is always checked, and so is one with no cwd.
function reachesBragstash(command, cwd) {
  if (!cwd) return true;
  if (inside(cwd, repoRoot()) || inside(cwd, dataRoot()) || inside(dataRoot(), cwd)) return true;
  return mentionsDataRoot(command);
}

const normalize = (c) => c.replace(/["'\\]/g, '').replace(/\s+/g, ' ').trim();

// Can this path segment (possibly a glob: * ? [..]) match the literal word?
const globMatches = (seg, word) => {
  if (seg.toLowerCase() === word) return true;
  if (!/[*?[]/.test(seg)) return false;
  try {
    const re = seg.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp(`^${re}$`, 'i').test(word);
  } catch { return true; }
};

// Any `cd`/`pushd` target with a `data` segment (or a glob that can match it) at any position, or
// starting with `~`, is denied. Chained relative cds (`cd src && cd ../data`) are covered because
// the segment test does not depend on the starting directory.
function checkCd(tokens, cwd) {
  tokens.forEach((raw, idx) => {
    const tok = raw.replace(OPENERS, '');
    if (tok !== 'cd' && tok !== 'pushd') return;
    const target = tokens.slice(idx + 1).find((t) => !t.startsWith('-'));
    if (target === undefined) return;
    const t = target.replace(CLOSERS, '').replace(/\\/g, '/');
    const name = hiddenRootName();
    if (t.startsWith('~') || t.split('/').some((seg) => globMatches(seg, 'data') || (name !== null && globMatches(seg, name))) || relToData(t, cwd) !== null || relToData(t, repoRoot()) !== null) {
      deny('cd/pushd into the data directory is denied.');
    }
  });
}

// A token with a segment that can match `data` followed by one that can match `evidence`. A leading
// redirection (`>`, `>>`, `2>`, `<`, `&>`, `>|`) glued to the path is stripped, and empty and `.` segments are
// dropped, so `>d?ta//e*/y` and `d?ta/./e*/y` are seen as adjacent.
const REDIRECTION = /^(?:&>+|\d*[<>]+\|?)/;
function globbedEvidence(text) {
  return text.split(' ').some((tok) => {
    const segs = tok.replace(REDIRECTION, '').split(/[/\\]/).filter((seg) => seg !== '' && seg !== '.');
    const roots = ['data', hiddenRootName()].filter(Boolean);
    return segs.some((seg, i) => i + 1 < segs.length && roots.some((r) => globMatches(seg, r)) && globMatches(segs[i + 1], 'evidence'));
  });
}

function checkBash(input, cwd) {
  const command = input.command;
  if (typeof command !== 'string') return;
  if (!reachesBragstash(command, cwd)) return;
  const normalized = normalize(command);

  // Shell writes into evidence/ are denied; only the plain ingest command may mention it.
  // The script path may be quoted (the skills run `node "${CLAUDE_PLUGIN_ROOT}/scripts/ingest.mjs"`), but never with
  // `$` or a backtick inside, which would run a command substitution. The batch path may be quoted the same way,
  // and may hold `~` (a Windows 8.3 short name such as RUNNER~1; in a shell, `~` only expands to a home folder).
  const INGEST = /^\s*(?:\S*node(?:\.exe)?\s+)?(?:"[^"$`]*scripts\/ingest\.mjs"|\S*scripts\/ingest\.mjs)\s+(?:"[^"$`]+"|[\w./:~-]+)\s*$/i;
  const isIngest = INGEST.test(command.replace(/\\/g, '/'));
  if (!isIngest) {
    const stripped = command.replace(/["'\\]/g, '').toLowerCase();
    const evidenceAbs = resolve(dataRoot(), 'evidence').replace(/\\/g, '/').toLowerCase();
    if (
      ((stripped.includes('data') || mentionsDataRoot(command)) && stripped.includes('evidence')) ||
      /data[^\s/]*\/[^\s/]*[*?[]/.test(stripped) ||
      command.replace(/\\/g, '/').toLowerCase().includes(evidenceAbs) ||
      (cwd && inside(cwd, resolve(dataRoot(), 'evidence')))
    ) {
      deny('data/evidence/ is written only by scripts/ingest.mjs.');
    }
    if (globbedEvidence(normalized) || globbedEvidence(command.replace(/["']/g, '').replace(/\s+/g, ' '))) {
      deny('data/evidence/ is written only by scripts/ingest.mjs (globbed path).');
    }
  }
  if (/\bGIT_(?:DIR|WORK_TREE|INDEX_FILE|CONFIG\w*)\s*=/.test(normalized)) {
    deny('setting GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE or GIT_CONFIG* is denied.');
  }

  const ctx = { cdSeen: false, xargs: /\bxargs\b/.test(normalized), cwd };
  for (const form of new Set([normalized, command])) {
    for (const tokens of splitSegments(form)) {
      checkCd(tokens, cwd);
      tokens.forEach((raw, idx) => {
        const tok = raw.replace(OPENERS, '');
        if (tok === 'cd' || tok === 'pushd') ctx.cdSeen = true;
        if (['git', 'git.exe'].includes(gitBasename(tok))) checkGit(tokens, idx, ctx);
      });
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
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(payload?.tool_name)) await checkWrite(input, payload.cwd);
  else if (payload?.tool_name === 'Bash') checkBash(input, payload.cwd);
}

try {
  await main();
} catch (err) {
  process.stderr.write(`bragstash guard: warning: internal error (${err?.message ?? err}), allowing\n`);
}
