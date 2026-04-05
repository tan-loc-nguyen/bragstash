import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { checkDraft } from '../../scripts/lib/output-checks.mjs';
import { loadTemplate } from '../../scripts/lib/config.mjs';
import { splitExternal } from '../../scripts/lib/split-external.mjs';
import { makeHome, readEvidence, EXAMPLES, ROOT, TYPES } from './helpers.mjs';
import { load as yamlLoad } from 'js-yaml';

const records = readEvidence();
const byId = new Map(records.map((r) => [r.id, r]));
const profile = yamlLoad(fs.readFileSync(path.join(EXAMPLES, 'profile.yml'), 'utf8'));
const clean = async (text) => ({ redacted: text, findings: [], unredactable: false });
const deps = { profile, resolveId: async (id) => byId.get(id) ?? null, scanText: clean };

const internal = { name: 'digest', audience_scope: 'internal', sections: ['Summary'] };
const external = { name: 'resume-bullets', audience_scope: 'external', sections: ['Bullets'] };
const OK = 'github:northwind/pricing-api#412';

const rules = (res) => res.problems.map((p) => p.rule);

describe('checkDraft', () => {
  it('passes a cited, clean draft', async () => {
    const res = await checkDraft(`# Digest\n\n## Summary\n\n- Built the quote contract. [[ev:${OK}]]\n`, internal, deps);
    expect(res).toEqual({ pass: true, problems: [] });
  });

  it('flags an uncited bullet and reports its line', async () => {
    const res = await checkDraft(`## Summary\n\n- Built the quote contract. [[ev:${OK}]]\n- Did something with no source.\n`, internal, deps);
    expect(res.pass).toBe(false);
    expect(res.problems).toEqual([expect.objectContaining({ rule: 'citation', line: 4 })]);
  });

  it('flags an uncited paragraph but accepts a citation anywhere in a wrapped item', async () => {
    const wrapped = `## Summary\n\n- A long bullet that wraps\n  onto a second line. [[ev:${OK}]]\n`;
    expect((await checkDraft(wrapped, internal, deps)).pass).toBe(true);
    expect(rules(await checkDraft('## Summary\n\nA paragraph with no citation.\n', internal, deps))).toEqual(['citation']);
  });

  it('flags an unknown evidence id', async () => {
    const res = await checkDraft('## Summary\n\n- Claim. [[ev:github:nope/none#1]]\n', internal, deps);
    expect(rules(res)).toEqual(['citation']);
    expect(res.problems[0].message).toContain('github:nope/none#1');
  });

  it('does not require citations in the unsupported section', async () => {
    const md = `## Summary\n\n- Claim. [[ev:${OK}]]\n\n## Unsupported or conflicting evidence\n\n- The latency target was not met, no record says why.\n`;
    expect((await checkDraft(md, internal, deps)).pass).toBe(true);
  });

  it('flags a banned phrase', async () => {
    const res = await checkDraft(`## Summary\n\n- Leveraged the cache to cut spend. [[ev:${OK}]]\n`, internal, deps);
    expect(rules(res)).toEqual(['banned-phrase']);
  });

  it('flags a volume metric', async () => {
    const res = await checkDraft(`## Summary\n\n- Shipped it in a single 4,210-line PR. [[ev:${OK}]]\n`, internal, deps);
    expect(rules(res)).toEqual(['volume-metric']);
  });

  it('ignores digits inside citation ids when looking for volume metrics', async () => {
    const res = await checkDraft('## Summary\n\n- Claim. [[ev:github:northwind/web-app#2210]]\n', internal, deps);
    expect(res.pass).toBe(true);
  });

  it('flags a secret using the injected scanner', async () => {
    const scanText = async (t) => ({ redacted: t, findings: t.includes('AKIA') ? [{ rule: 'aws', start: t.indexOf('AKIA'), end: t.indexOf('AKIA') + 4 }] : [], unredactable: false });
    const res = await checkDraft(`## Summary\n\n- Key AKIA in text. [[ev:${OK}]]\n`, internal, { ...deps, scanText });
    expect(rules(res)).toEqual(['secret']);
    expect(res.problems[0].line).toBe(3);
  });

  it('flags missing required sections', async () => {
    const res = await checkDraft(`## Summary\n\n- Claim. [[ev:${OK}]]\n`, { ...internal, sections: ['Summary', 'Praise received'] }, deps);
    expect(rules(res)).toEqual(['sections']);
    expect(res.problems[0].message).toContain('Praise received');
  });

  it('flags a confidential term, domain and evidence URL in an external draft', async () => {
    const t = async (line) => rules(await checkDraft(`## Bullets\n\n- ${line} [[ev:${OK}]]\n`, external, deps));
    expect(await t('Rebuilt pricing for Project Falcon.')).toEqual(['external']);
    expect(await t('Documented at wiki.northwind.internal.')).toEqual(['external']);
    expect(await t(`See ${byId.get(OK).url} for details.`)).toEqual(['external']);
    expect(await t('Cut third-party spend to zero.')).toEqual([]);
  });

  it('flags a URL of an uncited record via evidenceUrls', async () => {
    const url = byId.get('github:northwind/web-app#2210').url;
    const res = await checkDraft(`## Bullets\n\n- See ${url}. [[ev:${OK}]]\n`, external, { ...deps, evidenceUrls: [url] });
    expect(rules(res)).toEqual(['external']);
  });

  it('does not apply external rules to internal drafts', async () => {
    const res = await checkDraft(`## Summary\n\n- Rebuilt pricing for Project Falcon. [[ev:${OK}]]\n`, internal, deps);
    expect(res.pass).toBe(true);
  });
});

