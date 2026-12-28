import type {
  AnalyzedFilm,
  BoxOfficeAnalysis,
  BoxOfficeFilm,
  BoxOfficeMode,
  CountrySummary,
  DailySeriesPoint,
  DistributorSummary,
  FilmDailyHistoryPoint,
  StatusTone
} from '../types/boxoffice.ts';
import { addDays, diffDays } from './dates.ts';

const COUNTRY_NAMES: Record<string, string> = {
  ITA: 'Italia',
  COP: 'Co-produzione',
  USA: 'Stati Uniti',
  GBR: 'Regno Unito',
  FRA: 'Francia',
  JPN: 'Giappone',
  DEU: 'Germania',
  ESP: 'Spagna',
  CAN: 'Canada',
  AUS: 'Australia',
  BEL: 'Belgio',
  KOR: 'Corea del Sud',
  CHN: 'Cina',
  IND: 'India',
  IRL: 'Irlanda',
  SWE: 'Svezia',
  DNK: 'Danimarca',
  NOR: 'Norvegia',
  POL: 'Polonia',
  MEX: 'Messico',
  ARG: 'Argentina',
  BRA: 'Brasile'
};

export function getCountryLabel(code: string | null | undefined): string {
  const normalized = String(code || '').toUpperCase();
  return COUNTRY_NAMES[normalized] || normalized || 'Altro';
}

const eurFmt = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

const eurCompactFmt = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0
});

const intFmt = new Intl.NumberFormat('it-IT', {
  maximumFractionDigits: 0
});

const pctFmt = new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
});

export function formatEur(value: number | null | undefined, compact = false): string {
  const n = Number(value) || 0;
  return compact ? eurCompactFmt.format(n) : eurFmt.format(n);
}

export function formatInt(value: number | null | undefined): string {
  return intFmt.format(Math.round(Number(value) || 0));
}

export function formatPct(value: number | null | undefined): string {
  return `${pctFmt.format(Number(value) || 0)}%`;
}

export function formatSignedPct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'n.d.';
  const sign = value > 0 ? '+' : '';
  return `${sign}${pctFmt.format(value)}%`;
}

export function formatSignedEur(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'n.d.';
  const sign = value > 0 ? '+' : '';
  return `${sign}${eurFmt.format(value)}`;
}

