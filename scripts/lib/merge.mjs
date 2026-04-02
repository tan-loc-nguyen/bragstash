import { withDefaults } from './schema.mjs';

const union = (a = [], b = []) => [...new Set([...a, ...b])];
const ORIGINS = ['rule', 'ai', 'manual'];

function unionOrigins(a = {}, b = {}) {
  return Object.fromEntries(ORIGINS.map((o) => [o, union(a[o], b[o])]));
}

// Upserts incoming onto existing (spec §8.1 step 5). Both are expected to be full records.
export function mergeRecord(existing, incoming) {
  if (!existing) return { record: withDefaults(incoming), change: 'new' };

  const base = withDefaults(existing);
  const inc = withDefaults(incoming);
  const locked = new Set(base.locked);
  const out = structuredClone(base);

  out.dimensions = union(base.dimensions, inc.dimensions);
  out.dimension_origin = unionOrigins(base.dimension_origin, inc.dimension_origin);
  out.related_keys = union(base.related_keys, inc.related_keys);
  out.participants = union(base.participants, inc.participants);
  // scope stays as first seen

  if (Date.parse(inc.updated_at) > Date.parse(base.updated_at)) out.updated_at = inc.updated_at;

  // An older incoming copy never overwrites newer content, even if its hash differs.
  if (inc.content_hash !== base.content_hash && Date.parse(inc.updated_at) >= Date.parse(base.updated_at)) {
    for (const f of ['title', 'url', 'summary', 'impact', 'content_hash', 'redactions', 'collected_at', 'connector']) {
      if (!locked.has(f)) out[f] = inc[f];
    }
    if (inc.praise && !locked.has('praise')) out.praise = inc.praise;
  }

  const same = JSON.stringify(out) === JSON.stringify(base);
  return { record: out, change: same ? 'unchanged' : 'updated' };
}

// Applies one updates[] entry. A manual update locks what it set; an ai update leaves locked fields alone.
export function applyUpdate(existing, update) {
  const out = structuredClone(withDefaults(existing));
  const locked = new Set(out.locked);
  const adds = update.dimensions_add ?? [];

  if (update.origin === 'manual' || !locked.has('dimensions')) {
    out.dimensions = union(out.dimensions, adds);
    out.dimension_origin[update.origin] = union(out.dimension_origin[update.origin], adds);
  }
  if (typeof update.impact === 'string' && (update.origin === 'manual' || !locked.has('impact'))) {
    out.impact = update.impact;
  }
  if (update.origin === 'manual') {
    if (adds.length) locked.add('dimensions');
    if (typeof update.impact === 'string') locked.add('impact');
    out.locked = [...locked];
  }
  return out;
}
