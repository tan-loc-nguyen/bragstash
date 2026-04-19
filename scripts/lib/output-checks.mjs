import { scanText as defaultScanText } from './secrets.mjs';

export const BANNED_PHRASES = ['passionate about', 'leveraged', 'spearheaded', 'results-oriented', 'proven track record', 'best practices'];
// Exempt in every template. A template may add its own through `uncited_sections` in its frontmatter.
export const UNCITED_SECTIONS = ['unsupported or conflicting evidence'];
const DISCLAIMER = 'This document is career guidance, not legal advice.';

const N = String.raw`\d[\d,]*(?:\.\d+)?[kKmM]?\+?`;
const MODS = String.raw`(?:[a-z-]+\s+){0,3}`; // up to three modifier words between the number and the noun
// Each pattern matches output volume (how much was typed or produced), never an outcome.
const VOLUME_PATTERNS = [
  new RegExp(String.raw`\b${N}\s*-?\s*(?:lines?|loc)\b`, 'i'), // 4,210-line PR, 1.2k lines, 4K LOC
  /\+\s*\d[\d,]*\s*\/\s*[-−–]\s*\d[\d,]*/, // +12,904 / −877
  new RegExp(String.raw`\b${N}\s+${MODS}files?\b`, 'i'), // 137 files, 12 changed files
  new RegExp(String.raw`\b${N}\s+${MODS}(?:PRs?|pull[- ]requests?|merge[- ]requests?|MRs?)\b`, 'i'), // 212 PRs
  new RegExp(String.raw`\b${N}\s+${MODS}(?:reviews?|reviewed|authored)\b`, 'i'), // 409 reviewed, 300 code reviews
  new RegExp(String.raw`\b${N}\s+${MODS}(?:commits?|tickets?)\b`, 'i'),
  new RegExp(String.raw`\b${N}\s+${MODS}tests?\b`, 'i'), // 155 new unit tests
  new RegExp(String.raw`\b${N}\s+(?:manual\s+)?QA\b`, 'i'), // 27 manual QA
  new RegExp(String.raw`\b${N}\s+(?:[a-z-]+\s+){0,2}(?:Confluence|wiki|design|technical|architecture|written)\s+(?:docs?|documents?|pages?|RFCs?)\b`, 'i'), // 18 Confluence pages
  new RegExp(String.raw`\b${N}\s+(?:docs|documents|RFCs|ADRs)\b`, 'i'),
  /#\d+\s*\(\s*\d[\d,]*\+?\s*\)/, // #2204 (4210+)
  /\b(?:PRs?|pull[- ]requests?|commits?|reviews?)\s+(?:per|a|each|\/)\s*(?:day|week|month|sprint)\b/i,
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
// Returns {blocks: [{line, text, section}], structure: [{line, message}]}.
// Skipped: headings, frontmatter, rules, [IMAGE] placeholders, the disclaimer, the `> Problems:` block
// at the top (written by --force), and fenced code only when the fence closes and meta.allow_code is set.
function citedBlocks(lines, { allowCode = false } = {}) {
  const blocks = [];
  const structure = [];
  let section = '';
  let current = null;
  let i = 0;
  const flush = () => {
    if (current) blocks.push(current);
    current = null;
  };
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, k) => k > 0 && l.trim() === '---');
    if (end > 0) i = end + 1;
  }
  // Pair up fences; an unclosed one is a structure problem and its content is treated as prose.
  const fenceLines = [];
  for (let k = i; k < lines.length; k++) if (/^(```|~~~)/.test(lines[k].trim())) fenceLines.push(k);
  if (fenceLines.length % 2 === 1) structure.push({ line: fenceLines.at(-1) + 1, message: 'unclosed code fence' });
  const fenceEnds = new Map();
  for (let k = 0; k + 1 < fenceLines.length; k += 2) fenceEnds.set(fenceLines[k], fenceLines[k + 1]);

  let problemsBlock = false;
  let seenContent = false;
  for (; i < lines.length; i++) {
    let line = lines[i];
    let t = line.trim();
    if (fenceEnds.has(i)) {
      flush();
      const end = fenceEnds.get(i);
      if (allowCode) i = end;
      else {
        for (let k = i + 1; k < end; k++) lines[k].trim() === '' ? flush() : addText(k + 1, lines[k]);
        flush();
        i = end;
      }
      seenContent = true;
      continue;
    }
    if (/^(```|~~~)/.test(t)) {
      flush();
      continue;
    }
    // Only the Problems block at the very top of the document is exempt.
    if (!seenContent && t === '> Problems:') problemsBlock = true;
    if (problemsBlock) {
      if (t.startsWith('>')) continue;
      problemsBlock = false;
    }
    const heading = t.match(/^#{1,6}\s+(.*?)\s*#*$/);
    if (heading) {
      flush();
      section = heading[1].trim().toLowerCase();
      seenContent = true;
      continue;
    }
    if (t === '') {
      flush();
      continue;
    }
    seenContent = true;
    // Blockquote markers are only decoration: the quoted text still needs its citation.
    line = line.replace(/^\s*(?:>\s?)+/, '');
    t = line.trim();
    if (t === '' || /^([-*_]\s*){3,}$/.test(t)) {
      flush();
      continue;
    }
    if (t === DISCLAIMER || /^!?\[IMAGE\b/i.test(t) || /^!\[.*\]\(.*\)$/.test(t)) {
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
    addText(i + 1, line);
  }
  flush();
  return { blocks, structure };

  function addText(lineNo, line) {
    const startsItem = /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
    if (startsItem || !current) {
      flush();
      current = { line: lineNo, text: line, section };
    } else {
      current.text += `\n${line}`;
    }
  }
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
  const uncited = new Set([...UNCITED_SECTIONS, ...(meta.uncited_sections ?? []).map((x) => String(x).trim().toLowerCase())]);
  const { blocks, structure } = citedBlocks(lines, { allowCode: meta.allow_code === true });
  for (const st of structure) add('structure', st.line, st.message);
  for (const block of blocks) {
    const ids = [...block.text.matchAll(EV)].map((m) => m[1].trim());
    if (ids.length === 0 && !uncited.has(block.section)) add('citation', block.line, 'no evidence citation');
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
  const required = [...(meta.required_lines ?? []), ...(meta.name === 'pip-response' ? [DISCLAIMER] : [])];
  const lineSet = new Set(lines.map((l) => l.trim()));
  for (const req of new Set(required)) if (!lineSet.has(req)) add('sections', 1, `missing required line: ${req}`);

  // external
  if (meta.audience_scope === 'external') {
    for (const term of profile.confidential_terms ?? []) {
      const re = termRegex(term, true);
      if (re) for (const m of prose.matchAll(re)) add('external', lineOf(prose, m.index), 'contains a confidential term');
    }
    for (const domain of profile.confidential_domains ?? []) {
      const re = termRegex(domain, false);
      if (re) for (const m of prose.matchAll(re)) add('external', lineOf(prose, m.index), 'contains a confidential domain');
    }
    const urls = new Set(evidenceUrls.filter(Boolean).map(normaliseUrl));
    for (const rec of resolved.values()) if (rec?.url) urls.add(normaliseUrl(rec.url));
    for (const m of prose.matchAll(URL_LIKE)) {
      if (isEvidenceUrl(m[0], urls)) add('external', lineOf(prose, m.index), 'contains an evidence URL');
    }
  }

  problems.sort((a, b) => a.line - b.line);
  return { pass: problems.length === 0, problems };
}

const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A term matches with any run of spaces, hyphens or underscores between its words, or none at all.
// Blank entries give null.
export function termRegex(term, flexible) {
  const t = String(term ?? '').trim();
  if (!t) return null;
  if (!flexible) return new RegExp(escapeRe(t), 'gi');
  return new RegExp(t.split(/[\s_-]+/).filter(Boolean).map(escapeRe).join('[\\s_-]*'), 'gi');
}

// Any URL-like token, with or without a scheme or www.
export const URL_LIKE = /(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?::\d+)?(?:\/[^\s)>\]]*)?/gi;

export function normaliseUrl(u) {
  return String(u)
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/[?#].*$/, '')
    .replace(/[.,;:!?]+$/, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

// True when `candidate` is an evidence URL or a sub-path of one.
export function isEvidenceUrl(candidate, normalisedEvidence) {
  const c = normaliseUrl(candidate);
  for (const e of normalisedEvidence) if (c === e || c.startsWith(`${e}/`)) return true;
  return false;
}
