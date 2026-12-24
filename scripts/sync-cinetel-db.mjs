import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import {
  addDays,
  enumerateDates,
  getMaxAvailableBoxOfficeDate,
  isValidIsoDate
} from '../src/lib/dates.js';

const EARLIEST_API_DATE = '1994-08-01';
const CINETEL_API_BASE = 'https://api30.cinetel.it/api/Home/boxoffice';
const CINETEL_CONFIG_URL = 'https://api30.cinetel.it/api/Home/configuration';
const RELEASE_ASSET_URL =
  'https://github.com/AndreaCicca/boxoffice/releases/download/database-latest/cinetel-boxoffice.sqlite';
const RETRY_DELAYS_MS = [500, 1500, 3500, 7000];
const FLOAT_EPSILON = 0.005;
const SCHEMA_VERSION = 1;

function parseArgs(argv) {
  const opts = {
    from: null,
    to: null,
    backfillAll: false,
    backfillDays: 0,
    recentDays: 14,
    activeLookbackDays: 365,
    activeChangeGraceDays: 60,
    refreshAllAnchors: false,
    noAnchorRefresh: false,
    concurrency: 4,
    dataDir: join(process.cwd(), 'data', 'cinetel'),
    publicDir: join(process.cwd(), 'public', 'data', 'cinetel')
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--from' && next) {
      opts.from = next;
      i += 1;
    } else if (arg === '--to' && next) {
      opts.to = next;
      i += 1;
    } else if (arg === '--backfill-all') {
      opts.backfillAll = true;
    } else if (arg === '--backfill-days' && next) {
      opts.backfillDays = Math.max(0, Number.parseInt(next, 10) || 0);
      i += 1;
    } else if (arg === '--recent-days' && next) {
      opts.recentDays = Math.max(1, Number.parseInt(next, 10) || 14);
      i += 1;
    } else if (arg === '--active-lookback-days' && next) {
      opts.activeLookbackDays = Math.max(0, Number.parseInt(next, 10) || 365);
      i += 1;
    } else if (arg === '--active-change-grace-days' && next) {
      opts.activeChangeGraceDays = Math.max(0, Number.parseInt(next, 10) || 60);
      i += 1;
    } else if (arg === '--refresh-all-anchors') {
      opts.refreshAllAnchors = true;
    } else if (arg === '--no-anchor-refresh') {
      opts.noAnchorRefresh = true;
    } else if (arg === '--concurrency' && next) {
      const parsed = Number.parseInt(next, 10) || 4;
      opts.concurrency = Math.min(6, Math.max(1, parsed));
      i += 1;
    } else if (arg === '--data-dir' && next) {
      opts.dataDir = next;
      i += 1;
    } else if (arg === '--public-dir' && next) {
      opts.publicDir = next;
      i += 1;
    }
  }

  if (opts.from && !isValidIsoDate(opts.from)) {
    throw new Error(`Data --from non valida: ${opts.from}`);
  }
  if (opts.to && !isValidIsoDate(opts.to)) {
    throw new Error(`Data --to non valida: ${opts.to}`);
  }
  if (opts.from && opts.to && opts.from > opts.to) {
    [opts.from, opts.to] = [opts.to, opts.from];
  }

  return opts;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function roundEur(val) {
  const num = Number(val) || 0;
  return Math.round(num * 100) / 100;
}

function normalizeItem(raw, idx) {
  return {
    progFilm: Number(raw.progFilm),
    pos: Number(raw.pos ?? idx + 1),
    titolo: String(raw.titolo ?? '').trim(),
    primaProg: raw.primaProg ? String(raw.primaProg).slice(0, 10) : '',
    nazione: String(raw.nazione ?? 'N/D').trim().toUpperCase(),
    distribuzione: String(raw.distribuzione ?? 'N/D').trim(),
    incasso: roundEur(raw.incasso),
    presenze: Math.round(Number(raw.presenze) || 0),
    allIncasso: roundEur(raw.allIncasso),
    allPresenze: Math.round(Number(raw.allPresenze) || 0),
    anteprima: Boolean(raw.anteprima)
  };
}

function toDailyEntry(item) {
  return {
    progFilm: item.progFilm,
    pos: item.pos,
    incasso: item.incasso,
    presenze: item.presenze,
    anteprima: item.anteprima
  };
}

