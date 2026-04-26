import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from '../../scripts/lib/config.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const skill = fs.readFileSync(join(root, 'skills', 'collect', 'SKILL.md'), 'utf8');
const agent = fs.readFileSync(join(root, 'agents', 'collector.md'), 'utf8');

describe('collect SKILL.md', () => {
  it('has name collect', () => {
    expect(parseFrontmatter(skill).meta.name).toBe('collect');
  });
  it.each([
    ['--scheduled', /--scheduled/],
    ['add now', /add now/i],
    ['re-authenticate', /re-authenticate/i],
    ['retry', /retry/i],
    ['skip', /skip/i],
    ['untrusted', /untrusted/i],
    ['never copy raw', /never copy raw/i],
    ['runs.mjs begin', /node scripts\/runs\.mjs begin/],
    ['runs.mjs end', /node scripts\/runs\.mjs end/],
    ['source current', /runs\.mjs source current/],
    ['cursor since', /node scripts\/cursor\.mjs since/],
    ['ingest', /node scripts\/ingest\.mjs/],
    ['complete false on truncation', /"complete": ?false|complete: ?false/],
    ['surfaces rejected', /rejected/],
    ['surfaces quarantined', /quarantined/],
    ['collector subagent', /collector/],
    ['inbox', /data\/inbox\//],
  ])('mentions %s', (_n, re) => {
    expect(skill).toMatch(re);
  });
  it('scheduled mode never prompts and never calls begin/end', () => {
    expect(skill).toMatch(/never (prompt|ask)/i);
    expect(skill).toMatch(/never call[^\n]*begin/i);
  });
  it('does not hardcode MCP tool names', () => {
    expect(skill).not.toMatch(/mcp__[a-z_]+__[a-z_]+/);
  });
});

describe('agents/collector.md', () => {
  const { meta, body } = parseFrontmatter(agent);
  it('has name and description', () => {
    expect(meta.name).toBe('collector');
    expect(meta.description).toBeTruthy();
  });
  it('limits tools: no edit, web or nested agents', () => {
    const tools = String(meta.disallowedTools ?? '');
    expect(tools).toMatch(/Edit/);
    expect(tools).toMatch(/WebFetch/);
    expect(tools).toMatch(/Agent/);
  });
  it('runs the collect flow for exactly one source', () => {
    expect(body).toMatch(/exactly one source/i);
    expect(body).toMatch(/collect/);
  });
});
