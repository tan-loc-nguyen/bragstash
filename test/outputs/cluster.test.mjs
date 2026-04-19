import { describe, it, expect } from 'vitest';
import { clusterRecords } from '../../scripts/lib/cluster.mjs';

const rec = (id, related_keys = [], date = '2025-10-01') => ({ id, source: id.split(':')[0], related_keys, date });

describe('clusterRecords', () => {
  it('joins a Jira ticket, a PR and a Slack thread into one cluster', () => {
    const records = [
      rec('jira:PROJ-42'),
      rec('github:acme/api#7', ['PROJ-42']),
      rec('slack:C1/100', ['github:acme/api#7']),
    ];
    const clusters = clusterRecords(records);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].ids.slice().sort()).toEqual(records.map((r) => r.id).sort());
    expect(clusters[0].ids).toContain(clusters[0].top);
  });

  it('keeps an unrelated record as its own cluster', () => {
    const clusters = clusterRecords([rec('jira:PROJ-42'), rec('github:acme/api#7', ['PROJ-42']), rec('github:acme/api#99')]);
    expect(clusters).toHaveLength(2);
    expect(clusters.map((c) => c.ids.length).sort()).toEqual([1, 2]);
  });

  it('joins records that share a related key without either owning it', () => {
    const clusters = clusterRecords([rec('github:a/b#1', ['PROJ-9']), rec('slack:C1/5', ['PROJ-9'])]);
    expect(clusters).toHaveLength(1);
  });

  it('does not join records only because native ids look alike', () => {
    expect(clusterRecords([rec('github:123'), rec('slack:123')])).toHaveLength(2);
  });

  it('picks top with the supplied ranking', () => {
    const clusters = clusterRecords([rec('jira:PROJ-1'), rec('github:a/b#1', ['PROJ-1'])], (r) => (r.source === 'jira' ? 1 : 0));
    expect(clusters[0].top).toBe('jira:PROJ-1');
  });
});