async function fetchDayWithRetry(date) {
  const url = `${CINETEL_API_BASE}/${date}/${date}/false`;
  let lastError = 'Unknown error';

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(15000)
      });

      if (res.status === 204) {
        return { status: 'empty', date, items: [] };
      }

      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status} ${res.statusText}`;
        if (attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        return { status: 'error', date, error: lastError };
      }

      if (!res.ok) {
        return { status: 'error', date, error: `HTTP ${res.status} ${res.statusText}` };
      }

      const text = await res.text();
      if (!text || !text.trim()) {
        return { status: 'empty', date, items: [] };
      }

      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        return { status: 'empty', date, items: [] };
      }

      const items = parsed
        .map((raw, idx) => normalizeItem(raw, idx))
        .filter((item) => Number.isFinite(item.progFilm) && item.progFilm > 0)
        .sort((a, b) => a.pos - b.pos || a.progFilm - b.progFilm);

      return { status: items.length > 0 ? 'ok' : 'empty', date, items };
    } catch (err) {
      lastError = err?.message || String(err);
      if (attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      return { status: 'error', date, error: lastError };
    }
  }

  return { status: 'error', date, error: lastError };
}

async function fetchPool(dates, concurrency, onResult) {
  const uniqueDates = [...new Set(dates)];
  if (!uniqueDates.length) return { ok: 0, empty: 0, error: 0 };

  let cursor = 0;
  let ok = 0;
  let empty = 0;
  let error = 0;

  async function worker() {
    while (cursor < uniqueDates.length) {
      const idx = cursor;
      cursor += 1;
      const date = uniqueDates[idx];
      const result = await fetchDayWithRetry(date);
      if (result.status === 'ok') ok += 1;
      else if (result.status === 'empty') empty += 1;
      else error += 1;
      if (onResult) onResult(result);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, uniqueDates.length) }, () => worker());
  await Promise.all(workers);
  return { ok, empty, error };
}

async function resolveLatestAvailableDate(explicitTo) {
  if (explicitTo) {
    return explicitTo;
  }

  const maxDailyDate = getMaxAvailableBoxOfficeDate();
  let candidateDate = maxDailyDate;

  try {
    const res = await fetch(CINETEL_CONFIG_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    if (res.ok) {
      const cfg = await res.json();
      const seasonTo = String(cfg.currentSeasonDateTo || '').slice(0, 10);
      if (isValidIsoDate(seasonTo) && seasonTo < maxDailyDate) {
        candidateDate = seasonTo;
      }
    }
  } catch {
    // Fallback to maxDailyDate
  }

  for (let offset = 0; offset <= 10; offset += 1) {
    const candidate = addDays(candidateDate, -offset);
    if (candidate < EARLIEST_API_DATE) break;
    const probe = await fetchDayWithRetry(candidate);
    if (probe.status === 'ok' && probe.items.length > 0) {
      return candidate;
    }
  }

  throw new Error(`Impossibile trovare una data consolidata recente a partire da ${candidateDate}.`);
}

function readJsonSafe(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function serializeRecordMap(mapObj) {
  const keys = Object.keys(mapObj).sort();
  if (!keys.length) return '{}\n';
  const lines = keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(mapObj[k])}`);
  return `{\n${lines.join(',\n')}\n}\n`;
}

function serializeFilmsArray(filmsMap) {
  const list = [...filmsMap.values()].sort((a, b) => a.progFilm - b.progFilm);
  if (!list.length) return '[]\n';
  const lines = list.map((f) => `  ${JSON.stringify(f)}`);
  return `[\n${lines.join(',\n')}\n]\n`;
}

function loadYearlyDir(dirPath) {
  const byYear = new Map();
  if (!existsSync(dirPath)) return byYear;
  const files = readdirSync(dirPath)
    .filter((f) => /^\d{4}\.json$/.test(f))
    .sort();
  for (const file of files) {
    const year = file.slice(0, 4);
    const data = readJsonSafe(join(dirPath, file), {});
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      byYear.set(year, data);
    }
  }
  return byYear;
}

function saveYearFile(dirPath, year, data) {
  mkdirSync(dirPath, { recursive: true });
  writeFileSync(join(dirPath, `${year}.json`), serializeRecordMap(data), 'utf8');
}

