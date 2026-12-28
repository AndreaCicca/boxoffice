import type {
  BoxOfficeFilm,
  CinetelConfiguration,
  DailySeriesPoint
} from '../types/boxoffice.ts';
import { addDays, todayIsoDate } from './dates.ts';

export const CINETEL_ROOT_URL = 'https://api30.cinetel.it/api/Home';
export const CINETEL_API_BASE = `${CINETEL_ROOT_URL}/boxoffice`;
export const CINETEL_CONFIG_URL = `${CINETEL_ROOT_URL}/configuration`;
const CACHE_TTL_MS = 15 * 60 * 1000;
const STORAGE_PREFIX = 'cinetel_bo_v1:';

interface CacheEntry<T> {
  ts: number;
  data: T;
}

export interface FetchOptions {
  signal?: AbortSignal;
  skipCache?: boolean;
}

export interface FetchBoxOfficeOptions extends FetchOptions {
  orderByPresenze?: boolean;
  flag?: boolean;
}

export interface FetchDailySeriesOptions {
  flag?: boolean;
  signal?: AbortSignal;
  concurrency?: number;
}

export interface ResolvedDailySeriesPoint extends DailySeriesPoint {
  totalIncasso: number;
  totalPresenze: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

/**
 * Build the official Cinetel box office endpoint URL.
 */
export function buildBoxOfficeUrl(from: string, to: string, orderByPresenze = false): string {
  return `${CINETEL_API_BASE}/${from}/${to}/${orderByPresenze ? 'true' : 'false'}`;
}

function shouldCacheEmptyResponse(to: string): boolean {
  return to < addDays(todayIsoDate(), -2);
}

function readCache<T>(key: string): T | null {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && now - mem.ts < CACHE_TTL_MS) {
    return mem.data as T;
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(STORAGE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CacheEntry<T>> | null;
        if (
          parsed &&
          typeof parsed.ts === 'number' &&
          now - parsed.ts < CACHE_TTL_MS &&
          parsed.data !== undefined
        ) {
          memoryCache.set(key, { ts: parsed.ts, data: parsed.data });
          return parsed.data;
        }
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  return null;
}

function writeCache<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { ts: Date.now(), data };
  memoryCache.set(key, entry);
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
    } catch {
      // Ignore storage errors
    }
  }
}

function normalizeItems(raw: unknown): BoxOfficeFilm[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry, idx) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    return {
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
    };
  });
}

/**
 * Fetch official Cinetel homepage configuration (season dates and latest consolidated date).
 */
export async function fetchConfiguration({
  signal,
  skipCache = false
}: FetchOptions = {}): Promise<CinetelConfiguration> {
  if (!skipCache) {
    const cached = readCache<CinetelConfiguration>(CINETEL_CONFIG_URL);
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

  const raw = (await res.json()) as Record<string, unknown>;
  const normalized: CinetelConfiguration = {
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
 */
export async function fetchBoxOffice(
  from: string,
  to: string,
  { orderByPresenze, flag = false, signal, skipCache = false }: FetchBoxOfficeOptions = {}
): Promise<BoxOfficeFilm[]> {
  const orderFlag = orderByPresenze ?? flag ?? false;
  const url = buildBoxOfficeUrl(from, to, orderFlag);
  if (!skipCache) {
    const cached = readCache<BoxOfficeFilm[]>(url);
    if (cached) return cached;
  }

  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal
  });

  if (res.status === 204) {
    if (shouldCacheEmptyResponse(to)) {
      writeCache<BoxOfficeFilm[]>(url, []);
    }
    return [];
  }

  if (!res.ok) {
    throw new Error(`Errore API Cinetel (${res.status} ${res.statusText})`);
  }

  const text = await res.text();
  if (!text || !text.trim()) {
    if (shouldCacheEmptyResponse(to)) {
      writeCache<BoxOfficeFilm[]>(url, []);
    }
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Risposta JSON Cinetel non valida: ${msg}`);
  }

  const normalized = normalizeItems(parsed);
  writeCache(url, normalized);
  return normalized;
}

/**
 * Step backward from startIso until a non-empty Cinetel response is found.
 */
export async function findLatestAvailableDate(
  startIso: string,
  maxLookbackDays = 10,
  signal?: AbortSignal
): Promise<{ latestDate: string | null; items: BoxOfficeFilm[] }> {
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
 */
export async function fetchDailySeries(
  dates: string[],
  { flag = false, signal, concurrency = 4 }: FetchDailySeriesOptions = {}
): Promise<ResolvedDailySeriesPoint[]> {
  if (!dates.length) return [];
  const results = new Array<ResolvedDailySeriesPoint>(dates.length);
  let cursor = 0;

  async function worker(): Promise<void> {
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
