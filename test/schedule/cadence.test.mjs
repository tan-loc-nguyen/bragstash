import { describe, it, expect } from 'vitest';
import { cadenceToCalendar, latestSlot, nextSlot, classifyStart } from '../../scripts/lib/schedulers/cadence.mjs';
import { UsageError } from '../../scripts/lib/cli.mjs';

// 2025-06-30 is a Monday.
const at = (d, h, m = 0) => new Date(2025, 5, d, h, m);

describe('cadenceToCalendar', () => {
  it('defaults to 02:00', () => {
    expect(cadenceToCalendar('weekdays')).toEqual({ hour: 2, minute: 0, weekdays: [1, 2, 3, 4, 5] });
  });
  it('daily is every day and weekly is Monday', () => {
    expect(cadenceToCalendar('daily').weekdays).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(cadenceToCalendar('weekly', '23:30')).toEqual({ hour: 23, minute: 30, weekdays: [1] });
  });
  it('rejects a bad --at or cadence with a UsageError', () => {
    for (const bad of ['25:00', '2:60', 'noon', '02:0', '']) {
      expect(() => cadenceToCalendar('daily', bad)).toThrow(UsageError);
    }
    expect(() => cadenceToCalendar('hourly')).toThrow(UsageError);
  });
});

describe('latestSlot / classifyStart', () => {
  const cfg = { cadence: 'daily', at: '02:00' };
  it('returns the most recent slot at or before now', () => {
    expect(latestSlot(at(30, 8, 15), cfg)).toEqual(at(30, 2));
    expect(latestSlot(at(30, 1, 59), cfg)).toEqual(at(29, 2));
    expect(latestSlot(at(30, 2, 0), cfg)).toEqual(at(30, 2));
  });
  it('skips days outside the cadence', () => {
    // Sunday 2025-06-29 08:00 on weekdays -> Friday 06-27 02:00
    expect(latestSlot(at(29, 8), { cadence: 'weekdays', at: '02:00' })).toEqual(at(27, 2));
  });
  it('weekly runs Monday', () => {
    expect(latestSlot(at(29, 8), { cadence: 'weekly', at: '02:00' })).toEqual(at(23, 2));
  });
  it('is not late within 30 minutes', () => {
    expect(classifyStart(at(30, 2, 10), cfg)).toEqual({ slot: at(30, 2), late: false });
    expect(classifyStart(at(30, 2, 30), cfg).late).toBe(false);
  });
  it('is late after 30 minutes', () => {
    expect(classifyStart(at(30, 8, 15), cfg)).toEqual({ slot: at(30, 2), late: true });
  });
  it('nextSlot is strictly after now', () => {
    expect(nextSlot(at(30, 2, 0), cfg)).toEqual(new Date(2025, 6, 1, 2));
  });
});
