import type {
  ArchiveCategory,
  MymoviesArchiveData,
  MymoviesArchiveMeta,
  MymoviesFilm,
  RawMymoviesFilm
} from '../types/boxoffice.ts';

const BASE_PATH = './data/mymovies';

let cachedMymovies: MymoviesArchiveData | null = null;

function normalizeSearchText(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function enrichMymoviesFilm(film: RawMymoviesFilm): MymoviesFilm {
  const titolo = String(film.titolo || '').trim();
  const regia = String(film.regia || '').trim();
  const genere = String(film.genere || '').trim();
  const nazione = String(film.nazione || 'N/D').trim();
  const anno = film.anno ? String(film.anno) : '';
  const releaseIso = film.firstWeekend || (anno ? `${anno}-01-01` : '');
  const releaseYear = anno || (releaseIso ? releaseIso.slice(0, 4) : '');
  const allIncasso = Number(film.allIncasso) || 0;
  const bestWeekendIncasso = Number(film.bestWeekendIncasso) || 0;
  const peakPos = Number(film.peakPos) || 0;
  const weeksInTop20 = Number(film.weeksInTop20) || 0;
  const genres = genere ? [genere] : [];

  return {
    ...film,
    slug: String(film.slug || ''),
    url: String(film.url || ''),
    titolo,
    regia,
    genere,
    genres,
    nazione,
    anno: film.anno ? Number(film.anno) : null,
    posterUrl: String(film.posterUrl || ''),
    allIncasso,
    bestWeekendIncasso,
    peakPos,
    weeksInTop20,
    releaseIso,
    releaseYear,
    searchText: normalizeSearchText(`${titolo} ${regia} ${genere} ${nazione} ${releaseYear}`)
  };
}

/**
 * Lazy-load and index the complete MYmovies Top 20 Weekend Italia archive (2006–today).
 */
export async function fetchMymoviesArchive({
  signal
}: { signal?: AbortSignal } = {}): Promise<MymoviesArchiveData> {
  if (cachedMymovies) return cachedMymovies;

  const [filmsRes, metaRes] = await Promise.all([
    fetch(`${BASE_PATH}/films.json`, { signal }),
    fetch(`${BASE_PATH}/meta.json`, { signal }).catch(() => null)
  ]);

  if (!filmsRes.ok) {
    throw new Error(`Impossibile caricare l'archivio MYmovies (${filmsRes.status})`);
  }

  const rawFilms: unknown = await filmsRes.json();
  const meta: MymoviesArchiveMeta | null =
    metaRes && metaRes.ok
      ? ((await metaRes.json().catch(() => null)) as MymoviesArchiveMeta | null)
      : null;

  const yearSet = new Set<string>();
  const catCounts = new Map<string, number>();
  let uncategorizedCount = 0;

  const films: MymoviesFilm[] = Array.isArray(rawFilms)
    ? (rawFilms as RawMymoviesFilm[]).map((f) => {
        const enriched = enrichMymoviesFilm(f);
        if (enriched.releaseYear && /^\d{4}$/.test(enriched.releaseYear)) {
          yearSet.add(enriched.releaseYear);
        }
        if (enriched.genres.length) {
          for (const g of enriched.genres) {
            catCounts.set(g, (catCounts.get(g) || 0) + 1);
          }
        } else {
          uncategorizedCount += 1;
        }
        return enriched;
      })
    : [];

  const years = [...yearSet].sort((a, b) => b.localeCompare(a));
  const categories: ArchiveCategory[] = [...catCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'it'));
  if (uncategorizedCount > 0) {
    categories.push({ name: '__NONE__', count: uncategorizedCount });
  }

  cachedMymovies = { films, meta, years, categories };
  return cachedMymovies;
}

function csvEscape(val: string | number | null | undefined): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Export filtered MYmovies archive films to RFC-4180 CSV.
 */
export function mymoviesFilmsToCsv(films: MymoviesFilm[] = []): string {
  const headers = [
    'slug',
    'url',
    'titolo',
    'regia',
    'genere',
    'nazione',
    'anno',
    'allIncasso',
    'peakPos',
    'weeksInTop20',
    'firstWeekend',
    'lastWeekend',
    'bestWeekendDate',
    'bestWeekendIncasso',
    'posterUrl'
  ];

  const rows = [headers.join(',')];
  for (const f of films) {
    rows.push(
      [
        f.slug || '',
        f.url || '',
        f.titolo || '',
        f.regia || '',
        f.genere || '',
        f.nazione || '',
        f.anno || '',
        Math.round(Number(f.allIncasso) || 0),
        Math.round(Number(f.peakPos) || 0),
        Math.round(Number(f.weeksInTop20) || 0),
        f.firstWeekend || '',
        f.lastWeekend || '',
        f.bestWeekendDate || '',
        Math.round(Number(f.bestWeekendIncasso) || 0),
        f.posterUrl || ''
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return `${rows.join('\n')}\n`;
}
