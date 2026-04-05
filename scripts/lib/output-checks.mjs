import { scanText as defaultScanText } from './secrets.mjs';

export const BANNED_PHRASES = ['passionate about', 'leveraged', 'spearheaded', 'results-oriented', 'proven track record', 'best practices'];
// Sections that hold no claims of the user's own: gaps, the closing question, and the PIP's own list of concerns.
export const UNCITED_SECTIONS = ['unsupported or conflicting evidence', 'anything the tools missed?', 'concerns raised'];
const DISCLAIMER = 'This document is career guidance, not legal advice.';

const N = String.raw`\d[\d,]*\+?`;
// Each pattern matches output volume (how much was typed or produced), never an outcome.
const VOLUME_PATTERNS = [
  new RegExp(String.raw`\b${N}\s*-?\s*(?:lines?|loc)\b`, 'i'), // 4,210-line PR, 3,118 lines
  /\+\s*\d[\d,]*\s*\/\s*[-−–]\s*\d[\d,]*/, // +12,904 / −877
  new RegExp(String.raw`\b${N}\s+(?:[a-z-]+\s+)?files?\b`, 'i'), // 137 files, 12 changed files
  new RegExp(String.raw`\b${N}\s+(?:PRs?|pull requests?|merge requests?|MRs?)\b`, 'i'), // 212 PRs
  new RegExp(String.raw`\b${N}\s+(?:reviews?|reviewed|authored)\b`, 'i'), // 409 reviewed
  new RegExp(String.raw`\b${N}\s+commits?\b`, 'i'),
  new RegExp(String.raw`\b${N}\s+(?:[a-z-]+\s+)?tests?\b`, 'i'), // 91 unit tests
  new RegExp(String.raw`\b${N}\s+(?:manual\s+)?QA\b`, 'i'), // 27 manual QA
  new RegExp(String.raw`\b${N}\s+(?:Confluence|wiki|design|technical|architecture|written)\s+(?:docs?|documents?|pages?|RFCs?)\b`, 'i'), // 18 Confluence pages
  new RegExp(String.raw`\b${N}\s+(?:docs|documents|RFCs|ADRs)\b`, 'i'),
  /#\d+\s*\(\s*\d[\d,]*\+?\s*\)/, // #2204 (4210+)
  /\b(?:PRs?|pull requests?|commits?|reviews?)\s+(?:per|a|each|\/)\s*(?:day|week|month|sprint)\b/i,
];

export function findVolumeMetrics(text) {
  const found = [];
  for (const re of VOLUME_PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of String(text).matchAll(g)) found.push({ index: m.index, match: m[0] });
  }
  return found.sort((a, b) => a.index - b.index);
}

const EV = /\[\[ev:([^\]]+)\]\]/g;
const lineOf = (text, offset) => text.slice(0, offset).split('\n').length;
const blank = (s) => s.replace(/[^\n]/g, ' ');

