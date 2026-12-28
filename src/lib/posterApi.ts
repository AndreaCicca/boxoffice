import type {
  FilmVisual,
  ItalianPosterCandidates,
  ItalianPosterEntry,
  ItalianPosterIndex,
  VisualFilmInput
} from '../types/boxoffice.ts';
import { extractPaletteFromImage, fallbackPaletteForTitle } from './colorExtractor.ts';

const CACHE_PREFIX = 'bo_posters_v7:';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const PROXY_ENDPOINT = '/api/imdb-suggest';
const IT_POSTERS_ENDPOINT = './data/mymovies/posters.json';

interface ImdbSuggestImage {
  imageUrl?: string;
}

interface ImdbSuggestItem {
  id?: string;
  qid?: string;
  y?: number | string;
  i?: ImdbSuggestImage | string[];
}

interface ImdbSuggestResponse {
  d?: ImdbSuggestItem[];
}

type ImdbJsonpWindow = Window &
  Record<string, ((payload?: ImdbSuggestResponse) => void) | undefined>;

interface CacheEntry {
  ts: number;
  ttl?: number;
  value: FilmVisual;
}

export interface ResolveFilmVisualOptions {
  signal?: AbortSignal;
  includeImdbIfItalian?: boolean;
  skipPalette?: boolean;
}

export interface ResolveFilmsVisualsOptions {
  concurrency?: number;
  onUpdate?: (film: VisualFilmInput, visual: FilmVisual, idx: number) => void;
  signal?: AbortSignal;
  paletteLimit?: number;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError';
}

const memoryCache = new Map<string, CacheEntry>();
const jsonpInFlight = new Map<string, Promise<ImdbSuggestItem[]>>();
let proxyStatus: 'unknown' | 'available' | 'unavailable' = 'unknown';
let italianIndexPromise: Promise<ItalianPosterIndex> | null = null;
let italianIndexCache: ItalianPosterIndex | null = null;

