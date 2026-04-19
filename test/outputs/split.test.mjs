import { describe, it, expect } from 'vitest';
import { splitExternal } from '../../scripts/lib/split-external.mjs';

const draft = `## Bullets

- Cut third-party spend to zero by caching rates. [[ev:github:acme/api#377]]
- Unified quotes across surfaces, see [the PR](https://github.com/acme/api/pull/412). [[ev:github:acme/api#412]] [[ev:jira:PRICE-88]]
- Plain line with a bare link https://example.com/x and an id [[ev:slack:C1/5]].
`;

describe('splitExternal', () => {
  const { document, appendix } = splitExternal(draft);

  it('strips every citation and every URL from the document', () => {
    expect(document).not.toContain('[[ev:');
    expect(document).not.toMatch(/https?:\/\//);
  });

  it('keeps the readable text', () => {
    expect(document).toContain('- Cut third-party spend to zero by caching rates.');
    expect(document).toContain('see the PR.');
  });

  it('lists every id and url with the stripped line in the appendix', () => {
    for (const id of ['github:acme/api#377', 'github:acme/api#412', 'jira:PRICE-88', 'slack:C1/5']) expect(appendix).toContain(id);
    expect(appendix).toContain('https://github.com/acme/api/pull/412');
    expect(appendix).toContain('https://example.com/x');
    expect(appendix).toContain('Cut third-party spend to zero by caching rates.');
  });
});