function loadFilmsMap(filmsPath) {
  const map = new Map();
  const raw = readJsonSafe(filmsPath, []);
  if (!Array.isArray(raw)) return map;
  for (const film of raw) {
    const id = Number(film?.progFilm);
    if (Number.isFinite(id) && id > 0) {
      map.set(id, { ...film, progFilm: id });
    }
  }
  return map;
}

function recomputeFilmDailyStats(filmsMap, dailyByYear) {
  const statsMap = new Map();

  const years = [...dailyByYear.keys()].sort();
  for (const year of years) {
    const yearObj = dailyByYear.get(year);
    const dates = Object.keys(yearObj).sort();
    for (const date of dates) {
      const entries = yearObj[date];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        const id = Number(entry.progFilm);
        if (!Number.isFinite(id) || id <= 0) continue;

        let st = statsMap.get(id);
        if (!st) {
          st = {
            firstTop10Date: date,
            lastTop10Date: date,
            anchorDate: date,
            peakPos: entry.pos,
            daysInTop10: 0,
            bestDayDate: date,
            bestDayIncasso: entry.incasso,
            bestDayPresenze: entry.presenze,
            _anchorPos: entry.pos,
            _anchorDate: date,
            _seenDates: new Set()
          };
          statsMap.set(id, st);
        }

        if (!st._seenDates.has(date)) {
          st._seenDates.add(date);
          st.daysInTop10 += 1;
        }
        if (date < st.firstTop10Date) st.firstTop10Date = date;
        if (date > st.lastTop10Date) st.lastTop10Date = date;

        if (entry.pos < st.peakPos) {
          st.peakPos = entry.pos;
        }
        if (
          entry.pos < st._anchorPos ||
          (entry.pos === st._anchorPos && date >= st._anchorDate)
        ) {
          st._anchorPos = entry.pos;
          st._anchorDate = date;
          st.anchorDate = date;
        }

        if (
          entry.incasso > st.bestDayIncasso ||
          (entry.incasso === st.bestDayIncasso && entry.presenze > st.bestDayPresenze) ||
          (entry.incasso === st.bestDayIncasso &&
            entry.presenze === st.bestDayPresenze &&
            date >= st.bestDayDate)
        ) {
          st.bestDayDate = date;
          st.bestDayIncasso = entry.incasso;
          st.bestDayPresenze = entry.presenze;
        }
      }
    }
  }

  for (const [id, st] of statsMap.entries()) {
    const existing = filmsMap.get(id);
    if (!existing) continue;
    existing.firstTop10Date = st.firstTop10Date;
    existing.lastTop10Date = st.lastTop10Date;
    existing.anchorDate = st.anchorDate;
    existing.peakPos = st.peakPos;
    existing.daysInTop10 = st.daysInTop10;
    existing.bestDayDate = st.bestDayDate;
    existing.bestDayIncasso = roundEur(st.bestDayIncasso);
    existing.bestDayPresenze = Math.round(st.bestDayPresenze || 0);
  }
}

function computeArchiveStats(dailyByYear, filmsMap, snapshotsByYear) {
  let oldestSyncedDate = null;
  let latestSyncedDate = null;
  let totalDaysChecked = 0;
  let totalDaysWithData = 0;
  let totalDailyRows = 0;

  const presentDates = new Set();

  for (const year of [...dailyByYear.keys()].sort()) {
    const yearObj = dailyByYear.get(year);
    for (const date of Object.keys(yearObj)) {
      presentDates.add(date);
      totalDaysChecked += 1;
      const entries = yearObj[date];
      if (Array.isArray(entries) && entries.length > 0) {
        totalDaysWithData += 1;
        totalDailyRows += entries.length;
      }
      if (!oldestSyncedDate || date < oldestSyncedDate) oldestSyncedDate = date;
      if (!latestSyncedDate || date > latestSyncedDate) latestSyncedDate = date;
    }
  }

  let missingHistoricalDaysCount = 0;
  if (latestSyncedDate && latestSyncedDate >= EARLIEST_API_DATE) {
    const allDates = enumerateDates(EARLIEST_API_DATE, latestSyncedDate);
    for (const d of allDates) {
      if (!presentDates.has(d)) missingHistoricalDaysCount += 1;
    }
  }

  const backfillComplete =
    Boolean(oldestSyncedDate && latestSyncedDate) &&
    oldestSyncedDate <= EARLIEST_API_DATE &&
    missingHistoricalDaysCount === 0;

  let totalSnapshots = 0;
  for (const yearObj of snapshotsByYear.values()) {
    for (const entries of Object.values(yearObj)) {
      if (Array.isArray(entries)) totalSnapshots += entries.length;
    }
  }

  return {
    oldestSyncedDate,
    latestSyncedDate,
    backfillComplete,
    missingHistoricalDaysCount,
    stats: {
      totalFilms: filmsMap.size,
      totalDaysChecked,
      totalDaysWithData,
      totalDailyRows,
      totalSnapshots
    }
  };
}

