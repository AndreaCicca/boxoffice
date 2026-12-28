import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { addDays, diffDays, getMaxAvailableBoxOfficeDate, isValidIsoDate } from '../src/lib/dates.ts';

const EARLIEST_WEEKEND = '2006-01-08';
const BASE_URL = 'https://www.mymovies.it/boxoffice/italia/top20/';
const RETRY_DELAYS_MS = [500, 1500, 3500];
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const IT_MONTHS: Record<string, string> = {
  gennaio: '01',
  febbraio: '02',
  marzo: '03',
  aprile: '04',
  maggio: '05',
  giugno: '06',
  luglio: '07',
  agosto: '08',
  settembre: '09',
  ottobre: '10',
  novembre: '11',
  dicembre: '12'
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  agrave: 'à',
  egrave: 'è',
  eacute: 'é',
  igrave: 'ì',
  ograve: 'ò',
  ugrave: 'ù',
  Agrave: 'À',
  Egrave: 'È',
  Eacute: 'É',
  Igrave: 'Ì',
  Ograve: 'Ò',
  Ugrave: 'Ù',
  aacute: 'á',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  uuml: 'ü',
  ouml: 'ö',
  auml: 'ä',
  ccedil: 'ç',
  ntilde: 'ñ',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  middot: '·',
  deg: '°',
  euro: '€'
};

const TECHNICAL_PAREN_RE =
  /^(?:ried\.?|riedizione|4k|2k|8k|3d|imax|hfr|hd|v\.?o\.?|sub(?:\s*ita)?|ita|eng|ed\.?\s*spec\.?|edizione\s+speciale|extended(?:\s+cut|\s+edition)?|director'?s?\s+cut|restaur\w*|anniversar\w*|\d+(?:st|nd|rd|th|°)\s*anniv\w*|\d{4}|parte\s*\d+|film\s+evento|evento)$/i;

interface SyncOptions {
  backfillAll: boolean;
  backfillWeeks: number;
  recentWeeks: number;
  from: string | null;
  to: string | null;
  concurrency: number;
  dataDir: string;
  publicDir: string;
  cinetelPublicDir: string;
}

interface MymoviesFilmEntry {
  pos: number;
  slug: string;
  titolo: string;
  incassoWeekend: number;
  incassoTotale: number;
}

interface MymoviesFilmMeta {
  slug: string;
  url: string;
  titolo: string;
  regia: string;
  genere: string;
  nazione: string;
  anno: number | null;
  posterUrl: string;
}

interface MymoviesWeekendRecord {
  date: string;
  h1Date?: string | null;
  empty?: boolean;
  films: MymoviesFilmEntry[];
}

interface MymoviesAggregatedFilm extends MymoviesFilmMeta {
  allIncasso: number;
  peakPos: number;
  weeksInTop20: number;
  firstWeekend: string;
  lastWeekend: string;
  bestWeekendDate: string;
  bestWeekendIncasso: number;
}

interface FetchWeekendResult {
  status: 'ok' | 'empty' | 'error';
  date: string;
  h1Date?: string | null;
  empty?: boolean;
  films?: MymoviesFilmEntry[];
  metaMap?: Map<string, MymoviesFilmMeta>;
  error?: string;
}

interface PosterCandidate {
  poster: string;
  url: string;
  regia: string;
  anno: number | null;
  allIncasso: number;
}

interface CleanPosterEntry {
  poster: string;
  url: string;
  regia?: string;
  anno?: number;
}

interface CinetelFilmRef {
  progFilm: number;
  titolo?: string;
  primaProg?: string;
  firstTop10Date?: string;
}

interface SyncStatePayload {
  schemaVersion: number;
  earliestWeekend: string;
  oldestSyncedWeekend: string | null;
  latestSyncedWeekend: string | null;
  backfillComplete: boolean;
  missingWeekendsCount: number;
  lastRunAt: string;
  stats: {
    totalFilms: number;
    totalWeekendsChecked: number;
    totalWeekendsWithData: number;
    totalRows: number;
    matchedCinetelPosters: number;
  };
}

function parseArgs(argv: string[]): SyncOptions {
  const opts: SyncOptions = {
    backfillAll: false,
    backfillWeeks: 0,
    recentWeeks: 3,
    from: null,
    to: null,
    concurrency: 4,
    dataDir: join(process.cwd(), 'data', 'mymovies'),
    publicDir: join(process.cwd(), 'public', 'data', 'mymovies'),
    cinetelPublicDir: join(process.cwd(), 'public', 'data', 'cinetel')
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--backfill-all') {
      opts.backfillAll = true;
    } else if (arg === '--backfill-weeks' && next) {
      opts.backfillWeeks = Math.max(0, Number.parseInt(next, 10) || 0);
      i += 1;
    } else if (arg === '--recent-weeks' && next) {
      opts.recentWeeks = Math.max(0, Number.parseInt(next, 10) || 0);
      i += 1;
    } else if (arg === '--from' && next) {
      opts.from = next;
      i += 1;
    } else if (arg === '--to' && next) {
      opts.to = next;
      i += 1;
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
    } else if (arg === '--cinetel-public-dir' && next) {
      opts.cinetelPublicDir = next;
      i += 1;
    }
  }

  if (opts.from && !isValidIsoDate(opts.from)) throw new Error(`Data --from non valida: ${opts.from}`);
  if (opts.to && !isValidIsoDate(opts.to)) throw new Error(`Data --to non valida: ${opts.to}`);
  return opts;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtmlEntities(str: string): string {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-zA-Z]+);/g, (full, name: string) =>
      Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : full
    );
}