describe('golden examples', () => {
  for (const type of TYPES) {
    it(`examples/outputs/${type}.md passes checkDraft`, async () => {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bragstash-p3-g-'));
      const prev = process.env.BRAGSTASH_HOME;
      process.env.BRAGSTASH_HOME = home;
      try {
        const { meta } = await loadTemplate(type);
        const md = fs.readFileSync(path.join(EXAMPLES, 'outputs', `${type}.md`), 'utf8');
        const res = await checkDraft(md, meta, { ...deps, evidenceUrls: records.map((r) => r.url).filter(Boolean) });
        expect(res.problems).toEqual([]);
        expect(res.pass).toBe(true);
        if (meta.audience_scope === 'external') {
          const { document } = splitExternal(md);
          expect(document).not.toMatch(/https?:\/\//);
          expect(document).not.toContain('[[ev:');
        }
      } finally {
        if (prev === undefined) delete process.env.BRAGSTASH_HOME;
        else process.env.BRAGSTASH_HOME = prev;
      }
    });
  }
});

describe('check-output.mjs CLI', () => {
  let home;
  beforeAll(() => { home = makeHome(); });
  afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

  const run = (args) => {
    try {
      return { code: 0, out: execFileSync('node', [path.join(ROOT, 'scripts', 'check-output.mjs'), ...args], { env: { ...process.env, BRAGSTASH_HOME: home }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
    } catch (e) {
      return { code: e.status, out: e.stdout };
    }
  };
  const draft = (name) => path.join(EXAMPLES, 'outputs', `${name}.md`);

  it('exits 0 and saves an internal document on pass', () => {
    const { code, out } = run([draft('digest'), '--type', 'digest', '--save']);
    expect(code).toBe(0);
    const res = JSON.parse(out);
    expect(res.pass).toBe(true);
    expect(res.saved.document).toMatch(/output[\\/]digest-\d{4}-\d{2}-\d{2}\.md$/);
    expect(res.saved.appendix).toBeUndefined();
    expect(fs.existsSync(res.saved.document)).toBe(true);
  });

  it('saves an external document without citations plus a private appendix', () => {
    const { code, out } = run([draft('resume-bullets'), '--type', 'resume-bullets', '--save']);
    expect(code).toBe(0);
    const res = JSON.parse(out);
    const doc = fs.readFileSync(res.saved.document, 'utf8');
    expect(doc).not.toContain('[[ev:');
    expect(doc).not.toMatch(/https?:\/\//);
    expect(res.saved.appendix).toMatch(/resume-bullets-\d{4}-\d{2}-\d{2}-appendix\.md$/);
    expect(fs.readFileSync(res.saved.appendix, 'utf8')).toContain('github:northwind/pricing-api#412');
  });

  it('exits 1 on a failed check and saves nothing without --force', () => {
    const bad = path.join(home, 'bad.md');
    fs.writeFileSync(bad, '## Summary\n\n- Uncited claim.\n');
    const { code, out } = run([bad, '--type', 'self-review', '--save']);
    expect(code).toBe(1);
    const res = JSON.parse(out);
    expect(res.pass).toBe(false);
    expect(res.saved).toBeUndefined();
    expect(fs.existsSync(path.join(home, 'output', `self-review-${new Date().toISOString().slice(0, 10)}.md`))).toBe(false);
  });

  it('--save --force writes the document with a Problems block on fail', () => {
    const bad = path.join(home, 'bad2.md');
    fs.writeFileSync(bad, '## Summary\n\n- Uncited claim.\n');
    const { code, out } = run([bad, '--type', 'self-review', '--save', '--force']);
    expect(code).toBe(1);
    const res = JSON.parse(out);
    const text = fs.readFileSync(res.saved.document, 'utf8');
    expect(text.startsWith('> Problems:')).toBe(true);
    expect(text).toContain('citation');
  });

  it('exits 2 on bad arguments', () => {
    expect(run([]).code).toBe(2);
    expect(run([draft('digest')]).code).toBe(2);
    expect(run([draft('digest'), '--type', 'nope']).code).toBe(2);
    expect(run([path.join(home, 'missing.md'), '--type', 'digest']).code).toBe(2);
  });
});
