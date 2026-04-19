import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkDraft } from '../../scripts/lib/output-checks.mjs';
import { clusterRecords } from '../../scripts/lib/cluster.mjs';
import { splitExternal } from '../../scripts/lib/split-external.mjs';
import { selectForType, localDate } from '../../scripts/lib/select-core.mjs';
import { loadTemplate } from '../../scripts/lib/config.mjs';
import { makeHome, readEvidence, EXAMPLES, ROOT } from './helpers.mjs';

const records = readEvidence();
const byId = new Map(records.map((r) => [r.id, r]));
const OK = 'github:northwind/pricing-api#412';
const profile = { confidential_terms: ['Project Falcon', '  '], confidential_domains: ['northwind.internal', ''] };
const deps = { profile, resolveId: async (id) => byId.get(id) ?? null, scanText: async (t) => ({ redacted: t, findings: [], unredactable: false }) };
const internal = { name: 'digest', audience_scope: 'internal', sections: ['Summary'] };
const external = { name: 'resume-bullets', audience_scope: 'external', sections: ['Bullets'] };
const rules = (r) => r.problems.map((p) => p.rule);

describe('citation bypasses', () => {
  it('requires citations in a blockquote claim', async () => {
    const res = await checkDraft('## Summary\n\n> Cut spend to zero.\n', internal, deps);
    expect(rules(res)).toEqual(['citation']);
    const ok = await checkDraft(`## Summary\n\n> Cut spend to zero. [[ev:${OK}]]\n`, internal, deps);
    expect(ok.pass).toBe(true);
  });

  it('exempts only the Problems block that --force writes', async () => {
    const md = `> Problems:\n> - citation (line 3): no evidence citation\n\n## Summary\n\n- Claim. [[ev:${OK}]]\n`;
    expect((await checkDraft(md, internal, deps)).pass).toBe(true);
  });

  it('reports an unclosed code fence as a structure problem', async () => {
    const res = await checkDraft(`## Summary\n\n- Claim. [[ev:${OK}]]\n\n\`\`\`\nuncited content\n`, internal, deps);
    expect(rules(res)).toContain('structure');
    expect(rules(res)).toContain('citation');
  });

  it('does not exempt a closed fence unless the template allows code', async () => {
    const md = `## Summary\n\n- Claim. [[ev:${OK}]]\n\n\`\`\`\nuncited content\n\`\`\`\n`;
    expect(rules(await checkDraft(md, internal, deps))).toEqual(['citation']);
    expect((await checkDraft(md, { ...internal, allow_code: true }, deps)).pass).toBe(true);
  });

  it('scopes uncited sections per template', async () => {
    const md = `## Summary\n\n- Claim. [[ev:${OK}]]\n\n## Concerns raised\n\n- Missed deadlines.\n`;
    expect(rules(await checkDraft(md, internal, deps))).toEqual(['citation']);
    expect((await checkDraft(md, { ...internal, uncited_sections: ['Concerns raised'] }, deps)).pass).toBe(true);
  });

  it('a digest with "## Concerns raised" fails with the real template', async () => {
    const { meta } = await loadTemplate('digest');
    const md = `## Summary\n\n- Claim. [[ev:${OK}]]\n\n## Concerns raised\n\n- Missed deadlines.\n`;
    const res = await checkDraft(md, { ...meta, sections: ['Summary'] }, deps);
    expect(rules(res)).toEqual(['citation']);
  });

  it('keeps Unsupported or conflicting evidence exempt everywhere', async () => {
    const md = `## Summary\n\n- Claim. [[ev:${OK}]]\n\n## Unsupported or conflicting evidence\n\n- Nothing.\n`;
    expect((await checkDraft(md, internal, deps)).pass).toBe(true);
  });
});

