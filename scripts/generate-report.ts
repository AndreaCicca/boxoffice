import { writeFileSync } from 'node:fs';
import {
  addDays,
  enumerateDates,
  getMaxAvailableBoxOfficeDate,
  getPreviousPeriod,
  isValidIsoDate
} from '../src/lib/dates.ts';
import {
  fetchBoxOffice,
  fetchConfiguration,
  fetchDailySeries,
  findLatestAvailableDate
} from '../src/lib/cinetelApi.ts';
import { analyzeBoxOffice } from '../src/lib/analytics.ts';
import { generateReport, reportToMarkdown } from '../src/lib/reportGenerator.ts';

interface ParsedArgs {
  positional: string[];
  outPath: string | null;
  singleDay: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  let outPath: string | null = null;
  let singleDay = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      outPath = argv[i + 1];
      i += 1;
    } else if (arg === '--day') {
      singleDay = true;
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    }
  }

  return { positional, outPath, singleDay };
}

async function main(): Promise<void> {
  const { positional, outPath, singleDay } = parseArgs(process.argv.slice(2));

  let from: string;
  let to: string;

  if (positional.length >= 2) {
    [from, to] = positional;
  } else if (positional.length === 1) {
    from = positional[0];
    to = positional[0];
  } else {
    const maxDailyDate = getMaxAvailableBoxOfficeDate();
    let candidateDate = maxDailyDate;
    try {
      const cfg = await fetchConfiguration();
      if (isValidIsoDate(cfg.currentSeasonDateTo) && cfg.currentSeasonDateTo < maxDailyDate) {
        candidateDate = cfg.currentSeasonDateTo;
      }
    } catch {
      // Fallback to maxDailyDate
    }
    const found = await findLatestAvailableDate(candidateDate, 10);
    const latestDate = found.latestDate;
    if (!latestDate) {
      console.error('Nessun dato recente trovato sulle API Cinetel.');
      process.exit(1);
    }
    to = latestDate;
    from = singleDay ? latestDate : addDays(latestDate, -6);
  }

  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    console.error(`Date non valide: from=${from}, to=${to}. Usa il formato YYYY-MM-DD.`);
    process.exit(1);
  }

  if (from > to) {
    [from, to] = [to, from];
  }

  const { prevFrom, prevTo, daysCount } = getPreviousPeriod(from, to);
  const dailyDates = daysCount <= 14 ? enumerateDates(from, to) : [];

  const [current, previous, dailySeries] = await Promise.all([
    fetchBoxOffice(from, to),
    fetchBoxOffice(prevFrom, prevTo),
    dailyDates.length > 1 ? fetchDailySeries(dailyDates) : Promise.resolve([])
  ]);

  const analysis = analyzeBoxOffice({
    current,
    previous,
    dailySeries,
    from,
    to,
    prevFrom,
    prevTo
  });

  const report = generateReport(analysis);
  const markdown = reportToMarkdown(analysis, report);

  if (outPath) {
    writeFileSync(outPath, markdown, 'utf8');
    console.log(`Report salvato in: ${outPath}`);
  } else {
    console.log(markdown);
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`Errore generazione report: ${msg}`);
  process.exit(1);
});
