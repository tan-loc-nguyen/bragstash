import { describe, it, expect } from 'vitest';
import { parseStream } from '../../scripts/lib/stream-parse.mjs';

const events = [
  { type: 'system', subtype: 'hook_started', hook_name: 'SessionStart' },
  { type: 'system', subtype: 'hook_response', hook_name: 'SessionStart', outcome: 'success' },
  {
    type: 'system', subtype: 'init', permissionMode: 'dontAsk', tools: ['Bash', 'Edit'],
    mcp_servers: [{ name: 'claude.ai Google Drive', status: 'connected' }, { name: 'leetcode', status: 'failed' }],
  },
  { type: 'assistant', message: { content: [{ type: 'text', text: 'collecting' }] } },
  {
    type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.12,
    permission_denials: [{ tool_name: 'Write', tool_input: { file_path: 'x' } }, { tool_name: 'Bash' }],
  },
];
const lines = events.map((e) => JSON.stringify(e));

describe('parseStream', () => {
  it('returns servers, result and denials', () => {
    expect(parseStream(lines)).toEqual({
      servers: [{ name: 'claude.ai Google Drive', status: 'connected' }, { name: 'leetcode', status: 'failed' }],
      result: { subtype: 'success', is_error: false },
      denials: ['Write', 'Bash'],
    });
  });
  it('ignores blank and malformed lines and accepts a raw string', () => {
    const text = ['', 'not json', ...lines].join('\r\n');
    expect(parseStream(text.split(/\r?\n/)).servers).toHaveLength(2);
  });
  it('returns a null result when the run never finished', () => {
    expect(parseStream(lines.slice(0, 3))).toMatchObject({ result: null, denials: [] });
  });
  it('handles an empty stream', () => {
    expect(parseStream([])).toEqual({ servers: [], result: null, denials: [] });
  });
});
