// Groups records that describe one piece of work seen through several sources.
// Two records join a cluster when they share an id, or when one lists a key
// (a ticket key, another record's id) in related_keys that names the other record
// or that the other record lists too. Joins are transitive (union-find).

const nativeOf = (id) => String(id).slice(String(id).indexOf(':') + 1);

// Returns arrays of records, one array per cluster, in first-seen order.
export function groupRecords(records) {
  const parent = records.map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  // A key names a record by its full id or by its native id (so "PROJ-42" names jira:PROJ-42).
  const owners = new Map();
  records.forEach((r, i) => {
    if (owners.has(r.id)) union(i, owners.get(r.id));
    else owners.set(r.id, i);
  });
  records.forEach((r, i) => {
    const native = nativeOf(r.id);
    if (!owners.has(native)) owners.set(native, i);
  });

  const listedBy = new Map();
  records.forEach((r, i) => {
    for (const key of r.related_keys ?? []) {
      if (owners.has(key)) union(i, owners.get(key));
      if (listedBy.has(key)) union(i, listedBy.get(key));
      else listedBy.set(key, i);
    }
  });

  const groups = new Map();
  records.forEach((r, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(r);
  });
  return [...groups.values()];
}

// rank(record, members) -> number: a score for one member of a cluster (members is the whole cluster,
// so the score can use per-cluster values such as source diversity). `top` is the highest-scored member;
// the default ranks newest first.
const newestFirst = (r) => Date.parse(`${r.date}T00:00:00Z`) || 0;

export function clusterRecords(records, rank = newestFirst) {
  return groupRecords(records).map((members) => {
    const ordered = members.map((m) => ({ m, s: rank(m, members) })).sort((a, b) => b.s - a.s || (a.m.id < b.m.id ? -1 : 1));
    const ids = members.map((m) => m.id).sort();
    return { cluster_id: ids[0], ids, top: ordered[0].m.id };
  });
}
