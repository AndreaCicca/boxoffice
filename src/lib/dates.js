export const DAILY_RELEASE_HOUR = 6;

const IT_MONTHS_SHORT = [
  'gen', 'feb', 'mar', 'apr', 'mag', 'giu',
  'lug', 'ago', 'set', 'ott', 'nov', 'dic'
];

const IT_MONTHS_LONG = [
  'gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'
];

const IT_WEEKDAYS_SHORT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

/**
 * Format a Date object as YYYY-MM-DD in local time (avoiding UTC midnight shifts).
 * @param {Date} date
 * @returns {string}
 */
export function formatIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Return today's date as YYYY-MM-DD in local time.
 * @returns {string}
 */
export function todayIsoDate() {
  return formatIsoDate(new Date());
}

/**
 * Parse a YYYY-MM-DD or ISO timestamp string into a local Date at noon to avoid DST edge cases.
 * @param {string} iso
 * @returns {Date}
 */
export function parseIsoDate(iso) {
  const datePart = String(iso).slice(0, 10);
  const [y, m, d] = datePart.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

/**
 * Validate YYYY-MM-DD format and calendar validity.
 * @param {string} iso
 * @returns {boolean}
 */
export function isValidIsoDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return false;
  const parsed = parseIsoDate(iso);
  return formatIsoDate(parsed) === iso;
}

/**
 * Add signed days to a YYYY-MM-DD string.
 * @param {string} iso
 * @param {number} delta
 * @returns {string}
 */
export function addDays(iso, delta) {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + delta);
  return formatIsoDate(d);
}

/**
 * Compute signed difference in calendar days (toIso - fromIso).
 * @param {string} fromIso
 * @param {string} toIso
 * @returns {number}
 */