function stripTags(html: string): string {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseEuroAmount(raw: string): number {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return 0;
  return Number.parseInt(digits, 10) || 0;
}

function normalizePosterUrl(raw: string): string {
  let url = decodeHtmlEntities(String(raw || '').trim());
  if (!url) return '';
  if (url.startsWith('//')) url = `https:${url}`;
  url = url.replace(/^http:\/\/trailer\.mymovies\.it\//i, 'https://pad.mymovies.it/');
  url = url.replace(/^http:\/\/pad\.mymovies\.it\//i, 'https://pad.mymovies.it/');
  url = url.replace(/^http:\/\/www\.mymovies\.it\/filmclub\//i, 'https://pad.mymovies.it/filmclub/');
  url = url.replace(/^https:\/\/www\.mymovies\.it\/filmclub\//i, 'https://pad.mymovies.it/filmclub/');
  url = url.replace(/^http:\/\//i, 'https://');
  url = url.replace(/%2F/gi, '/');
  url = url.replace(
    /^(https:\/\/pad\.mymovies\.it\/filmclub\/[^?#]+)\/imm2\.jpg(\?.*)?$/i,
    '$1/imm.jpg$2'
  );
  if (!/^https:\/\/pad\.mymovies\.it\//i.test(url) && !/^https:\/\/www\.mymovies\.it\//i.test(url)) {
    return url;
  }
  return url;
}

function normalizeTitleKey(raw: string): string {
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

function extractTitleVariants(rawTitle: string): string[] {
  const variants = new Set<string>();
  const add = (t: string) => {
    const k = normalizeTitleKey(t);
    if (k.length >= 2) variants.add(k);
  };
  const title = String(rawTitle || '').trim();
  const parenRe = /\(([^()]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = parenRe.exec(title)) !== null) {
    const inner = m[1].trim();
    if (!inner || inner.endsWith('...') || TECHNICAL_PAREN_RE.test(inner)) continue;
    add(inner);
  }
  const main = title
    .replace(/\([^)]*\)?/g, ' ')
    .replace(
      /\s*[-–—:]\s*(?:ried\.?|riedizione|re-?release|4k|2k|3d|restaur\w*|ed\.\s*spec\w*|edizione\s+speciale).*$/i,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
  add(main);
  const noArticle = main.replace(/^(?:il|lo|la|i|gli|le|un|uno|una|the|a|an)\s+/i, '').trim();
  if (noArticle.length >= 4) add(noArticle);
  const prefix = main.split(/\s*[:–—]\s*|\s+-\s+/)[0].trim();
  if (prefix.length >= 5) add(prefix);
  return [...variants];
}

function parseH1Date(html: string): string | null {
  const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (!m) return null;
  const text = stripTags(m[1]).toLowerCase();
  const dm = text.match(/(\d{1,2})\s+([a-zà-ù]+)\s+(\d{4})/i);
  if (!dm) return null;
  const mm = IT_MONTHS[dm[2]];
  if (!mm) return null;
  const dd = String(dm[1]).padStart(2, '0');
  const iso = `${dm[3]}-${mm}-${dd}`;
  return isValidIsoDate(iso) ? iso : null;
}

function parseWeekendHtml(
  html: string,
  requestedSunday: string
): {
  date: string;
  h1Date: string | null;
  empty: boolean;
  films: MymoviesFilmEntry[];
  metaMap: Map<string, MymoviesFilmMeta>;
} {
  const h1Date = parseH1Date(html);
  // Critical anti-fallback guard: MYmovies returns HTTP 200 with the latest weekend when requested date has no data
  if (!h1Date || Math.abs(diffDays(requestedSunday, h1Date)) > 5) {
    return { date: requestedSunday, h1Date: null, empty: true, films: [], metaMap: new Map() };
  }

  const cards = [...html.matchAll(/<li\s+class="bo-film(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/li>/gi)];
  const films: MymoviesFilmEntry[] = [];
  const metaMap = new Map<string, MymoviesFilmMeta>();

  for (const cardMatch of cards) {
    const block = cardMatch[1];
    const posMatch = block.match(/class="bo-film__pos"[^>]*>([\s\S]*?)<\/div>/i);
    const titleMatch = block.match(
      /class="bo-film__titolo"[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
    );
    if (!titleMatch) continue;

    const pos = Number.parseInt(stripTags(posMatch?.[1] || ''), 10) || films.length + 1;
    const rawUrl = decodeHtmlEntities(titleMatch[1].trim());
    const url = rawUrl.replace(/^http:\/\//i, 'https://');
    const titolo = stripTags(titleMatch[2]);
    const slugMatch = url.match(/\/film\/([^?#]+?)\/?$/i);
    const slug = slugMatch
      ? slugMatch[1].toLowerCase()
      : normalizeTitleKey(titolo).replace(/\s+/g, '-');

    const posterMatch = block.match(/class="bo-film__poster"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"/i);
    const posterUrl = posterMatch ? normalizePosterUrl(posterMatch[1]) : '';

    let regia = '';
    let genere = '';
    let nazione = '';
    let anno: number | null = null;

    const metaBlockMatch = block.match(/class="bo-film__meta"[^>]*>([\s\S]*?)<\/p>/i);
    if (metaBlockMatch) {
      const metaHtml = metaBlockMatch[1];
      const regiaMatch = metaHtml.match(/Un\s+film\s+di\s+<strong[^>]*>([\s\S]*?)<\/strong>/i);
      if (regiaMatch) {
        regia = stripTags(regiaMatch[1]);
      }
      const restHtml = metaHtml.replace(/Un\s+film\s+di\s+<strong[^>]*>[\s\S]*?<\/strong>\.?/i, '');
      const restText = stripTags(restHtml);
      const parts = restText
        .split(/\s*[·•]\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const part of parts) {
        if (/^(?:19|20)\d{2}$/.test(part)) {
          anno = Number.parseInt(part, 10);
        } else if (!genere) {
          genere = part;
        } else if (!nazione) {
          nazione = part;
        }
      }
    }

    const wkMatch = block.match(/class="bo-film__cifra"[^>]*>([\s\S]*?)<\/span>/i);
    const totMatch = block.match(/class="bo-film__totale"[^>]*>([\s\S]*?)<\/span>/i);
    const incassoWeekend = parseEuroAmount(wkMatch ? stripTags(wkMatch[1]) : '');
    const incassoTotale = totMatch ? parseEuroAmount(stripTags(totMatch[1])) : incassoWeekend;

    films.push({
      pos,
      slug,
      titolo,
      incassoWeekend,
      incassoTotale: Math.max(incassoTotale, incassoWeekend)
    });

    metaMap.set(slug, {
      slug,
      url,
      titolo,
      regia,
      genere,
      nazione,
      anno,
      posterUrl
    });
  }

  films.sort((a, b) => a.pos - b.pos);

  if (!films.length) {
    return { date: requestedSunday, h1Date, empty: true, films: [], metaMap: new Map() };
  }

  return {
    date: requestedSunday,
    h1Date,
    empty: false,
    films,
    metaMap
  };
}

async function fetchWeekendWithRetry(sundayIso: string): Promise<FetchWeekendResult> {
  const url = `${BASE_URL}?weekend=${sundayIso}`;
  let lastError = 'Unknown error';

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml'
        },
        signal: AbortSignal.timeout(15000)
      });

      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status} ${res.statusText}`;
        if (attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        return { status: 'error', date: sundayIso, error: lastError };
      }

      if (!res.ok) {
        return { status: 'error', date: sundayIso, error: `HTTP ${res.status} ${res.statusText}` };
      }

      const html = await res.text();
      const parsed = parseWeekendHtml(html, sundayIso);
      return { status: parsed.empty ? 'empty' : 'ok', ...parsed };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      return { status: 'error', date: sundayIso, error: lastError };
    }
  }

  return { status: 'error', date: sundayIso, error: lastError };
}

async function fetchPool(
  dates: string[],
  concurrency: number,
  onResult?: (res: FetchWeekendResult) => void
): Promise<{ ok: number; empty: number; error: number }> {
  const uniqueDates = [...new Set(dates)];
  if (!uniqueDates.length) return { ok: 0, empty: 0, error: 0 };

  let cursor = 0;
  let ok = 0;
  let empty = 0;
  let error = 0;

  async function worker(): Promise<void> {
    while (cursor < uniqueDates.length) {
      const idx = cursor;
      cursor += 1;
      const result = await fetchWeekendWithRetry(uniqueDates[idx]);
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

function getLatestCompletedSunday(nowIso: string): string {
  const [y, m, d] = nowIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  const dow = dt.getDay(); // 0=Sun
  return dow === 0 ? nowIso : addDays(nowIso, -dow);
}

function enumerateSundays(fromIso: string, toIso: string): string[] {
  const list: string[] = [];
  let cursor = fromIso;
  const [y, m, d] = cursor.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  const dow = dt.getDay();
  if (dow !== 0) {
    cursor = addDays(cursor, 7 - dow);
  }
  while (cursor <= toIso) {
    list.push(cursor);
    cursor = addDays(cursor, 7);
  }
  return list;
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function serializeRecordMap(mapObj: Record<string, MymoviesWeekendRecord>): string {
  const keys = Object.keys(mapObj).sort();
  if (!keys.length) return '{}\n';
  const lines = keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(mapObj[k])}`);
  return `{\n${lines.join(',\n')}\n}\n`;
}

function serializeFilmsArray(list: MymoviesAggregatedFilm[]): string {
  const sorted = [...list].sort((a, b) => a.slug.localeCompare(b.slug));
  if (!sorted.length) return '[]\n';
  const lines = sorted.map((f) => `  ${JSON.stringify(f)}`);
  return `[\n${lines.join(',\n')}\n]\n`;
}

function loadYearlyDir(dirPath: string): Map<string, Record<string, MymoviesWeekendRecord>> {
  const byYear = new Map<string, Record<string, MymoviesWeekendRecord>>();
  if (!existsSync(dirPath)) return byYear;
  const files = readdirSync(dirPath)
    .filter((f) => /^\d{4}\.json$/.test(f))
    .sort();
  for (const file of files) {
    const year = file.slice(0, 4);
    const data = readJsonSafe<unknown>(join(dirPath, file), {});
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      byYear.set(year, data as Record<string, MymoviesWeekendRecord>);
    }
  }
  return byYear;
}

function saveYearFile(
  dirPath: string,
  year: string,
  data: Record<string, MymoviesWeekendRecord>
): void {
  mkdirSync(dirPath, { recursive: true });
  writeFileSync(join(dirPath, `${year}.json`), serializeRecordMap(data), 'utf8');
}

function recomputeFilms(
  weekendsByYear: Map<string, Record<string, MymoviesWeekendRecord>>,
  existingMetaMap: Map<string, MymoviesFilmMeta>
): {
  films: MymoviesAggregatedFilm[];
  oldestSyncedWeekend: string | null;
  latestSyncedWeekend: string | null;
  totalWeekendsChecked: number;
  totalWeekendsWithData: number;
  totalRows: number;
} {
  const statsMap = new Map<string, MymoviesAggregatedFilm>();
  let oldestSyncedWeekend: string | null = null;
  let latestSyncedWeekend: string | null = null;
  let totalWeekendsChecked = 0;
  let totalWeekendsWithData = 0;
  let totalRows = 0;

  for (const year of [...weekendsByYear.keys()].sort()) {
    const yearObj = weekendsByYear.get(year);
    if (!yearObj) continue;
    for (const date of Object.keys(yearObj).sort()) {
      const wk = yearObj[date];
      totalWeekendsChecked += 1;
      if (!oldestSyncedWeekend || date < oldestSyncedWeekend) oldestSyncedWeekend = date;
      if (!latestSyncedWeekend || date > latestSyncedWeekend) latestSyncedWeekend = date;

      if (!wk || wk.empty || !Array.isArray(wk.films) || !wk.films.length) continue;
      totalWeekendsWithData += 1;

      for (const entry of wk.films) {
        totalRows += 1;
        const slug = entry.slug;
        let st = statsMap.get(slug);
        if (!st) {
          const meta = existingMetaMap.get(slug);
          st = {
            slug,
            url: meta?.url || `https://www.mymovies.it/film/${slug}/`,
            titolo: meta?.titolo || entry.titolo || slug,
            regia: meta?.regia || '',
            genere: meta?.genere || '',
            nazione: meta?.nazione || '',
            anno: meta?.anno || null,
            posterUrl: meta?.posterUrl || '',
            allIncasso: 0,
            peakPos: entry.pos,
            weeksInTop20: 0,
            firstWeekend: date,
            lastWeekend: date,
            bestWeekendDate: date,
            bestWeekendIncasso: 0
          };
          statsMap.set(slug, st);
        }

        st.weeksInTop20 += 1;
        if (date < st.firstWeekend) st.firstWeekend = date;
        if (date > st.lastWeekend) st.lastWeekend = date;
        if (entry.pos < st.peakPos) st.peakPos = entry.pos;
        if (entry.incassoTotale > st.allIncasso) st.allIncasso = entry.incassoTotale;
        if (entry.incassoWeekend > st.allIncasso) st.allIncasso = entry.incassoWeekend;
        if (entry.incassoWeekend > st.bestWeekendIncasso) {
          st.bestWeekendIncasso = entry.incassoWeekend;
          st.bestWeekendDate = date;
        }
      }
    }
  }

  return {
    films: [...statsMap.values()],
    oldestSyncedWeekend,
    latestSyncedWeekend,
    totalWeekendsChecked,
    totalWeekendsWithData,
    totalRows
  };
}

function buildPostersIndex(
  mmFilms: MymoviesAggregatedFilm[],
  cinetelPublicDir: string
): {
  byProgFilm: Record<string, CleanPosterEntry>;
  byTitle: Record<string, CleanPosterEntry>;
  matchedCinetelPosters: number;
} {
  const byTitle: Record<string, PosterCandidate> = {};
  const candidatesByTitle = new Map<string, PosterCandidate[]>();

  for (const f of mmFilms) {
    if (!f.posterUrl) continue;
    const payload: PosterCandidate = {
      poster: f.posterUrl,
      url: f.url,
      regia: f.regia || '',
      anno: f.anno || null,
      allIncasso: f.allIncasso || 0
    };
    const keys = extractTitleVariants(f.titolo);
    for (const k of keys) {
      let arr = candidatesByTitle.get(k);
      if (!arr) {
        arr = [];
        candidatesByTitle.set(k, arr);
      }
      arr.push(payload);
    }

    const primaryKey = normalizeTitleKey(f.titolo);
    if (primaryKey) {
      const prev = byTitle[primaryKey];
      if (
        !prev ||
        payload.allIncasso > prev.allIncasso ||
        (payload.allIncasso === prev.allIncasso && (payload.anno || 0) > (prev.anno || 0))
      ) {
        byTitle[primaryKey] = payload;
      }
    }
  }

  // Strip internal allIncasso from public byTitle index
  const cleanByTitle: Record<string, CleanPosterEntry> = {};
  for (const k of Object.keys(byTitle).sort()) {
    const v = byTitle[k];
    cleanByTitle[k] = {
      poster: v.poster,
      url: v.url,
      ...(v.regia ? { regia: v.regia } : {}),
      ...(v.anno ? { anno: v.anno } : {})
    };
  }

  const byProgFilm: Record<string, CleanPosterEntry> = {};
  const cinetelFilmsPath = join(cinetelPublicDir, 'films.json');
  const cinetelFilms = readJsonSafe<CinetelFilmRef[]>(cinetelFilmsPath, []);

  if (Array.isArray(cinetelFilms) && cinetelFilms.length) {
    for (const cf of cinetelFilms) {
      const cYear = Number(String(cf.primaProg || cf.firstTop10Date || '').slice(0, 4)) || null;
      const isRerelease = /\b(?:ried\.?|riedizione|re-?release|4k|2k|3d|restaur\w*|anniversar\w*)\b/i.test(
        cf.titolo || ''
      );
      const keys = extractTitleVariants(cf.titolo || '');

      let best: PosterCandidate | null = null;
      let bestScore = -Infinity;

      for (const k of keys) {
        const list = candidatesByTitle.get(k);
        if (!list) continue;
        for (const cand of list) {
          let score = 50;
          if (cand.anno && cYear) {
            const diff = Math.abs(cand.anno - cYear);
            if (isRerelease) {
              if (cand.anno <= cYear) score += 20;
              else continue;
            } else if (diff === 0) {
              score += 45;
            } else if (diff === 1) {
              score += 35;
            } else if (diff === 2) {
              score += 18;
            } else {
              continue;
            }
          }
          score += Math.log10((cand.allIncasso || 0) + 1) * 3;
          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
      }

      if (best) {
        byProgFilm[String(cf.progFilm)] = {
          poster: best.poster,
          url: best.url,
          ...(best.regia ? { regia: best.regia } : {})
        };
      }
    }
  }

  return {
    byProgFilm,
    byTitle: cleanByTitle,
    matchedCinetelPosters: Object.keys(byProgFilm).length
  };
}

function writeStepSummary(lines: string[]): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    appendFileSync(summaryPath, `${lines.join('\n')}\n`, 'utf8');
  } catch {
    // Ignore outside CI
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const weekendsDir = join(opts.dataDir, 'weekends');
  const statePath = join(opts.dataDir, 'state.json');
  const filmsPath = join(opts.publicDir, 'films.json');
  const postersPath = join(opts.publicDir, 'posters.json');
  const metaPath = join(opts.publicDir, 'meta.json');

  mkdirSync(weekendsDir, { recursive: true });
  mkdirSync(opts.publicDir, { recursive: true });

  const weekendsByYear = loadYearlyDir(weekendsDir);
  const prevFilms = readJsonSafe<Partial<MymoviesAggregatedFilm>[]>(filmsPath, []);
  const filmMetaMap = new Map<string, MymoviesFilmMeta>();
  if (Array.isArray(prevFilms)) {
    for (const f of prevFilms) {
      if (f?.slug) {
        filmMetaMap.set(f.slug, {
          slug: f.slug,
          url: f.url || '',
          titolo: f.titolo || '',
          regia: f.regia || '',
          genere: f.genere || '',
          nazione: f.nazione || '',
          anno: f.anno || null,
          posterUrl: normalizePosterUrl(f.posterUrl || '')
        });
      }
    }
  }

  const maxDate = getMaxAvailableBoxOfficeDate();
  const latestSunday = opts.to ? getLatestCompletedSunday(opts.to) : getLatestCompletedSunday(maxDate);
  const allSundays = enumerateSundays(EARLIEST_WEEKEND, latestSunday);

  const hasWeekend = (d: string): boolean => {
    const obj = weekendsByYear.get(d.slice(0, 4));
    return Boolean(obj && Object.prototype.hasOwnProperty.call(obj, d));
  };

  let targets: string[] = [];
  if (opts.from) {
    const rangeEnd = opts.to ? getLatestCompletedSunday(opts.to) : latestSunday;
    targets = enumerateSundays(opts.from, rangeEnd);
  } else {
    const targetSet = new Set<string>();
    // Always re-check recent weeks
    if (opts.recentWeeks > 0) {
      for (const d of allSundays.slice(-opts.recentWeeks)) {
        targetSet.add(d);
      }
    }
    const missingDesc: string[] = [];
    for (let i = allSundays.length - 1; i >= 0; i -= 1) {
      const d = allSundays[i];
      if (!hasWeekend(d) && !targetSet.has(d)) missingDesc.push(d);
    }
    const backfillList = opts.backfillAll
      ? missingDesc
      : missingDesc.slice(0, opts.backfillWeeks);
    for (const d of backfillList) targetSet.add(d);
    targets = [...targetSet].sort((a, b) => b.localeCompare(a));
  }

  const touchedYears = new Set<string>();
  const errors: { date: string; error: string }[] = [];

  const applyResult = (res: FetchWeekendResult): void => {
    if (res.status === 'error') {
      errors.push({ date: res.date, error: res.error || 'Unknown error' });
      return;
    }
    const year = res.date.slice(0, 4);
    let yearObj = weekendsByYear.get(year);
    if (!yearObj) {
      yearObj = {};
      weekendsByYear.set(year, yearObj);
    }
    yearObj[res.date] = res.empty
      ? { date: res.date, empty: true, films: [] }
      : { date: res.date, h1Date: res.h1Date ?? null, films: res.films || [] };
    touchedYears.add(year);

    if (res.metaMap) {
      for (const [slug, meta] of res.metaMap.entries()) {
        const prev = filmMetaMap.get(slug);
        filmMetaMap.set(slug, {
          slug,
          url: meta.url || prev?.url || '',
          titolo: meta.titolo || prev?.titolo || '',
          regia: meta.regia || prev?.regia || '',
          genere: meta.genere || prev?.genere || '',
          nazione: meta.nazione || prev?.nazione || '',
          anno: meta.anno || prev?.anno || null,
          posterUrl: meta.posterUrl || prev?.posterUrl || ''
        });
      }
    }
  };

  function persist(): SyncStatePayload {
    for (const year of touchedYears) {
      const yearObj = weekendsByYear.get(year);
      if (yearObj) {
        saveYearFile(weekendsDir, year, yearObj);
      }
    }
    touchedYears.clear();

    const agg = recomputeFilms(weekendsByYear, filmMetaMap);
    writeFileSync(filmsPath, serializeFilmsArray(agg.films), 'utf8');

    const posters = buildPostersIndex(agg.films, opts.cinetelPublicDir);
    writeFileSync(
      postersPath,
      `${JSON.stringify({ byProgFilm: posters.byProgFilm, byTitle: posters.byTitle })}\n`,
      'utf8'
    );

    const missingWeekendsCount = allSundays.filter((d) => !hasWeekend(d)).length;
    const backfillComplete = missingWeekendsCount === 0;
    const nowIso = new Date().toISOString();

    const statePayload: SyncStatePayload = {
      schemaVersion: 1,
      earliestWeekend: EARLIEST_WEEKEND,
      oldestSyncedWeekend: agg.oldestSyncedWeekend,
      latestSyncedWeekend: agg.latestSyncedWeekend,
      backfillComplete,
      missingWeekendsCount,
      lastRunAt: nowIso,
      stats: {
        totalFilms: agg.films.length,
        totalWeekendsChecked: agg.totalWeekendsChecked,
        totalWeekendsWithData: agg.totalWeekendsWithData,
        totalRows: agg.totalRows,
        matchedCinetelPosters: posters.matchedCinetelPosters
      }
    };

    writeFileSync(statePath, `${JSON.stringify(statePayload, null, 2)}\n`, 'utf8');
    writeFileSync(metaPath, `${JSON.stringify(statePayload, null, 2)}\n`, 'utf8');
    return statePayload;
  }

  let finalState: SyncStatePayload | undefined;
  if (!targets.length) {
    finalState = persist();
    console.log(
      `MYmovies Top 20 già aggiornato (${finalState.stats.totalFilms} film, ${finalState.stats.totalWeekendsChecked} weekend, locandine Cinetel abbinate: ${finalState.stats.matchedCinetelPosters}).`
    );
  } else {
    // Group by year descending for clean resumable checkpoints
    const byYear = new Map<string, string[]>();
    for (const d of targets) {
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
      `Sync MYmovies Top 20 Italia: ${targets.length} weekend su ${yearsDesc.length} anni (${yearsDesc[0]} -> ${yearsDesc[yearsDesc.length - 1]})`
    );

    for (const year of yearsDesc) {
      const list = (byYear.get(year) || []).sort();
      const res = await fetchPool(list, opts.concurrency, applyResult);
      console.log(`  Anno ${year}: ok=${res.ok}, empty=${res.empty}, error=${res.error}`);
      finalState = persist();
    }
  }

  const stateOut = finalState ?? persist();

  console.log(
    `MYmovies completato: ${stateOut.stats.totalFilms} film, ${stateOut.stats.totalWeekendsChecked} weekend (${stateOut.oldestSyncedWeekend} -> ${stateOut.latestSyncedWeekend}), backfillComplete=${stateOut.backfillComplete}, mancanti=${stateOut.missingWeekendsCount}, locandine Cinetel abbinate=${stateOut.stats.matchedCinetelPosters}, errori=${errors.length}.`
  );

  writeStepSummary([
    '## Sync MYmovies Top 20 Weekend Italia',
    '',
    `- **Copertura:** \`${stateOut.oldestSyncedWeekend || 'N/D'}\` → \`${stateOut.latestSyncedWeekend || 'N/D'}\` (${stateOut.backfillComplete ? 'completo dal 2006-01-08' : `${stateOut.missingWeekendsCount} weekend mancanti`})`,
    `- **Film unici:** ${stateOut.stats.totalFilms.toLocaleString('it-IT')}`,
    `- **Weekend verificati / con dati:** ${stateOut.stats.totalWeekendsChecked.toLocaleString('it-IT')} / ${stateOut.stats.totalWeekendsWithData.toLocaleString('it-IT')}`,
    `- **Locandine italiane abbinate a Cinetel:** ${stateOut.stats.matchedCinetelPosters.toLocaleString('it-IT')}`,
    `- **Errori:** ${errors.length}`
  ]);

  const errorThreshold = Math.max(10, Math.ceil(targets.length * 0.15));
  if (errors.length > errorThreshold) {
    console.error(`Troppi errori MYmovies (${errors.length} > soglia ${errorThreshold}).`);
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`Errore sync MYmovies Top 20: ${msg}`);
  process.exit(1);
});
