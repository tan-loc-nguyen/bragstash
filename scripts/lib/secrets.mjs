import { lintSource } from '@secretlint/core';
import { getBuiltinRule } from '@secretlint/core/builtin';
import { extraRules } from './secret-rules/index.mjs';

const PRESET = '@secretlint/secretlint-rule-preset-recommend';
const PRESET_PREFIX = '@secretlint/secretlint-rule-';

async function presetFindings(text) {
  const result = await lintSource({
    source: { filePath: '/scan.txt', content: text, ext: '.txt', contentType: 'text' },
    options: { config: { rules: [{ id: PRESET, rule: getBuiltinRule(PRESET) }] } },
  });
  return result.messages.map((m) => ({
    rule: String(m.ruleId).replace(PRESET_PREFIX, ''),
    start: m.range?.[0],
    end: m.range?.[1],
  }));
}

function extraFindings(text) {
  const out = [];
  for (const r of extraRules) {
    const re = new RegExp(r.regex.source, r.regex.flags.replace('d', '') + (r.groups ? 'd' : ''));
    for (const m of text.matchAll(re)) {
      if (r.accept && !r.accept(m[0])) continue;
      const g = r.groups?.find((i) => m.indices[i]);
      if (r.groups && g === undefined) continue;
      const [start, end] = r.groups ? m.indices[g] : [m.index, m.index + m[0].length];
      out.push({ rule: r.id, start, end });
    }
  }
  return out;
}

// Scans text for secrets. findings are offsets into the ORIGINAL text; redacted replaces each
// (merged) match with [REDACTED:<rule>]. unredactable is true when a finding's range can't be
// mapped onto the text, in which case redacted must not be trusted.
export async function scanText(text) {
  const raw = [...(await presetFindings(text)), ...extraFindings(text)];
  const valid = (f) => Number.isInteger(f.start) && Number.isInteger(f.end) && f.start >= 0 && f.end > f.start && f.end <= text.length;
  const unredactable = raw.some((f) => !valid(f));
  const findings = raw.filter(valid).sort((a, b) => a.start - b.start || b.end - a.end);

  // Merge overlapping ranges into one redaction; the widest finding names it.
  const merged = [];
  for (const f of findings) {
    const last = merged[merged.length - 1];
    if (last && f.start < last.end) {
      if (f.end - f.start > last.end - last.start) last.rule = f.rule;
      last.end = Math.max(last.end, f.end);
    } else {
      merged.push({ ...f });
    }
  }
  let redacted = '';
  let pos = 0;
  for (const m of merged) {
    redacted += text.slice(pos, m.start) + `[REDACTED:${m.rule}]`;
    pos = m.end;
  }
  redacted += text.slice(pos);
  return { redacted, findings, unredactable };
}