function pctChange(current: number, previous: number): number | null {
  if (!previous || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

interface ClassifyFilmInput {
  film: BoxOfficeFilm;
  hasPrevData: boolean;
  rankDelta: number | null;
  incassoDeltaPct: number | null;
  isPreview: boolean;
  isNewRelease: boolean;
  isLongPeriod?: boolean;
  avgTicket: number;
  marketAvgTicket: number;
}

interface FilmClassification {
  statusTag: string;
  statusTone: StatusTone | null;
  verdict: string;
}

function classifyFilm({
  film,
  hasPrevData,
  rankDelta,
  incassoDeltaPct,
  isPreview,
  isNewRelease,
  isLongPeriod = false,
  avgTicket,
  marketAvgTicket
}: ClassifyFilmInput): FilmClassification {
  if (film.pos === 1) {
    return {
      statusTag: 'Leader',
      statusTone: 'gold',
      verdict: isLongPeriod
        ? 'Titolo al comando della classifica nel periodo analizzato.'
        : isNewRelease
          ? 'Debutto direttamente al comando della classifica per presenze.'
          : 'Guida la Top 10 nel periodo analizzato.'
    };
  }
  if (isPreview) {
    return {
      statusTag: 'Anteprima',
      statusTone: 'violet',
      verdict: 'Proiezioni in anteprima prima della data di uscita ufficiale.'
    };
  }
  if (isLongPeriod) {
    if (avgTicket > marketAvgTicket * 1.2) {
      return {
        statusTag: 'Prezzo premium',
        statusTone: 'amber',
        verdict: `Biglietto medio elevato (${formatEur(avgTicket)}), trainato da eventi o sale premium.`
      };
    }
    return {
      statusTag: '',
      statusTone: null,
      verdict: `Posizione #${film.pos} nella classifica del periodo analizzato.`
    };
  }
  if (isNewRelease) {
    return {
      statusTag: 'Nuova uscita',
      statusTone: 'cyan',
      verdict: 'Titolo al debutto nelle sale italiane in questo periodo.'
    };
  }
  if (!hasPrevData) {
    return {
      statusTag: 'New Entry',
      statusTone: 'cyan',
      verdict: 'Nuovo ingresso in classifica nel periodo analizzato.'
    };
  }
  if (incassoDeltaPct !== null && incassoDeltaPct >= 20) {
    return {
      statusTag: 'In forte crescita',
      statusTone: 'emerald',
      verdict: `Incassi in netto aumento (${formatSignedPct(incassoDeltaPct)}) rispetto al periodo precedente.`
    };
  }
  if (rankDelta !== null && rankDelta >= 2) {
    return {
      statusTag: 'In rimonta',
      statusTone: 'emerald',
      verdict: `Guadagna ${rankDelta} posizioni in classifica.`
    };
  }
  if (avgTicket > marketAvgTicket * 1.2) {
    return {
      statusTag: 'Prezzo premium',
      statusTone: 'amber',
      verdict: `Biglietto medio elevato (${formatEur(avgTicket)}), trainato da eventi o sale premium.`
    };
  }
  if (incassoDeltaPct !== null && incassoDeltaPct <= -25) {
    return {
      statusTag: 'In flessione',
      statusTone: 'rose',
      verdict: `Flessione del ${formatPct(Math.abs(incassoDeltaPct))} rispetto al periodo precedente.`
    };
  }
  if (incassoDeltaPct !== null && incassoDeltaPct >= -10) {
    return {
      statusTag: 'In tenuta',
      statusTone: 'slate',
      verdict: 'Buona stabilità di pubblico rispetto al periodo precedente.'
    };
  }
  return {
    statusTag: 'In calo',
    statusTone: 'slate',
    verdict: 'Normale fisiologico rallentamento nel ciclo di programmazione.'
  };
}

export interface AnalyzeBoxOfficeInput {
  mode?: BoxOfficeMode;
  current?: BoxOfficeFilm[];
  previous?: BoxOfficeFilm[];
  dailySeries?: DailySeriesPoint[];
  from: string;
  to: string;
  prevFrom?: string | null;
  prevTo?: string | null;
  pdfUrl?: string | null;
}

/**
 * Compute full market analytics, film metrics, aggregations, and highlights.
 */
export function analyzeBoxOffice({
  mode = 'top10',
  current = [],
  previous = [],
  dailySeries = [],
  from,
  to,
  prevFrom = null,
  prevTo = null,
  pdfUrl = null
}: AnalyzeBoxOfficeInput): BoxOfficeAnalysis {
  const daysCount = Math.max(1, diffDays(from, to) + 1);
  const isYearOverYear = Boolean(prevFrom && prevTo && Math.abs(diffDays(prevFrom, from)) >= 300);
  const isLongPeriod = mode !== 'top50' && (daysCount > 30 || isYearOverYear);
  const totalIncasso = current.reduce((s, f) => s + f.incasso, 0);
  const totalPresenze = current.reduce((s, f) => s + f.presenze, 0);
  const avgTicket = totalPresenze > 0 ? totalIncasso / totalPresenze : 0;
  const totalCinemas =
    mode === 'top50' ? current.reduce((s, f) => s + (Number(f.cinemas) || 0), 0) : 0;

  const prevTotalIncasso = previous.reduce((s, f) => s + f.incasso, 0);
  const prevTotalPresenze = previous.reduce((s, f) => s + f.presenze, 0);
  const prevAvgTicket = prevTotalPresenze > 0 ? prevTotalIncasso / prevTotalPresenze : 0;

  const hasPrevious = previous.length > 0 && prevTotalIncasso > 0;
  const incassoDeltaPct = hasPrevious ? pctChange(totalIncasso, prevTotalIncasso) : null;
  const presenzeDeltaPct = hasPrevious ? pctChange(totalPresenze, prevTotalPresenze) : null;
  const avgTicketDeltaEur = hasPrevious ? avgTicket - prevAvgTicket : null;

  const prevMap = new Map(previous.map((f) => [f.progFilm, f]));
  const newReleaseWindowStart = addDays(from, -3);

  const sortedByIncasso = [...current].sort((a, b) => b.incasso - a.incasso);
  const top3Incasso = sortedByIncasso.slice(0, 3).reduce((s, f) => s + f.incasso, 0);
  const top3IncassoShare = totalIncasso > 0 ? (top3Incasso / totalIncasso) * 100 : 0;

  const films: AnalyzedFilm[] = current.map((film) => {
    const prevFilm = isLongPeriod ? null : prevMap.get(film.progFilm) || null;
    const inlinePrevPos = mode === 'top50' && film.prevPos ? Number(film.prevPos) : null;
    const inlinePrevIncasso =
      mode === 'top50' && film.prevIncasso !== null && film.prevIncasso !== undefined
        ? Number(film.prevIncasso)
        : null;
    const inlinePrevPresenze =
      mode === 'top50' && film.prevPresenze !== null && film.prevPresenze !== undefined
        ? Number(film.prevPresenze)
        : null;

    const effectivePrevPos = inlinePrevPos ?? (prevFilm ? prevFilm.pos : null);
    const effectivePrevIncasso = inlinePrevIncasso ?? (prevFilm ? prevFilm.incasso : null);
    const effectivePrevPresenze = inlinePrevPresenze ?? (prevFilm ? prevFilm.presenze : null);

    const rankDelta = effectivePrevPos ? effectivePrevPos - film.pos : null;
    let filmIncassoDeltaPct: number | null = null;
    if (effectivePrevIncasso && effectivePrevIncasso > 0) {
      filmIncassoDeltaPct = pctChange(film.incasso, effectivePrevIncasso);
    } else if (mode === 'top50' && film.pctChange !== null && film.pctChange !== undefined) {
      filmIncassoDeltaPct = Number(film.pctChange);
    }
    const filmPresenzeDeltaPct =
      effectivePrevPresenze && effectivePrevPresenze > 0
        ? pctChange(film.presenze, effectivePrevPresenze)
        : null;

    const filmAvgTicket = film.presenze > 0 ? film.incasso / film.presenze : 0;
    const incassoShare = totalIncasso > 0 ? (film.incasso / totalIncasso) * 100 : 0;
    const presenzeShare = totalPresenze > 0 ? (film.presenze / totalPresenze) * 100 : 0;

    const releaseIso = film.primaProg ? film.primaProg.slice(0, 10) : '';
    const isPreview = Boolean(film.anteprima || (releaseIso && releaseIso > to));
    const daysSinceRelease = releaseIso ? diffDays(releaseIso, to) : null;
    const weeksInTheaters =
      daysSinceRelease !== null && daysSinceRelease >= 0
        ? Math.floor(daysSinceRelease / 7) + 1
        : null;
    const isNewRelease = isLongPeriod
      ? false
      : Boolean(
          !isPreview && releaseIso && releaseIso >= newReleaseWindowStart && releaseIso <= to
        );

    const periodShareOfCumulative =
      film.allIncasso > 0 ? Math.min(100, (film.incasso / film.allIncasso) * 100) : 0;

    const dailyHistory: FilmDailyHistoryPoint[] = dailySeries.map((day) => {
      const match = day.items.find((d) => d.progFilm === film.progFilm);
      return {
        date: day.date,
        incasso: match ? match.incasso : 0,
        presenze: match ? match.presenze : 0,
        pos: match ? match.pos : null
      };
    });

    const hasPrevData =
      mode === 'top50'
        ? Boolean(effectivePrevPos || effectivePrevIncasso || isNewRelease)
        : Boolean(prevFilm || !hasPrevious);

    const classification = classifyFilm({
      film,
      hasPrevData,
      rankDelta,
      incassoDeltaPct: filmIncassoDeltaPct,
      isPreview,
      isNewRelease,
      isLongPeriod,
      avgTicket: filmAvgTicket,
      marketAvgTicket: avgTicket
    });

    return {
      ...film,
      cinemas: Number(film.cinemas) || 0,
      avgPerCinema: Number(film.avgPerCinema) || 0,
      prevCinemas: film.prevCinemas ?? null,
      cinemaDelta: film.cinemaDelta ?? null,
      releaseIso,
      countryLabel: getCountryLabel(film.nazione),
      prevPos: effectivePrevPos,
      prevIncasso: effectivePrevIncasso,
      prevPresenze: effectivePrevPresenze,
      rankDelta,
      isNewEntry: isLongPeriod
        ? false
        : mode === 'top50'
          ? !effectivePrevPos && !isNewRelease && !isPreview
          : !prevFilm && hasPrevious,
      incassoDeltaPct: filmIncassoDeltaPct,
      presenzeDeltaPct: filmPresenzeDeltaPct,
      avgTicket: filmAvgTicket,
      incassoShare,
      presenzeShare,
      daysSinceRelease,
      weeksInTheaters,
      isPreview,
      isNewRelease,
      periodShareOfCumulative,
      dailyHistory,
      ...classification
    };
  });

  // Aggregations: Distributors
  const distMap = new Map<string, Omit<DistributorSummary, 'sharePct'>>();
  for (const f of films) {
    const existing = distMap.get(f.distribuzione) || {
      name: f.distribuzione,
      incasso: 0,
      presenze: 0,
      filmCount: 0,
      titles: []
    };
    existing.incasso += f.incasso;
    existing.presenze += f.presenze;
    existing.filmCount += 1;
    existing.titles.push(f.titolo);
    distMap.set(f.distribuzione, existing);
  }
  const byDistributor: DistributorSummary[] = [...distMap.values()]
    .map((d) => ({
      ...d,
      sharePct: totalIncasso > 0 ? (d.incasso / totalIncasso) * 100 : 0
    }))
    .sort((a, b) => b.incasso - a.incasso);

  // Aggregations: Countries
  const countryMap = new Map<string, Omit<CountrySummary, 'sharePct'>>();
  for (const f of films) {
    const existing = countryMap.get(f.nazione) || {
      code: f.nazione,
      label: getCountryLabel(f.nazione),
      incasso: 0,
      presenze: 0,
      filmCount: 0
    };
    existing.incasso += f.incasso;
    existing.presenze += f.presenze;
    existing.filmCount += 1;
    countryMap.set(f.nazione, existing);
  }
  const byCountry: CountrySummary[] = [...countryMap.values()]
    .map((c) => ({
      ...c,
      sharePct: totalIncasso > 0 ? (c.incasso / totalIncasso) * 100 : 0
    }))
    .sort((a, b) => b.incasso - a.incasso);

  const itaFilms = films.filter((f) => f.nazione === 'ITA');
  const copFilms = films.filter((f) => f.nazione === 'COP');
  const itaPlusCopIncasso = [...itaFilms, ...copFilms].reduce((s, f) => s + f.incasso, 0);
  const itaPlusCopPresenze = [...itaFilms, ...copFilms].reduce((s, f) => s + f.presenze, 0);
  const pureItaIncasso = itaFilms.reduce((s, f) => s + f.incasso, 0);

  const italianShare = {
    filmCount: itaFilms.length + copFilms.length,
    pureItaCount: itaFilms.length,
    copCount: copFilms.length,
    incasso: itaPlusCopIncasso,
    presenze: itaPlusCopPresenze,
    incassoPct: totalIncasso > 0 ? (itaPlusCopIncasso / totalIncasso) * 100 : 0,
    presenzePct: totalPresenze > 0 ? (itaPlusCopPresenze / totalPresenze) * 100 : 0,
    pureItaIncassoPct: totalIncasso > 0 ? (pureItaIncasso / totalIncasso) * 100 : 0
  };

  // Key highlights
  const leaderByPresenze = films[0] || null;
  const leaderByIncasso = [...films].sort((a, b) => b.incasso - a.incasso)[0] || null;
  const splitLeaders = Boolean(
    leaderByPresenze && leaderByIncasso && leaderByPresenze.progFilm !== leaderByIncasso.progFilm
  );

  const gainers = films.filter(
    (f): f is AnalyzedFilm & { incassoDeltaPct: number } =>
      f.incassoDeltaPct !== null && f.incassoDeltaPct > 0
  );
  const biggestGainer =
    [...gainers].sort((a, b) => b.incassoDeltaPct - a.incassoDeltaPct)[0] || null;

  const droppers = films.filter(
    (f): f is AnalyzedFilm & { incassoDeltaPct: number } =>
      f.incassoDeltaPct !== null && f.incassoDeltaPct < 0
  );
  const biggestDropper =
    [...droppers].sort((a, b) => a.incassoDeltaPct - b.incassoDeltaPct)[0] || null;

  const newEntries = films.filter((f) => f.isNewEntry || f.isNewRelease);
  const previews = films.filter((f) => f.isPreview);
  const runners = films.filter(
    (f): f is AnalyzedFilm & { daysSinceRelease: number } =>
      f.daysSinceRelease !== null && f.daysSinceRelease >= 0
  );
  const longestRunner =
    [...runners].sort((a, b) => b.daysSinceRelease - a.daysSinceRelease)[0] || null;
  const highestCumulative = [...films].sort((a, b) => b.allIncasso - a.allIncasso)[0] || null;
  const validTicketFilms = films.filter((f) => f.presenze > 0 && f.avgTicket > 0);
  const highestAvgTicket = [...validTicketFilms].sort((a, b) => b.avgTicket - a.avgTicket)[0] || null;
  const lowestAvgTicket = [...validTicketFilms].sort((a, b) => a.avgTicket - b.avgTicket)[0] || null;
  const topDistributor = byDistributor[0] || null;
  const bestAvgPerCinema =
    mode === 'top50'
      ? [...films].filter((f) => f.cinemas >= 5).sort((a, b) => b.avgPerCinema - a.avgPerCinema)[0] ||
        [...films].sort((a, b) => b.avgPerCinema - a.avgPerCinema)[0] ||
        null
      : null;

  return {
    meta: {
      mode,
      from,
      to,
      prevFrom,
      prevTo,
      daysCount,
      isLongPeriod,
      pdfUrl,
      hasPrevious,
      filmCount: films.length
    },
    kpis: {
      totalIncasso,
      totalPresenze,
      avgTicket,
      totalCinemas,
      prevTotalIncasso,
      prevTotalPresenze,
      prevAvgTicket,
      incassoDeltaPct,
      presenzeDeltaPct,
      avgTicketDeltaEur,
      top3IncassoShare
    },
    films,
    byDistributor,
    byCountry,
    italianShare,
    dailySeries,
    highlights: {
      leaderByPresenze,
      leaderByIncasso,
      splitLeaders,
      biggestGainer,
      biggestDropper,
      newEntries,
      previews,
      longestRunner,
      highestCumulative,
      highestAvgTicket,
      lowestAvgTicket,
      topDistributor,
      bestAvgPerCinema
    }
  };
}
