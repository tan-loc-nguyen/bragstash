import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { broadAllowRules, riskyDefaultMode, loadUserSettings } from '../../scripts/lib/user-settings.mjs';

const allow = (...rules) => ({ permissions: { allow: rules } });

describe('broadAllowRules', () => {
  it('flags a bare Bash', () => {
    expect(broadAllowRules(allow('Bash'))).toEqual(['Bash']);
  });
  it('accepts a narrow rule', () => {
    expect(broadAllowRules(allow('Bash(npm test)'))).toEqual([]);
  });
  it('flags Bash(*), Edit, Edit(*), Write, Write(*)', () => {
    const rules = ['Bash(*)', 'Edit', 'Edit(*)', 'Write', 'Write(*)'];
    expect(broadAllowRules(allow(...rules))).toEqual(rules);
  });
  it('flags ** at the root but not inside a subfolder', () => {
    expect(broadAllowRules(allow('Edit(//**)', 'Write(**)', 'Edit(./**)', 'Edit(./data/inbox/**)'))).toEqual(['Edit(//**)', 'Write(**)', 'Edit(./**)']);
  });
  it('does not flag read-only tools', () => {
    expect(broadAllowRules(allow('Read(**)', 'mcp__github__get_pull_request'))).toEqual([]);
  });
  it('tolerates missing or malformed settings', () => {
    expect(broadAllowRules(undefined)).toEqual([]);
    expect(broadAllowRules({})).toEqual([]);
    expect(broadAllowRules({ permissions: { allow: 'Bash' } })).toEqual([]);
  });
});

describe('riskyDefaultMode', () => {
  it('flags auto and bypassPermissions only', () => {
    expect(riskyDefaultMode({ permissions: { defaultMode: 'auto' } })).toBe('auto');
    expect(riskyDefaultMode({ permissions: { defaultMode: 'bypassPermissions' } })).toBe('bypassPermissions');
    expect(riskyDefaultMode({ permissions: { defaultMode: 'default' } })).toBeNull();
    expect(riskyDefaultMode({})).toBeNull();
  });
});

describe('loadUserSettings', () => {
  it('keeps only permissions.allow and permissions.defaultMode', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bragstash-p6-'));
    const file = path.join(dir, 'settings.json');
    await fs.writeFile(file, JSON.stringify({ env: { A: 'b' }, hooks: { x: 1 }, permissions: { allow: ['Bash'], deny: ['Read'], defaultMode: 'auto' } }));
    expect(await loadUserSettings(file)).toEqual({ permissions: { allow: ['Bash'], defaultMode: 'auto' } });
    await fs.rm(dir, { recursive: true, force: true });
  });
  it('returns {} for a missing or unparseable file', async () => {
    expect(await loadUserSettings('/nonexistent/settings.json')).toEqual({});
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bragstash-p6-'));
    await fs.writeFile(path.join(dir, 's.json'), '{nope');
    expect(await loadUserSettings(path.join(dir, 's.json'))).toEqual({});
    await fs.rm(dir, { recursive: true, force: true });
  });
});
