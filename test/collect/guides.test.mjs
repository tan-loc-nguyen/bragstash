import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = join(root, 'skills', 'collect', 'sources');
const FAMILIES = ['github', 'slack', 'atlassian', 'linear', 'notion', 'google-drive', 'figma', 'generic'];
const HEADINGS = ['Find my activity', 'Caps and windowing', 'Mapping', 'Praise', 'Skip', 'related_keys'];
const read = (f) => fs.readFileSync(join(dir, `${f}.md`), 'utf8');

describe('source guides', () => {
  for (const f of FAMILIES) {
    describe(f, () => {
      it('has the six headed sections', () => {
        const text = read(f);
        for (const h of HEADINGS) expect(text, h).toMatch(new RegExp(`^#{2,3} ${h}\\s*$`, 'm'));
      });
      it('has a mapping table', () => {
        expect(read(f)).toMatch(/\|\s*kind\s*\|/i);
      });
      it('states the query-syntax caveat', () => {
        expect(read(f)).toMatch(/Query syntax is a starting point; verify against your connector's tool descriptions\./);
      });
      it('keeps praise quote to one sentence of at most 300 chars', () => {
        const t = read(f);
        expect(t).toMatch(/single sentence/i);
        expect(t).toMatch(/300/);
      });
      it('never tells the agent to store raw content', () => {
        expect(read(f)).toMatch(/never copy raw|raw content/i);
      });
      it('does not name volume fields as things to record', () => {
        expect(read(f)).not.toMatch(/"(additions|deletions|changed_files|comments_count)"/);
      });
    });
  }

  it('github.md says to use search, not list, for "since"', () => {
    const t = read('github');
    expect(t).toMatch(/search/i);
    expect(t).toMatch(/list[^.\n]*(no|without)[^.\n]*date filter|no date filter/i);
  });
  it('notion.md pages by last-edited time', () => {
    expect(read('notion')).toMatch(/last[- ]edited/i);
  });
  it('slack.md checks what the connector exposes', () => {
    expect(read('slack')).toMatch(/what the (slack )?connector (actually )?exposes/i);
  });
  it('slack.md resolves own handle; atlassian.md has no commentedBy', () => {
    expect(read('slack')).not.toMatch(/from:@me/);
    expect(read('atlassian')).not.toMatch(/commentedBy/);
  });
  it('atlassian.md covers jira and confluence', () => {
    const t = read('atlassian');
    expect(t).toMatch(/jira/i);
    expect(t).toMatch(/confluence/i);
  });
  it('generic.md says the mapping is confirmed once and saved in profile.yml', () => {
    const t = read('generic');
    expect(t).toMatch(/confirm/i);
    expect(t).toMatch(/profile\.yml/);
  });
});

describe('collector-run context never prompts', () => {
  const FORBIDDEN = /ask the user|prompt the user|offers skip|tells the user|confirm the mapping|add now|re-authenticate|is a prompt/i;
  const files = [
    ...fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => join(dir, f)),
    join(root, 'agents', 'collector.md'),
  ];
  for (const f of files) {
    it(`${f.slice(root.length + 1)} has no preflight-only wording`, () => {
      expect(fs.readFileSync(f, 'utf8')).not.toMatch(FORBIDDEN);
    });
  }
  it('github and slack hand back NEEDS_USER', () => {
    expect(read('github')).toMatch(/NEEDS_USER source=github reason=blocked/);
    expect(read('slack')).toMatch(/NEEDS_USER[^\n]*reason=missing/);
  });
  it('generic hands back NEEDS_USER for an unconfirmed mapping', () => {
    expect(read('generic')).toMatch(/NEEDS_USER[^\n]*reason=missing detail=no confirmed mapping/);
  });
  it('notion buckets items into windows and never leaves a gap', () => {
    const t = read('notion');
    expect(t).not.toMatch(/not by a query window/);
    expect(t).toMatch(/bucket/i);
    expect(t).toMatch(/oldest window first/i);
    expect(t).toMatch(/skip items newer than/i);
  });
  it('generic skips items newer than the window end', () => {
    expect(read('generic')).toMatch(/skip items newer than/i);
  });
});