function normalizeTitleForItalianLookup(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildMymoviesPosterCandidates(
  rawUrl: string,
  { preferThumb = false }: { preferThumb?: boolean } = {}
): string[] {
  if (!rawUrl) return [];
  const clean = String(rawUrl).replace(/%2F/gi, '/');
  const m = clean.match(/^(https:\/\/pad\.mymovies\.it\/filmclub\/[^?#]+)\/[^/?#]+(\?.*)?$/i);
  if (!m) return [clean];
  const base = m[1];
  const qs = m[2] || '';
  const ordered = preferThumb
    ? [`${base}/mini.jpg${qs}`, `${base}/imm.jpg${qs}`, `${base}/locandina.jpg${qs}`, `${base}/imm2.jpg${qs}`]
    : [`${base}/imm.jpg${qs}`, `${base}/locandina.jpg${qs}`, `${base}/mini.jpg${qs}`, `${base}/imm2.jpg${qs}`];
  return [...new Set(ordered)];
}

export function preloadItalianPosterIndex(): Promise<ItalianPosterIndex> {
  return loadItalianPosterIndex();
}

/**
 * Synchronously return Italian poster candidates (if index is already loaded or film carries posterUrl).
 */
export function getItalianPosterCandidatesSync(
  film: VisualFilmInput
): ItalianPosterCandidates | null {
  const itHit = lookupItalianPoster(film, italianIndexCache);
  if (!itHit?.poster) return null;
  return {
    posterUrls: buildMymoviesPosterCandidates(itHit.poster, { preferThumb: false }),
    thumbUrls: buildMymoviesPosterCandidates(itHit.poster, { preferThumb: true }),
    mymoviesUrl: itHit.url || '',
    regia: itHit.regia || film.regia || ''
  };
}

async function loadItalianPosterIndex(): Promise<ItalianPosterIndex> {
  if (italianIndexCache) return italianIndexCache;
  if (!italianIndexPromise) {
    italianIndexPromise = fetch(IT_POSTERS_ENDPOINT)
      .then((res) => (res.ok ? (res.json() as Promise<unknown>) : null))
      .then((data) => {
        italianIndexCache =
          data && typeof data === 'object'
            ? (data as ItalianPosterIndex)
            : { byProgFilm: {}, byTitle: {} };
        return italianIndexCache;
      })
      .catch(() => {
        italianIndexCache = { byProgFilm: {}, byTitle: {} };
        return italianIndexCache;
      });
  }
  return italianIndexPromise;
}

function lookupItalianPoster(
  film: VisualFilmInput,
  index: ItalianPosterIndex | null
): ItalianPosterEntry | null {
  // Direct MYmovies poster URL (e.g. when browsing MYmovies archive)
  if (film?.posterUrl && /^https?:\/\//i.test(film.posterUrl)) {
    return {
      poster: film.posterUrl,
      url: film.url || '',
      regia: film.regia || ''
    };
  }
  if (!index) return null;

  const progKey = film?.progFilm ? String(film.progFilm) : '';
  if (progKey && index.byProgFilm?.[progKey]) {
    return index.byProgFilm[progKey];
  }

  const byTitle = index.byTitle;
  if (!byTitle) return null;

  const releaseYear = film?.releaseIso ? Number(String(film.releaseIso).slice(0, 4)) : null;
  const isRerelease = /\b(?:ried\.?|riedizione|re-?release|4k|2k|3d|restaur\w*|anniversar\w*)\b/i.test(
    film?.titolo || ''
  );

  const candidates = buildQueryCandidates(film?.titolo || '');
  for (const c of candidates) {
    const key = normalizeTitleForItalianLookup(c);
    if (!key) continue;
    const hit = byTitle[key];
    if (!hit?.poster) continue;
    if (hit.anno && releaseYear) {
      const diff = Math.abs(Number(hit.anno) - releaseYear);
      if (isRerelease) {
        if (Number(hit.anno) > releaseYear) continue;
      } else if (diff > 2) {
        continue;
      }
    }
    return hit;
  }

  return null;
}

function normalizeKey(film: VisualFilmInput): string {
  const title = String(film.titolo || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const year = film.releaseIso ? film.releaseIso.slice(0, 4) : '';
  return `${title}|${year}`;
}

function readCache(key: string): FilmVisual | null {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && now - mem.ts < (mem.ttl ?? CACHE_TTL_MS)) {
    return mem.value;
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CacheEntry> | null;
        if (
          parsed &&
          typeof parsed.ts === 'number' &&
          now - parsed.ts < (parsed.ttl ?? CACHE_TTL_MS) &&
          parsed.value
        ) {
          const entry: CacheEntry = { ts: parsed.ts, ttl: parsed.ttl, value: parsed.value };
          memoryCache.set(key, entry);
          return parsed.value;
        }
      }
    } catch {
      // Ignore storage errors
    }
  }
  return null;
}

function writeCache(key: string, value: FilmVisual): void {
  const hasPoster = Boolean(value?.posterUrl);
  const ttl = hasPoster ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS;
  const entry: CacheEntry = { ts: Date.now(), ttl, value };
  memoryCache.set(key, entry);

  if (hasPoster && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: entry.ts, value }));
    } catch {
      // Ignore quota errors
    }
  }
}

