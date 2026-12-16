import { execFileSync } from 'node:child_process';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MEDIA_API =
  'https://cinecittanews.it/wp-json/wp/v2/media?mime_type=application/pdf&per_page=25&_fields=id,date,title,source_url,post';
const OUT_DIR = join(process.cwd(), 'public', 'data', 'top50');

const EN_MONTHS = {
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

function parseArgs(argv) {
  let limit = 6;
  const urls = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--limit' && argv[i + 1]) {
      limit = Number(argv[i + 1]) || 6;
      i += 1;
    } else if (argv[i].startsWith('http')) {
      urls.push(argv[i]);
    }
  }
  return { limit, urls };
}

function detectHeaderLayout(boxes) {
  const headerTexts = boxes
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

  const filmHeader = boxes.find((b) => b.text.toLowerCase().includes('film title'));
  const headerY = filmHeader ? filmHeader.y + filmHeader.h / 2 : 0.855;

  // Detect whether "Admissions" or "Box Office" comes first in This Week End (0.365..0.476)
  const subheaders = boxes
    .filter((b) => Math.abs(b.y + b.h / 2 - headerY) < 0.015)
    .map((b) => ({ cx: b.x + b.w / 2, text: b.text.toLowerCase() }));

  const thisAdmissions = subheaders.find((s) => s.cx >= 0.365 && s.cx < 0.476 && s.text.includes('admissions'));
  const thisBoxOffice = subheaders.find((s) => s.cx >= 0.365 && s.cx < 0.476 && s.text.includes('box'));
  const admissionsFirst =
    thisAdmissions && thisBoxOffice ? thisAdmissions.cx < thisBoxOffice.cx : false;

  return {
    from: `${y1}-${mm1}-${String(d1).padStart(2, '0')}`,
    to: `${y2}-${mm2}-${String(d2).padStart(2, '0')}`,
    tableMaxY: headerY - 0.012,
    admissionsFirst
  };
}