export function diffDays(fromIso, toIso) {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/**
 * Format YYYY-MM-DD as "10 dic 2026".
 * @param {string} iso
 * @returns {string}
 */
export function formatItalianDate(iso) {
  const d = parseIsoDate(iso);
  return `${d.getDate()} ${IT_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Format YYYY-MM-DD as "10 dic" (compact axis label) or with weekday.
 * @param {string} iso
 * @param {boolean} withWeekday
 * @returns {string}
 */
export function formatItalianDayShort(iso, withWeekday = false) {
  const d = parseIsoDate(iso);
  const base = `${d.getDate()} ${IT_MONTHS_SHORT[d.getMonth()]}`;
  return withWeekday ? `${IT_WEEKDAYS_SHORT[d.getDay()]} ${base}` : base;
}

/**
 * Format YYYY-MM-DD as "10 dicembre 2026".
 * @param {string} iso
 * @returns {string}
 */
export function formatItalianDateLong(iso) {
  const d = parseIsoDate(iso);
  return `${d.getDate()} ${IT_MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Format an inclusive range cleanly in Italian.
 * @param {string} fromIso
 * @param {string} toIso
 * @returns {string}
 */
export function formatItalianRange(fromIso, toIso) {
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
 * @param {string} fromIso
 * @param {string} toIso
 * @returns {{ prevFrom: string, prevTo: string, daysCount: number }}
 */
export function getPreviousPeriod(fromIso, toIso) {
  const daysCount = Math.max(1, diffDays(fromIso, toIso) + 1);
  const prevTo = addDays(fromIso, -1);
  const prevFrom = addDays(prevTo, -(daysCount - 1));
  return { prevFrom, prevTo, daysCount };
}

/**
 * Compute the most recent Italian cinema weekend (Thursday-Sunday) on or before latestIso.
 * If latestIso is Thu/Fri/Sat/Sun, returns Thursday..latestIso (current active weekend).
 * If latestIso is Mon/Tue/Wed, returns the immediately preceding Thu..Sun weekend.
 * @param {string} latestIso
 * @returns {{ from: string, to: string }}
 */
export function getLastWeekendRange(latestIso) {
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
 * @param {string} latestIso
 * @returns {{ from: string, to: string }}
 */
export function getCurrentWeekRange(latestIso) {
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
 * @param {string} latestIso
 * @returns {{ from: string, to: string }}
 */
export function getCurrentYearRange(latestIso) {
  return {
    from: `${latestIso.slice(0, 4)}-01-01`,
    to: latestIso
  };
}

/**
 * Shift a YYYY-MM-DD date by deltaYears (clamping Feb 29 to Feb 28 if needed).
 * @param {string} iso
 * @param {number} deltaYears
 * @returns {string}
 */
export function shiftYearIso(iso, deltaYears) {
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
 * @param {string} todayIso
 * @returns {{ from: string, to: string }}
 */
export function getLastCompletedWeekendRange(todayIso) {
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
 * @param {Array<{ id: string, from: string, to: string }>} indexItems
 * @param {string} todayIso
 */
export function detectTop50Gaps(indexItems = [], todayIso) {
  const lastCompleted = getLastCompletedWeekendRange(todayIso);
  if (!indexItems.length) {
    return {
      lastCompleted,
      missingLatest: lastCompleted,
      missingCountSinceLatest: 1,
      internalGapAfterIds: new Set(),
      missingRangesChronological: []
    };
  }

  const desc = [...indexItems].sort((a, b) => b.to.localeCompare(a.to));
  const newestTo = desc[0].to;
  const daysBehind = diffDays(newestTo, lastCompleted.to);
  const missingLatest = daysBehind >= 5 ? lastCompleted : null;
  const missingCountSinceLatest = daysBehind >= 5 ? Math.max(1, Math.round(daysBehind / 7)) : 0;

  const internalGapAfterIds = new Set();
  for (let i = 0; i < desc.length - 1; i += 1) {
    const newer = desc[i];
    const older = desc[i + 1];
    if (diffDays(older.to, newer.to) > 10) {
      internalGapAfterIds.add(newer.id);
    }
  }

  const oldestTo = desc[desc.length - 1].to;
  const missingRangesChronological = [];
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
 * @param {string} fromIso
 * @param {string} toIso
 * @returns {string[]}
 */
export function enumerateDates(fromIso, toIso) {
  const total = diffDays(fromIso, toIso);
  if (total < 0) return [];
  const list = [];
  for (let i = 0; i <= total; i += 1) {
    list.push(addDays(fromIso, i));
  }
  return list;
}

/**
 * Return current date and time parts in the Europe/Rome timezone.
 * Falls back to local Date getters if Intl timezone formatting fails.
 * @param {Date} now
 * @returns {{ isoDate: string, hour: number, minute: number, second: number }}
 */
export function getRomeDateTimeParts(now = new Date()) {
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
    const map = {};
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
 * @param {Date} now
 * @param {number} releaseHour
 * @returns {boolean}
 */
export function isBeforeDailyReleaseHour(now = new Date(), releaseHour = DAILY_RELEASE_HOUR) {
  return getRomeDateTimeParts(now).hour < releaseHour;
}

/**
 * Return the maximum allowed box office date (YYYY-MM-DD) based on Europe/Rome time:
 * - Before releaseHour (default 06:00): today - 2
 * - From releaseHour onward: today - 1
 * @param {Date} now
 * @param {number} releaseHour
 * @returns {string}
 */
export function getMaxAvailableBoxOfficeDate(now = new Date(), releaseHour = DAILY_RELEASE_HOUR) {
  const { isoDate, hour } = getRomeDateTimeParts(now);
  return hour < releaseHour ? addDays(isoDate, -2) : addDays(isoDate, -1);
}

/**
 * Return milliseconds remaining until releaseHour:00:05 Rome time.
 * Returns 0 if already at or past releaseHour today.
 * @param {Date} now
 * @param {number} releaseHour
 * @returns {number}
 */
export function msUntilDailyRelease(now = new Date(), releaseHour = DAILY_RELEASE_HOUR) {
  const { hour, minute, second } = getRomeDateTimeParts(now);
  if (hour >= releaseHour) return 0;
  return (((releaseHour - hour) * 3600) - (minute * 60) - second + 5) * 1000;
}

/**
 * Return structured Italian calendar parts for a YYYY-MM-DD date.
 * @param {string} iso
 */
export function getItalianDateParts(iso) {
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
