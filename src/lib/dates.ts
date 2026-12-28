import type { DateRange, Top50GapsResult, Top50IndexItem } from '../types/boxoffice.ts';

export const DAILY_RELEASE_HOUR = 6;

const IT_MONTHS_SHORT = [
  'gen', 'feb', 'mar', 'apr', 'mag', 'giu',
  'lug', 'ago', 'set', 'ott', 'nov', 'dic'
] as const;

const IT_MONTHS_LONG = [
  'gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'
] as const;

const IT_WEEKDAYS_SHORT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'] as const;

export interface PreviousPeriod {
  prevFrom: string;
  prevTo: string;
  daysCount: number;
}

export interface RomeDateTimeParts {
  isoDate: string;
  hour: number;
  minute: number;
  second: number;
}

export interface ItalianDateParts {
  iso: string;
  day: number;
  monthIndex: number;
  monthShort: string;
  monthLong: string;
  year: number;
  weekdayIndex: number;
  weekdayShort: string;
  isWeekend: boolean;
}

/**
 * Format a Date object as YYYY-MM-DD in local time (avoiding UTC midnight shifts).
 */
export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Return today's date as YYYY-MM-DD in local time.
 */
export function todayIsoDate(): string {
  return formatIsoDate(new Date());
}

/**
 * Parse a YYYY-MM-DD or ISO timestamp string into a local Date at noon to avoid DST edge cases.
 */
export function parseIsoDate(iso: string): Date {
  const datePart = String(iso).slice(0, 10);
  const [y, m, d] = datePart.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

/**
 * Validate YYYY-MM-DD format and calendar validity.
 */
export function isValidIsoDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return false;
  const parsed = parseIsoDate(iso);
  return formatIsoDate(parsed) === iso;
}

/**
 * Add signed days to a YYYY-MM-DD string.
 */
export function addDays(iso: string, delta: number): string {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + delta);
  return formatIsoDate(d);
}

/**
 * Compute signed difference in calendar days (toIso - fromIso).
 */