// Splits a draft into the blocks that must each carry a citation.
// Returns [{line, text, section}], skipping headings, fences, frontmatter, quotes and placeholders.
function citedBlocks(lines) {
  const blocks = [];
  let section = '';
  let current = null;
  let fence = false;
  let i = 0;
  const flush = () => {
    if (current) blocks.push(current);
    current = null;
  };
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, k) => k > 0 && l.trim() === '---');
    if (end > 0) i = end + 1;
  }
  for (; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (/^(```|~~~)/.test(t)) {
      flush();
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const heading = t.match(/^#{1,6}\s+(.*?)\s*#*$/);
    if (heading) {
      flush();
      section = heading[1].trim().toLowerCase();
      continue;
    }
    if (t === '' || /^([-*_]\s*){3,}$/.test(t)) {
      flush();
      continue;
    }
    const exempt = t.startsWith('>') || t === DISCLAIMER || /^!?\[IMAGE\b/i.test(t) || /^!\[.*\]\(.*\)$/.test(t);
    if (exempt) {
      flush();
      continue;
    }
    if (t.startsWith('|')) {
      flush();
      const isSep = /^\|?[\s:|-]+\|?$/.test(t);
      const nextIsSep = /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('-');
      if (!isSep && !nextIsSep) blocks.push({ line: i + 1, text: line, section });
      continue;
    }
    const startsItem = /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
    if (startsItem || !current) {
      flush();
      current = { line: i + 1, text: line, section };
    } else {
      current.text += `\n${line}`;
    }
  }
  flush();
  return blocks;
}

function headingsOf(markdown) {
  return new Set([...markdown.matchAll(/^#{1,6}\s+(.*?)\s*#*\s*$/gm)].map((m) => m[1].trim().toLowerCase()));
}

// checkDraft(markdown, meta, {profile, resolveId, scanText, evidenceUrls}) -> {pass, problems}
// resolveId(id) -> record or null (sync or async). scanText is injected so tests need no scanner.
export async function checkDraft(markdown, meta, { profile = {}, resolveId, scanText = defaultScanText, evidenceUrls = [] } = {}) {
  const text = String(markdown).replace(/\r\n/g, '\n').replace(/^﻿/, '');
  const lines = text.split('\n');
  const problems = [];
  const add = (rule, line, message) => problems.push({ rule, line, message });

  // citation
  const resolved = new Map();
  const lookup = async (id) => {
    if (!resolved.has(id)) resolved.set(id, resolveId ? await resolveId(id) : null);
    return resolved.get(id);
  };
  for (const block of citedBlocks(lines)) {
    const ids = [...block.text.matchAll(EV)].map((m) => m[1].trim());
    if (ids.length === 0 && !UNCITED_SECTIONS.includes(block.section)) add('citation', block.line, 'no [[ev:<id>]] citation');
  }
  for (const m of text.matchAll(EV)) {
    const id = m[1].trim();
    if (!(await lookup(id))) add('citation', lineOf(text, m.index), `evidence id does not resolve: ${id}`);
  }

  // Everything below ignores the citation tokens themselves, keeping offsets and line numbers.
  const prose = text.replace(EV, blank);

  // volume-metric
  for (const m of findVolumeMetrics(prose)) add('volume-metric', lineOf(prose, m.index), `output-volume metric: "${m.match}"`);

  // secret
  const scan = await scanText(text);
  for (const f of scan.findings ?? []) add('secret', lineOf(text, f.start), `secret detected (${f.rule})`);
  if (scan.unredactable && !(scan.findings ?? []).length) add('secret', 1, 'secret scan could not clear this text');

  // banned-phrase
  const lower = prose.toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    const re = new RegExp(`\\b${phrase.replace(/[-\s]/g, '[-\\s]')}\\b`, 'g');
    for (const m of lower.matchAll(re)) add('banned-phrase', lineOf(prose, m.index), `banned phrase: "${phrase}"`);
  }

  // sections
  const have = headingsOf(text);
  for (const s of meta.sections ?? []) if (!have.has(s.trim().toLowerCase())) add('sections', 1, `missing section: ${s}`);

  // external
  if (meta.audience_scope === 'external') {
    for (const term of profile.confidential_terms ?? []) {
      const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      for (const m of prose.matchAll(re)) add('external', lineOf(prose, m.index), 'contains a confidential term');
    }
    for (const domain of profile.confidential_domains ?? []) {
      const re = new RegExp(domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      for (const m of prose.matchAll(re)) add('external', lineOf(prose, m.index), 'contains a confidential domain');
    }
    const urls = new Set(evidenceUrls.filter(Boolean).map(normaliseUrl));
    for (const id of resolved.keys()) {
      const rec = resolved.get(id);
      if (rec?.url) urls.add(normaliseUrl(rec.url));
    }
    for (const m of prose.matchAll(/https?:\/\/[^\s)>\]]+/g)) {
      if (urls.has(normaliseUrl(m[0]))) add('external', lineOf(prose, m.index), 'contains an evidence URL');
    }
  }

  problems.sort((a, b) => a.line - b.line);
  return { pass: problems.length === 0, problems };
}

function normaliseUrl(u) {
  return u.replace(/[.,;:!?]+$/, '').replace(/\/+$/, '').toLowerCase();
}
