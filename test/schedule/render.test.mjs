import { describe, it, expect } from 'vitest';
import * as launchd from '../../scripts/lib/schedulers/launchd.mjs';
import * as systemd from '../../scripts/lib/schedulers/systemd.mjs';
import * as taskscheduler from '../../scripts/lib/schedulers/taskscheduler.mjs';
import * as cron from '../../scripts/lib/schedulers/cron.mjs';
import { UsageError } from '../../scripts/lib/cli.mjs';
import { assertWellFormed, xmlUnescape } from './helpers.mjs';

const base = {
  repo: '/Users/First Last/bragstash', nodePath: '/Users/First Last/.nvm/node', claudePath: '/Users/First Last/bin/claude',
  cadence: 'weekdays', label: 'dev.bragstash.collect', home: '/Users/First Last', logDir: '/Users/First Last/bragstash/data/state',
};
const win = {
  ...base, repo: 'C:\\Users\\First Last\\bragstash', nodePath: 'C:\\Program Files\\nodejs\\node.exe',
  claudePath: 'C:\\Users\\First Last\\claude.exe', home: 'C:\\Users\\First Last', logDir: 'C:\\Users\\First Last\\bragstash\\data\\state',
};
const file = (r, re) => r.files.find((f) => re.test(f.path)).content;
const sysUnquote = (line) => [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));

describe('launchd', () => {
  it('weekdays has 5 StartCalendarInterval dicts at 02:00', () => {
    const plist = file(launchd.render(base), /\.plist$/);
    assertWellFormed(plist);
    const section = plist.split('<key>StartCalendarInterval</key>')[1].split('</array>')[0];
    expect(section.match(/<dict>/g)).toHaveLength(5);
    expect(section.match(/<key>Hour<\/key>\s*<integer>2<\/integer>/g)).toHaveLength(5);
    expect(section.match(/<key>Minute<\/key>\s*<integer>0<\/integer>/g)).toHaveLength(5);
    expect([...section.matchAll(/<key>Weekday<\/key>\s*<integer>(\d)<\/integer>/g)].map((m) => +m[1])).toEqual([1, 2, 3, 4, 5]);
  });
  it('daily uses a single dict without Weekday', () => {
    const plist = file(launchd.render({ ...base, cadence: 'daily' }), /\.plist$/);
    expect(plist).not.toContain('<key>Weekday</key>');
    expect(plist.split('<key>StartCalendarInterval</key>')[1].split('</dict>')[0]).toContain('<key>Hour</key>');
  });
  it('--at 23:30 gives hour 23 minute 30, 25:00 is rejected', () => {
    const plist = file(launchd.render({ ...base, at: '23:30' }), /\.plist$/);
    expect(plist).toMatch(/<key>Hour<\/key>\s*<integer>23<\/integer>/);
    expect(plist).toMatch(/<key>Minute<\/key>\s*<integer>30<\/integer>/);
    expect(() => launchd.render({ ...base, at: '25:00' })).toThrow(UsageError);
  });
  it('is low priority with an explicit PATH and HOME', () => {
    const plist = file(launchd.render(base), /\.plist$/);
    expect(plist).toMatch(/<key>ProcessType<\/key>\s*<string>Background<\/string>/);
    expect(plist).toMatch(/<key>LowPriorityIO<\/key>\s*<true\/>/);
    expect(plist).toContain('<string>/Users/First Last/.nvm:/usr/bin:/bin</string>');
    expect(plist).toMatch(/<key>HOME<\/key>\s*<string>\/Users\/First Last<\/string>/);
    expect(plist).toContain('<key>StandardOutPath</key>');
  });
});

