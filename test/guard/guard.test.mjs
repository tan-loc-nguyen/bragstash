import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'guard.mjs');
let home;
beforeAll(async () => { home = await mkdtemp(join(tmpdir(), 'bragstash-guard-')); });
afterAll(async () => { await rm(home, { recursive: true, force: true }); });

function run(input, raw) {
  return spawnSync(process.execPath, [guard], {
    input: raw ?? JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, BRAGSTASH_HOME: home },
  });
}
const token = () => 'gh' + 'p_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';

describe('guard Write/Edit', () => {
  it('denies writes under evidence/', () => {
    const r = run({ tool_name: 'Write', tool_input: { file_path: join(home, 'evidence', 'x.json'), content: '{}' } });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/evidence/);
  });
  it('denies Edit under evidence/', () => {
    const r = run({ tool_name: 'Edit', tool_input: { file_path: join(home, 'evidence', 'github', 'x.json'), new_string: 'a' } });
    expect(r.status).toBe(2);
  });
  it('allows clean inbox writes', () => {
    const r = run({ tool_name: 'Write', tool_input: { file_path: join(home, 'inbox', 'b.json'), content: '{"ok":true}' } });
    expect(r.status).toBe(0);
  });
  it('denies a secret in content under data/ without echoing it', () => {
    const r = run({ tool_name: 'Write', tool_input: { file_path: join(home, 'inbox', 'b.json'), content: `{"s":"${token()}"}` } });
    expect(r.status).toBe(2);
    expect(r.stderr).not.toContain(token());
  });
  it('denies a secret in an Edit new_string', () => {
    const r = run({ tool_name: 'Edit', tool_input: { file_path: join(home, 'inbox', 'b.json'), new_string: token() } });
    expect(r.status).toBe(2);
  });
  it('ignores writes outside the data root', () => {
    const r = run({ tool_name: 'Write', tool_input: { file_path: join(tmpdir(), 'elsewhere.txt'), content: token() } });
    expect(r.status).toBe(0);
  });
});

describe('guard Bash', () => {
  const bash = (command) => run({ tool_name: 'Bash', tool_input: { command } }).status;
  it.each(['git add .', 'git add -A', 'git add --all', 'git add data/', 'git add -f data/evidence/x.json', 'git stage .', 'git commit -am "x"', 'git commit -a -m x', 'cd repo && git add .'])(
    'denies %s', (c) => expect(bash(c)).toBe(2));
  it.each([
    'git -C . add .', 'git -c core.x=1 add -A', 'git add ./', 'git add data*', 'git add d*', 'git add a/..',
    'bash -c "git add ."', "sh -c 'git add -A'", 'zsh -c "echo hi; git stage ."', 'echo x | git add .',
    'git --git-dir=.git add .', 'git --work-tree . add .', 'git add ./data', 'git add :/', 'git add "d?ta"',
  ])('denies bypass form %s', (c) => expect(bash(c)).toBe(2));
  it.each(['bash -c "git add src/a.mjs"', 'git add ./src/a.mjs'])(
    'allows %s', (c) => expect(bash(c)).toBe(0));
  it.each([
    '/usr/bin/git add .', 'git add $(pwd)', 'git add $PWD', 'git add "$d"', 'git add ~/x', 'git -C data add x',
    'cd data && git add x', 'git add DATA/x', 'git add ../bragstash/data', "git add 'da'ta", 'git add --pathspec-from-file=l',
    'git ls-files | xargs git add', 'git add -u', 'git add `pwd`', 'git.exe add -A', 'git --git-dir=x add y', 'git commit --include a',
    'pushd data; git add x', 'git add /abs/path', 'find . -exec git add {} \\;',
  ])('denies allow-list violation %s', (c) => expect(bash(c)).toBe(2));
  it.each(['git add test/x.test.mjs docs/y.md', 'git commit -m "msg"', '/usr/bin/git add src/a.mjs', 'git add -f src/a.mjs'])(
    'allows %s', (c) => expect(bash(c)).toBe(0));
  it.each(['echo x > data/evidence/y', 'cp a data/evidence/', 'echo x > DATA/Evidence/y', 'tee data\\evidence\\y'])(
    'denies shell reference to evidence: %s', (c) => expect(bash(c)).toBe(2));
  it('denies an absolute evidence path under the data root', () => expect(bash(`echo x > ${join(home, 'evidence', 'y')}`)).toBe(2));
  it('allows the ingest command', () => {
    expect(bash('node scripts/ingest.mjs data/inbox/b.json')).toBe(0);
    expect(bash('/usr/local/bin/node /repo/scripts/ingest.mjs /tmp/h/inbox/b.json')).toBe(0);
  });
  it.each(['git add src/a.mjs', 'git add src/data/x.mjs', 'git commit -m "add data docs"', 'git status', 'ls data'])(
    'allows %s', (c) => expect(bash(c)).toBe(0));
});

