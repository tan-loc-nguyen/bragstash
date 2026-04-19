import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadTemplate } from '../../scripts/lib/config.mjs';
import { validateTemplateMeta } from '../../scripts/lib/schema.mjs';
import { ROOT, TYPES } from './helpers.mjs';

const SCOPES = {
  digest: ['internal', 'time'],
  'self-review': ['internal', 'dimension'],
  'promotion-case': ['internal', 'dimension'],
  'pip-response': ['internal', 'concern'],
  'interview-stories': ['external', 'story'],
  'resume-bullets': ['external', 'story'],
  'design-case-study': ['external', 'project'],
};

let home;
let prev;
beforeAll(() => {
  prev = process.env.BRAGSTASH_HOME;
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'bragstash-p3-tpl-'));
  process.env.BRAGSTASH_HOME = home;
});
afterAll(() => {
  if (prev === undefined) delete process.env.BRAGSTASH_HOME;
  else process.env.BRAGSTASH_HOME = prev;
});

describe('templates', () => {
  for (const type of TYPES) {
    it(`${type} loads and passes validateTemplateMeta`, async () => {
      const { meta, body } = await loadTemplate(type);
      expect(validateTemplateMeta(meta)).toEqual({ ok: true, errors: [] });
      expect(meta.name).toBe(type);
      expect(body.length).toBeGreaterThan(50);
      expect(meta.sections).toContain('Unsupported or conflicting evidence');
    });

    it(`${type} has the scope and grouping from the spec`, async () => {
      const { meta } = await loadTemplate(type);
      expect([meta.audience_scope, meta.group_by]).toEqual(SCOPES[type]);
    });
  }

  it('promotion-case targets the target level and has two variants', async () => {
    const { meta } = await loadTemplate('promotion-case');
    expect(meta.level).toBe('target');
    expect(meta.variants).toEqual(['full', 'condensed']);
  });

  it('self-review uses the current level', async () => {
    expect((await loadTemplate('self-review')).meta.level).toBe('current');
  });

  it('pip-response contains the disclaimer line', () => {
    const text = fs.readFileSync(path.join(ROOT, 'templates', 'pip-response.md'), 'utf8');
    expect(text.split('\n')).toContain('This document is career guidance, not legal advice.');
  });

  it('digest ends with the missed-evidence section and routes to /bragstash:log', async () => {
    const { meta } = await loadTemplate('digest');
    expect(meta.sections.at(-1)).toBe('Anything the tools missed?');
    expect(meta.framing.join(' ')).toContain('/bragstash:log');
  });
});