function selectAnchorDatesGreedy(targetFilmIds, filmsMap, dailyByYear) {
  if (!targetFilmIds.size) return [];

  const dateToFilms = new Map();
  const filmHasDate = new Set();

  for (const yearObj of dailyByYear.values()) {
    for (const [date, entries] of Object.entries(yearObj)) {
      if (!Array.isArray(entries) || !entries.length) continue;
      for (const entry of entries) {
        const id = Number(entry.progFilm);
        if (!targetFilmIds.has(id)) continue;
        let set = dateToFilms.get(date);
        if (!set) {
          set = new Set();
          dateToFilms.set(date, set);
        }
        set.add(id);
        filmHasDate.add(id);
      }
    }
  }

  // Fallback for any film whose anchorDate isn't found in loaded daily files
  for (const id of targetFilmIds) {
    if (filmHasDate.has(id)) continue;
    const film = filmsMap.get(id);
    if (film?.anchorDate && isValidIsoDate(film.anchorDate)) {
      let set = dateToFilms.get(film.anchorDate);
      if (!set) {
        set = new Set();
        dateToFilms.set(film.anchorDate, set);
      }
      set.add(id);
    }
  }

  const uncovered = new Set(targetFilmIds);
  const selectedDates = [];

  while (uncovered.size > 0) {
    let bestDate = null;
    let bestCount = 0;

    for (const [date, filmsSet] of dateToFilms.entries()) {
      let count = 0;
      for (const id of filmsSet) {
        if (uncovered.has(id)) count += 1;
      }
      if (count > bestCount || (count === bestCount && count > 0 && date > bestDate)) {
        bestCount = count;
        bestDate = date;
      }
    }

    if (!bestDate || bestCount === 0) break;

    selectedDates.push(bestDate);
    const covered = dateToFilms.get(bestDate);
    for (const id of covered) {
      uncovered.delete(id);
    }
    dateToFilms.delete(bestDate);
  }

  return selectedDates.sort();
}

function upsertSnapshot(snapshotsByYear, asOfDate, entry) {
  const year = asOfDate.slice(0, 4);
  let yearObj = snapshotsByYear.get(year);
  if (!yearObj) {
    yearObj = {};
    snapshotsByYear.set(year, yearObj);
  }
  let list = yearObj[asOfDate];
  if (!Array.isArray(list)) {
    list = [];
    yearObj[asOfDate] = list;
  }

  const idx = list.findIndex((item) => Number(item.progFilm) === entry.progFilm);
  if (idx >= 0) {
    list[idx] = entry;
  } else {
    list.push(entry);
  }
  list.sort((a, b) => a.progFilm - b.progFilm);
}

function isTotalChanged(prev, next) {
  if (!prev) return true;
  if (Math.abs((next.allIncasso || 0) - (prev.allIncasso || 0)) > FLOAT_EPSILON) return true;
  if (Math.round(next.allPresenze || 0) !== Math.round(prev.allPresenze || 0)) return true;
  return false;
}

function writeStepSummary(lines) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    appendFileSync(summaryPath, `${lines.join('\n')}\n`, 'utf8');
  } catch {
    // Ignore summary write errors outside CI
  }
}