describe('guard Bash round 3', () => {
  const repo = join(dirname(guard), '..');
  const bashIn = (command, cwd) => run({ tool_name: 'Bash', tool_input: { command }, ...(cwd ? { cwd } : {}) }).status;
  it.each([
    'GIT_WORK_TREE=data git add x', 'GIT_DIR=x git status', 'FOO=1 git add src/a.mjs', 'env X=1 git add src/a.mjs',
    'export GIT_INDEX_FILE=/tmp/i; git status', 'export GIT_CONFIG_COUNT=1', 'GIT_CONFIG_GLOBAL=x git log',
    'git -c core.x=1 add src/a.mjs', 'git -c alias.ad=add ad x',
    'git config alias.ad add', 'git config core.worktree data', 'git config --local core.hooksPath x', 'git config include.path x',
    'git ad x', 'git update-index --add data/x', 'git apply p.diff', 'git read-tree HEAD', 'git checkout-index -a', 'git mv a b',
    'echo > data/evi"dence"/x', "echo > data/evi\\dence/x", 'mv x data/ev*/', 'cd data && echo > evidence/x', 'echo > data/e?idence/x',
  ])('denies %s', (c) => expect(bashIn(c)).toBe(2));
  it.each(['git add src/a.mjs', 'git commit -m "msg"', 'git status', 'git diff', 'git log', 'git config user.name x', 'git ls-files'])(
    'allows %s', (c) => expect(bashIn(c, repo)).toBe(0));
  it('denies staging or committing when cwd is inside the data root or outside the repo', () => {
    expect(bashIn('git add src/a.mjs', home)).toBe(2);
    expect(bashIn('git add src/a.mjs', join(home, 'inbox'))).toBe(2);
    expect(bashIn('git commit -m x', home)).toBe(2);
    expect(bashIn('git add src/a.mjs', tmpdir())).toBe(2);
    expect(bashIn('git status', home)).toBe(0);
  });
  it('denies non-ingest commands when cwd is inside evidence/, allows ingest', () => {
    const cwd = join(home, 'evidence', 'github');
    expect(bashIn('echo hi', cwd)).toBe(2);
    expect(bashIn('node scripts/ingest.mjs ../../inbox/b.json', cwd)).toBe(0);
  });
});