function buildQueryCandidates(rawTitle: string): string[] {
  const candidates: string[] = [];
  const add = (q: string) => {
    const cleaned = q
      .replace(/[’'`]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 2 && !candidates.includes(cleaned)) {
      candidates.push(cleaned);
    }
  };

  // Extract parenthetical original title if present and >= 4 chars (e.g. (EBENEZER), (FOCKER-IN-LAW))
  const parenMatch = rawTitle.match(/\(([^)]+)\)/);
  const parenText = parenMatch ? parenMatch[1].trim() : '';
  // Strip both closed and truncated unclosed parentheticals from Top 50 PDF titles
  const withoutParen = rawTitle.replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim();
  const withoutAnniversary = withoutParen
    .replace(/\s*[-–—]\s*\d+(?:st|nd|rd|th|°)?\s+anniversar\w*.*$/i, '')
    .trim();

  // 1. Clean base title without anniversary suffix or parentheticals
  if (withoutAnniversary.length >= 2) {
    add(withoutAnniversary);
  }
  add(withoutParen);

  // 2. Parenthetical original title when meaningful (skip truncated fragments < 4 chars)
  if (parenText.length >= 4 && !/^\d+°/.test(parenText)) {
    add(parenText);
  }

  // 3. Main prefix before colon or dash (helps long titles or truncated Top 50 PDF titles)
  const prefix = withoutParen.split(/[:–—-]/)[0].trim();
  if (prefix.length >= 4) {
    add(prefix);
  }

  // 4. First 3-word and 2-word fallbacks for truncated Top 50 titles and JSONP lookups
  const words = withoutParen.split(' ').filter(Boolean);
  if (words.length >= 4) {
    add(words.slice(0, 3).join(' '));
  }
  if (words.length >= 3) {
    add(words.slice(0, 2).join(' '));
  }

  return candidates;
}

function rewriteAmazonImageUrl(url: string, width: number): string {
  if (!url) return '';
  if (!url.includes('m.media-amazon.com/images/')) return url;
  return url
    .replace(/\._V1_[^.]*\.(jpg|jpeg|png)$/i, `._V1_QL80_UX${width}_.$1`)
    .replace(/\._V1_\.(jpg|jpeg|png)$/i, `._V1_QL80_UX${width}_.$1`);
}

function extractItemImageUrl(item: ImdbSuggestItem | undefined): string {
  if (!item?.i) return '';
  if (!Array.isArray(item.i) && typeof item.i.imageUrl === 'string') return item.i.imageUrl;
  if (Array.isArray(item.i) && typeof item.i[0] === 'string') return item.i[0];
  return '';
}

function scoreCandidate(item: ImdbSuggestItem, targetYear: number): number {
  const imageUrl = extractItemImageUrl(item);
  const id = String(item?.id || '');
  if (!imageUrl || !id.startsWith('tt')) return -1000;

  let score = 40;
  const qid = String(item.qid || '');
  if (qid === 'movie' || qid === 'feature') score += 30;
  else if (qid === 'tvSeries' || qid === 'tvMiniSeries') score -= 25;

  const y = Number(item.y);
  if (y && targetYear) {
    const diff = Math.abs(y - targetYear);
    if (diff === 0) score += 45;
    else if (diff === 1) score += 30;
    else if (diff <= 3) score += 10;
    else score -= Math.min(40, diff * 2);
  } else if (y >= 2024 && y <= 2027) {
    score += 20;
  }

  return score;
}

function toJsonpSlug(query: string): string {
  const normalized = String(query || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!normalized) return '';
  const slug = normalized.split(' ').filter(Boolean).slice(0, 2).join('_');
  if (slug.length < 2 || !/^[a-z0-9]/.test(slug)) return '';
  return slug;
}

