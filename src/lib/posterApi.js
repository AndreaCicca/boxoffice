import { extractPaletteFromImage, fallbackPaletteForTitle } from './colorExtractor.js';

const CACHE_PREFIX = 'bo_posters_v1:';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SUGGESTION_BASE = 'https://v3.sg.media-imdb.com/suggestion/x';

const memoryCache = new Map();

function normalizeKey(film) {
  const title = String(film.titolo || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const year = film.releaseIso ? film.releaseIso.slice(0, 4) : '';
  return `${title}|${year}`;
}

function readCache(key) {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && now - mem.ts < CACHE_TTL_MS) {
    return mem.value;
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && now - parsed.ts < CACHE_TTL_MS && parsed.value) {
          memoryCache.set(key, parsed);
          return parsed.value;
        }
      }
    } catch {
      // Ignore storage errors
    }
  }
  return null;
}

function writeCache(key, value) {
  const entry = { ts: Date.now(), value };
  memoryCache.set(key, entry);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch {
      // Ignore quota errors
    }
  }
}

function buildQueryCandidates(rawTitle) {
  const candidates = [];
  const add = (q) => {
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
  const withoutParen = rawTitle.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

  // 1. Clean title without parenthetical suffix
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

  // 4. First 3-4 words fallback for truncated Top 50 titles
  const words = withoutParen.split(' ').filter(Boolean);
  if (words.length >= 4) {
    add(words.slice(0, 3).join(' '));
  }

  return candidates;
}

function rewriteAmazonImageUrl(url, width) {
  if (!url) return '';
  if (!url.includes('m.media-amazon.com/images/')) return url;
  return url.replace(/\._V1_[^.]*\.(jpg|jpeg|png)$/i, `._V1_QL80_UX${width}_.$1`).replace(
    /\._V1_\.(jpg|jpeg|png)$/i,
    `._V1_QL80_UX${width}_.$1`
  );
}

function scoreCandidate(item, targetYear) {
  if (!item?.i?.imageUrl) return -1000;
  let score = 0;
  const id = String(item.id || '');
  const qid = String(item.qid || '');
  if (id.startsWith('tt')) score += 40;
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

async function lookupPosterUrl(film, signal) {
  const queries = buildQueryCandidates(film.titolo || '');
  const releaseYear = film.releaseIso ? Number(film.releaseIso.slice(0, 4)) : 2026;
  const targetYear = releaseYear >= 2024 ? releaseYear : 2026;

  for (const q of queries) {
    const encoded = encodeURIComponent(q.toLowerCase());
    const res = await fetch(`${SUGGESTION_BASE}/${encoded}.json`, { signal });
    if (!res.ok) continue;
    const data = await res.json();
    const list = Array.isArray(data?.d) ? data.d : [];
    const ranked = list
      .filter((x) => x?.i?.imageUrl)
      .map((x) => ({ item: x, score: scoreCandidate(x, targetYear) }))
      .sort((a, b) => b.score - a.score);

    if (ranked.length > 0 && ranked[0].score > 0) {
      return ranked[0].item.i.imageUrl;
    }
  }
  return null;
}

/**
 * Resolve poster URLs and extracted color palette for a single film.
 * @param {object} film
 * @param {{ signal?: AbortSignal }} options
 * @returns {Promise<{ posterUrl: string, thumbUrl: string, palette: { primary: string, secondary: string, inkAccent: string } }>}
 */
export async function resolveFilmVisual(film, { signal } = {}) {
  const key = normalizeKey(film);
  const cached = readCache(key);
  if (cached) return cached;

  let rawImageUrl = null;
  try {
    rawImageUrl = await lookupPosterUrl(film, signal);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const posterUrl = rawImageUrl ? rewriteAmazonImageUrl(rawImageUrl, 360) : '';
  const thumbUrl = rawImageUrl ? rewriteAmazonImageUrl(rawImageUrl, 140) : '';
  const sampleUrl = rawImageUrl ? rewriteAmazonImageUrl(rawImageUrl, 100) : '';

  const palette = sampleUrl
    ? await extractPaletteFromImage(sampleUrl, film.titolo)
    : fallbackPaletteForTitle(film.titolo);

  const result = { posterUrl, thumbUrl, palette };
  writeCache(key, result);
  return result;
}

/**
 * Progressively hydrate posters and color palettes for a list of films,
 * prioritizing Top 3 first so atmospheric washes appear immediately.
 */
export async function resolveFilmsVisuals(
  films,
  { concurrency = 3, onUpdate, signal } = {}
) {
  if (!films.length) return;
  let cursor = 0;

  async function worker() {
    while (cursor < films.length) {
      if (signal?.aborted) return;
      const idx = cursor;
      cursor += 1;
      const film = films[idx];
      try {
        const visual = await resolveFilmVisual(film, { signal });
        if (signal?.aborted) return;
        onUpdate?.(film, visual, idx);
      } catch (err) {
        if (err.name === 'AbortError') return;
        onUpdate?.(
          film,
          { posterUrl: '', thumbUrl: '', palette: fallbackPaletteForTitle(film.titolo) },
          idx
        );
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, films.length) }, () => worker());
  await Promise.all(workers);
}