describe('guard MultiEdit and NotebookEdit', () => {
  it('denies MultiEdit under evidence/', () => {
    expect(run({ tool_name: 'MultiEdit', tool_input: { file_path: join(home, 'evidence', 'x.json'), edits: [{ new_string: 'a' }] } }).status).toBe(2);
  });
  it('denies a secret in any MultiEdit edit', () => {
    const edits = [{ new_string: 'fine' }, { new_string: token() }];
    expect(run({ tool_name: 'MultiEdit', tool_input: { file_path: join(home, 'inbox', 'b.json'), edits } }).status).toBe(2);
  });
  it('allows clean MultiEdit', () => {
    expect(run({ tool_name: 'MultiEdit', tool_input: { file_path: join(home, 'inbox', 'b.json'), edits: [{ new_string: 'ok' }] } }).status).toBe(0);
  });
  it('denies a secret in NotebookEdit new_source and a notebook under evidence/', () => {
    expect(run({ tool_name: 'NotebookEdit', tool_input: { notebook_path: join(home, 'inbox', 'n.ipynb'), new_source: token() } }).status).toBe(2);
    expect(run({ tool_name: 'NotebookEdit', tool_input: { notebook_path: join(home, 'evidence', 'n.ipynb'), new_source: 'x' } }).status).toBe(2);
  });
});

describe('guard robustness', () => {
  it('exits 0 with a warning on malformed stdin', () => {
    const r = run(null, '{not json');
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/warn/i);
  });
  it('exits 0 on empty stdin and unknown tools', () => {
    expect(run(null, '').status).toBe(0);
    expect(run({ tool_name: 'Read', tool_input: { file_path: join(home, 'evidence', 'x') } }).status).toBe(0);
  });
});

describe('guard Bash round 4 (normalize before checks)', () => {
  const bash = (command) => run({ tool_name: 'Bash', tool_input: { command } }).status;
  it.each([
    'GIT_WORK""_TREE=data git add x', '"GIT_WORK_TREE"=data git add x', 'export GIT_WORK""_TREE=data; git add x',
    'git config "alias.x" "!git add -A"', "git config 'core.worktree' /x", 'git config --replace-all "core.hooksPath" /x',
    '"git" add -A', "'git' add -A", 'g""it add -A', 'git "add" -A', 'git ad"d" .',
    'cd data && echo > e*/x', 'cd data; echo > ev?dence/x', 'cd data && echo > [e]vidence/x', 'cd data && tee e*/y',
    'cd data && cd e* && echo > x', 'cd "data" && ls', "cd 'Data/' && ls", 'cd ./data/inbox', 'pushd data', 'cd d"ata"',
    'ls && cd d\\ata',
  ])('denies %s', (c) => expect(bash(c)).toBe(2));
  it('denies cd to an absolute path inside the data root', () => expect(bash(`cd ${join(home, 'inbox')}`)).toBe(2));
  it.each([
    'git add src/a.mjs', 'git add test/x.test.mjs docs/y.md', 'git commit -m "msg"', 'git commit -m "fix it\'s quoted"',
    'git status', 'git diff', 'git log', 'git rm --cached src/a.mjs', 'node scripts/ingest.mjs data/inbox/b.json',
    'cd src && ls', 'cd /tmp',
  ])('allows %s', (c) => expect(bash(c)).toBe(0));
});

describe('guard Bash round 5 (cd segments, globbed data paths)', () => {
  const bash = (command) => run({ tool_name: 'Bash', tool_input: { command } }).status;
  it.each([
    'cd src && cd ../data && echo > e*/x', 'cd src && cd ../data', 'cd scripts; cd ../data; tee e*/y',
    'cd ../Data', 'cd a/DATA/b', 'cd src/d?ta', 'cd ~', 'cd ~/x', 'pushd ../data', 'cd src && cd ../[d]ata',
    'echo x > d?ta/e*/y', 'echo x > d*/ev?dence/y', 'tee [d]ata/[e]vidence/z', 'echo x > d?ta\\e*\\y', 'cp a "d?ta/e*/"',
  ])('denies %s', (c) => expect(bash(c)).toBe(2));
  it.each([
    'cd src && cd .. && ls', 'cd /tmp', 'cd $HOME', 'cd src && ls', 'ls data/inbox', 'node scripts/ingest.mjs data/inbox/b.json',
    'git add src/a.mjs', 'git commit -m "msg"',
  ])('allows %s', (c) => expect(bash(c)).toBe(0));
});