export function diffDays(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/**
 * Format YYYY-MM-DD as "10 dic 2026".
 */
export function formatItalianDate(iso: string): string {
  const d = parseIsoDate(iso);
  return `${d.getDate()} ${IT_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Format YYYY-MM-DD as "10 dic" (compact axis label) or with weekday.
 */
export function formatItalianDayShort(iso: string, withWeekday = false): string {
  const d = parseIsoDate(iso);
  const base = `${d.getDate()} ${IT_MONTHS_SHORT[d.getMonth()]}`;
  return withWeekday ? `${IT_WEEKDAYS_SHORT[d.getDay()]} ${base}` : base;
}

/**
 * Format YYYY-MM-DD as "10 dicembre 2026".
 */
export function formatItalianDateLong(iso: string): string {
  const d = parseIsoDate(iso);
  return `${d.getDate()} ${IT_MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Format an inclusive range cleanly in Italian.
 */
export function formatItalianRange(fromIso: string, toIso: string): string {
  if (fromIso === toIso) {
    return formatItalianDateLong(fromIso);
  }
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${a.getDate()}–${b.getDate()} ${IT_MONTHS_LONG[b.getMonth()]} ${b.getFullYear()}`;
  }
  if (a.getFullYear() === b.getFullYear()) {
    return `${a.getDate()} ${IT_MONTHS_LONG[a.getMonth()]} – ${b.getDate()} ${IT_MONTHS_LONG[b.getMonth()]} ${b.getFullYear()}`;
  }
  return `${formatItalianDateLong(fromIso)} – ${formatItalianDateLong(toIso)}`;
}

/**
 * Return the immediately preceding period of identical inclusive day count.
 */
export function getPreviousPeriod(fromIso: string, toIso: string): PreviousPeriod {
  const daysCount = Math.max(1, diffDays(fromIso, toIso) + 1);
  const prevTo = addDays(fromIso, -1);
  const prevFrom = addDays(prevTo, -(daysCount - 1));
  return { prevFrom, prevTo, daysCount };
}

/**
 * Compute the most recent Italian cinema weekend (Thursday-Sunday) on or before latestIso.
 * If latestIso is Thu/Fri/Sat/Sun, returns Thursday..latestIso (current active weekend).
 * If latestIso is Mon/Tue/Wed, returns the immediately preceding Thu..Sun weekend.
 */
export function getLastWeekendRange(latestIso: string): DateRange {
  const d = parseIsoDate(latestIso);
  const day = d.getDay(); // 0=Sun, 1=Mon, ..., 4=Thu, 5=Fri, 6=Sat
  if (day >= 4) {
    return {
      from: addDays(latestIso, -(day - 4)),
      to: latestIso
    };
  }
  if (day === 0) {
    return {
      from: addDays(latestIso, -3),
      to: latestIso
    };
  }
  // Mon (1), Tue (2), Wed (3) -> previous Sun is -day, previous Thu is -(day + 3)
  return {
    from: addDays(latestIso, -(day + 3)),
    to: addDays(latestIso, -day)
  };
}

/**
 * Return Monday of latestIso's week through latestIso ("Settimana Corrente" on Cinetel homepage).
 */
export function getCurrentWeekRange(latestIso: string): DateRange {
  const d = parseIsoDate(latestIso);
  const day = d.getDay(); // 0=Sun, 1=Mon, ...
  const offsetFromMonday = day === 0 ? 6 : day - 1;
  return {
    from: addDays(latestIso, -offsetFromMonday),
    to: latestIso
  };
}

/**
 * Return Jan 1 of latestIso's year through latestIso ("Anno Corrente" on Cinetel homepage).
 */
export function getCurrentYearRange(latestIso: string): DateRange {
  return {
    from: `${latestIso.slice(0, 4)}-01-01`,
    to: latestIso
  };
}

/**
 * Shift a YYYY-MM-DD date by deltaYears (clamping Feb 29 to Feb 28 if needed).
 */
export function shiftYearIso(iso: string, deltaYears: number): string {
  const d = parseIsoDate(iso);
  const targetYear = d.getFullYear() + deltaYears;
  const month = d.getMonth();
  const day = d.getDate();
  const shifted = new Date(targetYear, month, day, 12, 0, 0, 0);
  if (shifted.getMonth() !== month) {
    return formatIsoDate(new Date(targetYear, month + 1, 0, 12, 0, 0, 0));
  }
  return formatIsoDate(shifted);
}

/**
 * Return the most recently completed Italian cinema weekend (Thu–Sun) strictly before todayIso.
 */
export function getLastCompletedWeekendRange(todayIso: string): DateRange {
  const d = parseIsoDate(todayIso);
  const day = d.getDay(); // 0=Sun, 1=Mon, ...
  const offsetToSun = day === 0 ? -7 : -day;
  const to = addDays(todayIso, offsetToSun);
  const from = addDays(to, -3);
  return { from, to };
}

/**
 * Inspect sorted (descending) Top 50 index items against todayIso to detect:
 * - missingLatest: latest completed Thu–Sun weekend not yet published (diff >= 5 days)
 * - internalGapAfterIds: Set of index item IDs where the next older entry is > 10 days earlier
 * - missingRangesChronological: missing Thu–Sun ranges between oldest archived and lastCompleted
 */
export function detectTop50Gaps(
  indexItems: Pick<Top50IndexItem, 'id' | 'from' | 'to'>[] = [],
  todayIso: string
): Top50GapsResult {
  const lastCompleted = getLastCompletedWeekendRange(todayIso);
  if (!indexItems.length) {
    return {
      lastCompleted,
      missingLatest: lastCompleted,
      missingCountSinceLatest: 1,
      internalGapAfterIds: new Set<string>(),
      missingRangesChronological: []
    };
  }

  const desc = [...indexItems].sort((a, b) => b.to.localeCompare(a.to));
  const newestTo = desc[0].to;
  const daysBehind = diffDays(newestTo, lastCompleted.to);
  const missingLatest = daysBehind >= 5 ? lastCompleted : null;
  const missingCountSinceLatest = daysBehind >= 5 ? Math.max(1, Math.round(daysBehind / 7)) : 0;

  const internalGapAfterIds = new Set<string>();
  for (let i = 0; i < desc.length - 1; i += 1) {
    const newer = desc[i];
    const older = desc[i + 1];
    if (diffDays(older.to, newer.to) > 10) {
      internalGapAfterIds.add(newer.id);
    }
  }

  const oldestTo = desc[desc.length - 1].to;
  const missingRangesChronological: DateRange[] = [];
  let cursorTo = addDays(oldestTo, 7);
  while (cursorTo <= lastCompleted.to) {
    const covered = desc.some((item) => Math.abs(diffDays(item.to, cursorTo)) <= 3);
    if (!covered) {
      missingRangesChronological.push({
        from: addDays(cursorTo, -3),
        to: cursorTo
      });
    }
    cursorTo = addDays(cursorTo, 7);
  }

  return {
    lastCompleted,
    missingLatest,
    missingCountSinceLatest,
    internalGapAfterIds,
    missingRangesChronological
  };
}

/**
 * Enumerate every YYYY-MM-DD date from fromIso through toIso inclusive.
 */
export function enumerateDates(fromIso: string, toIso: string): string[] {
  const total = diffDays(fromIso, toIso);
  if (total < 0) return [];
  const list: string[] = [];
  for (let i = 0; i <= total; i += 1) {
    list.push(addDays(fromIso, i));
  }
  return list;
}

/**
 * Return current date and time parts in the Europe/Rome timezone.
 * Falls back to local Date getters if Intl timezone formatting fails.
 */
export function getRomeDateTimeParts(now: Date = new Date()): RomeDateTimeParts {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Rome',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    const parts = formatter.formatToParts(now);
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = part.value;
      }
    }
    return {
      isoDate: `${map.year}-${map.month}-${map.day}`,
      hour: Number(map.hour) % 24,
      minute: Number(map.minute),
      second: Number(map.second)
    };
  } catch {
    return {
      isoDate: formatIsoDate(now),
      hour: now.getHours(),
      minute: now.getMinutes(),
      second: now.getSeconds()
    };
  }
}

/**
 * Return true if the current Rome time is strictly before the daily box office release hour.
 */
export function isBeforeDailyReleaseHour(
  now: Date = new Date(),
  releaseHour: number = DAILY_RELEASE_HOUR
): boolean {
  return getRomeDateTimeParts(now).hour < releaseHour;
}

/**
 * Return the maximum allowed box office date (YYYY-MM-DD) based on Europe/Rome time:
 * - Before releaseHour (default 06:00): today - 2
 * - From releaseHour onward: today - 1
 */
export function getMaxAvailableBoxOfficeDate(
  now: Date = new Date(),
  releaseHour: number = DAILY_RELEASE_HOUR
): string {
  const { isoDate, hour } = getRomeDateTimeParts(now);
  return hour < releaseHour ? addDays(isoDate, -2) : addDays(isoDate, -1);
}

/**
 * Return milliseconds remaining until releaseHour:00:05 Rome time.
 * Returns 0 if already at or past releaseHour today.
 */
export function msUntilDailyRelease(
  now: Date = new Date(),
  releaseHour: number = DAILY_RELEASE_HOUR
): number {
  const { hour, minute, second } = getRomeDateTimeParts(now);
  if (hour >= releaseHour) return 0;
  return (((releaseHour - hour) * 3600) - (minute * 60) - second + 5) * 1000;
}

/**
 * Return structured Italian calendar parts for a YYYY-MM-DD date.
 */
export function getItalianDateParts(iso: string): ItalianDateParts {
  const d = parseIsoDate(iso);
  const weekdayIndex = d.getDay();
  const monthIndex = d.getMonth();
  return {
    iso,
    day: d.getDate(),
    monthIndex,
    monthShort: IT_MONTHS_SHORT[monthIndex],
    monthLong: IT_MONTHS_LONG[monthIndex],
    year: d.getFullYear(),
    weekdayIndex,
    weekdayShort: IT_WEEKDAYS_SHORT[weekdayIndex],
    isWeekend: weekdayIndex === 0 || weekdayIndex === 6
  };
}
