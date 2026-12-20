import { addDays, todayIsoDate } from './dates.js';

export const CINETEL_ROOT_URL = 'https://api30.cinetel.it/api/Home';
export const CINETEL_API_BASE = `${CINETEL_ROOT_URL}/boxoffice`;
export const CINETEL_CONFIG_URL = `${CINETEL_ROOT_URL}/configuration`;
const CACHE_TTL_MS = 15 * 60 * 1000;
const STORAGE_PREFIX = 'cinetel_bo_v1:';

const memoryCache = new Map();

/**
 * Build the official Cinetel box office endpoint URL.
 * @param {string} from
 * @param {string} to
 * @param {boolean} orderByPresenze - ASP.NET Core boolean parameter `OrderByPresenze`
 * @returns {string}
 */
export function buildBoxOfficeUrl(from, to, orderByPresenze = false) {
  return `${CINETEL_API_BASE}/${from}/${to}/${orderByPresenze ? 'true' : 'false'}`;
}

function shouldCacheEmptyResponse(to) {
  return to < addDays(todayIsoDate(), -2);
}

function readCache(key) {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && now - mem.ts < CACHE_TTL_MS) {
    return mem.data;
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(STORAGE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && now - parsed.ts < CACHE_TTL_MS && parsed.data !== undefined) {
          memoryCache.set(key, parsed);
          return parsed.data;
        }
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  return null;
}

function writeCache(key, data) {
  const entry = { ts: Date.now(), data };
  memoryCache.set(key, entry);
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
    } catch {
      // Ignore storage errors
    }
  }
}

function normalizeItems(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => ({
    progFilm: Number(item.progFilm),
    pos: Number(item.pos ?? idx + 1),
    titolo: String(item.titolo ?? '').trim(),
    primaProg: item.primaProg ? String(item.primaProg) : '',
    nazione: String(item.nazione ?? 'N/D').trim().toUpperCase(),
    distribuzione: String(item.distribuzione ?? 'N/D').trim(),
    incasso: Number(item.incasso) || 0,
    presenze: Number(item.presenze) || 0,
    allIncasso: Number(item.allIncasso) || 0,
    allPresenze: Number(item.allPresenze) || 0,
    incassoGGMenoUno: Number(item.incassoGGMenoUno) || 0,
    numSale: Number(item.numSale) || 0,
    anteprima: Boolean(item.anteprima)
  }));
}

/**
 * Fetch official Cinetel homepage configuration (season dates and latest consolidated date).
 * @param {{ signal?: AbortSignal, skipCache?: boolean }} options
 * @returns {Promise<{ currentSeasonDateFrom: string, currentSeasonDateTo: string, previousSeasonDateFrom: string, previousSeasonDateTo: string }>}
 */
export async function fetchConfiguration({ signal, skipCache = false } = {}) {
  if (!skipCache) {
    const cached = readCache(CINETEL_CONFIG_URL);
    if (cached) return cached;
  }

  const res = await fetch(CINETEL_CONFIG_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal
  });

  if (!res.ok) {
    throw new Error(`Errore configurazione Cinetel (${res.status} ${res.statusText})`);
  }

  const raw = await res.json();
  const normalized = {
    currentSeasonDateFrom: String(raw.currentSeasonDateFrom || '').slice(0, 10),
    currentSeasonDateTo: String(raw.currentSeasonDateTo || '').slice(0, 10),
    previousSeasonDateFrom: String(raw.previousSeasonDateFrom || '').slice(0, 10),
    previousSeasonDateTo: String(raw.previousSeasonDateTo || '').slice(0, 10)
  };
  writeCache(CINETEL_CONFIG_URL, normalized);
  return normalized;
}

/**
 * Fetch box office data for a date range. Handles HTTP 204 No Content and empty bodies safely.
 * @param {string} from
 * @param {string} to
 * @param {{ orderByPresenze?: boolean, flag?: boolean, signal?: AbortSignal, skipCache?: boolean }} options
 * @returns {Promise<Array>}
 */
export async function fetchBoxOffice(
  from,
  to,
  { orderByPresenze, flag = false, signal, skipCache = false } = {}
) {
  const orderFlag = orderByPresenze ?? flag ?? false;
  const url = buildBoxOfficeUrl(from, to, orderFlag);
  if (!skipCache) {
    const cached = readCache(url);
    if (cached) return cached;
  }

  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal
  });

  if (res.status === 204) {
    if (shouldCacheEmptyResponse(to)) {
      writeCache(url, []);
    }
    return [];
  }

  if (!res.ok) {
    throw new Error(`Errore API Cinetel (${res.status} ${res.statusText})`);
  }

  const text = await res.text();
  if (!text || !text.trim()) {
    if (shouldCacheEmptyResponse(to)) {
      writeCache(url, []);
    }
    return [];
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`Risposta JSON Cinetel non valida: ${err.message}`);
  }

  const normalized = normalizeItems(parsed);
  writeCache(url, normalized);
  return normalized;
}

/**
 * Step backward from startIso until a non-empty Cinetel response is found.
 * @param {string} startIso
 * @param {number} maxLookbackDays
 * @param {AbortSignal} signal
 * @returns {Promise<{ latestDate: string | null, items: Array }>}
 */
export async function findLatestAvailableDate(startIso, maxLookbackDays = 10, signal) {
  for (let offset = 0; offset <= maxLookbackDays; offset += 1) {
    const candidate = addDays(startIso, -offset);
    const items = await fetchBoxOffice(candidate, candidate, {
      signal,
      skipCache: offset === 0
    });
    if (items.length > 0) {
      return { latestDate: candidate, items };
    }
  }
  return { latestDate: null, items: [] };
}

/**
 * Fetch single-day box office snapshots for an array of dates using bounded concurrency.
 * @param {string[]} dates
 * @param {{ flag?: boolean, signal?: AbortSignal, concurrency?: number }} options
 * @returns {Promise<Array<{ date: string, items: Array, totalIncasso: number, totalPresenze: number }>>}
 */
export async function fetchDailySeries(dates, { flag = false, signal, concurrency = 4 } = {}) {
  if (!dates.length) return [];
  const results = new Array(dates.length);
  let cursor = 0;

  async function worker() {
    while (cursor < dates.length) {
      const idx = cursor;
      cursor += 1;
      const date = dates[idx];
      const items = await fetchBoxOffice(date, date, { flag, signal });
      const totalIncasso = items.reduce((sum, f) => sum + f.incasso, 0);
      const totalPresenze = items.reduce((sum, f) => sum + f.presenze, 0);
      results[idx] = { date, items, totalIncasso, totalPresenze };
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, dates.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
