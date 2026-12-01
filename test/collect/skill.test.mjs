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
    ['runs.mjs begin', /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/runs\.mjs" begin/],
    ['runs.mjs end', /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/runs\.mjs" end/],
    ['source current', /runs\.mjs" source current/],
    ['cursor since', /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/cursor\.mjs" since/],
    ['ingest', /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/ingest\.mjs"/],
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
  it('backfills oldest-first, window by window', () => {
    // D6: the forward walk is oldest-first. Only the older-range step (b2) walks back from the covered range.
    const forward = skill.replace(/\*\*b2\. Older range\.\*\*[^\n]*/, '');
    expect(forward).not.toBe(skill);
    expect(forward).toMatch(/oldest[- ]first/i);
    expect(forward).not.toMatch(/newest[- ]first|newest window/i);
    expect(skill).not.toMatch(/checkpoint/i);
  });
  it('runs preflight for every source before dispatching collectors', () => {
    expect(skill).toMatch(/preflight[^\n]*before[^\n]*dispatch/i);
    expect(skill).toMatch(/NEEDS_USER/);
  });
  it('scheduled column of the preflight table never asks, prompts or confirms', () => {
    const rows = skill.split('\n').filter((l) => /^\| (Connector missing|Connector needs|Permission blocked|Rate limited)/.test(l));
    expect(rows.length).toBe(4);
    for (const r of rows) expect(r.split('|')[3]).not.toMatch(/\b(ask|prompt|confirm)/i);
  });
  it('defines title, praise quote, batch name and missing-profile behaviour', () => {
    expect(skill).toMatch(/title[^\n]*300[^\n]*never[^\n]*(body|message|comment)/i);
    expect(skill).toMatch(/single sentence/i);
    expect(skill).toMatch(/<window-from>/);
    expect(skill).toMatch(/\[\^a-z0-9\]\+/);
    expect(skill).toMatch(/source current runner --status failed --error "not set up"/);
    expect(skill).toMatch(/scrubbed summary[^\n]*inbox\/done/i);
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
  it('never prompts and hands back NEEDS_USER', () => {
    expect(body).toMatch(/NEEDS_USER source=<name> reason=<auth\|blocked\|missing\|rate-limit> detail=<short>/);
    expect(body).not.toMatch(/\b(ask the user|prompt the user|add now|re-authenticate)\b/i);
  });
  it('runs the collect flow for exactly one source', () => {
    expect(body).toMatch(/exactly one source/i);
    expect(body).toMatch(/collect/);
  });
});
