import { UsageError } from '../cli.mjs';

export const DEFAULT_AT = '02:00';
export const LATE_MS = 30 * 60 * 1000;
const WEEKDAYS = { daily: [0, 1, 2, 3, 4, 5, 6], weekdays: [1, 2, 3, 4, 5], weekly: [1] }; // 0 = Sunday

export function parseAt(at = DEFAULT_AT) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(at));
  const hour = m && Number(m[1]);
  const minute = m && Number(m[2]);
  if (!m || hour > 23 || minute > 59) throw new UsageError(`--at must be HH:MM, 00:00 to 23:59 (got "${at}")`);
  return { hour, minute };
}

export function cadenceToCalendar(cadence, at = DEFAULT_AT) {
  if (!Object.hasOwn(WEEKDAYS, cadence)) throw new UsageError(`cadence must be daily, weekdays or weekly (got "${cadence}")`);
  return { ...parseAt(at), weekdays: [...WEEKDAYS[cadence]] };
}

const slotOn = (day, { hour, minute }) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute);

// cfg = {cadence, at}. Local time throughout.
export function latestSlot(now, cfg) {
  const cal = cadenceToCalendar(cfg.cadence, cfg.at);
  for (let i = 0; i <= 8; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    if (!cal.weekdays.includes(day.getDay())) continue;
    const slot = slotOn(day, cal);
    if (slot <= now) return slot;
  }
  throw new Error('no slot found');
}

export function nextSlot(now, cfg) {
  const cal = cadenceToCalendar(cfg.cadence, cfg.at);
  for (let i = 0; i <= 8; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    if (!cal.weekdays.includes(day.getDay())) continue;
    const slot = slotOn(day, cal);
    if (slot > now) return slot;
  }
  throw new Error('no slot found');
}

export function classifyStart(now, cfg) {
  const slot = latestSlot(now, cfg);
  return { slot, late: now - slot > LATE_MS };
}
