// Spec §7.2: a dimension tags a record when its kind and role match (an empty or missing list
// matches anything) and, if keywords are given, the title or summary contains one of them.
// A dimension without `rule` is never tagged here.
export function applyRules(record, rubric) {
  const text = `${record.title ?? ''}\n${record.summary ?? ''}`.toLowerCase();
  const ids = [];
  for (const dim of rubric.dimensions) {
    const rule = dim.rule;
    if (!rule) continue;
    const { kinds = [], roles = [], keywords = [] } = rule;
    if (kinds.length && !kinds.includes(record.kind)) continue;
    if (roles.length && !roles.includes(record.role)) continue;
    if (keywords.length && !keywords.some((k) => text.includes(k.toLowerCase()))) continue;
    ids.push(dim.id);
  }
  return ids;
}