function parseNumericToken(raw) {
  if (!raw) return null;
  let s = String(raw).trim().replace(/[°*'"`~]+/g, '');
  const negative = s.startsWith('-');
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return null;
  const val = Number(digits);
  return negative ? -val : val;
}

function parseSignedInt(raw) {
  if (!raw) return null;
  const s = String(raw).trim().replace(/\s+/g, '');
  const match = s.match(/-?\d[\d.]*/);
  if (!match) return null;
  const neg = match[0].startsWith('-');
  const n = Number(match[0].replace(/[^\d]/g, ''));
  if (Number.isNaN(n)) return null;
  return neg ? -n : n;
}

function parseDistAndCountry(rawList) {
  const combined = rawList.join(' ').replace(/\s+/g, ' ').trim();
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

function parseReleaseDate(raw) {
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

function getColumnKey(cx, admissionsFirst) {
  if (cx < 0.068) return 'pos';
  if (cx < 0.100) return 'prevPos';
  if (cx < 0.234) return 'titolo';
  if (cx < 0.326) return 'distNat';
  if (cx < 0.365) return 'weeksLabel';
  if (cx < 0.420) return admissionsFirst ? 'presenze' : 'incasso';
  if (cx < 0.476) return admissionsFirst ? 'incasso' : 'presenze';
  if (cx < 0.511) return 'pctChange';
  if (cx < 0.558) return 'cinemas';
  if (cx < 0.600) return 'avgPerCinema';
  if (cx < 0.640) return 'prevCinemas';
  if (cx < 0.675) return 'cinemaDelta';
  if (cx < 0.731) return admissionsFirst ? 'prevPresenze' : 'prevIncasso';
  if (cx < 0.786) return admissionsFirst ? 'prevIncasso' : 'prevPresenze';
  if (cx < 0.848) return admissionsFirst ? 'allPresenze' : 'allIncasso';
  if (cx < 0.908) return admissionsFirst ? 'allIncasso' : 'allPresenze';
  return 'releaseDate';
}

function clusterRows(boxes, tableMaxY) {
  const tableBoxes = boxes
    .map((b) => ({ ...b, cx: b.x + b.w / 2, cy: b.y + b.h / 2 }))
    .filter((b) => b.cy < tableMaxY && b.cy > 0.004)
    .sort((a, b) => b.cy - a.cy);

  const rows = [];
  for (const box of tableBoxes) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(lastRow.cy - box.cy) < 0.0078) {
      lastRow.items.push(box);
      lastRow.cy =
        lastRow.items.reduce((s, item) => s + item.cy, 0) / lastRow.items.length;
    } else {
      rows.push({ cy: box.cy, items: [box] });
    }
  }

  return rows.filter((r) => r.items.length >= 4);
}

function parseTableRows(boxes, layout) {
  const rows = clusterRows(boxes, layout.tableMaxY);
  const films = [];

  for (let idx = 0; idx < rows.length; idx += 1) {
    const row = rows[idx];
    const cols = {};
    for (const item of row.items.sort((a, b) => a.cx - b.cx)) {
      const key = getColumnKey(item.cx, layout.admissionsFirst);
      if (!cols[key]) cols[key] = [];
      cols[key].push(item.text);
    }

    const posParsed = parseNumericToken(cols.pos?.[0]);
    const pos = posParsed && posParsed >= 1 && posParsed <= 55 ? posParsed : idx + 1;
    const prevPos = parseNumericToken(cols.prevPos?.[0]);
    const titolo = (cols.titolo || []).join(' ').trim();
    if (!titolo) continue;

    const { distribuzione, nazione } = parseDistAndCountry(cols.distNat || []);
    const weeksLabel = (cols.weeksLabel || []).join('').trim();
    const incasso = parseNumericToken(cols.incasso?.[0]) ?? 0;
    const presenze = parseNumericToken(cols.presenze?.[0]) ?? 0;
    const pctChange = parseSignedInt(cols.pctChange?.[0]);
    const cinemas = parseNumericToken(cols.cinemas?.[0]) ?? 0;
    let avgPerCinema = parseNumericToken(cols.avgPerCinema?.[0]) ?? 0;
    const prevCinemas = parseNumericToken(cols.prevCinemas?.[0]);
    const cinemaDelta = parseSignedInt(cols.cinemaDelta?.[0]);
    const prevIncasso = parseNumericToken(cols.prevIncasso?.[0]);
    const prevPresenze = parseNumericToken(cols.prevPresenze?.[0]);
    const allIncasso = parseNumericToken(cols.allIncasso?.[0]) ?? incasso;
    const allPresenze = parseNumericToken(cols.allPresenze?.[0]) ?? presenze;
    const { primaProg, anteprima } = parseReleaseDate((cols.releaseDate || []).join(' '));

    if (avgPerCinema === 0 && cinemas > 0 && incasso > 0) {
      avgPerCinema = Math.round(incasso / cinemas);
    }

    const slugKey = `${titolo.toUpperCase()}_${primaProg.slice(0, 10) || layout.from}`;
    let hash = 2166136261;
    for (let i = 0; i < slugKey.length; i += 1) {
      hash ^= slugKey.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    films.push({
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
    });
  }

  return films.slice(0, 50);
}

async function discoverPdfs(limit) {
  const res = await fetch(MEDIA_API);
  if (!res.ok) throw new Error(`Cinecittà News media API HTTP ${res.status}`);
  const items = await res.json();
  return items
    .filter((m) => /\/link(-\d+)?\.pdf$/i.test(m.source_url || ''))
    .slice(0, limit)
    .map((m) => ({
      pdfUrl: m.source_url,
      publishedDate: String(m.date || '').slice(0, 10)
    }));
}

async function processPdf(entry) {
  const tmpFile = join(tmpdir(), `cinecitta-top50-${Date.now()}-${Math.random().toString(16).slice(2)}.pdf`);
  try {
    const res = await fetch(entry.pdfUrl);
    if (!res.ok) throw new Error(`Download failed (${res.status}): ${entry.pdfUrl}`);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(tmpFile, buf);

    const stdout = execFileSync('swift', ['scripts/ocr-pdf.swift', tmpFile], {
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'utf8'
    });
    const boxes = JSON.parse(stdout);
    const layout = detectHeaderLayout(boxes);
    if (!layout) {
      throw new Error(`Could not parse weekend header from ${entry.pdfUrl}`);
    }

    const films = parseTableRows(boxes, layout);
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

    const outPath = join(OUT_DIR, `${id}.json`);
    writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');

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

async function main() {
  const { limit, urls } = parseArgs(process.argv.slice(2));
  mkdirSync(OUT_DIR, { recursive: true });

  const targets =
    urls.length > 0
      ? urls.map((u) => ({ pdfUrl: u, publishedDate: '' }))
      : await discoverPdfs(limit);

  const indexEntries = [];
  for (const target of targets) {
    console.log(`Sincronizzazione PDF: ${target.pdfUrl}`);
    const summary = await processPdf(target);
    console.log(
      `  -> ${summary.id}: ${summary.filmCount} film (admFirst=${summary.admissionsFirst}) | leader: ${summary.leaderTitle} | incasso Top 50: €${summary.totalIncasso.toLocaleString('it-IT')}`
    );
    indexEntries.push(summary);
  }

  indexEntries.sort((a, b) => b.to.localeCompare(a.to));
  writeFileSync(join(OUT_DIR, 'index.json'), JSON.stringify(indexEntries, null, 2), 'utf8');
  console.log(`Indice salvato in public/data/top50/index.json (${indexEntries.length} weekend).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
