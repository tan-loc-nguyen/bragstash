// Spec §7.2: a dimension tags a record when its kind and role match (an empty or missing list
// matches anything) and, if keywords are given, the title or summary contains one of them.
// A dimension without `rule`, or with a rule whose kinds, roles and keywords are all empty, is never
// tagged here: tags are add-only, so an empty rule would permanently tag every record.
export function applyRules(record, rubric) {
  const text = `${record.title ?? ''}\n${record.summary ?? ''}`.toLowerCase();
  const ids = [];
  for (const dim of rubric.dimensions) {
    const rule = dim.rule;
    if (!rule) continue;
    const kinds = rule.kinds ?? [];
    const roles = rule.roles ?? [];
    const keywords = rule.keywords ?? [];
    if (!kinds.length && !roles.length && !keywords.length) continue;
    if (kinds.length && !kinds.includes(record.kind)) continue;
    if (roles.length && !roles.includes(record.role)) continue;
    if (keywords.length && !keywords.some((k) => text.includes(k.toLowerCase()))) continue;
    ids.push(dim.id);
  }
  return ids;
}
