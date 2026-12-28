import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

interface BuildOptions {
  dataDir: string;
  publicDir: string;
  outDir: string;
}

interface CinetelState {
  schemaVersion?: number;
  earliestApiDate?: string;
  oldestSyncedDate?: string;
  latestSyncedDate?: string;
  backfillComplete?: boolean;
  missingHistoricalDaysCount?: number;
  lastRunAt?: string;
}

interface CinetelMeta {
  schemaVersion?: number;
}

interface CinetelFilmRecord {
  progFilm: number;
  titolo?: string;
  primaProg?: string;
  nazione?: string;
  distribuzione?: string;
  allIncasso?: number;
  allPresenze?: number;
  firstTop10Date?: string;
  lastTop10Date?: string;
  anchorDate?: string;
  peakPos?: number;
  daysInTop10?: number;
  bestDayDate?: string;
  bestDayIncasso?: number;
  bestDayPresenze?: number;
  lastTotalChangeDate?: string | null;
  lastCheckedDate?: string;
  imdbId?: string | null;
  genres?: string[];
}

interface DailyEntry {
  pos?: number;
  progFilm: number;
  incasso?: number;
  presenze?: number;
  anteprima?: boolean;
}

interface SnapshotEntry {
  progFilm: number;
  allIncasso?: number;
  allPresenze?: number;
  sourceDate?: string;
}

interface MymoviesFilmRecord {
  slug?: string;
  url?: string;
  titolo?: string;
  regia?: string;
  genere?: string;
  nazione?: string;
  anno?: number | string | null;
  posterUrl?: string;
  allIncasso?: number;
  peakPos?: number;
  weeksInTop20?: number;
  firstWeekend?: string;
  lastWeekend?: string;
  bestWeekendDate?: string;
  bestWeekendIncasso?: number;
}

interface MymoviesWeekendRow {
  pos?: number;
  slug: string;
  incassoWeekend?: number;
  incassoTotale?: number;
}

interface MymoviesWeekendRecord {
  empty?: boolean;
  films?: MymoviesWeekendRow[];
}

interface MymoviesState {
  oldestSyncedWeekend?: string;
  latestSyncedWeekend?: string;
}

interface YearlyFile<T> {
  year: string;
  data: Record<string, T>;
}

function parseArgs(argv: string[]): BuildOptions {
  const opts: BuildOptions = {
    dataDir: join(process.cwd(), 'data', 'cinetel'),
    publicDir: join(process.cwd(), 'public', 'data', 'cinetel'),
    outDir: join(process.cwd(), 'build')
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--data-dir' && next) {
      opts.dataDir = next;
      i += 1;
    } else if (arg === '--public-dir' && next) {
      opts.publicDir = next;
      i += 1;
    } else if (arg === '--out-dir' && next) {
      opts.outDir = next;
      i += 1;
    }
  }
  return opts;
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  if (!existsSync(filePath)) return fallback;
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function loadYearlyDir<T>(dirPath: string): YearlyFile<T>[] {
  const byYear: YearlyFile<T>[] = [];
  if (!existsSync(dirPath)) return byYear;
  const files = readdirSync(dirPath)
    .filter((f) => /^\d{4}\.json$/.test(f))
    .sort();
  for (const file of files) {
    const data = readJsonSafe<Record<string, T>>(join(dirPath, file), {});
    byYear.push({ year: file.slice(0, 4), data });
  }
  return byYear;
}

function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function removeIfExists(filePath: string): void {
  try {
    if (existsSync(filePath)) rmSync(filePath, { force: true });
  } catch {
    // Ignore cleanup errors
  }
}

function buildSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE films (
      prog_film INTEGER PRIMARY KEY,
      titolo TEXT NOT NULL,
      prima_prog TEXT,
      nazione TEXT,
      distribuzione TEXT,
      all_incasso REAL NOT NULL,
      all_presenze INTEGER NOT NULL,
      first_top10_date TEXT NOT NULL,
      last_top10_date TEXT NOT NULL,
      anchor_date TEXT NOT NULL,
      peak_pos INTEGER NOT NULL,
      days_in_top10 INTEGER NOT NULL,
      best_day_date TEXT,
      best_day_incasso REAL NOT NULL,
      best_day_presenze INTEGER NOT NULL,
      last_total_change_date TEXT,
      last_checked_date TEXT NOT NULL,
      imdb_id TEXT,
      genres TEXT
    );

    CREATE TABLE film_genres (
      prog_film INTEGER NOT NULL REFERENCES films(prog_film),
      genre TEXT NOT NULL,
      PRIMARY KEY (prog_film, genre)
    );

    CREATE TABLE daily_top10 (
      date TEXT NOT NULL,
      pos INTEGER NOT NULL,
      prog_film INTEGER NOT NULL REFERENCES films(prog_film),
      incasso REAL NOT NULL,
      presenze INTEGER NOT NULL,
      anteprima INTEGER NOT NULL,
      PRIMARY KEY (date, prog_film)
    );

    CREATE TABLE film_total_snapshots (
      as_of_date TEXT NOT NULL,
      prog_film INTEGER NOT NULL REFERENCES films(prog_film),
      all_incasso REAL NOT NULL,
      all_presenze INTEGER NOT NULL,
      source_date TEXT NOT NULL,
      PRIMARY KEY (as_of_date, prog_film)
    );

    CREATE INDEX idx_films_all_incasso ON films(all_incasso DESC);
    CREATE INDEX idx_films_all_presenze ON films(all_presenze DESC);
    CREATE INDEX idx_films_prima_prog ON films(prima_prog);
    CREATE INDEX idx_films_titolo ON films(titolo COLLATE NOCASE);
    CREATE INDEX idx_films_distribuzione ON films(distribuzione);
    CREATE INDEX idx_film_genres_genre ON film_genres(genre);
    CREATE INDEX idx_daily_top10_film_date ON daily_top10(prog_film, date);
    CREATE INDEX idx_snapshots_film_date ON film_total_snapshots(prog_film, as_of_date);

    CREATE TABLE mymovies_films (
      slug TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      titolo TEXT NOT NULL,
      regia TEXT,
      genere TEXT,
      nazione TEXT,
      anno INTEGER,
      poster_url TEXT,
      all_incasso INTEGER NOT NULL,
      peak_pos INTEGER NOT NULL,
      weeks_in_top20 INTEGER NOT NULL,
      first_weekend TEXT,
      last_weekend TEXT,
      best_weekend_date TEXT,
      best_weekend_incasso INTEGER NOT NULL
    );

    CREATE TABLE mymovies_top20 (
      weekend_date TEXT NOT NULL,
      pos INTEGER NOT NULL,
      slug TEXT NOT NULL REFERENCES mymovies_films(slug),
      incasso_weekend INTEGER NOT NULL,
      incasso_totale INTEGER NOT NULL,
      PRIMARY KEY (weekend_date, slug)
    );

    CREATE INDEX idx_mymovies_films_incasso ON mymovies_films(all_incasso DESC);
    CREATE INDEX idx_mymovies_films_genere ON mymovies_films(genere);
    CREATE INDEX idx_mymovies_top20_slug_date ON mymovies_top20(slug, weekend_date);

    CREATE VIEW v_film_daily_deltas AS
    SELECT
      s.as_of_date,
      s.prog_film,
      f.titolo,
      s.all_incasso,
      s.all_presenze,
      ROUND(
        s.all_incasso - COALESCE(
          LAG(s.all_incasso) OVER (PARTITION BY s.prog_film ORDER BY s.as_of_date),
          0
        ),
        2
      ) AS delta_incasso,
      s.all_presenze - COALESCE(
        LAG(s.all_presenze) OVER (PARTITION BY s.prog_film ORDER BY s.as_of_date),
        0
      ) AS delta_presenze,
      s.source_date
    FROM film_total_snapshots s
    JOIN films f ON f.prog_film = s.prog_film;
  `);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2));
  const dailyDir = join(opts.dataDir, 'daily');
  const snapshotsDir = join(opts.dataDir, 'snapshots');
  const statePath = join(opts.dataDir, 'state.json');
  const filmsPath = join(opts.publicDir, 'films.json');
  const metaPath = join(opts.publicDir, 'meta.json');

  mkdirSync(opts.outDir, { recursive: true });

  const state = readJsonSafe<CinetelState>(statePath, {});
  const meta = readJsonSafe<CinetelMeta>(metaPath, {});
  const films = readJsonSafe<CinetelFilmRecord[]>(filmsPath, []);
  const dailyYears = loadYearlyDir<DailyEntry[]>(dailyDir);
  const snapshotYears = loadYearlyDir<SnapshotEntry[]>(snapshotsDir);

  const mmDataDir = join(process.cwd(), 'data', 'mymovies');
  const mmPublicDir = join(process.cwd(), 'public', 'data', 'mymovies');
  const mmFilms = readJsonSafe<MymoviesFilmRecord[]>(join(mmPublicDir, 'films.json'), []);
  const mmWeekendsYears = loadYearlyDir<MymoviesWeekendRecord>(join(mmDataDir, 'weekends'));
  const mmState = readJsonSafe<MymoviesState>(join(mmDataDir, 'state.json'), {});

  const dbFinalPath = join(opts.outDir, 'cinetel-boxoffice.sqlite');
  const dbTmpPath = `${dbFinalPath}.tmp`;
  const csvFinalPath = join(opts.outDir, 'cinetel-films.csv');
  const csvTmpPath = `${csvFinalPath}.tmp`;
  const notesFinalPath = join(opts.outDir, 'release-notes.md');
  const notesTmpPath = `${notesFinalPath}.tmp`;

  for (const p of [
    dbTmpPath,
    `${dbTmpPath}-wal`,
    `${dbTmpPath}-shm`,
    `${dbFinalPath}-wal`,
    `${dbFinalPath}-shm`
  ]) {
    removeIfExists(p);
  }

  const db = new DatabaseSync(dbTmpPath);
  let insertedFilms = 0;
  let insertedDaily = 0;
  let insertedSnapshots = 0;
  let insertedMmFilms = 0;
  let insertedMmRows = 0;

  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = MEMORY;
      PRAGMA synchronous = OFF;
    `);
    buildSchema(db);

    const insertMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    const insertFilm = db.prepare(`
      INSERT INTO films (
        prog_film, titolo, prima_prog, nazione, distribuzione,
        all_incasso, all_presenze,
        first_top10_date, last_top10_date, anchor_date,
        peak_pos, days_in_top10,
        best_day_date, best_day_incasso, best_day_presenze,
        last_total_change_date, last_checked_date, imdb_id, genres
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertFilmGenre = db.prepare(`
      INSERT OR IGNORE INTO film_genres (prog_film, genre) VALUES (?, ?)
    `);
    const insertDaily = db.prepare(`
      INSERT INTO daily_top10 (date, pos, prog_film, incasso, presenze, anteprima)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertSnapshot = db.prepare(`
      INSERT INTO film_total_snapshots (as_of_date, prog_film, all_incasso, all_presenze, source_date)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insertMmFilm = db.prepare(`
      INSERT INTO mymovies_films (
        slug, url, titolo, regia, genere, nazione, anno, poster_url,
        all_incasso, peak_pos, weeks_in_top20, first_weekend, last_weekend,
        best_weekend_date, best_weekend_incasso
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertMmTop20 = db.prepare(`
      INSERT OR REPLACE INTO mymovies_top20 (weekend_date, pos, slug, incasso_weekend, incasso_totale)
      VALUES (?, ?, ?, ?, ?)
    `);

    const filmIdSet = new Set<number>();

    db.exec('BEGIN');
    try {
      const metaEntries: Record<string, string | number> = {
        schema_version: state.schemaVersion ?? meta.schemaVersion ?? 1,
        earliest_api_date: state.earliestApiDate ?? '1994-08-01',
        oldest_synced_date: state.oldestSyncedDate ?? '',
        latest_synced_date: state.latestSyncedDate ?? '',
        backfill_complete: String(Boolean(state.backfillComplete)),
        missing_historical_days_count: String(state.missingHistoricalDaysCount ?? 0),
        last_run_at: state.lastRunAt ?? new Date().toISOString(),
        built_at: new Date().toISOString()
      };
      for (const [k, v] of Object.entries(metaEntries)) {
        insertMeta.run(k, String(v));
      }

      for (const f of films) {
        const id = Number(f.progFilm);
        if (!Number.isFinite(id) || id <= 0) continue;
        filmIdSet.add(id);
        const filmGenres = Array.isArray(f.genres) ? f.genres.filter(Boolean) : [];
        insertFilm.run(
          id,
          String(f.titolo ?? ''),
          f.primaProg || null,
          f.nazione || null,
          f.distribuzione || null,
          Number(f.allIncasso) || 0,
          Math.round(Number(f.allPresenze) || 0),
          String(f.firstTop10Date ?? ''),
          String(f.lastTop10Date ?? ''),
          String(f.anchorDate ?? ''),
          Math.round(Number(f.peakPos) || 0),
          Math.round(Number(f.daysInTop10) || 0),
          f.bestDayDate || null,
          Number(f.bestDayIncasso) || 0,
          Math.round(Number(f.bestDayPresenze) || 0),
          f.lastTotalChangeDate || null,
          String(f.lastCheckedDate ?? ''),
          f.imdbId || null,
          filmGenres.length ? filmGenres.join(', ') : null
        );
        for (const genre of filmGenres) {
          insertFilmGenre.run(id, String(genre));
        }
        insertedFilms += 1;
      }

      for (const { data } of dailyYears) {
        const dates = Object.keys(data).sort();
        for (const date of dates) {
          const entries = data[date];
          if (!Array.isArray(entries)) continue;
          for (const entry of entries) {
            const id = Number(entry.progFilm);
            if (!filmIdSet.has(id)) continue;
            insertDaily.run(
              date,
              Math.round(Number(entry.pos) || 0),
              id,
              Number(entry.incasso) || 0,
              Math.round(Number(entry.presenze) || 0),
              entry.anteprima ? 1 : 0
            );
            insertedDaily += 1;
          }
        }
      }

      for (const { data } of snapshotYears) {
        const asOfDates = Object.keys(data).sort();
        for (const asOfDate of asOfDates) {
          const entries = data[asOfDate];
          if (!Array.isArray(entries)) continue;
          for (const entry of entries) {
            const id = Number(entry.progFilm);
            if (!filmIdSet.has(id)) continue;
            insertSnapshot.run(
              asOfDate,
              id,
              Number(entry.allIncasso) || 0,
              Math.round(Number(entry.allPresenze) || 0),
              String(entry.sourceDate ?? '')
            );
            insertedSnapshots += 1;
          }
        }
      }

      const mmSlugSet = new Set<string>();
      for (const mf of mmFilms) {
        if (!mf?.slug) continue;
        mmSlugSet.add(mf.slug);
        insertMmFilm.run(
          String(mf.slug),
          String(mf.url ?? ''),
          String(mf.titolo ?? ''),
          mf.regia || null,
          mf.genere || null,
          mf.nazione || null,
          mf.anno ? Math.round(Number(mf.anno)) : null,
          mf.posterUrl || null,
          Math.round(Number(mf.allIncasso) || 0),
          Math.round(Number(mf.peakPos) || 0),
          Math.round(Number(mf.weeksInTop20) || 0),
          mf.firstWeekend || null,
          mf.lastWeekend || null,
          mf.bestWeekendDate || null,
          Math.round(Number(mf.bestWeekendIncasso) || 0)
        );
        insertedMmFilms += 1;
      }

      for (const { data } of mmWeekendsYears) {
        for (const wkDate of Object.keys(data).sort()) {
          const wk = data[wkDate];
          if (!wk || wk.empty || !Array.isArray(wk.films)) continue;
          for (const entry of wk.films) {
            if (!mmSlugSet.has(entry.slug)) continue;
            insertMmTop20.run(
              wkDate,
              Math.round(Number(entry.pos) || 0),
              entry.slug,
              Math.round(Number(entry.incassoWeekend) || 0),
              Math.round(Number(entry.incassoTotale) || 0)
            );
            insertedMmRows += 1;
          }
        }
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const fkErrors = db.prepare('PRAGMA foreign_key_check').all();
    if (fkErrors.length > 0) {
      throw new Error(`Foreign key check fallito: ${fkErrors.length} violazioni.`);
    }

    const integrityRow = db.prepare('PRAGMA integrity_check').get() as
      | { integrity_check?: string }
      | undefined;
    if (!integrityRow || integrityRow.integrity_check !== 'ok') {
      throw new Error(`Integrity check fallito: ${JSON.stringify(integrityRow)}`);
    }

    db.exec('ANALYZE;');
    db.exec('PRAGMA journal_mode = DELETE;');
    db.exec('VACUUM;');
  } finally {
    db.close();
  }

  renameSync(dbTmpPath, dbFinalPath);

  // Build CSV sorted by allIncasso DESC
  const csvColumns = [
    'prog_film',
    'titolo',
    'prima_prog',
    'nazione',
    'distribuzione',
    'all_incasso',
    'all_presenze',
    'first_top10_date',
    'last_top10_date',
    'anchor_date',
    'peak_pos',
    'days_in_top10',
    'best_day_date',
    'best_day_incasso',
    'best_day_presenze',
    'last_total_change_date',
    'last_checked_date',
    'imdb_id',
    'genres'
  ];

  const sortedFilms = [...films].sort((a, b) => (b.allIncasso || 0) - (a.allIncasso || 0));
  const csvLines = [csvColumns.join(',')];
  for (const f of sortedFilms) {
    csvLines.push(
      [
        f.progFilm,
        f.titolo,
        f.primaProg || '',
        f.nazione || '',
        f.distribuzione || '',
        Number(f.allIncasso || 0).toFixed(2),
        Math.round(Number(f.allPresenze) || 0),
        f.firstTop10Date || '',
        f.lastTop10Date || '',
        f.anchorDate || '',
        Math.round(Number(f.peakPos) || 0),
        Math.round(Number(f.daysInTop10) || 0),
        f.bestDayDate || '',
        Number(f.bestDayIncasso || 0).toFixed(2),
        Math.round(Number(f.bestDayPresenze) || 0),
        f.lastTotalChangeDate || '',
        f.lastCheckedDate || '',
        f.imdbId || '',
        Array.isArray(f.genres) ? f.genres.join(', ') : ''
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  writeFileSync(csvTmpPath, `${csvLines.join('\n')}\n`, 'utf8');
  renameSync(csvTmpPath, csvFinalPath);

  // Build MYmovies CSV if present
  const mmCsvFinalPath = join(opts.outDir, 'mymovies-films.csv');
  const mmCsvTmpPath = `${mmCsvFinalPath}.tmp`;
  let mmCsvSize = '';
  if (mmFilms.length > 0) {
    const mmCols = [
      'slug',
      'url',
      'titolo',
      'regia',
      'genere',
      'nazione',
      'anno',
      'poster_url',
      'all_incasso',
      'peak_pos',
      'weeks_in_top20',
      'first_weekend',
      'last_weekend',
      'best_weekend_date',
      'best_weekend_incasso'
    ];
    const sortedMm = [...mmFilms].sort((a, b) => (b.allIncasso || 0) - (a.allIncasso || 0));
    const mmLines = [mmCols.join(',')];
    for (const mf of sortedMm) {
      mmLines.push(
        [
          mf.slug,
          mf.url,
          mf.titolo,
          mf.regia || '',
          mf.genere || '',
          mf.nazione || '',
          mf.anno || '',
          mf.posterUrl || '',
          Math.round(Number(mf.allIncasso) || 0),
          Math.round(Number(mf.peakPos) || 0),
          Math.round(Number(mf.weeksInTop20) || 0),
          mf.firstWeekend || '',
          mf.lastWeekend || '',
          mf.bestWeekendDate || '',
          Math.round(Number(mf.bestWeekendIncasso) || 0)
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    writeFileSync(mmCsvTmpPath, `${mmLines.join('\n')}\n`, 'utf8');
    renameSync(mmCsvTmpPath, mmCsvFinalPath);
    mmCsvSize = formatBytes(statSync(mmCsvFinalPath).size);
  }

  const dbSize = formatBytes(statSync(dbFinalPath).size);
  const csvSize = formatBytes(statSync(csvFinalPath).size);

  const notes = [
    '# Cinetel Box Office Database (Latest)',
    '',
    'Database storico degli incassi e delle presenze del box office italiano costruito automaticamente ogni giorno dalle API pubbliche Cinetel (`api30.cinetel.it`).',
    '',
    'I totali cumulativi (`all_incasso` / `all_presenze`) dei film recenti vengono aggiornati tramite **date ancora minime** (greedy set cover) così da continuare a tracciarne l’incasso totale anche dopo l’uscita dalla Top 10 giornaliera.',
    '',
    '## Statistiche archivio',
    '',
    `- **Copertura date:** \`${state.oldestSyncedDate || 'N/D'}\` → \`${state.latestSyncedDate || 'N/D'}\``,
    `- **Backfill dal 1994-08-01:** ${state.backfillComplete ? 'Completo' : `In corso (${state.missingHistoricalDaysCount ?? 0} giorni mancanti)`}`,
    `- **Ultimo aggiornamento:** \`${state.lastRunAt || new Date().toISOString()}\``,
    `- **Film unici (\`films\`):** ${insertedFilms.toLocaleString('it-IT')}`,
    `- **Righe Top 10 giornaliera (\`daily_top10\`):** ${insertedDaily.toLocaleString('it-IT')}`,
    `- **Snapshot totali cumulativi (\`film_total_snapshots\`):** ${insertedSnapshots.toLocaleString('it-IT')}`,
    ...(insertedMmFilms > 0
      ? [
          `- **MYmovies Top 20 Italia (\`mymovies_films\` / \`mymovies_top20\`):** ${insertedMmFilms.toLocaleString('it-IT')} film, ${insertedMmRows.toLocaleString('it-IT')} righe weekend (${mmState.oldestSyncedWeekend || 'N/D'} → ${mmState.latestSyncedWeekend || 'N/D'})`
        ]
      : []),
    `- **Asset:** \`cinetel-boxoffice.sqlite\` (${dbSize}), \`cinetel-films.csv\` (${csvSize})${mmCsvSize ? `, \`mymovies-films.csv\` (${mmCsvSize})` : ''}, \`meta.json\``,
    '',
    '## Schema SQLite',
    '',
    '- `meta(key, value)` — metadata e stato copertura',
    '- `films(prog_film, titolo, prima_prog, nazione, distribuzione, all_incasso, all_presenze, first_top10_date, last_top10_date, anchor_date, peak_pos, days_in_top10, best_day_date, best_day_incasso, best_day_presenze, last_total_change_date, last_checked_date, imdb_id, genres)`',
    '- `film_genres(prog_film, genre)` — tabella normalizzata delle categorie/generi (IMDb Datasets + tag Anime / Eventi & Riedizioni)',
    '- `daily_top10(date, pos, prog_film, incasso, presenze, anteprima)`',
    '- `film_total_snapshots(as_of_date, prog_film, all_incasso, all_presenze, source_date)`',
    '- `mymovies_films(slug, url, titolo, regia, genere, nazione, anno, poster_url, all_incasso, peak_pos, weeks_in_top20, first_weekend, last_weekend, best_weekend_date, best_weekend_incasso)`',
    '- `mymovies_top20(weekend_date, pos, slug, incasso_weekend, incasso_totale)`',
    '- `v_film_daily_deltas` — view con `delta_incasso` e `delta_presenze` tra snapshot consecutivi',
    '',
    '## Esempi di query SQL',
    '',
    '```sql',
    '-- Top 20 incassi storici totali',
    'SELECT prog_film, titolo, prima_prog, all_incasso, all_presenze, peak_pos, days_in_top10',
    'FROM films',
    'ORDER BY all_incasso DESC',
    'LIMIT 20;',
    '',
    '-- Ricerca film specifico (es. Madoka) con data ancora e ultimo controllo',
    "SELECT * FROM films WHERE titolo LIKE '%MADOKA%';",
    '',
    '-- Progressione giornaliera cumulativa tramite snapshot',
    'SELECT as_of_date, all_incasso, delta_incasso, all_presenze, delta_presenze, source_date',
    'FROM v_film_daily_deltas',
    'WHERE prog_film = 23015',
    'ORDER BY as_of_date;',
    '',
    '-- Top 15 incassi per categoria (es. Anime)',
    'SELECT f.prog_film, f.titolo, f.prima_prog, f.all_incasso, f.genres',
    'FROM films f',
    'JOIN film_genres g ON g.prog_film = f.prog_film',
    "WHERE g.genre = 'Anime'",
    'ORDER BY f.all_incasso DESC',
    'LIMIT 15;',
    '```'
  ];

  writeFileSync(notesTmpPath, `${notes.join('\n')}\n`, 'utf8');
  renameSync(notesTmpPath, notesFinalPath);

  console.log(
    `Build SQLite completata: ${dbFinalPath} (${dbSize}) | CSV: ${csvFinalPath} (${csvSize}) | films=${insertedFilms}, daily=${insertedDaily}, snapshots=${insertedSnapshots}, mmFilms=${insertedMmFilms}, mmRows=${insertedMmRows}`
  );
}

main();