describe('systemd', () => {
  it('service is low priority, timer is Persistent', () => {
    const r = systemd.render(base);
    const svc = file(r, /\.service$/);
    const timer = file(r, /\.timer$/);
    expect(svc).toContain('Nice=10');
    expect(svc).toContain('IOSchedulingClass=idle');
    expect(svc).toMatch(/Environment="PATH=\/Users\/First Last\/.nvm:/);
    expect(timer).toContain('Persistent=true');
    expect(timer).toContain('OnCalendar=Mon..Fri *-*-* 02:00:00');
  });
  it('--at is honoured and invalid is rejected', () => {
    expect(file(systemd.render({ ...base, cadence: 'daily', at: '23:30' }), /\.timer$/)).toContain('OnCalendar=*-*-* 23:30:00');
    expect(() => systemd.render({ ...base, at: '25:00' })).toThrow(UsageError);
  });
});

describe('taskscheduler', () => {
  it('has the required settings', () => {
    const xml = file(taskscheduler.render(win), /\.xml$/);
    assertWellFormed(xml);
    expect(xml).toContain('<StartWhenAvailable>true</StartWhenAvailable>');
    expect(xml).toContain('<Priority>7</Priority>');
    expect(xml).toContain('<LogonType>InteractiveToken</LogonType>');
    expect(xml).toContain('<ExecutionTimeLimit>PT1H</ExecutionTimeLimit>');
    expect(xml).toContain('<StartBoundary>2025-01-01T02:00:00</StartBoundary>');
    expect((xml.match(/<(Monday|Tuesday|Wednesday|Thursday|Friday)\/>/g) || [])).toHaveLength(5);
  });
  it('rejects an invalid --at', () => {
    expect(() => taskscheduler.render({ ...win, at: '25:00' })).toThrow(UsageError);
  });
});

describe('cron', () => {
  it('renders a weekday line at 02:00', () => {
    expect(file(cron.render(base), /./)).toMatch(/^0 2 \* \* 1-5 /m);
  });
});

describe('paths with spaces survive in every scheduler file', () => {
  it('launchd', () => {
    for (const o of [base, win]) {
      const plist = file(launchd.render(o), /\.plist$/);
      assertWellFormed(plist);
      const sep = o === win ? '\\' : '/';
      const strings = [...plist.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => xmlUnescape(m[1]));
      expect(strings).toContain(o.nodePath);
      expect(strings).toContain(`${o.repo}${sep}scripts${sep}run-scheduled.mjs`);
      expect(strings).toContain(o.repo); // WorkingDirectory
    }
  });
  it('systemd ExecStart is quoted and intact', () => {
    for (const o of [base, win]) {
      const svc = file(systemd.render(o), /\.service$/);
      const exec = svc.split('\n').find((l) => l.startsWith('ExecStart='));
      const sep = o === win ? '\\' : '/';
      expect(sysUnquote(exec)).toEqual([o.nodePath, `${o.repo}${sep}scripts${sep}run-scheduled.mjs`]);
      expect(svc).toContain(`WorkingDirectory=${o.repo.replace(/%/g, '%%')}`);
    }
  });
  it('task scheduler XML is well formed and keeps the paths', () => {
    for (const o of [base, win]) {
      const xml = file(taskscheduler.render(o), /\.xml$/);
      assertWellFormed(xml);
      const sep = o === win ? '\\' : '/';
      const text = (tag) => xmlUnescape(xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))[1]);
      expect(text('Command')).toBe(o.nodePath);
      expect(text('Arguments')).toBe(`"${o.repo}${sep}scripts${sep}run-scheduled.mjs"`);
      expect(text('WorkingDirectory')).toBe(o.repo);
    }
  });
  it('cron quotes every path', () => {
    for (const o of [base, win]) {
      const line = file(cron.render(o), /./).split('\n').find((l) => /run-scheduled/.test(l));
      expect(line).toContain(`'${o.nodePath}'`);
      expect(line).toContain(`'${o.repo}`);
    }
  });
});

describe('special characters in paths', () => {
  const odd = { ...base, repo: "/Users/A&B <x> 'q' 50% $HOME/bragstash" };
  const sysUnq = (line) => [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1').replace(/%%/g, '%').replace(/\$\$/g, '$'));
  it('launchd and task scheduler stay well formed and keep the path', () => {
    const script = `${odd.repo}/scripts/run-scheduled.mjs`;
    const plist = file(launchd.render(odd), /\.plist$/);
    assertWellFormed(plist);
    expect([...plist.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => xmlUnescape(m[1]))).toContain(script);
    const xml = file(taskscheduler.render(odd), /\.xml$/);
    assertWellFormed(xml);
    expect(xmlUnescape(xml.match(/<Command>([^<]*)<\/Command>/)[1])).toBe(odd.nodePath);
    expect(xmlUnescape(xml.match(/<Arguments>([^<]*)<\/Arguments>/)[1])).toBe(`"${script}"`);
  });
  it('systemd escapes %, $ and quotes in ExecStart', () => {
    const svc = file(systemd.render(odd), /\.service$/);
    const exec = svc.split('\n').find((l) => l.startsWith('ExecStart='));
    expect(exec).toContain('$$HOME');
    expect(exec).toContain('50%%');
    expect(sysUnq(exec)).toEqual([odd.nodePath, `${odd.repo}/scripts/run-scheduled.mjs`]);
  });
  it('cron single-quotes embedded quotes', () => {
    expect(file(cron.render(odd), /./)).toContain("'\\''q'\\''");
  });
});

describe('every scheduler file runs at low priority', () => {
  it('has a priority setting in each mechanism', () => {
    expect(file(launchd.render(base), /\.plist$/)).toContain('Background');
    expect(file(systemd.render(base), /\.service$/)).toContain('Nice=10');
    expect(file(taskscheduler.render(win), /\.xml$/)).toContain('<Priority>7</Priority>');
  });
  it('cron wraps the job in nice', () => {
    expect(file(cron.render(base), /./)).toMatch(/nice -n 10/);
  });
});

describe('render with a launcher in the data root', () => {
  const o = { repo: '/Users/me/.claude/plugins/cache/bragstash/bragstash/0.2.0', nodePath: '/usr/local/bin/node', cadence: 'daily', home: '/Users/me', logDir: '/Users/me/.bragstash/state', launcher: '/Users/me/.bragstash/state/launcher.mjs', dataHome: '/Users/me/.bragstash' };
  const all = (r) => r.files.map((f) => f.content).join('\n');
  it.each([['launchd', launchd], ['systemd', systemd], ['cron', cron], ['taskscheduler', taskscheduler]])(
    '%s runs the launcher from the data root and never names the versioned plugin folder', (_, m) => {
      const text = all(m.render(o));
      expect(text).toContain('/Users/me/.bragstash/state/launcher.mjs');
      expect(text).not.toContain('0.2.0');
    });
});
