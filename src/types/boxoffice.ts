export type ViewMode = 'top10' | 'top50' | 'archive';

export type ArchiveSource = 'cinetel' | 'mymovies';

export type CountryFilter = 'ALL' | 'ITA' | 'USA' | 'OTHER';

export type TopChartMetric =
  | 'incasso'
  | 'presenze'
  | 'avgPerCinema'
  | 'allIncasso'
  | 'avgTicket';

export type DailyChartMode = 'market' | 'top3';

export type StatusTone =
  | 'gold'
  | 'violet'
  | 'amber'
  | 'cyan'
  | 'emerald'
  | 'rose'
  | 'slate';

export type SentimentTone = 'positive' | 'negative' | 'neutral';

export type BoxOfficeMode = 'top10' | 'top50';

export interface ColorPalette {
  primary: string;
  secondary: string;
  inkAccent: string;
  lightAccent: string;
}

export interface CinetelConfiguration {
  currentSeasonDateFrom: string;
  currentSeasonDateTo: string;
  previousSeasonDateFrom: string;
  previousSeasonDateTo: string;
}

export interface BoxOfficeFilm {
  progFilm: number;
  pos: number;
  titolo: string;
  primaProg: string;
  nazione: string;
  distribuzione: string;
  incasso: number;
  presenze: number;
  allIncasso: number;
  allPresenze: number;
  incassoGGMenoUno?: number;
  numSale?: number;
  anteprima: boolean;
  // Optional Top 50 weekend fields
  cinemas?: number;
  avgPerCinema?: number;
  prevPos?: number | null;
  prevIncasso?: number | null;
  prevPresenze?: number | null;
  pctChange?: number | null;
  prevCinemas?: number | null;
  cinemaDelta?: number | null;
  weeksLabel?: string;
}

export interface DailySeriesPoint {
  date: string;
  label?: string;
  items: BoxOfficeFilm[];
  missing?: boolean;
  totalIncasso: number | null;
  totalPresenze: number | null;
}

export interface FilmDailyHistoryPoint {
  date: string;
  label?: string;
  incasso: number;
  presenze: number;
  pos: number | null;
}

export interface AnalyzedFilm extends BoxOfficeFilm {
  cinemas: number;
  avgPerCinema: number;
  prevCinemas: number | null;
  cinemaDelta: number | null;
  releaseIso: string;
  countryLabel: string;
  prevPos: number | null;
  prevIncasso: number | null;
  prevPresenze: number | null;
  rankDelta: number | null;
  isNewEntry: boolean;
  incassoDeltaPct: number | null;
  presenzeDeltaPct: number | null;
  avgTicket: number;
  incassoShare: number;
  presenzeShare: number;
  daysSinceRelease: number | null;
  weeksInTheaters: number | null;
  isPreview: boolean;
  isNewRelease: boolean;
  periodShareOfCumulative: number;
  dailyHistory: FilmDailyHistoryPoint[];
  statusTag: string;
  statusTone: StatusTone | null;
  verdict: string;
}

export interface DistributorSummary {
  name: string;
  incasso: number;
  presenze: number;
  filmCount: number;
  titles: string[];
  sharePct: number;
}

export interface CountrySummary {
  code: string;
  label: string;
  incasso: number;
  presenze: number;
  filmCount: number;
  sharePct: number;
}

export interface ItalianShareSummary {
  filmCount: number;
  pureItaCount: number;
  copCount: number;
  incasso: number;
  presenze: number;
  incassoPct: number;
  presenzePct: number;
  pureItaIncassoPct: number;
}

export interface BoxOfficeHighlights {
  leaderByPresenze: AnalyzedFilm | null;
  leaderByIncasso: AnalyzedFilm | null;
  splitLeaders: boolean;
  biggestGainer: AnalyzedFilm | null;
  biggestDropper: AnalyzedFilm | null;
  newEntries: AnalyzedFilm[];
  previews: AnalyzedFilm[];
  longestRunner: AnalyzedFilm | null;
  highestCumulative: AnalyzedFilm | null;
  highestAvgTicket: AnalyzedFilm | null;
  lowestAvgTicket: AnalyzedFilm | null;
  topDistributor: DistributorSummary | null;
  bestAvgPerCinema: AnalyzedFilm | null;
}

export interface BoxOfficeKpis {
  totalIncasso: number;
  totalPresenze: number;
  avgTicket: number;
  totalCinemas: number;
  prevTotalIncasso: number;
  prevTotalPresenze: number;
  prevAvgTicket: number;
  incassoDeltaPct: number | null;
  presenzeDeltaPct: number | null;
  avgTicketDeltaEur: number | null;
  top3IncassoShare: number;
}

export interface BoxOfficeAnalysisMeta {
  mode: BoxOfficeMode;
  from: string;
  to: string;
  prevFrom: string | null;
  prevTo: string | null;
  daysCount: number;
  isLongPeriod: boolean;
  pdfUrl: string | null;
  hasPrevious: boolean;
  filmCount: number;
}

