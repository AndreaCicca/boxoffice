import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MEDIA_API =
  'https://cinecittanews.it/wp-json/wp/v2/media?mime_type=application/pdf&per_page=30&_fields=id,date,title,source_url,post';
const OUT_DIR = join(process.cwd(), 'public', 'data', 'top50');
const INDEX_PATH = join(OUT_DIR, 'index.json');

const EN_MONTHS: Record<string, string> = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12'
};

const KNOWN_COUNTRIES = new Set([
  'ITA', 'USA', 'GBR', 'COP', 'FRA', 'JPN', 'KOR', 'IRL', 'ESP', 'CHN', 'DEU',
  'CAN', 'AUS', 'BEL', 'IND', 'SWE', 'DNK', 'NOR', 'POL', 'MEX', 'ARG', 'BRA',
  'NLD', 'CHE', 'AUT', 'HUN', 'CZE', 'PRT', 'ZAF', 'NZL', 'TUR', 'ISR', 'GRC',
  'HKG', 'TWN', 'FIN', 'ISL', 'ROU', 'BGR', 'RUS', 'UKR', 'THA'
]);

interface ParsedArgs {
  limit: number;
  force: boolean;
  urls: string[];
}

interface OcrBox {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

interface OcrRow {
  pos?: string;
  prevPos?: string;
  titolo?: string;
  distNat?: string;
  weeksLabel?: string;
  colA?: string;
  colB?: string;
  pctChange?: string;
  cinemas?: string;
  avgPerCinema?: string;
  prevCinemas?: string;
  cinemaDelta?: string;
  prevColA?: string;
  prevColB?: string;
  allColA?: string;
  allColB?: string;
  releaseDate?: string;
}

interface OcrDoc {
  header?: OcrBox[];
  rows?: OcrRow[];
}

interface HeaderLayout {
  from: string;
  to: string;
  admissionsFirst: boolean;
}

interface Top50Film {
  progFilm: number;
  pos: number;
  prevPos: number | null;
  titolo: string;
  distribuzione: string;
  nazione: string;
  weeksLabel: string;
  incasso: number;
  presenze: number;
  pctChange: number | null;
  cinemas: number;
  avgPerCinema: number;
  prevCinemas: number | null;
  cinemaDelta: number | null;
  prevIncasso: number | null;
  prevPresenze: number | null;
  allIncasso: number;
  allPresenze: number;
  primaProg: string;
  anteprima: boolean;
}

interface Top50IndexEntry {
  id: string;
  from: string;
  to: string;
  pdfUrl: string;
  publishedDate: string;
  filmCount: number;
  totalIncasso: number;
  totalPresenze: number;
  totalCinemas: number;
  leaderTitle: string;
  admissionsFirst: boolean;
}

interface MediaItem {
  source_url?: string;
  date?: string;
}

interface PdfTarget {
  pdfUrl: string;
  publishedDate: string;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function parseArgs(argv: string[]): ParsedArgs {
  let limit = 12;
  let force = false;
  const urls: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--limit' && argv[i + 1]) {
      limit = Number(argv[i + 1]) || 12;
      i += 1;
    } else if (argv[i] === '--force') {
      force = true;
    } else if (argv[i].startsWith('http')) {
      urls.push(argv[i]);
    }
  }
  return { limit, force, urls };
}

function writeStepSummary(lines: string[]): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    appendFileSync(summaryPath, `${lines.join('\n')}\n`, 'utf8');
  } catch {
    // Ignore step summary write failures locally
  }
}

function loadExistingIndex(): Top50IndexEntry[] {
  if (!existsSync(INDEX_PATH)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(INDEX_PATH, 'utf8'));
    if (!Array.isArray(raw)) return [];
    // Keep only entries whose JSON file actually exists and looks valid
    return (raw as Top50IndexEntry[]).filter((entry) => {
      if (!entry?.id) return false;
      const jsonPath = join(OUT_DIR, `${entry.id}.json`);
      if (!existsSync(jsonPath)) return false;
      return Number(entry.filmCount || 0) >= 40;
    });
  } catch {
    return [];
  }
}

