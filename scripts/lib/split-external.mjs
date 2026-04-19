// Separates a shareable external document from its private appendix.
// The document loses every [[ev:...]] citation and every URL; the appendix keeps them.

import { URL_LIKE, normaliseUrl, isEvidenceUrl } from './output-checks.mjs';

const EV = /\[\[ev:([^\]]+)\]\]/g;
const MD_LINK = /\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
const AUTOLINK = /<(https?:\/\/[^>\s]+)>/g;
const BARE_URL = /https?:\/\/[^\s)>\]]+/g;
const TRAILING = /[.,;:!?]+$/;

// opts.evidenceUrls and opts.confidentialDomains also strip scheme-less and www. forms.
export function splitExternal(markdown, { evidenceUrls = [], confidentialDomains = [] } = {}) {
  const evidence = new Set(evidenceUrls.filter(Boolean).map(normaliseUrl));
  const domains = confidentialDomains.map((d) => String(d).trim().toLowerCase()).filter(Boolean);
  const hostOf = (u) => normaliseUrl(u).split('/')[0].split(':')[0];
  const isSecret = (u) => isEvidenceUrl(u, evidence) || domains.some((d) => hostOf(u) === d || hostOf(u).endsWith(`.${d}`));
  const entries = [];
  const out = String(markdown).replace(/\r\n/g, '\n').split('\n').map((line) => {
    const ids = [...line.matchAll(EV)].map((m) => m[1].trim());
    const urls = [];
    let text = line.replace(EV, '');
    text = text.replace(MD_LINK, (_, label, url) => {
      urls.push(url);
      return label;
    });
    text = text.replace(AUTOLINK, (_, url) => {
      urls.push(url);
      return '';
    });
    text = text.replace(BARE_URL, (url) => {
      const trail = url.match(TRAILING)?.[0] ?? '';
      urls.push(trail ? url.slice(0, -trail.length) : url);
      return trail;
    });
    text = text.replace(URL_LIKE, (u) => {
      if (!isSecret(u)) return u;
      const trail = u.match(TRAILING)?.[0] ?? '';
      urls.push(trail ? u.slice(0, -trail.length) : u);
      return trail;
    });
    if (ids.length || urls.length) {
      text = text.replace(/[ \t]+([.,;:!?])/g, '$1').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/, '');
      const shown = text.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim();
      entries.push({ text: shown, ids, urls });
    }
    return text;
  });

  const lines = ['# Private appendix', '', 'Evidence behind the shareable document. Do not share this file.', ''];
  for (const e of entries) {
    lines.push(`- ${e.text || '(line had no other text)'}`);
    if (e.ids.length) lines.push(`  - Evidence: ${e.ids.map((i) => `\`${i}\``).join(', ')}`);
    for (const u of e.urls) lines.push(`  - Link: ${u}`);
  }
  return { document: out.join('\n'), appendix: lines.join('\n') + '\n' };
}