export interface BoxOfficeAnalysis {
  meta: BoxOfficeAnalysisMeta;
  kpis: BoxOfficeKpis;
  films: AnalyzedFilm[];
  byDistributor: DistributorSummary[];
  byCountry: CountrySummary[];
  italianShare: ItalianShareSummary;
  dailySeries: DailySeriesPoint[];
  highlights: BoxOfficeHighlights;
}

export interface ReportSentiment {
  tone: SentimentTone;
  label: string;
}

export interface ReportInsight {
  category: string;
  tone: StatusTone;
  title: string;
  metric: string;
  body: string;
}

export interface BoxOfficeReport {
  headline: string;
  sentiment: ReportSentiment;
  executiveParagraphs: string[];
  insights: ReportInsight[];
}

export interface DateRange {
  from: string;
  to: string;
}

export interface Top50IndexItem {
  id: string;
  from: string;
  to: string;
  pdfUrl?: string;
  publishedDate?: string;
  filmCount: number;
  totalIncasso?: number;
  totalPresenze?: number;
  totalCinemas?: number;
  leaderTitle?: string;
  admissionsFirst?: boolean;
}

export interface Top50WeekendPayload {
  id: string;
  source?: string;
  pdfUrl?: string;
  publishedDate?: string;
  from: string;
  to: string;
  films: BoxOfficeFilm[];
}

export interface Top50GapsResult {
  lastCompleted: DateRange;
  missingLatest: DateRange | null;
  missingCountSinceLatest: number;
  internalGapAfterIds: Set<string>;
  missingRangesChronological: DateRange[];
}

export interface ArchiveCategory {
  name: string;
  count: number;
}

export interface CinetelArchiveMeta {
  schemaVersion?: number;
  earliestApiDate?: string;
  oldestSyncedDate?: string;
  latestSyncedDate?: string;
  backfillComplete?: boolean;
  missingHistoricalDaysCount?: number;
  lastRunAt?: string;
  stats?: {
    totalFilms: number;
    totalDaysChecked: number;
    totalDaysWithData: number;
    totalDailyRows: number;
    totalSnapshots: number;
  };
  releaseAssetUrl?: string;
  categories?: ArchiveCategory[];
  genresCoverage?: {
    matchedImdb: number;
    withGenres: number;
    total: number;
  };
}

export interface RawArchiveFilm {
  progFilm: number;
  titolo: string;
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

export interface ArchiveFilm extends RawArchiveFilm {
  progFilm: number;
  titolo: string;
  distribuzione: string;
  nazione: string;
  imdbId: string | null;
  genres: string[];
  allIncasso: number;
  allPresenze: number;
  releaseIso: string;
  releaseYear: string;
  avgTicket: number;
  bestDayIncasso: number;
  bestDayPresenze: number;
  peakPos: number;
  daysInTop10: number;
  searchText: string;
}

export interface CinetelArchiveData {
  films: ArchiveFilm[];
  meta: CinetelArchiveMeta | null;
  years: string[];
  categories: ArchiveCategory[];
}

export interface MymoviesArchiveMeta {
  schemaVersion?: number;
  earliestWeekend?: string;
  oldestSyncedWeekend?: string;
  latestSyncedWeekend?: string;
  backfillComplete?: boolean;
  missingWeekendsCount?: number;
  lastRunAt?: string;
  stats?: {
    totalFilms: number;
    totalWeekendsChecked: number;
    totalWeekendsWithData: number;
    totalRows: number;
    matchedCinetelPosters?: number;
  };
}

export interface RawMymoviesFilm {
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

export interface MymoviesFilm extends Omit<RawMymoviesFilm, 'anno'> {
  slug: string;
  url: string;
  titolo: string;
  regia: string;
  genere: string;
  genres: string[];
  nazione: string;
  anno: number | null;
  posterUrl: string;
  allIncasso: number;
  bestWeekendIncasso: number;
  peakPos: number;
  weeksInTop20: number;
  releaseIso: string;
  releaseYear: string;
  searchText: string;
}

export interface MymoviesArchiveData {
  films: MymoviesFilm[];
  meta: MymoviesArchiveMeta | null;
  years: string[];
  categories: ArchiveCategory[];
}

export interface ItalianPosterEntry {
  poster: string;
  url?: string;
  regia?: string;
  anno?: number | string | null;
}

export interface ItalianPosterIndex {
  byProgFilm?: Record<string, ItalianPosterEntry>;
  byTitle?: Record<string, ItalianPosterEntry>;
}

export interface ItalianPosterCandidates {
  posterUrls: string[];
  thumbUrls: string[];
  mymoviesUrl: string;
  regia: string;
}

export interface VisualFilmInput {
  progFilm?: number;
  slug?: string;
  titolo: string;
  releaseIso?: string;
  posterUrl?: string;
  url?: string;
  regia?: string;
}

export interface FilmVisual {
  posterUrl: string;
  thumbUrl: string;
  fallbackPosterUrl: string;
  fallbackUrls: string[];
  thumbFallbackUrls: string[];
  itPosterUrl: string;
  itThumbUrl: string;
  imdbPosterUrl: string;
  imdbChecked: boolean;
  mymoviesUrl: string;
  regia: string;
  source: 'mymovies' | 'imdb';
  palette: ColorPalette;
}