function fetchSuggestionsViaJsonp(
  query: string,
  signal?: AbortSignal
): Promise<ImdbSuggestItem[]> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  const slug = toJsonpSlug(query);
  if (!slug) return Promise.resolve([]);

  let shared = jsonpInFlight.get(slug);
  if (!shared) {
    shared = new Promise<ImdbSuggestItem[]>((resolve) => {
      const cbName = `imdb$${slug}`;
      const jsonpWin = window as unknown as ImdbJsonpWindow;
      const script = document.createElement('script');
      let settled = false;

      const finish = (items: ImdbSuggestItem[]) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (jsonpWin[cbName]) {
          try {
            delete jsonpWin[cbName];
          } catch {
            jsonpWin[cbName] = undefined;
          }
        }
        script.remove();
        jsonpInFlight.delete(slug);
        resolve(items);
      };

      const timer = setTimeout(() => finish([]), 6000);
      jsonpWin[cbName] = (payload) => {
        finish(Array.isArray(payload?.d) ? payload.d : []);
      };
      script.async = true;
      script.src = `https://v2.sg.media-imdb.com/suggests/${slug[0]}/${slug}.json`;
      script.onerror = () => finish([]);
      document.head.appendChild(script);
    });
    jsonpInFlight.set(slug, shared);
  }

  if (!signal) return shared;

  return new Promise<ImdbSuggestItem[]>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    shared.then(
      (items) => {
        signal.removeEventListener('abort', onAbort);
        resolve(items);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function fetchSuggestionsViaProxy(
  query: string,
  signal?: AbortSignal
): Promise<ImdbSuggestItem[] | null> {
  try {
    const res = await fetch(`${PROXY_ENDPOINT}?q=${encodeURIComponent(query)}`, {
      headers: { Accept: 'application/json' },
      signal
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      proxyStatus = 'unavailable';
      return null;
    }
    proxyStatus = 'available';
    if (!res.ok) return [];
    const data = (await res.json()) as ImdbSuggestResponse | null;
    return Array.isArray(data?.d) ? data.d : [];
  } catch (err) {
    if (isAbortError(err)) throw err;
    if (proxyStatus === 'unknown') {
      proxyStatus = 'unavailable';
      return null;
    }
    return [];
  }
}

async function fetchSuggestions(query: string, signal?: AbortSignal): Promise<ImdbSuggestItem[]> {
  if (proxyStatus !== 'unavailable') {
    const viaProxy = await fetchSuggestionsViaProxy(query, signal);
    if (viaProxy !== null) return viaProxy;
  }
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    return fetchSuggestionsViaJsonp(query, signal);
  }
  return [];
}

async function lookupPosterUrl(film: VisualFilmInput, signal?: AbortSignal): Promise<string | null> {
  const queries = buildQueryCandidates(film.titolo || '');
  const releaseYear = film.releaseIso ? Number(film.releaseIso.slice(0, 4)) : 2026;
  const targetYear = releaseYear >= 1900 ? releaseYear : 2026;
  const triedSlugs = new Set<string>();

  for (const q of queries) {
    const slug = toJsonpSlug(q);
    if (proxyStatus === 'unavailable') {
      if (!slug || triedSlugs.has(slug)) continue;
      triedSlugs.add(slug);
    }

    const wasUnknown = proxyStatus === 'unknown';
    const list = await fetchSuggestions(q, signal);
    if (wasUnknown && proxyStatus === 'unavailable' && slug) {
      triedSlugs.add(slug);
    }

    const ranked = list
      .filter((x) => Boolean(extractItemImageUrl(x)))
      .map((x) => ({ item: x, score: scoreCandidate(x, targetYear) }))
      .sort((a, b) => b.score - a.score);

    if (ranked.length > 0 && ranked[0].score > 0) {
      return extractItemImageUrl(ranked[0].item);
    }
  }
  return null;
}

/**
 * Resolve poster URLs and extracted color palette for a single film.
 * Prefers official Italian MYmovies posters when available, and optionally resolves IMDb poster too.
 * Never runs canvas CORS palette extraction on pad.mymovies.it (CloudFront caches without ACAO).
 */
export async function resolveFilmVisual(
  film: VisualFilmInput,
  { signal, includeImdbIfItalian = false, skipPalette = false }: ResolveFilmVisualOptions = {}
): Promise<FilmVisual> {
  const key = normalizeKey(film);
  const cached = readCache(key);
  if (cached && (!includeImdbIfItalian || cached.imdbChecked)) {
    return cached;
  }

  const itIndex = await loadItalianPosterIndex();
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const itHit = lookupItalianPoster(film, itIndex);

  if (itHit?.poster) {
    const posterCandidates = buildMymoviesPosterCandidates(itHit.poster, { preferThumb: false });
    const thumbCandidates = buildMymoviesPosterCandidates(itHit.poster, { preferThumb: true });
    const itPosterUrl = posterCandidates[0] || itHit.poster;
    const itThumbUrl = thumbCandidates[0] || itHit.poster;
    let imdbPosterUrl = cached?.imdbPosterUrl || '';
    let imdbChecked = Boolean(cached?.imdbChecked);

    if (includeImdbIfItalian && !imdbChecked) {
      try {
        const rawImdb = await lookupPosterUrl(film, signal);
        imdbPosterUrl = rawImdb ? rewriteAmazonImageUrl(rawImdb, 360) : '';
      } catch (err) {
        if (isAbortError(err)) throw err;
      }
      imdbChecked = true;
    }

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const palette = cached?.palette || fallbackPaletteForTitle(film.titolo);

    const result: FilmVisual = {
      posterUrl: itPosterUrl,
      thumbUrl: itThumbUrl,
      fallbackPosterUrl: posterCandidates[1] || '',
      fallbackUrls: posterCandidates.slice(1),
      thumbFallbackUrls: thumbCandidates.slice(1),
      itPosterUrl,
      itThumbUrl,
      imdbPosterUrl,
      imdbChecked,
      mymoviesUrl: itHit.url || '',
      regia: itHit.regia || film.regia || '',
      source: 'mymovies',
      palette
    };
    writeCache(key, result);
    return result;
  }

  let rawImageUrl: string | null = null;
  try {
    rawImageUrl = await lookupPosterUrl(film, signal);
  } catch (err) {
    if (isAbortError(err)) throw err;
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const posterUrl = rawImageUrl ? rewriteAmazonImageUrl(rawImageUrl, 360) : '';
  const thumbUrl = rawImageUrl ? rewriteAmazonImageUrl(rawImageUrl, 140) : '';
  const sampleUrl = rawImageUrl ? rewriteAmazonImageUrl(rawImageUrl, 100) : '';

  const palette =
    sampleUrl && !skipPalette
      ? await extractPaletteFromImage(sampleUrl, film.titolo)
      : fallbackPaletteForTitle(film.titolo);

  const result: FilmVisual = {
    posterUrl,
    thumbUrl,
    fallbackPosterUrl: '',
    fallbackUrls: [],
    thumbFallbackUrls: [],
    itPosterUrl: '',
    itThumbUrl: '',
    imdbPosterUrl: posterUrl,
    imdbChecked: true,
    mymoviesUrl: '',
    regia: film.regia || '',
    source: 'imdb',
    palette
  };
  writeCache(key, result);
  return result;
}

/**
 * Progressively hydrate posters and color palettes for a list of films,
 * prioritizing Top 3 first so atmospheric washes appear immediately.
 */
export async function resolveFilmsVisuals(
  films: VisualFilmInput[],
  { concurrency = 6, onUpdate, signal, paletteLimit = 3 }: ResolveFilmsVisualsOptions = {}
): Promise<void> {
  if (!films.length) return;
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < films.length) {
      if (signal?.aborted) return;
      const idx = cursor;
      cursor += 1;
      const film = films[idx];
      try {
        const visual = await resolveFilmVisual(film, {
          signal,
          skipPalette: idx >= paletteLimit
        });
        if (signal?.aborted) return;
        onUpdate?.(film, visual, idx);
      } catch (err) {
        if (isAbortError(err)) return;
        onUpdate?.(
          film,
          {
            posterUrl: '',
            thumbUrl: '',
            fallbackPosterUrl: '',
            fallbackUrls: [],
            thumbFallbackUrls: [],
            itPosterUrl: '',
            itThumbUrl: '',
            imdbPosterUrl: '',
            imdbChecked: true,
            mymoviesUrl: '',
            regia: film.regia || '',
            source: 'imdb',
            palette: fallbackPaletteForTitle(film.titolo)
          },
          idx
        );
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, films.length) }, () => worker());
  await Promise.all(workers);
}
