import fs from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';

export const RUBRIC = `company: northwind
levels: [L3, L4]
dimensions:
  - id: technical-decision-making
    name: Technical decision-making
    criteria: { L3: "a", L4: "b" }
    rule: { kinds: [pr-reviewed], roles: [reviewer] }
  - id: operational-excellence
    name: Operational excellence
    criteria: { L3: "a", L4: "b" }
    rule: { keywords: [incident] }
  - id: collaboration
    name: Collaboration
    criteria: { L3: "a", L4: "b" }
`;

export const PROFILE = `name: Alex Rivera
role: Software Engineer
level: L3
employer: northwind
collect_from: 2025-01-01
sources:
  - { source: github, scopes: [northwind/api], connector: mcp__github }
`;

export async function makeHome({ rubric = true, profile = true } = {}) {
  const home = await fs.mkdtemp(join(os.tmpdir(), 'bragstash-ing-'));
  if (rubric) await fs.writeFile(join(home, 'rubric.yml'), RUBRIC);
  if (profile) await fs.writeFile(join(home, 'profile.yml'), PROFILE);
  return home;
}

export function record(over = {}) {
  const n = over.n ?? 1;
  const { n: _n, ...rest } = over;
  return {
    id: `github:northwind/api#${n}`,
    source: 'github',
    scope: 'northwind/api',
    kind: 'pr-authored',
    role: 'author',
    title: `Add retry to checkout #${n}`,
    url: `https://github.com/northwind/api/pull/${n}`,
    date: '2025-11-02',
    updated_at: '2025-11-04T09:12:00Z',
    employer: 'northwind',
    summary: 'Added retry with backoff to the checkout client.',
    dimensions: [],
    collected_at: '2025-11-30T08:00:00Z',
    agent: 'claude-code',
    connector: 'mcp__github',
    content_hash: 'h1',
    ...rest,
  };
}

export function batch(records, over = {}) {
  return {
    op: 'records',
    source: 'github',
    scope: 'northwind/api',
    connector: 'mcp__github',
    agent: 'claude-code',
    complete: true,
    window: { from: '2025-01-01T00:00:00Z', to: '2025-11-30T00:00:00Z' },
    records,
    ...over,
  };
}

export async function writeBatch(home, name, obj, { bom = false, crlf = false } = {}) {
  await fs.mkdir(join(home, 'inbox'), { recursive: true });
  let text = JSON.stringify(obj, null, 2);
  if (crlf) text = text.replace(/\n/g, '\r\n');
  if (bom) text = '﻿' + text;
  const file = join(home, 'inbox', name);
  await fs.writeFile(file, text);
  return file;
}

export const cleanScan = async (text) => ({ redacted: text, findings: [], unredactable: false });
