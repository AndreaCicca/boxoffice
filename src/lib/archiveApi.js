const BASE_PATH = './data/cinetel';

let cachedArchive = null;

/**
 * Normalize text for accent-insensitive, case-insensitive search.
 * @param {string} str
 * @returns {string}
 */
export function normalizeSearchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function enrichFilm(film) {
  const releaseIso = film.primaProg || film.firstTop10Date || '';
  const releaseYear = releaseIso ? releaseIso.slice(0, 4) : '';
  const allIncasso = Number(film.allIncasso) || 0;
  const allPresenze = Number(film.allPresenze) || 0;
  const avgTicket = allPresenze > 0 ? allIncasso / allPresenze : 0;
  const progFilm = Number(film.progFilm) || 0;
  const titolo = String(film.titolo || '').trim();
  const distribuzione = String(film.distribuzione || 'N/D').trim();
  const nazione = String(film.nazione || 'N/D').trim().toUpperCase();
  const genres = Array.isArray(film.genres) ? film.genres.filter(Boolean) : [];
  const imdbId = film.imdbId ? String(film.imdbId) : null;

  return {
    ...film,
    progFilm,
    titolo,
    distribuzione,
    nazione,
    imdbId,
    genres,
    allIncasso,
    allPresenze,
    releaseIso,
    releaseYear,
    avgTicket,
    bestDayIncasso: Number(film.bestDayIncasso) || 0,
    bestDayPresenze: Number(film.bestDayPresenze) || 0,
    peakPos: Number(film.peakPos) || 0,
    daysInTop10: Number(film.daysInTop10) || 0,
    searchText: normalizeSearchText(
      `${titolo} ${distribuzione} ${nazione} ${releaseYear} ${genres.join(' ')} ${progFilm}`
    )
  };
}

/**
 * Lazy-load and index the complete historical Cinetel archive (films.json + meta.json).
 * Cached in memory for the current session.
 * @param {{ signal?: AbortSignal }} options
 * @returns {Promise<{ films: Array, meta: object | null, years: string[], categories: Array<{ name: string, count: number }> }>}
 */
export async function fetchCinetelArchive({ signal } = {}) {
  if (cachedArchive) return cachedArchive;

  const [filmsRes, metaRes] = await Promise.all([
    fetch(`${BASE_PATH}/films.json`, { signal }),
    fetch(`${BASE_PATH}/meta.json`, { signal }).catch(() => null)
  ]);

  if (!filmsRes.ok) {
    throw new Error(`Impossibile caricare l'archivio storico (${filmsRes.status})`);
  }

  const rawFilms = await filmsRes.json();
  const meta = metaRes && metaRes.ok ? await metaRes.json().catch(() => null) : null;

  const yearSet = new Set();
  const categoryCounts = new Map();
  let uncategorizedCount = 0;

  const films = Array.isArray(rawFilms)
    ? rawFilms.map((f) => {
        const enriched = enrichFilm(f);
        if (enriched.releaseYear && /^\d{4}$/.test(enriched.releaseYear)) {
          yearSet.add(enriched.releaseYear);
        }
        if (enriched.genres.length) {
          for (const g of enriched.genres) {
            categoryCounts.set(g, (categoryCounts.get(g) || 0) + 1);
          }
        } else {
          uncategorizedCount += 1;
        }
        return enriched;
      })
    : [];

  const years = [...yearSet].sort((a, b) => b.localeCompare(a));
  const categories = [...categoryCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'it'));
  if (uncategorizedCount > 0) {
    categories.push({ name: '__NONE__', count: uncategorizedCount });
  }

  cachedArchive = { films, meta, years, categories };
  return cachedArchive;
}

function csvEscape(val) {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Export filtered archive film records to RFC-4180 CSV.
 * @param {Array} films
 * @returns {string}
 */
export function archiveFilmsToCsv(films = []) {
  const headers = [
    'progFilm',
    'titolo',
    'primaProg',
    'nazione',
    'distribuzione',
    'allIncasso',
    'allPresenze',
    'avgTicket',
    'peakPos',
    'daysInTop10',
    'firstTop10Date',
    'lastTop10Date',
    'bestDayDate',
    'bestDayIncasso',
    'anchorDate',
    'lastCheckedDate',
    'imdbId',
    'genres'
  ];

  const rows = [headers.join(',')];
  for (const f of films) {
    rows.push(
      [
        f.progFilm,
        f.titolo,
        f.primaProg || '',
        f.nazione || '',
        f.distribuzione || '',
        (Number(f.allIncasso) || 0).toFixed(2),
        Math.round(Number(f.allPresenze) || 0),
        (Number(f.avgTicket) || 0).toFixed(2),
        Math.round(Number(f.peakPos) || 0),
        Math.round(Number(f.daysInTop10) || 0),
        f.firstTop10Date || '',
        f.lastTop10Date || '',
        f.bestDayDate || '',
        (Number(f.bestDayIncasso) || 0).toFixed(2),
        f.anchorDate || '',
        f.lastCheckedDate || '',
        f.imdbId || '',
        Array.isArray(f.genres) ? f.genres.join(', ') : ''
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return `${rows.join('\n')}\n`;
}