function formatEur(n) {
  return `€${Number(n || 0).toLocaleString('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dailyDir = join(opts.dataDir, 'daily');
  const snapshotsDir = join(opts.dataDir, 'snapshots');
  const statePath = join(opts.dataDir, 'state.json');
  const filmsPath = join(opts.publicDir, 'films.json');
  const metaPath = join(opts.publicDir, 'meta.json');

  mkdirSync(dailyDir, { recursive: true });
  mkdirSync(snapshotsDir, { recursive: true });
  mkdirSync(opts.publicDir, { recursive: true });

  const prevState = readJsonSafe(statePath, {});
  const prevMeta = readJsonSafe(metaPath, {});
  const genresCache = readJsonSafe(join(opts.dataDir, 'genres.json'), {});
  const dailyByYear = loadYearlyDir(dailyDir);
  const snapshotsByYear = loadYearlyDir(snapshotsDir);
  const filmsMap = loadFilmsMap(filmsPath);

  // Save pre-run totals for change detection & snapshot logging
  const prevTotals = new Map();
  for (const [id, film] of filmsMap.entries()) {
    prevTotals.set(id, {
      allIncasso: roundEur(film.allIncasso),
      allPresenze: Math.round(Number(film.allPresenze) || 0)
    });
  }

  const latestAvailableDate = await resolveLatestAvailableDate(opts.to);
  console.log(`Ultima data consolidata Cinetel: ${latestAvailableDate}`);

  const activeCutoffDate = addDays(latestAvailableDate, -opts.activeLookbackDays);
  const graceCutoffDate = addDays(latestAvailableDate, -opts.activeChangeGraceDays);
  const touchedDailyYears = new Set();
  const touchedSnapshotYears = new Set();
  const seenFilmsThisRun = new Set();
  const snapshotChanges = new Map(); // progFilm -> { sourceDate, allIncasso, allPresenze, deltaIncasso, deltaPresenze, fromAnchor }
  const errors = [];
  let totalRequests = 0;

  function applyFetchResult(result, { recordDaily, fromAnchor }) {
    if (result.status === 'error') {
      errors.push({ date: result.date, error: result.error });
      return;
    }

    const year = result.date.slice(0, 4);
    if (recordDaily) {
      let yearObj = dailyByYear.get(year);
      if (!yearObj) {
        yearObj = {};
        dailyByYear.set(year, yearObj);
      }
      yearObj[result.date] = result.items.map(toDailyEntry);
      touchedDailyYears.add(year);
    }

    if (result.status !== 'ok') return;

    for (const item of result.items) {
      seenFilmsThisRun.add(item.progFilm);
      const prev = prevTotals.get(item.progFilm);
      let film = filmsMap.get(item.progFilm);
      const isNew = !film;

      if (!film) {
        const cachedGenre = genresCache[String(item.progFilm)];
        film = {
          progFilm: item.progFilm,
          titolo: item.titolo,
          primaProg: item.primaProg,
          nazione: item.nazione,
          distribuzione: item.distribuzione,
          allIncasso: item.allIncasso,
          allPresenze: item.allPresenze,
          firstTop10Date: result.date,
          lastTop10Date: result.date,
          anchorDate: result.date,
          peakPos: item.pos,
          daysInTop10: 1,
          bestDayDate: result.date,
          bestDayIncasso: item.incasso,
          bestDayPresenze: item.presenze,
          lastTotalChangeDate: null,
          lastCheckedDate: latestAvailableDate,
          imdbId: cachedGenre?.imdbId ?? null,
          genres: Array.isArray(cachedGenre?.genres) ? cachedGenre.genres : []
        };
        filmsMap.set(item.progFilm, film);
      } else {
        if (item.titolo) film.titolo = item.titolo;
        if (item.primaProg) film.primaProg = item.primaProg;
        if (item.nazione && item.nazione !== 'N/D') film.nazione = item.nazione;
        if (item.distribuzione && item.distribuzione !== 'N/D') {
          film.distribuzione = item.distribuzione;
        }
        film.allIncasso = item.allIncasso;
        film.allPresenze = item.allPresenze;
        film.lastCheckedDate = latestAvailableDate;
        const cachedGenre = genresCache[String(item.progFilm)];
        if (cachedGenre) {
          if (film.imdbId === undefined) film.imdbId = cachedGenre.imdbId ?? null;
          if (!Array.isArray(film.genres)) {
            film.genres = Array.isArray(cachedGenre.genres) ? cachedGenre.genres : [];
          }
        }
      }

      const isActive =
        (film.lastTop10Date && film.lastTop10Date >= activeCutoffDate) ||
        (film.primaProg && film.primaProg >= activeCutoffDate) ||
        result.date >= activeCutoffDate;

      const changedVsPrev = !isNew && isTotalChanged(prev, item);

      if ((isNew && isActive) || changedVsPrev) {
        const deltaIncasso = prev ? roundEur(item.allIncasso - prev.allIncasso) : item.allIncasso;
        const deltaPresenze = prev
          ? Math.round(item.allPresenze - prev.allPresenze)
          : item.allPresenze;

        // Track change only when active/recent or genuinely changed vs previously archived total
        if (isActive || changedVsPrev) {
          film.lastTotalChangeDate = latestAvailableDate;
          upsertSnapshot(snapshotsByYear, latestAvailableDate, {
            progFilm: item.progFilm,
            allIncasso: item.allIncasso,
            allPresenze: item.allPresenze,
            sourceDate: result.date
          });
          touchedSnapshotYears.add(latestAvailableDate.slice(0, 4));
          snapshotChanges.set(item.progFilm, {
            progFilm: item.progFilm,
            titolo: film.titolo,
            sourceDate: result.date,
            allIncasso: item.allIncasso,
            allPresenze: item.allPresenze,
            deltaIncasso,
            deltaPresenze,
            isNew,
            fromAnchor
          });
        }
      }
    }
  }

  function persistState({ lastActiveRefreshDate, lastFullRefreshDate } = {}) {
    recomputeFilmDailyStats(filmsMap, dailyByYear);

    for (const year of touchedDailyYears) {
      saveYearFile(dailyDir, year, dailyByYear.get(year));
    }
    touchedDailyYears.clear();

    for (const year of touchedSnapshotYears) {
      saveYearFile(snapshotsDir, year, snapshotsByYear.get(year));
    }
    touchedSnapshotYears.clear();

    writeFileSync(filmsPath, serializeFilmsArray(filmsMap), 'utf8');

    const archive = computeArchiveStats(dailyByYear, filmsMap, snapshotsByYear);
    const nowIso = new Date().toISOString();

    const statePayload = {
      schemaVersion: SCHEMA_VERSION,
      earliestApiDate: EARLIEST_API_DATE,
      oldestSyncedDate: archive.oldestSyncedDate,
      latestSyncedDate: archive.latestSyncedDate,
      backfillComplete: archive.backfillComplete,
      missingHistoricalDaysCount: archive.missingHistoricalDaysCount,
      lastRunAt: nowIso,
      lastActiveRefreshDate: lastActiveRefreshDate ?? prevState.lastActiveRefreshDate ?? null,
      lastFullRefreshDate: lastFullRefreshDate ?? prevState.lastFullRefreshDate ?? null,
      stats: archive.stats
    };

    const metaPayload = {
      schemaVersion: SCHEMA_VERSION,
      earliestApiDate: EARLIEST_API_DATE,
      oldestSyncedDate: archive.oldestSyncedDate,
      latestSyncedDate: archive.latestSyncedDate,
      backfillComplete: archive.backfillComplete,
      missingHistoricalDaysCount: archive.missingHistoricalDaysCount,
      lastRunAt: nowIso,
      stats: archive.stats,
      releaseAssetUrl: RELEASE_ASSET_URL,
      ...(Array.isArray(prevMeta.categories) ? { categories: prevMeta.categories } : {}),
      ...(prevMeta.genresCoverage ? { genresCoverage: prevMeta.genresCoverage } : {})
    };

    writeFileSync(statePath, `${JSON.stringify(statePayload, null, 2)}\n`, 'utf8');
    writeFileSync(metaPath, `${JSON.stringify(metaPayload, null, 2)}\n`, 'utf8');

    return statePayload;
  }

  // Helper to check if a date already exists in dailyByYear
  function hasDate(date) {
    const yearObj = dailyByYear.get(date.slice(0, 4));
    return Boolean(yearObj && Object.prototype.hasOwnProperty.call(yearObj, date));
  }

  // Phase A: Explicit range OR new + recent days
  const phaseADates = new Set();
  if (opts.from) {
    const rangeEnd = opts.to || latestAvailableDate;
    for (const d of enumerateDates(opts.from, rangeEnd)) {
      if (d <= latestAvailableDate) phaseADates.add(d);
    }
  } else {
    const startNew = prevState.latestSyncedDate
      ? addDays(prevState.latestSyncedDate, 1)
      : addDays(latestAvailableDate, -29);
    if (startNew <= latestAvailableDate) {
      for (const d of enumerateDates(
        startNew < EARLIEST_API_DATE ? EARLIEST_API_DATE : startNew,
        latestAvailableDate
      )) {
        phaseADates.add(d);
      }
    }

    const recentStart = addDays(latestAvailableDate, -(opts.recentDays - 1));
    for (const d of enumerateDates(
      recentStart < EARLIEST_API_DATE ? EARLIEST_API_DATE : recentStart,
      latestAvailableDate
    )) {
      phaseADates.add(d);
    }
  }

  const phaseAList = [...phaseADates].sort();
  if (phaseAList.length > 0) {
    console.log(
      `[Fase A] Fetch ${phaseAList.length} giorni (${phaseAList[0]} -> ${phaseAList[phaseAList.length - 1]})...`
    );
    totalRequests += phaseAList.length;
    const resA = await fetchPool(phaseAList, opts.concurrency, (result) =>
      applyFetchResult(result, { recordDaily: true, fromAnchor: false })
    );
    console.log(`[Fase A] Completata: ok=${resA.ok}, empty=${resA.empty}, error=${resA.error}`);
    persistState();
  }

  // Phase B: Historical backfill (if requested)
  let backfillFetchedCount = 0;
  if (!opts.from && (opts.backfillAll || opts.backfillDays > 0)) {
    const allHistorical = enumerateDates(EARLIEST_API_DATE, latestAvailableDate);
    const missingDesc = [];
    for (let i = allHistorical.length - 1; i >= 0; i -= 1) {
      const d = allHistorical[i];
      if (!hasDate(d) && !phaseADates.has(d)) {
        missingDesc.push(d);
      }
    }

    const targetBackfill = opts.backfillAll
      ? missingDesc
      : missingDesc.slice(0, opts.backfillDays);

    if (targetBackfill.length > 0) {
      // Group by year descending for clean checkpoints
      const byYear = new Map();
      for (const d of targetBackfill) {
        const y = d.slice(0, 4);
        let arr = byYear.get(y);
        if (!arr) {
          arr = [];
          byYear.set(y, arr);
        }
        arr.push(d);
      }

      const yearsDesc = [...byYear.keys()].sort((a, b) => b.localeCompare(a));
      console.log(
        `[Fase B] Backfill storico: ${targetBackfill.length} giorni su ${yearsDesc.length} anni (${yearsDesc[0]} -> ${yearsDesc[yearsDesc.length - 1]})`
      );

      for (const year of yearsDesc) {
        const datesForYear = byYear.get(year).sort();
        totalRequests += datesForYear.length;
        const resB = await fetchPool(datesForYear, opts.concurrency, (result) =>
          applyFetchResult(result, { recordDaily: true, fromAnchor: false })
        );
        backfillFetchedCount += resB.ok + resB.empty;
        console.log(
          `[Fase B] Anno ${year}: ok=${resB.ok}, empty=${resB.empty}, error=${resB.error} (checkpoint salvato)`
        );
        persistState();
      }
    } else {
      console.log('[Fase B] Nessun giorno storico mancante: backfill già completo.');
    }
  }

  // Phase C: Greedy anchor date refresh for active/recent films (or all films)
  let anchorDatesCount = 0;
  let lastActiveRefreshDate = prevState.lastActiveRefreshDate ?? null;
  let lastFullRefreshDate = prevState.lastFullRefreshDate ?? null;

  if (!opts.noAnchorRefresh) {
    recomputeFilmDailyStats(filmsMap, dailyByYear);
    const targetFilmIds = new Set();

    for (const [id, film] of filmsMap.entries()) {
      if (opts.refreshAllAnchors) {
        targetFilmIds.add(id);
        continue;
      }
      if (seenFilmsThisRun.has(id)) continue;
      const isRecentTop10 = film.lastTop10Date && film.lastTop10Date >= activeCutoffDate;
      const isRecentRelease = film.primaProg && film.primaProg >= activeCutoffDate;
      const hadRecentChange =
        film.lastTotalChangeDate && film.lastTotalChangeDate >= graceCutoffDate;
      if (isRecentTop10 || isRecentRelease || hadRecentChange) {
        targetFilmIds.add(id);
      }
    }

    const anchorDates = selectAnchorDatesGreedy(targetFilmIds, filmsMap, dailyByYear);
    anchorDatesCount = anchorDates.length;

    if (anchorDates.length > 0) {
      console.log(
        `[Fase C] Refresh date ancora: ${anchorDates.length} date per coprire ${targetFilmIds.size} film ${opts.refreshAllAnchors ? '(tutti)' : 'attivi/recenti'}...`
      );
      totalRequests += anchorDates.length;
      const resC = await fetchPool(anchorDates, opts.concurrency, (result) =>
        applyFetchResult(result, { recordDaily: false, fromAnchor: true })
      );
      console.log(`[Fase C] Completata: ok=${resC.ok}, empty=${resC.empty}, error=${resC.error}`);
      lastActiveRefreshDate = latestAvailableDate;
      if (opts.refreshAllAnchors) lastFullRefreshDate = latestAvailableDate;
    } else {
      console.log('[Fase C] Tutti i film attivi sono già stati aggiornati in questo run.');
      lastActiveRefreshDate = latestAvailableDate;
    }
  }

  const finalState = persistState({ lastActiveRefreshDate, lastFullRefreshDate });

  console.log(
    `Archivio aggiornato: ${finalState.stats.totalFilms} film, ${finalState.stats.totalDaysChecked} giorni (${finalState.oldestSyncedDate} -> ${finalState.latestSyncedDate}), backfillComplete=${finalState.backfillComplete}, mancanti=${finalState.missingHistoricalDaysCount}, snapshot registrati=${snapshotChanges.size}, errori=${errors.length}.`
  );

  // Build CI summary
  const topChanges = [...snapshotChanges.values()]
    .filter((c) => !c.isNew && c.deltaIncasso !== 0)
    .sort((a, b) => Math.abs(b.deltaIncasso) - Math.abs(a.deltaIncasso))
    .slice(0, 15);

  const summaryLines = [
    '## Sync Database Storico Cinetel',
    '',
    `- **Ultima data consolidata:** \`${latestAvailableDate}\``,
    `- **Copertura archivio:** \`${finalState.oldestSyncedDate || 'N/D'}\` → \`${finalState.latestSyncedDate || 'N/D'}\` (${finalState.backfillComplete ? 'completo dal 1994-08-01' : `${finalState.missingHistoricalDaysCount} giorni storici mancanti`})`,
    `- **Film unici in archivio:** ${finalState.stats.totalFilms.toLocaleString('it-IT')}`,
    `- **Giorni verificati / con dati:** ${finalState.stats.totalDaysChecked.toLocaleString('it-IT')} / ${finalState.stats.totalDaysWithData.toLocaleString('it-IT')}`,
    `- **Righe giornaliere Top 10:** ${finalState.stats.totalDailyRows.toLocaleString('it-IT')}`,
    `- **Snapshot totali cumulativi:** ${finalState.stats.totalSnapshots.toLocaleString('it-IT')}`,
    `- **Richieste API in questo run:** ${totalRequests} (backfill: ${backfillFetchedCount}, date ancora: ${anchorDatesCount}, errori: ${errors.length})`
  ];

  if (topChanges.length > 0) {
    summaryLines.push('');
    summaryLines.push('### Top variazioni incassi rilevate');
    summaryLines.push('');
    summaryLines.push('| Film | progFilm | Delta Incasso | Totale Incasso | Sorgente |');
    summaryLines.push('| --- | ---: | ---: | ---: | --- |');
    for (const c of topChanges) {
      const sign = c.deltaIncasso > 0 ? '+' : '';
      const srcTag = c.fromAnchor ? `\`${c.sourceDate}\` (ancora)` : `\`${c.sourceDate}\``;
      summaryLines.push(
        `| ${c.titolo} | ${c.progFilm} | ${sign}${formatEur(c.deltaIncasso)} | ${formatEur(c.allIncasso)} | ${srcTag} |`
      );
    }
  }

  if (errors.length > 0) {
    summaryLines.push('');
    summaryLines.push(`> **Attenzione:** ${errors.length} richieste non riuscite verranno ritentate al prossimo ciclo.`);
  }

  writeStepSummary(summaryLines);

  const errorThreshold = Math.max(20, Math.ceil(totalRequests * 0.1));
  if (errors.length > errorThreshold) {
    console.error(
      `Troppi errori di rete (${errors.length} > soglia ${errorThreshold}). Checkpoint salvati; uscita con errore.`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`Errore sync database Cinetel: ${err.message}`);
  process.exit(1);
});
