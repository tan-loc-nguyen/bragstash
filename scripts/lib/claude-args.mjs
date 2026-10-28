import path from 'node:path';
import { dataRoot as defaultDataRoot } from './paths.mjs';

const isOutside = (repo, dataRoot) => {
  const rel = path.relative(repo, dataRoot);
  return rel.startsWith('..') || path.isAbsolute(rel);
};

// Edit rule for the inbox. Relative when the data root is inside the repo, else `//<absolute>`.
export function inboxRule(repo, dataRoot) {
  const rel = path.relative(repo, dataRoot);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    return `Edit(./${[...rel.split(path.sep).filter(Boolean), 'inbox', '**'].join('/')})`;
  }
  let abs = dataRoot.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`);
  if (!abs.startsWith('/')) abs = `/${abs}`;
  return `Edit(/${abs}/inbox/**)`;
}

// Arguments for the scheduled headless run. Always dontAsk: without an explicit mode a headless run
// inherits the user's default (maybe auto), and --allowedTools only adds permissions.
// Never add --bare, --setting-sources or --strict-mcp-config: they drop the claude.ai connectors.
// The prompt comes first because --allowedTools and --disallowedTools are variadic.
export function buildClaudeArgs(headless, repo, { dataRoot = defaultDataRoot() } = {}) {
  const allowed = [
    inboxRule(repo, dataRoot),
    'Bash(node scripts/ingest.mjs *)',
    'Bash(node scripts/cursor.mjs *)',
    'Bash(node scripts/runs.mjs *)',
    ...(headless.allowed_tools ?? []),
  ];
  const denied = headless.disallowed_tools ?? [];
  return [
    '-p', '/bragstash:collect --scheduled',
    '--plugin-dir', repo,
    // A data root outside the repo is not in the session's working tree, so it must be added explicitly.
    ...(isOutside(repo, dataRoot) ? ['--add-dir', dataRoot] : []),
    '--permission-mode', 'dontAsk',
    '--permission-prompts', 'none',
    '--output-format', 'stream-json', '--verbose',
    '--allowedTools', ...allowed,
    ...(denied.length ? ['--disallowedTools', ...denied] : []),
  ];
}
