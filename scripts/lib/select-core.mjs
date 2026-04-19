import { clusterRecords } from './cluster.mjs';

const DAY = 86400000;
const toMs = (d) => Date.parse(`${d}T00:00:00Z`);

// 0.4 recency + 0.25 specificity + 0.2 scope + 0.15 diversity; past-review halves the result.
// `diversity` (0..1) is a per-cluster value supplied by the caller; alone, a record counts as one source.
export function scoreRecord(r, { from, to, diversity = 1 / 3 }) {
  const span = toMs(to) - toMs(from);
  const recency = span > 0 ? Math.min(1, Math.max(0, (toMs(r.date) - toMs(from)) / span)) : 1;
  const impact = (r.impact ?? '').trim();
  const specificity = impact ? (/\d/.test(`${r.summary ?? ''} ${impact}`) ? 1 : 0.5) : 0;
  const scope = Math.min((r.participants ?? []).length, 10) / 10;
  const score = 0.4 * recency + 0.25 * specificity + 0.2 * scope + 0.15 * Math.min(1, Math.max(0, diversity));
  return r.kind === 'past-review' ? score * 0.5 : score;
}

const round = (n) => Math.round(n * 1000) / 1000;

const diversityOf = (members) => Math.min(new Set(members.map((m) => m.source)).size / 3, 1);

// Local calendar date, YYYY-MM-DD. Used for default windows and saved filenames alike.
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ISO 8601 week, e.g. 2026-W41.
export function isoWeek(date) {
  const d = new Date(toMs(date));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d - Date.UTC(year, 0, 1)) / DAY + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

const STOP = new Set(['that', 'this', 'with', 'from', 'have', 'were', 'what', 'when', 'they', 'them', 'their', 'there', 'about', 'which', 'would', 'could', 'should', 'into', 'than', 'then', 'also', 'been', 'being', 'does', 'more', 'most', 'some', 'such', 'only', 'over', 'work', 'your', 'task']);
export function keywords(text) {
  const words = String(text).toLowerCase().match(/[a-z0-9][a-z0-9-]{3,}/g) ?? [];
  return new Set(words.map((w) => (w.endsWith('s') ? w.slice(0, -1) : w)).filter((w) => w.length >= 4 && !STOP.has(w)));
}

function matchesConcern(concernWords, members) {
  const text = members.map((m) => `${m.title} ${m.summary} ${m.impact ?? ''}`).join(' ');
  const words = keywords(text);
  for (const w of concernWords) if (words.has(w)) return true;
  return false;
}

const compact = (c) => ({ cluster_id: c.cluster_id, ids: c.ids, top: c.top, score: c.score });

// meta: template meta ({name, group_by}); opts: {from, to, level, dimension, concerns, limit, rubric}.
export function selectForType(meta, records, opts) {
  const { from, to, level, dimension, concerns = [], limit = 40, rubric } = opts;
  const window = { from, to };
  const inWindow = records.filter((r) => r.date >= from && r.date <= to);

  const praise = inWindow.filter((r) => r.kind === 'praise').sort((a, b) => (a.date < b.date ? 1 : -1)).map((r) => r.id);
  const body = inWindow.filter((r) => r.kind !== 'praise');
  const pastReview = body.filter((r) => r.kind === 'past-review').map((r) => r.id);

  const bodyById = new Map(body.map((r) => [r.id, r]));
  const score = (r, members) => scoreRecord(r, { ...window, diversity: diversityOf(members) });
  let clusters = clusterRecords(body, score).map((c) => {
    const members = c.ids.map((id) => bodyById.get(id));
    return { ...c, score: round(score(bodyById.get(c.top), members)), members };
  });
  if (dimension) clusters = clusters.filter((c) => c.members.some((m) => m.dimensions.includes(dimension)));
  clusters.sort((a, b) => b.score - a.score || (a.cluster_id < b.cluster_id ? -1 : 1));
  clusters = clusters.slice(0, limit);

  const byId = new Map(body.map((r) => [r.id, r]));
  let groups;
  switch (meta.group_by) {
    case 'time': {
      const weeks = (toMs(to) - toMs(from)) / (7 * DAY);
      const keyOf = weeks <= 8 ? isoWeek : (d) => d.slice(0, 7);
      const map = new Map();
      for (const c of clusters) {
        const key = keyOf(byId.get(c.top).date);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(c);
      }
      groups = [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, cs]) => ({ key, label: key, clusters: cs }));
      break;
    }
    case 'dimension': {
      const dims = rubric?.dimensions ?? [...new Set(body.flatMap((r) => r.dimensions))].sort().map((id) => ({ id, name: id, criteria: {} }));
      groups = dims
        .filter((d) => !dimension || d.id === dimension)
        .map((d) => {
          const g = { key: d.id, label: d.name, clusters: clusters.filter((c) => c.members.some((m) => m.dimensions.includes(d.id))) };
          if (level && d.criteria?.[level]) g.criteria = d.criteria[level];
          return g;
        });
      break;
    }
    case 'concern':
      groups = concerns.map((line, i) => {
        const words = keywords(line);
        return { key: `concern-${i + 1}`, label: line, clusters: clusters.filter((c) => matchesConcern(words, c.members)) };
      });
      break;
    case 'story':
    case 'project':
      groups = clusters.map((c) => ({ key: c.cluster_id, label: byId.get(c.top).title, clusters: [c] }));
      break;
    default:
      throw new Error(`unknown group_by: ${meta.group_by}`);
  }

  return {
    type: meta.name,
    window,
    ...(level ? { level } : {}),
    groups: groups.map((g) => ({ ...g, clusters: g.clusters.map(compact) })),
    praise,
    past_review: pastReview,
  };
}
