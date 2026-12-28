import {
  appendFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { createInterface, type Interface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';

const IMDB_DATASETS_BASE = 'https://datasets.imdbws.com';
const ALLOWED_TYPES = new Set([
  'movie',
  'tvMovie',
  'video',
  'tvSpecial',
  'short',
  'tvMiniSeries'
]);

const GENRE_MAP_IT: Record<string, string> = {
  Animation: 'Animazione',
  Action: 'Azione',
  Adventure: 'Avventura',
  Comedy: 'Commedia',
  Drama: 'Drammatico',
  Horror: 'Horror',
  Thriller: 'Thriller',
  Mystery: 'Thriller',
  'Sci-Fi': 'Fantascienza',
  Fantasy: 'Fantasy',
  Family: 'Famiglia',
  Romance: 'Romantico',
  Crime: 'Crime',
  'Film-Noir': 'Crime',
  Biography: 'Biografico',
  History: 'Storico',
  War: 'Storico',
  Documentary: 'Documentario',
  News: 'Documentario',
  Music: 'Musicale',
  Musical: 'Musicale',
  Western: 'Western',
  Sport: 'Sport'
};

const TECHNICAL_PAREN_RE =
  /^(?:ried\.?|riedizione|4k|2k|8k|3d|imax|hfr|hd|v\.?o\.?|sub(?:\s*ita)?|ita|eng|ed\.?\s*spec\.?|edizione\s+speciale|extended(?:\s+cut|\s+edition)?|director'?s?\s+cut|restaur\w*|anniversar\w*|\d+(?:st|nd|rd|th|°)\s*anniv\w*|\d{4}|parte\s*\d+|film\s+evento|evento)$/i;

const EXPLICIT_EVENT_OR_RERELEASE_RE =
  /\b(?:ried\.?|riedizione|re-?release|4k|2k|restaur\w*|anniversar\w*|ed\.\s*spec\w*|edizione\s+speciale|extended(?:\s+cut|\s+edition)?|director'?s?\s+cut|in\s+concert|concert\s+film|concerto\s+(?:live|dal\s+vivo|event\w*)|live\s+(?:at|in|from|a)\b|tour\s+film|the\s+eras\s+tour|opera\b|balletto\b|grande\s+arte|teatro\s+alla\s+scala|royal\s+opera|sing[- ]?along|maratona\b|evento\b)/i;

const LIVE_MUSIC_RE = /\b(?:live|tour|concert\w*|opera|balletto|show|arena|stadio|unplugged|symphon\w*)\b/i;

const ANIME_FALLBACK_RE =
  /\b(?:madoka|gundam|evangelion|naruto|one\s+piece|dragon\s+ball|demon\s+slayer|jujutsu|pokemon|pokémon|ghibli|totoro|miyazaki|shinkai|lupin|ken\s+il\s+guerriero|conan|ghost\s+in\s+the\s+shell|akira|berserk|bleach|sailor\s+moon|doraemon|yu-?gi-?oh|attack\s+on\s+titan|attacco\s+dei\s+giganti|chainsaw\s+man|spy\s*x\s*family|slam\s+dunk|haikyu|solo\s+leveling|suzume|your\s+name|weathering\s+with\s+you|perfect\s+blue|paprika|mononoke|howl|ponyo|porco\s+rosso|nausicaa|nausicaä|inuyasha|saint\s+seiya|cavalieri\s+dello\s+zodiaco|yu\s+yu\s+hakusho|digimon|yo-?kai|eva\s+0|mazinga|goldrake|jeeg|daitarn|capitan\s+harlock)\b/i;

type KeyKind = 'paren' | 'main' | 'prefix';

interface EnrichOptions {
  force: boolean;
  retryUnmatched: boolean;
  cacheDir: string | null;
  dataDir: string;
  publicDir: string;
}

interface FilmRecord {
  progFilm: number;
  titolo?: string;
  primaProg?: string;
  firstTop10Date?: string;
  nazione?: string;
  daysInTop10?: number;
  imdbId?: string | null;
  genres?: string[];
  [key: string]: unknown;
}

interface GenreCacheEntry {
  imdbId: string | null;
  imdbYear: number | null;
  genres: string[];
  isRerelease: boolean;
  isEvent: boolean;
}

interface ImdbCandidate {
  tconst: string;
  titleType: string;
  year: number | null;
  rawGenres: string;
  votes: number;
}

interface CategoryCount {
  name: string;
  count: number;
}

interface GenresCoverage {
  matchedImdb: number;
  withGenres: number;
  total: number;
}

function parseArgs(argv: string[]): EnrichOptions {
  const opts: EnrichOptions = {
    force: false,
    retryUnmatched: false,
    cacheDir: null,
    dataDir: join(process.cwd(), 'data', 'cinetel'),
    publicDir: join(process.cwd(), 'public', 'data', 'cinetel')
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--retry-unmatched') {
      opts.retryUnmatched = true;
    } else if (arg === '--cache-dir' && next) {
      opts.cacheDir = next;
      i += 1;
    } else if (arg === '--data-dir' && next) {
      opts.dataDir = next;
      i += 1;
    } else if (arg === '--public-dir' && next) {
      opts.publicDir = next;
      i += 1;
    }
  }
  return opts;
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function serializeObjectByNumericKey(obj: Record<string, GenreCacheEntry>): string {
  const keys = Object.keys(obj).sort((a, b) => Number(a) - Number(b));
  if (!keys.length) return '{}\n';
  const lines = keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(obj[k])}`);
  return `{\n${lines.join(',\n')}\n}\n`;
}

function serializeFilmsArray(films: FilmRecord[]): string {
  const list = [...films].sort((a, b) => Number(a.progFilm) - Number(b.progFilm));
  if (!list.length) return '[]\n';
  const lines = list.map((f) => `  ${JSON.stringify(f)}`);
  return `[\n${lines.join(',\n')}\n]\n`;
}

function normalizeKey(raw: string): string {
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

function cleanEditionSuffix(str: string): string {
  return String(str || '')
    .replace(/\s*[-–—:]\s*\d+(?:st|nd|rd|th|°)?\s+anniversar\w*.*$/i, '')
    .replace(
      /\s*[-–—:]\s*(?:ried\.?|riedizione|re-?release|4k|2k|3d|restaur\w*|ed\.\s*spec\w*|edizione\s+speciale|director'?s?\s+cut|extended(?:\s+cut|\s+edition)?).*$/i,
      ''
    )
    .replace(/\s*[-–—:]\s*(?:il\s+film|the\s+movie)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTitleKeys(rawTitle: string): {
  keys: { key: string; kind: KeyKind }[];
  isExplicitEventOrRerelease: boolean;
} {
  const keys = new Map<string, KeyKind>();
  const priority: Record<KeyKind, number> = { paren: 3, main: 2, prefix: 1 };

  const add = (text: string, kind: KeyKind) => {
    const key = normalizeKey(text);
    if (key.length < 2) return;
    if (kind === 'prefix' && key.length < 4) return;
    const prev = keys.get(key);
    if (!prev || priority[kind] > priority[prev]) {
      keys.set(key, kind);
    }
  };

  const title = String(rawTitle || '').trim();
  const isExplicitEventOrRerelease = EXPLICIT_EVENT_OR_RERELEASE_RE.test(title);

  // Extract parenthetical groups (often original EN/JP titles)
  const parenRegex = /\(([^()]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(title)) !== null) {
    const inner = match[1].trim();
    if (!inner || inner.endsWith('...') || inner.endsWith('…')) continue;
    if (TECHNICAL_PAREN_RE.test(inner)) continue;
    if (EXPLICIT_EVENT_OR_RERELEASE_RE.test(inner) && inner.length < 24) continue;
    const cleanedInner = cleanEditionSuffix(inner);
    add(cleanedInner, 'paren');
    // Also add part before colon if long original title
    const innerColon = cleanedInner.split(':')[0].trim();
    if (innerColon.length >= 5 && innerColon !== cleanedInner) {
      add(innerColon, 'prefix');
    }
  }

  // Main title outside parentheses
  const withoutParens = cleanEditionSuffix(title.replace(/\([^)]*\)?/g, ' '));
  add(withoutParens, 'main');
  const withoutParensNoFilm = withoutParens
    .replace(/\s*[-–—:]\s*(?:il\s+film|the\s+movie)\s*$/i, '')
    .trim();
  if (withoutParensNoFilm && withoutParensNoFilm !== withoutParens) {
    add(withoutParensNoFilm, 'main');
  }

  // Prefix before " - " / " – " / ": " (helps Italian subtitles added to English titles)
  const dashSplit = withoutParens.split(/\s*[:–—]\s*|\s+-\s+/)[0].trim();
  if (dashSplit.length >= 4 && dashSplit !== withoutParens) {
    add(dashSplit, 'prefix');
  }

  const list = [...keys.entries()].map(([key, kind]) => ({ key, kind }));
  return { keys: list, isExplicitEventOrRerelease };
}

function getCinetelYear(film: FilmRecord): number | null {
  const iso = film.primaProg || film.firstTop10Date || '';
  const y = Number(String(iso).slice(0, 4));
  return Number.isFinite(y) && y >= 1900 ? y : null;
}

function translateGenres(
  rawGenresStr: string,
  film: FilmRecord,
  imdbYear: number | null,
  isExplicitEventOrRerelease: boolean
): { genres: string[]; isRerelease: boolean; isEvent: boolean } {
  const out = new Set<string>();

  if (rawGenresStr && rawGenresStr !== '\\N') {
    for (const raw of rawGenresStr.split(',')) {
      const mapped = GENRE_MAP_IT[raw.trim()];
      if (mapped) out.add(mapped);
    }
  }

  const isJpn = String(film.nazione || '').toUpperCase() === 'JPN';
  const titolo = String(film.titolo || '');
  const cinetelYear = getCinetelYear(film);

  if (isJpn && out.has('Animazione')) {
    out.add('Anime');
  } else if (isJpn && out.size === 0 && ANIME_FALLBACK_RE.test(titolo)) {
    out.add('Animazione');
    out.add('Anime');
  }

  const isRerelease = Boolean(imdbYear && cinetelYear && cinetelYear - imdbYear >= 5);
  const isEventMusic =
    out.has('Musicale') && (Number(film.daysInTop10) || 0) <= 4 && LIVE_MUSIC_RE.test(titolo);
  const isEvent = Boolean(isExplicitEventOrRerelease || isRerelease || isEventMusic);

  if (isEvent) {
    out.add('Eventi & Riedizioni');
  }

  return {
    genres: [...out].sort((a, b) => a.localeCompare(b, 'it')),
    isRerelease,
    isEvent
  };
}

async function openDatasetLines(filename: string, cacheDir: string | null): Promise<Interface> {
  if (cacheDir) {
    const localPath = join(cacheDir, filename);
    if (existsSync(localPath)) {
      console.log(`  Lettura locale: ${localPath}`);
      const gz = createGunzip();
      const rs = createReadStream(localPath);
      rs.on('error', (err) => gz.destroy(err));
      rs.pipe(gz);
      return createInterface({ input: gz, crlfDelay: Infinity });
    }
  }

  const url = `${IMDB_DATASETS_BASE}/${filename}`;
  console.log(`  Streaming: ${url}`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'BoxOfficeItalia/1.0' },
    signal: AbortSignal.timeout(180000)
  });
  if (!res.ok || !res.body) {
    throw new Error(`Impossibile scaricare ${url} (HTTP ${res.status})`);
  }

  const gz = createGunzip();
  const webReadable = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
  webReadable.on('error', (err) => gz.destroy(err));
  webReadable.pipe(gz);
  return createInterface({ input: gz, crlfDelay: Infinity });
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

function computeCategories(films: FilmRecord[]): {
  categories: CategoryCount[];
  genresCoverage: GenresCoverage;
} {
  const counts = new Map<string, number>();
  let matchedImdb = 0;
  let withGenres = 0;

  for (const f of films) {
    if (f.imdbId) matchedImdb += 1;
    const gs = Array.isArray(f.genres) ? f.genres : [];
    if (gs.length > 0) withGenres += 1;
    for (const g of gs) {
      counts.set(g, (counts.get(g) || 0) + 1);
    }
  }

  const categories = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'it'));

  return {
    categories,
    genresCoverage: {
      matchedImdb,
      withGenres,
      total: films.length
    }
  };
}

function applyCacheToFilmsAndMeta({
  films,
  cache,
  filmsPath,
  metaPath
}: {
  films: FilmRecord[];
  cache: Record<string, GenreCacheEntry>;
  filmsPath: string;
  metaPath: string;
}): { categories: CategoryCount[]; genresCoverage: GenresCoverage } {
  for (const film of films) {
    const entry = cache[String(film.progFilm)];
    if (entry) {
      film.imdbId = entry.imdbId || null;
      film.genres = Array.isArray(entry.genres) ? entry.genres : [];
    } else {
      film.imdbId = film.imdbId || null;
      film.genres = Array.isArray(film.genres) ? film.genres : [];
    }
  }

  writeFileSync(filmsPath, serializeFilmsArray(films), 'utf8');

  const meta = readJsonSafe<Record<string, unknown>>(metaPath, {});
  const { categories, genresCoverage } = computeCategories(films);
  meta.categories = categories;
  meta.genresCoverage = genresCoverage;
  writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

  return { categories, genresCoverage };
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const filmsPath = join(opts.publicDir, 'films.json');
  const metaPath = join(opts.publicDir, 'meta.json');
  const cachePath = join(opts.dataDir, 'genres.json');

  mkdirSync(opts.dataDir, { recursive: true });
  mkdirSync(opts.publicDir, { recursive: true });

  const films = readJsonSafe<FilmRecord[]>(filmsPath, []);
  if (!Array.isArray(films) || !films.length) {
    console.log('Nessun film presente in films.json — arricchimento saltato.');
    return;
  }

  const cache: Record<string, GenreCacheEntry> = opts.force
    ? {}
    : readJsonSafe<Record<string, GenreCacheEntry>>(cachePath, {});

  const pending = films.filter((f) => {
    const key = String(f.progFilm);
    const existing = cache[key];
    if (!existing) return true;
    if (opts.retryUnmatched && !existing.imdbId) return true;
    return false;
  });

  if (pending.length === 0) {
    const { genresCoverage } = applyCacheToFilmsAndMeta({ films, cache, filmsPath, metaPath });
    console.log(
      `Nessun nuovo film da arricchire (${genresCoverage.matchedImdb}/${genresCoverage.total} match IMDb, ${genresCoverage.withGenres}/${genresCoverage.total} con categoria).`
    );
    return;
  }

  console.log(`Arricchimento generi per ${pending.length} film (su ${films.length} totali)...`);

  const wantedKeys = new Set<string>();
  const filmMetaList = pending.map((film) => {
    const extracted = extractTitleKeys(film.titolo || '');
    for (const { key } of extracted.keys) {
      wantedKeys.add(key);
    }
    return {
      film,
      keys: extracted.keys,
      isExplicitEventOrRerelease: extracted.isExplicitEventOrRerelease,
      cinetelYear: getCinetelYear(film)
    };
  });
  console.log(`Chiavi titolo uniche estratte: ${wantedKeys.size}`);

  // Pass 1: title.akas.tsv.gz (IT / original titles)
  console.log('[Pass 1/3] Scansione title.akas.tsv.gz...');
  const akaMatches = new Map<string, Map<string, number>>(); // tconst -> Map<key, flags> (1=IT, 2=orig)
  let akaLines = 0;
  const akaRl = await openDatasetLines('title.akas.tsv.gz', opts.cacheDir);
  let isHeader = true;
  for await (const line of akaRl) {
    if (isHeader) {
      isHeader = false;
      continue;
    }
    akaLines += 1;
    const cols = line.split('\t');
    if (cols.length < 8) continue;
    const region = cols[3];
    const language = cols[4];
    const isOrig = cols[7] === '1';
    const isIt = region === 'IT' || language === 'it';
    if (!isIt && !isOrig) continue;

    const norm = normalizeKey(cols[2]);
    if (!wantedKeys.has(norm)) continue;

    const tconst = cols[0];
    let keyMap = akaMatches.get(tconst);
    if (!keyMap) {
      keyMap = new Map();
      akaMatches.set(tconst, keyMap);
    }
    const prevFlag = keyMap.get(norm) || 0;
    keyMap.set(norm, prevFlag | (isIt ? 1 : 0) | (isOrig ? 2 : 0));
  }
  console.log(
    `  Scansionate ${akaLines.toLocaleString('it-IT')} righe akas -> ${akaMatches.size.toLocaleString('it-IT')} titoli candidati.`
  );

  // Pass 2: title.basics.tsv.gz
  console.log('[Pass 2/3] Scansione title.basics.tsv.gz...');
  const candidateByTconst = new Map<string, ImdbCandidate>();
  const candidatesByKey = new Map<string, { cand: ImdbCandidate; flags: number }[]>();

  const linkKey = (key: string, cand: ImdbCandidate, flag: number) => {
    let arr = candidatesByKey.get(key);
    if (!arr) {
      arr = [];
      candidatesByKey.set(key, arr);
    }
    const existing = arr.find((x) => x.cand === cand);
    if (existing) {
      existing.flags |= flag;
    } else {
      arr.push({ cand, flags: flag });
    }
  };

  let basicsLines = 0;
  const basicsRl = await openDatasetLines('title.basics.tsv.gz', opts.cacheDir);
  isHeader = true;
  for await (const line of basicsRl) {
    if (isHeader) {
      isHeader = false;
      continue;
    }
    basicsLines += 1;
    const cols = line.split('\t');
    if (cols.length < 9) continue;
    const tconst = cols[0];
    const titleType = cols[1];
    if (!ALLOWED_TYPES.has(titleType)) continue;
    if (cols[4] !== '0') continue; // skip adult
    const rawGenres = cols[8];
    if (!rawGenres || rawGenres === '\\N') continue;

    const akaMap = akaMatches.get(tconst);
    const normPrimary = normalizeKey(cols[2]);
    const normOriginal = normalizeKey(cols[3]);
    const matchPrimary = wantedKeys.has(normPrimary);
    const matchOriginal = wantedKeys.has(normOriginal);

    // Also match franchise subtitle after ": " (e.g. "The Twilight Saga: New Moon" -> "new moon")
    let afterColonPrimary = '';
    const colonIdx = cols[2].indexOf(':');
    if (colonIdx > 0 && colonIdx < cols[2].length - 6) {
      const candidateAfter = normalizeKey(cols[2].slice(colonIdx + 1));
      if (candidateAfter.length >= 6 && wantedKeys.has(candidateAfter)) {
        afterColonPrimary = candidateAfter;
      }
    }

    if (!akaMap && !matchPrimary && !matchOriginal && !afterColonPrimary) continue;

    const startYear = cols[5] && cols[5] !== '\\N' ? Number(cols[5]) : null;
    const cand: ImdbCandidate = {
      tconst,
      titleType,
      year: startYear !== null && Number.isFinite(startYear) ? startYear : null,
      rawGenres,
      votes: 0
    };
    candidateByTconst.set(tconst, cand);

    if (akaMap) {
      for (const [k, f] of akaMap.entries()) {
        linkKey(k, cand, f);
      }
    }
    if (matchPrimary) linkKey(normPrimary, cand, 4);
    if (matchOriginal) linkKey(normOriginal, cand, 8);
    if (afterColonPrimary) linkKey(afterColonPrimary, cand, 16);
  }
  akaMatches.clear();
  console.log(
    `  Scansionate ${basicsLines.toLocaleString('it-IT')} righe basics -> ${candidateByTconst.size.toLocaleString('it-IT')} candidati validi.`
  );

  // Pass 3: title.ratings.tsv.gz
  console.log('[Pass 3/3] Scansione title.ratings.tsv.gz...');
  let ratingsMatched = 0;
  const ratingsRl = await openDatasetLines('title.ratings.tsv.gz', opts.cacheDir);
  isHeader = true;
  for await (const line of ratingsRl) {
    if (isHeader) {
      isHeader = false;
      continue;
    }
    const cols = line.split('\t');
    if (cols.length < 3) continue;
    const cand = candidateByTconst.get(cols[0]);
    if (!cand) continue;
    cand.votes = Number(cols[2]) || 0;
    ratingsMatched += 1;
  }
  console.log(`  Ratings abbinati: ${ratingsMatched.toLocaleString('it-IT')}.`);

  // Score & assign best candidate for each pending film
  let newlyMatched = 0;
  for (const item of filmMetaList) {
    const { film, keys, isExplicitEventOrRerelease, cinetelYear } = item;
    let bestCand: ImdbCandidate | null = null;
    let bestScore = -Infinity;

    const seenForFilm = new Map<ImdbCandidate, { bonus: number; isWeakMatch: boolean }>();
    for (const { key, kind } of keys) {
      const entries = candidatesByKey.get(key);
      if (!entries) continue;

      for (const { cand, flags } of entries) {
        let matchBonus = 0;
        let isWeakMatch = false;
        const isItAka = Boolean(flags & 1);
        const isOrig = Boolean((flags & 2) || (flags & 8));
        const isPrimary = Boolean(flags & 4);
        const isAfterColon = Boolean(flags & 16);

        if (kind === 'paren') {
          if (isOrig || isPrimary) matchBonus = 65;
          else if (isItAka) matchBonus = 58;
          else if (isAfterColon) {
            matchBonus = 54;
            isWeakMatch = true;
          } else matchBonus = 50;
        } else if (kind === 'main') {
          if (isItAka) matchBonus = 58;
          else if (isPrimary || isOrig) matchBonus = 52;
          else if (isAfterColon) {
            matchBonus = 54;
            isWeakMatch = true;
          } else matchBonus = 46;
        } else if (key.length >= 5) {
          matchBonus = 32;
          isWeakMatch = true;
        } else {
          continue;
        }

        const prev = seenForFilm.get(cand);
        if (
          !prev ||
          matchBonus > prev.bonus ||
          (matchBonus === prev.bonus && !isWeakMatch && prev.isWeakMatch)
        ) {
          seenForFilm.set(cand, { bonus: matchBonus, isWeakMatch });
        }
      }
    }

    for (const [cand, { bonus: matchBonus, isWeakMatch }] of seenForFilm.entries()) {
      // Never accept a weak match (prefix or subtitle after colon) if the release year is off by > 3 years
      if (
        isWeakMatch &&
        !isExplicitEventOrRerelease &&
        cand.year &&
        cinetelYear &&
        Math.abs(cand.year - cinetelYear) > 3
      ) {
        continue;
      }

      let score = matchBonus;

      if (cand.titleType === 'movie') score += 42;
      else if (
        cand.titleType === 'tvMovie' ||
        cand.titleType === 'video' ||
        cand.titleType === 'tvSpecial'
      ) {
        score += 12;
      } else if (cand.titleType === 'short') score -= 18;
      else if (cand.titleType === 'tvMiniSeries') score -= 25;

      if (cand.year && cinetelYear) {
        const diff = Math.abs(cand.year - cinetelYear);
        if (isExplicitEventOrRerelease) {
          if (cand.year <= cinetelYear) score += 20;
          else if (cand.year === cinetelYear + 1) score -= 15;
          else score -= 80;
        } else if (diff === 0) {
          score += 60;
        } else if (diff === 1) {
          score += 50;
        } else if (diff === 2) {
          score += 30;
        } else if (diff <= 4) {
          score += 10;
        } else if (cand.year < cinetelYear - 4) {
          score -= cinetelYear - cand.year > 15 ? 70 : 35;
        } else {
          score -= 65;
        }
      }

      score += Math.log10((cand.votes || 0) + 1) * 12;

      if (score > bestScore) {
        bestScore = score;
        bestCand = cand;
      }
    }

    const accepted = bestCand && bestScore >= 80 ? bestCand : null;
    if (accepted) newlyMatched += 1;

    const { genres, isRerelease, isEvent } = translateGenres(
      accepted ? accepted.rawGenres : '',
      film,
      accepted ? accepted.year : null,
      isExplicitEventOrRerelease
    );

    cache[String(film.progFilm)] = {
      imdbId: accepted ? accepted.tconst : null,
      imdbYear: accepted ? accepted.year : null,
      genres,
      isRerelease,
      isEvent
    };
  }

  writeFileSync(cachePath, serializeObjectByNumericKey(cache), 'utf8');
  const { categories, genresCoverage } = applyCacheToFilmsAndMeta({
    films,
    cache,
    filmsPath,
    metaPath
  });

  const pctImdb = ((genresCoverage.matchedImdb / genresCoverage.total) * 100).toFixed(1);
  const pctCat = ((genresCoverage.withGenres / genresCoverage.total) * 100).toFixed(1);
  console.log(
    `Arricchimento completato: +${newlyMatched}/${pending.length} nuovi match | Totale IMDb: ${genresCoverage.matchedImdb}/${genresCoverage.total} (${pctImdb}%) | Con categoria: ${genresCoverage.withGenres}/${genresCoverage.total} (${pctCat}%)`
  );
  console.log(
    'Top categorie:',
    categories
      .slice(0, 12)
      .map((c) => `${c.name}=${c.count}`)
      .join(', ')
  );

  const summaryLines = [
    '## Arricchimento Categorie Film (IMDb Datasets)',
    '',
    `- **Match IMDb:** ${genresCoverage.matchedImdb.toLocaleString('it-IT')} / ${genresCoverage.total.toLocaleString('it-IT')} (${pctImdb}%)`,
    `- **Film con almeno 1 categoria:** ${genresCoverage.withGenres.toLocaleString('it-IT')} / ${genresCoverage.total.toLocaleString('it-IT')} (${pctCat}%)`,
    '',
    '| Categoria | Film |',
    '| --- | ---: |',
    ...categories.map((c) => `| ${c.name} | ${c.count.toLocaleString('it-IT')} |`)
  ];
  writeStepSummary(summaryLines);
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`Errore arricchimento generi: ${msg}`);
  process.exit(1);
});