function getLastCompletedWeekendTo(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const day = d.getDay(); // 0=Sun, 1=Mon, ...
  const deltaToLastSun = day === 0 ? -7 : -day;
  d.setDate(d.getDate() + deltaToLastSun);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function detectHeaderLayout(headerBoxes: OcrBox[]): HeaderLayout | null {
  const headerTexts = headerBoxes
    .filter((b) => b.y + b.h / 2 > 0.87)
    .map((b) => b.text)
    .join(' ');

  const match = headerTexts.match(
    /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s+to\s+[A-Za-z]+\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i
  );
  if (!match) return null;

  const [, d1, m1, y1, d2, m2, y2] = match;
  const mm1 = EN_MONTHS[m1.toLowerCase()];
  const mm2 = EN_MONTHS[m2.toLowerCase()];
  if (!mm1 || !mm2) return null;

  const filmHeader = headerBoxes.find((b) => b.text.toLowerCase().includes('film title'));
  const headerY = filmHeader ? filmHeader.y + filmHeader.h / 2 : 0.855;

  const subheaders = headerBoxes
    .filter((b) => Math.abs(b.y + b.h / 2 - headerY) < 0.015)
    .map((b) => ({ cx: b.x + b.w / 2, text: b.text.toLowerCase() }));

  const thisAdmissions = subheaders.find(
    (s) => s.cx >= 0.365 && s.cx < 0.476 && s.text.includes('admissions')
  );
  const thisBoxOffice = subheaders.find(
    (s) => s.cx >= 0.365 && s.cx < 0.476 && s.text.includes('box')
  );
  const admissionsFirst =
    thisAdmissions && thisBoxOffice ? thisAdmissions.cx < thisBoxOffice.cx : false;

  return {
    from: `${y1}-${mm1}-${String(d1).padStart(2, '0')}`,
    to: `${y2}-${mm2}-${String(d2).padStart(2, '0')}`,
    admissionsFirst
  };
}

function parseNumericToken(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = String(raw).trim().replace(/[°*'"`~]+/g, '');
  const negative = s.startsWith('-');
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return null;
  const val = Number(digits);
  return negative ? -val : val;
}

function parseSignedInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = String(raw).trim().replace(/\s+/g, '');
  const match = s.match(/-?\d[\d.]*/);
  if (!match) return null;
  const neg = match[0].startsWith('-');
  const n = Number(match[0].replace(/[^\d]/g, ''));
  if (Number.isNaN(n)) return null;
  return neg ? -n : n;
}

function parseDistAndCountry(raw: string | undefined): { distribuzione: string; nazione: string } {
  const combined = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!combined) return { distribuzione: 'N/D', nazione: 'N/D' };

  const tokens = combined.split(' ');
  const last = tokens[tokens.length - 1].toUpperCase().replace(/[^A-Z]/g, '');
  if (last.length === 3 && KNOWN_COUNTRIES.has(last)) {
    return {
      distribuzione: tokens.slice(0, -1).join(' ').trim() || 'N/D',
      nazione: last
    };
  }
  return {
    distribuzione: combined,
    nazione: 'N/D'
  };
}

function parseReleaseDate(raw: string | undefined): { primaProg: string; anteprima: boolean } {
  if (!raw) return { primaProg: '', anteprima: false };
  const upper = raw.toUpperCase();
  if (upper.includes('PREMIERE')) {
    return { primaProg: '', anteprima: true };
  }
  const m = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return { primaProg: '', anteprima: false };
  return {
    primaProg: `${m[3]}-${m[2]}-${m[1]}T00:00:00`,
    anteprima: false
  };
}

function buildFilms(rawRows: OcrRow[], layout: HeaderLayout): Top50Film[] {
  return rawRows.map((row, idx) => {
    const posParsed = parseNumericToken(row.pos);
    const pos = posParsed && posParsed >= 1 && posParsed <= 55 ? posParsed : idx + 1;
    const prevPos = parseNumericToken(row.prevPos);
    const titolo = String(row.titolo || '').trim();
    const { distribuzione, nazione } = parseDistAndCountry(row.distNat);
    const weeksLabel = String(row.weeksLabel || '').replace(/\s+/g, '').trim();

    const incassoRaw = layout.admissionsFirst ? row.colB : row.colA;
    const presenzeRaw = layout.admissionsFirst ? row.colA : row.colB;
    const prevIncassoRaw = layout.admissionsFirst ? row.prevColB : row.prevColA;
    const prevPresenzeRaw = layout.admissionsFirst ? row.prevColA : row.prevColB;
    const allIncassoRaw = layout.admissionsFirst ? row.allColB : row.allColA;
    const allPresenzeRaw = layout.admissionsFirst ? row.allColA : row.allColB;

    const incasso = parseNumericToken(incassoRaw) ?? 0;
    let presenze = parseNumericToken(presenzeRaw) ?? 0;
    const pctChange = parseSignedInt(row.pctChange);
    let cinemas = parseNumericToken(row.cinemas) ?? 0;
    const rawAvg = parseNumericToken(row.avgPerCinema) ?? 0;
    const prevCinemas = parseNumericToken(row.prevCinemas);
    const cinemaDelta = parseSignedInt(row.cinemaDelta);
    const prevIncasso = parseNumericToken(prevIncassoRaw);
    const prevPresenze = parseNumericToken(prevPresenzeRaw);
    const allIncasso = parseNumericToken(allIncassoRaw) ?? incasso;
    const allPresenze = parseNumericToken(allPresenzeRaw) ?? presenze;
    const { primaProg, anteprima } = parseReleaseDate(row.releaseDate);

    if (
      presenze === 0 &&
      allPresenze > 0 &&
      allIncasso > 0 &&
      Math.abs(allIncasso - incasso) < Math.max(50, incasso * 0.02)
    ) {
      presenze = allPresenze;
    }

    if (cinemas === 0 && rawAvg > 0) {
      const numerator = layout.admissionsFirst ? presenze : incasso;
      if (numerator > 0) {
        cinemas = Math.max(1, Math.round(numerator / rawAvg));
      }
    }

    const avgPerCinema = cinemas > 0 && incasso > 0 ? Math.round(incasso / cinemas) : 0;

    const slugKey = `${titolo.toUpperCase()}_${primaProg.slice(0, 10) || layout.from}`;
    let hash = 2166136261;
    for (let i = 0; i < slugKey.length; i += 1) {
      hash ^= slugKey.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    return {
      progFilm: hash >>> 0,
      pos,
      prevPos: prevPos ?? null,
      titolo,
      distribuzione,
      nazione,
      weeksLabel,
      incasso,
      presenze,
      pctChange,
      cinemas,
      avgPerCinema,
      prevCinemas: prevCinemas ?? null,
      cinemaDelta,
      prevIncasso: prevIncasso ?? null,
      prevPresenze: prevPresenze ?? null,
      allIncasso,
      allPresenze,
      primaProg,
      anteprima
    };
  });
}

async function fetchWithRetry(url: string, retries = 3): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function discoverPdfs(): Promise<PdfTarget[]> {
  const res = await fetchWithRetry(MEDIA_API);
  const items = (await res.json()) as MediaItem[];
  return items
    .filter((m): m is { source_url: string; date?: string } =>
      Boolean(m.source_url && /\/link(-\d+)?\.pdf$/i.test(m.source_url))
    )
    .map((m) => ({
      pdfUrl: m.source_url,
      publishedDate: String(m.date || '').slice(0, 10)
    }));
}

async function processPdf(entry: PdfTarget): Promise<Top50IndexEntry> {
  const tmpFile = join(
    tmpdir(),
    `cinecitta-top50-${Date.now()}-${Math.random().toString(16).slice(2)}.pdf`
  );
  try {
    const res = await fetchWithRetry(entry.pdfUrl);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(tmpFile, buf);

    const stdout = execFileSync('swift', ['scripts/ocr-pdf.swift', tmpFile], {
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'utf8'
    });
    const ocrDoc = JSON.parse(stdout) as OcrDoc;
    const layout = detectHeaderLayout(ocrDoc.header || []);
    if (!layout) {
      throw new Error(`Header weekend non riconosciuto in ${entry.pdfUrl}`);
    }

    const films = buildFilms(ocrDoc.rows || [], layout);
    if (films.length < 40) {
      throw new Error(`Estratti solo ${films.length} film da ${entry.pdfUrl}`);
    }

    const id = `${layout.from}_${layout.to}`;
    const payload = {
      id,
      source: 'Cinecittà News',
      pdfUrl: entry.pdfUrl,
      publishedDate: entry.publishedDate || layout.to,
      from: layout.from,
      to: layout.to,
      films
    };

    writeFileSync(join(OUT_DIR, `${id}.json`), JSON.stringify(payload, null, 2), 'utf8');

    const totalIncasso = films.reduce((s, f) => s + f.incasso, 0);
    const totalPresenze = films.reduce((s, f) => s + f.presenze, 0);
    const totalCinemas = films.reduce((s, f) => s + f.cinemas, 0);

    return {
      id,
      from: layout.from,
      to: layout.to,
      pdfUrl: entry.pdfUrl,
      publishedDate: payload.publishedDate,
      filmCount: films.length,
      totalIncasso,
      totalPresenze,
      totalCinemas,
      leaderTitle: films[0]?.titolo || '',
      admissionsFirst: layout.admissionsFirst
    };
  } finally {
    try {
      unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup failure
    }
  }
}

async function main(): Promise<void> {
  const { limit, force, urls } = parseArgs(process.argv.slice(2));
  mkdirSync(OUT_DIR, { recursive: true });

  const existingEntries = loadExistingIndex();
  const indexMap = new Map(existingEntries.map((e) => [e.id, e]));
  const knownPdfUrls = new Set(existingEntries.map((e) => e.pdfUrl).filter(Boolean));

  let targets: PdfTarget[] = [];
  let discoveredCount = 0;

  if (urls.length > 0) {
    targets = urls.map((u) => ({ pdfUrl: u, publishedDate: '' }));
  } else {
    let discovered: PdfTarget[] = [];
    try {
      discovered = await discoverPdfs();
    } catch (err) {
      const msg = errorMessage(err);
      console.warn(`::warning::Cinecittà News non raggiungibile (${msg}). Nuovo tentativo al prossimo ciclo.`);
      writeStepSummary([
        '## Sync Top 50 Weekend',
        '',
        `- Stato: API media temporaneamente non raggiungibile (\`${msg}\`).`,
        '- Nessuna modifica effettuata; il recupero verrà ritentato automaticamente venerdì prossimo.'
      ]);
      return;
    }

    discoveredCount = discovered.length;
    const minPublishedDate = existingEntries.length
      ? existingEntries.reduce(
          (min, e) => (e.publishedDate && e.publishedDate < min ? e.publishedDate : min),
          existingEntries[0].publishedDate || '9999-12-31'
        )
      : null;

    const inScope = minPublishedDate
      ? discovered.filter((item) => !item.publishedDate || item.publishedDate >= minPublishedDate)
      : discovered.slice(0, 6);

    const pending = force
      ? inScope
      : inScope.filter((item) => !knownPdfUrls.has(item.pdfUrl));
    targets = pending.slice(0, limit);
  }

  const skippedCount = Math.max(0, discoveredCount - targets.length);
  const addedOrUpdated: Top50IndexEntry[] = [];
  const deferredFailures: { pdfUrl: string; reason: string }[] = [];

  if (targets.length === 0) {
    console.log(
      `Nessun nuovo PDF Top 50 da sincronizzare (${existingEntries.length} weekend già presenti).`
    );
  } else {
    for (const target of targets) {
      console.log(`Sincronizzazione PDF: ${target.pdfUrl}`);
      try {
        const summary = await processPdf(target);
        indexMap.set(summary.id, summary);
        addedOrUpdated.push(summary);
        console.log(
          `  -> ${summary.id}: ${summary.filmCount} film (admFirst=${summary.admissionsFirst}) | leader: ${summary.leaderTitle} | incasso Top 50: €${summary.totalIncasso.toLocaleString('it-IT')}`
        );
      } catch (err) {
        const msg = errorMessage(err);
        deferredFailures.push({ pdfUrl: target.pdfUrl, reason: msg });
        console.warn(`::warning::Impossibile elaborare ${target.pdfUrl}: ${msg} (verrà ritentato al prossimo workflow)`);
      }
    }
  }

  const sortedIndex = [...indexMap.values()].sort((a, b) => b.to.localeCompare(a.to));
  if (addedOrUpdated.length > 0 || !existsSync(INDEX_PATH)) {
    writeFileSync(INDEX_PATH, JSON.stringify(sortedIndex, null, 2), 'utf8');
    console.log(`Indice aggiornato in public/data/top50/index.json (${sortedIndex.length} weekend).`);
  }

  const expectedLatestTo = getLastCompletedWeekendTo();
  const latestArchivedTo = sortedIndex[0]?.to || 'nessuno';
  const isLatestMissing = !sortedIndex[0] || sortedIndex[0].to < expectedLatestTo;

  const summaryLines = [
    '## Sync Top 50 Weekend (Cinecittà News)',
    '',
    `- **Nuovi weekend aggiunti/aggiornati:** ${addedOrUpdated.length}`,
    `- **Weekend già archiviati (saltati):** ${skippedCount}`,
    `- **Totale weekend in archivio:** ${sortedIndex.length} (più recente: \`${latestArchivedTo}\`)`
  ];

  if (addedOrUpdated.length > 0) {
    summaryLines.push('');
    summaryLines.push('### Weekend importati');
    for (const s of addedOrUpdated) {
      summaryLines.push(
        `- \`${s.id}\` — ${s.filmCount} film, leader **${s.leaderTitle}** (€${s.totalIncasso.toLocaleString('it-IT')})`
      );
    }
  }

  if (isLatestMissing) {
    summaryLines.push('');
    summaryLines.push(
      `> **Nota:** l'ultimo weekend concluso (fino al \`${expectedLatestTo}\`) non risulta ancora pubblicato in PDF. Verrà ricercato e importato automaticamente al prossimo run.`
    );
  }

  if (deferredFailures.length > 0) {
    summaryLines.push('');
    summaryLines.push('### PDF rimandati al prossimo tentativo');
    for (const f of deferredFailures) {
      summaryLines.push(`- ${f.pdfUrl}: ${f.reason}`);
    }
  }

  writeStepSummary(summaryLines);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
