import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { buildClaudeArgs, inboxRule } from '../../scripts/lib/claude-args.mjs';

const headless = {
  claude_path: '/usr/local/bin/claude', node_path: '/usr/local/bin/node',
  allowed_tools: ['mcp__github__list_pull_requests'], disallowed_tools: ['mcp__leetcode'],
  mapped_servers: [{ source: 'github', server: 'github-mcp' }], cadence: 'daily',
};
const repo = '/Users/First Last/bragstash';
const after = (args, flag) => {
  const i = args.indexOf(flag);
  const out = [];
  for (let j = i + 1; j < args.length && !args[j].startsWith('--'); j++) out.push(args[j]);
  return out;
};

describe('buildClaudeArgs', () => {
  const args = buildClaudeArgs(headless, repo, { dataRoot: path.join(repo, 'data') });
  it('runs the scheduled collect prompt', () => {
    expect(args.slice(0, 2)).toEqual(['-p', '/bragstash:collect --scheduled']);
  });
  it('passes the plugin dir, stream output and no prompts', () => {
    expect(after(args, '--plugin-dir')).toEqual([repo]);
    expect(after(args, '--output-format')).toEqual(['stream-json']);
    expect(args).toContain('--verbose');
    expect(after(args, '--permission-prompts')).toEqual(['none']);
  });
  it('includes --permission-mode dontAsk', () => {
    expect(after(args, '--permission-mode')).toEqual(['dontAsk']);
  });
  it('never includes --bare, --setting-sources or --strict-mcp-config', () => {
    for (const bad of ['--bare', '--setting-sources', '--strict-mcp-config']) expect(args).not.toContain(bad);
  });
  it('allowed tools include the inbox rule, ingest, cursor, runs and headless tools', () => {
    const allowed = after(args, '--allowedTools');
    expect(allowed).toContain('Edit(./data/inbox/**)');
    // Exactly the form the skills write: node "${CLAUDE_PLUGIN_ROOT}/scripts/<name>.mjs", with the plugin dir filled in.
    expect(allowed).toContain('Bash(node "/Users/First Last/bragstash/scripts/ingest.mjs" *)');
    expect(allowed).toContain('Bash(node "/Users/First Last/bragstash/scripts/cursor.mjs" *)');
    expect(allowed).toContain('Bash(node "/Users/First Last/bragstash/scripts/runs.mjs" *)');
    expect(allowed.filter((a) => a.includes('node scripts/'))).toEqual([]);
    expect(allowed).toContain('mcp__github__list_pull_requests');
  });
  it('disallows the headless disallowed tools', () => {
    expect(after(args, '--disallowedTools')).toEqual(['mcp__leetcode']);
  });
  it('omits --disallowedTools when there are none', () => {
    expect(buildClaudeArgs({ ...headless, disallowed_tools: [] }, repo, { dataRoot: path.join(repo, 'data') })).not.toContain('--disallowedTools');
  });
});

describe('default dataRoot', () => {
  it('works with the two-argument call', () => {
    expect(() => buildClaudeArgs(headless, repo)).not.toThrow();
  });
});

describe('inboxRule', () => {
  it('is relative when the data root is inside the repo', () => {
    expect(inboxRule('/r/repo', '/r/repo/data')).toBe('Edit(./data/inbox/**)');
  });
  it('is absolute with // when the data root is outside the repo', () => {
    expect(inboxRule('/r/repo', '/home/me/stash')).toBe('Edit(//home/me/stash/inbox/**)');
  });
});