describe('external leaks', () => {
  const t = async (line, extra = {}) => rules(await checkDraft(`## Bullets\n\n- ${line} [[ev:${OK}]]\n`, external, { ...deps, ...extra }));

  it('matches confidential terms across separators and the no-separator form', async () => {
    for (const v of ['Project  Falcon', 'ProjectFalcon', 'Project-Falcon', 'project_falcon', 'PROJECT FALCON']) expect(await t(`Built ${v} pricing.`), v).toEqual(['external']);
  });

  it('ignores blank entries', async () => {
    expect(await t('Cut spend to zero.')).toEqual([]);
  });

  it('flags evidence URLs regardless of scheme, www, trailing slash and sub-path', async () => {
    const extra = { evidenceUrls: ['https://github.com/northwind/pricing-api/pull/412'] };
    for (const u of [
      'https://github.com/northwind/pricing-api/pull/412',
      'http://github.com/northwind/pricing-api/pull/412/',
      'github.com/northwind/pricing-api/pull/412',
      'www.github.com/northwind/pricing-api/pull/412',
      'https://github.com/northwind/pricing-api/pull/412/files',
    ]) expect(await t(`See ${u} now.`, extra), u).toEqual(['external']);
    expect(await t('See github.com/northwind/pricing-api/pull/413 now.', extra)).toEqual([]);
  });

  it('splitExternal strips scheme-less evidence URLs and confidential domains', () => {
    const { document, appendix } = splitExternal('- See github.com/northwind/pricing-api/pull/412 and wiki.northwind.internal/x here. [[ev:a:b]]\n', {
      evidenceUrls: ['https://github.com/northwind/pricing-api/pull/412'],
      confidentialDomains: ['northwind.internal'],
    });
    expect(document).not.toContain('github.com');
    expect(document).not.toContain('northwind.internal');
    expect(appendix).toContain('github.com/northwind/pricing-api/pull/412');
    expect(appendix).toContain('wiki.northwind.internal/x');
  });
});

describe('required lines', () => {
  it('flags a pip-response without the disclaimer as a sections problem', async () => {
    const { meta } = await loadTemplate('pip-response');
    const md = `## Concerns raised\n\n- X.\n\n## Point-by-point response\n\n- Done. [[ev:${OK}]]\n\n## Unsupported or conflicting evidence\n\n- None.\n`;
    const res = await checkDraft(md, meta, deps);
    expect(res.problems).toEqual([expect.objectContaining({ rule: 'sections' })]);
    expect(res.problems[0].message).toContain('not legal advice');
    expect((await checkDraft(md.replace('## Unsupported', 'This document is career guidance, not legal advice.\n\n## Unsupported'), meta, deps)).pass).toBe(true);
  });
});

describe('cluster top and select', () => {
  it('select picks top by score through clusterRecords', () => {
    const res = selectForType({ name: 't', group_by: 'story' }, records, { from: '2025-06-01', to: '2025-11-30' });
    const c = res.groups.flatMap((g) => g.clusters).find((x) => x.ids.includes('jira:PRICE-95'));
    expect(c.top).toBe('jira:PRICE-95');
  });

  it('clusterRecords passes the cluster to the score function', () => {
    const seen = [];
    clusterRecords([{ id: 'jira:A-1', source: 'jira', related_keys: [] }, { id: 'github:x#1', source: 'github', related_keys: ['A-1'] }], (r, members) => { seen.push(members.length); return r.source === 'github' ? 2 : 1; });
    expect(seen).toEqual([2, 2]);
  });

  it('localDate is the local calendar date', () => {
    const d = new Date(2025, 10, 30, 23, 30);
    expect(localDate(d)).toBe('2025-11-30');
  });
});

describe('--save never overwrites', () => {
  let home;
  beforeAll(() => { home = makeHome(); });
  afterAll(() => fs.rmSync(home, { recursive: true, force: true }));
  const run = (f, type) => JSON.parse(execFileSync('node', [path.join(ROOT, 'scripts', 'check-output.mjs'), path.join(EXAMPLES, 'outputs', f), '--type', type, '--save'], { env: { ...process.env, BRAGSTASH_HOME: home }, encoding: 'utf8' }));

  it('adds -2 and -3 suffixes for same-day saves, keeping the appendix paired', () => {
    const a = run('digest.md', 'digest');
    const b = run('digest.md', 'digest');
    const c = run('digest.md', 'digest');
    expect(path.basename(a.saved.document)).toBe(`digest-${localDate()}.md`);
    expect(path.basename(b.saved.document)).toBe(`digest-${localDate()}-2.md`);
    expect(path.basename(c.saved.document)).toBe(`digest-${localDate()}-3.md`);
    expect(fs.readdirSync(path.join(home, 'output')).filter((f) => f.includes('.tmp'))).toEqual([]);
    const x = run('resume-bullets.md', 'resume-bullets');
    const y = run('resume-bullets.md', 'resume-bullets');
    expect(path.basename(y.saved.document)).toBe(`resume-bullets-${localDate()}-2.md`);
    expect(path.basename(y.saved.appendix)).toBe(`resume-bullets-${localDate()}-2-appendix.md`);
    expect(fs.readFileSync(x.saved.document, 'utf8')).toBe(fs.readFileSync(y.saved.document, 'utf8'));
  });
});
