import './styles/main.css';
import type {
  AnalyzedFilm,
  ArchiveCategory,
  ArchiveFilm,
  ArchiveSource,
  BoxOfficeAnalysis,
  BoxOfficeReport,
  CinetelArchiveMeta,
  CinetelConfiguration,
  ColorPalette,
  CountryFilter,
  DailyChartMode,
  DailySeriesPoint,
  FilmDailyHistoryPoint,
  FilmVisual,
  MymoviesArchiveMeta,
  MymoviesFilm,
  Top50GapsResult,
  Top50IndexItem,
  Top50WeekendPayload,
  TopChartMetric,
  ViewMode,
  VisualFilmInput
} from './types/boxoffice.ts';
import {
  DAILY_RELEASE_HOUR,
  addDays,
  detectTop50Gaps,
  diffDays,
  enumerateDates,
  formatItalianDate,
  formatItalianDayShort,
  formatItalianRange,
  getCurrentWeekRange,
  getCurrentYearRange,
  getItalianDateParts,
  getLastWeekendRange,
  getMaxAvailableBoxOfficeDate,
  getPreviousPeriod,
  getRomeDateTimeParts,
  isBeforeDailyReleaseHour,
  isValidIsoDate,
  msUntilDailyRelease,
  shiftYearIso,
  todayIsoDate
} from './lib/dates.ts';
import {
  fetchBoxOffice,
  fetchConfiguration,
  fetchDailySeries,
  findLatestAvailableDate
} from './lib/cinetelApi.ts';
import {
  fetchTop50Archive,
  fetchTop50Index,
  fetchTop50Weekend
} from './lib/top50Api.ts';
import {
  archiveFilmsToCsv,
  fetchCinetelArchive,
  normalizeSearchText
} from './lib/archiveApi.ts';
import {
  fetchMymoviesArchive,
  mymoviesFilmsToCsv
} from './lib/mymoviesApi.ts';
import {
  analyzeBoxOffice,
  formatEur,
  formatInt,
  formatPct,
  formatSignedEur,
  formatSignedPct
} from './lib/analytics.ts';
import { filmsToCsv, generateReport, reportToMarkdown } from './lib/reportGenerator.ts';
import {
  getItalianPosterCandidatesSync,
  preloadItalianPosterIndex,
  resolveFilmsVisuals,
  resolveFilmVisual
} from './lib/posterApi.ts';
import { fallbackPaletteForTitle } from './lib/colorExtractor.ts';
import {
  renderCountriesChart,
  renderDailyTrendChart,
  renderDistributorsChart,
  renderDrawerFilmChart,
  renderTopFilmsChart
} from './components/charts.ts';

interface PresetRangeResult {
  from: string;
  to: string;
  orderByPresenze: boolean;
  compareFrom?: string;
  compareTo?: string;
}

interface LoadPeriodOptions {
  orderByPresenze?: boolean;
  compareFrom?: string;
  compareTo?: string;
}

interface BannerOptions {
  message: string;
  isError?: boolean;
  actionLabel?: string | null;
  onAction?: (() => void) | null;
}

interface AppState {
  viewMode: ViewMode;
  from: string;
  to: string;
  latestDate: string | null;
  maxDailyDate: string | null;
  dayStripStart: string;
  dayStripEnd: string;
  releaseTimer: ReturnType<typeof setTimeout> | null;
  config: CinetelConfiguration | null;
  activePreset: string;
  top50Index: Top50IndexItem[];
  top50Archive: Top50WeekendPayload[];
  top50Gaps: Top50GapsResult | null;
  prevIsNonConsecutive: boolean;
  activeWeekendId: string;
  archiveSource: ArchiveSource;
  archiveLoaded: boolean;
  archiveFilms: ArchiveFilm[];
  archiveMeta: CinetelArchiveMeta | null;
  archiveYears: string[];
  archiveCategories: ArchiveCategory[];
  mymoviesLoaded: boolean;
  mymoviesFilms: MymoviesFilm[];
  mymoviesMeta: MymoviesArchiveMeta | null;
  mymoviesYears: string[];
  mymoviesCategories: ArchiveCategory[];
  archiveQuery: string;
  archiveCountry: CountryFilter;
  archiveYear: string;
  archiveCategory: string;
  archiveSort: string;
  archiveLimit: number;
  archiveFilteredCinetel: ArchiveFilm[];
  archiveFilteredMymovies: MymoviesFilm[];
  archiveHydrateTimer: ReturnType<typeof setTimeout> | null;
  archivePosterObserver: IntersectionObserver | null;
  analysis: BoxOfficeAnalysis | null;
  report: BoxOfficeReport | null;
  trendSeries: DailySeriesPoint[];
  trendIsTrailing: boolean;
  topChartMetric: TopChartMetric;
  dailyChartMode: DailyChartMode;
  searchQuery: string;
  countryFilter: CountryFilter;
  sortKey: string;
  selectedFilmId: number | string | null;
  selectedArchiveFilm: ArchiveFilm | MymoviesFilm | null;
  drawerPosterPref: 'auto' | 'it' | 'imdb';
  drawerHistory: FilmDailyHistoryPoint[];
  drawerController: AbortController | null;
  visuals: Map<number | string, FilmVisual>;
  defaultAtmosphere: [string, string, string];
  visualController: AbortController | null;
  controller: AbortController | null;
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Elemento DOM richiesto non trovato: #${id}`);
  }
  return el as T;
}

function getOptionalEl<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError';
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const state: AppState = {
  viewMode: 'top10',
  from: '',
  to: '',
  latestDate: null,
  maxDailyDate: null,
  dayStripStart: '',
  dayStripEnd: '',
  releaseTimer: null,
  config: null,
  activePreset: 'last-7',
  top50Index: [],
  top50Archive: [],
  top50Gaps: null,
  prevIsNonConsecutive: false,
  activeWeekendId: '',
  archiveSource: 'cinetel',
  archiveLoaded: false,
  archiveFilms: [],
  archiveMeta: null,
  archiveYears: [],
  archiveCategories: [],
  mymoviesLoaded: false,
  mymoviesFilms: [],
  mymoviesMeta: null,
  mymoviesYears: [],
  mymoviesCategories: [],
  archiveQuery: '',
  archiveCountry: 'ALL',
  archiveYear: 'ALL',
  archiveCategory: 'ALL',
  archiveSort: 'allIncasso:desc',
  archiveLimit: 100,
  archiveFilteredCinetel: [],
  archiveFilteredMymovies: [],
  archiveHydrateTimer: null,
  archivePosterObserver: null,
  analysis: null,
  report: null,
  trendSeries: [],
  trendIsTrailing: false,
  topChartMetric: 'incasso',
  dailyChartMode: 'market',
  searchQuery: '',
  countryFilter: 'ALL',
  sortKey: 'pos:asc',
  selectedFilmId: null,
  selectedArchiveFilm: null,
  drawerPosterPref: 'auto',
  drawerHistory: [],
  drawerController: null,
  visuals: new Map<number | string, FilmVisual>(),
  defaultAtmosphere: ['#d96b43', '#3b82a6', '#d89b3c'],
  visualController: null,
  controller: null
};

const els = {
  loadingBar: getEl<HTMLElement>('loadingBar'),
  liveStatus: getEl<HTMLElement>('liveStatus'),
  liveStatusText: getEl<HTMLElement>('liveStatusText'),
  themeToggleBtn: getOptionalEl<HTMLButtonElement>('themeToggleBtn'),
  viewModeSwitcher: getEl<HTMLElement>('viewModeSwitcher'),
  modeBtns: [...document.querySelectorAll<HTMLButtonElement>('.mode-btn')],
  top10Controls: getEl<HTMLElement>('top10Controls'),
  dayStripSection: getOptionalEl<HTMLElement>('dayStripSection'),
  dayStripHint: getOptionalEl<HTMLElement>('dayStripHint'),
  dayStripPrevBtn: getOptionalEl<HTMLButtonElement>('dayStripPrevBtn'),
  dayStripNextBtn: getOptionalEl<HTMLButtonElement>('dayStripNextBtn'),
  dayStripTrack: getOptionalEl<HTMLElement>('dayStripTrack'),
  top50Controls: getEl<HTMLElement>('top50Controls'),
  top50WeekendList: getEl<HTMLElement>('top50WeekendList'),
  top50PdfLink: getEl<HTMLAnchorElement>('top50PdfLink'),
  top50MissingNotice: getEl<HTMLElement>('top50MissingNotice'),
  top50MissingText: getEl<HTMLElement>('top50MissingText'),
  top50MissingFallbackBtn: getEl<HTMLButtonElement>('top50MissingFallbackBtn'),
  archiveControls: getOptionalEl<HTMLElement>('archiveControls'),
  archiveSourceGroup: getOptionalEl<HTMLElement>('archiveSourceGroup'),
  archiveSearchInput: getOptionalEl<HTMLInputElement>('archiveSearchInput'),
  archiveSearchClearBtn: getOptionalEl<HTMLButtonElement>('archiveSearchClearBtn'),
  archiveCountryFilterGroup: getOptionalEl<HTMLElement>('archiveCountryFilterGroup'),
  archiveYearSelect: getOptionalEl<HTMLSelectElement>('archiveYearSelect'),
  archiveSortSelect: getOptionalEl<HTMLSelectElement>('archiveSortSelect'),
  archiveCategoryBar: getOptionalEl<HTMLElement>('archiveCategoryBar'),
  archiveContent: getOptionalEl<HTMLElement>('archiveContent'),
  archiveHeadline: getEl<HTMLElement>('archiveHeadline'),
  archiveSubtitle: getEl<HTMLElement>('archiveSubtitle'),
  archiveKpiCount: getEl<HTMLElement>('archiveKpiCount'),
  archiveKpiCountSub: getEl<HTMLElement>('archiveKpiCountSub'),
  archiveKpiIncasso: getEl<HTMLElement>('archiveKpiIncasso'),
  archiveKpiIncassoSub: getEl<HTMLElement>('archiveKpiIncassoSub'),
  archiveKpiPresenze: getEl<HTMLElement>('archiveKpiPresenze'),
  archiveKpiPresenzeSub: getEl<HTMLElement>('archiveKpiPresenzeSub'),
  archiveKpiLeader: getEl<HTMLElement>('archiveKpiLeader'),
  archiveKpiLeaderSub: getEl<HTMLElement>('archiveKpiLeaderSub'),
  archiveExportCsvBtn: getOptionalEl<HTMLButtonElement>('archiveExportCsvBtn'),
  archiveDownloadSqliteLink: getOptionalEl<HTMLAnchorElement>('archiveDownloadSqliteLink'),
  archiveResetFiltersBtn: getOptionalEl<HTMLButtonElement>('archiveResetFiltersBtn'),
  archiveTableHeadRow: getOptionalEl<HTMLTableRowElement>('archiveTableHeadRow'),
  archiveTableBody: getOptionalEl<HTMLTableSectionElement>('archiveTableBody'),
  archiveLoadMoreWrap: getEl<HTMLElement>('archiveLoadMoreWrap'),
  archiveLoadMoreBtn: getEl<HTMLButtonElement>('archiveLoadMoreBtn'),
  presetBtns: [...document.querySelectorAll<HTMLButtonElement>('.preset-btn[data-preset]')],
  dateForm: getEl<HTMLFormElement>('dateForm'),
  fromDateInput: getEl<HTMLInputElement>('fromDateInput'),
  toDateInput: getEl<HTMLInputElement>('toDateInput'),
  periodMetaText: getEl<HTMLElement>('periodMetaText'),
  stateBanner: getEl<HTMLElement>('stateBanner'),
  dashboardContent: getEl<HTMLElement>('dashboardContent'),
  kpiIncassoLabel: getEl<HTMLElement>('kpiIncassoLabel'),
  kpiIncasso: getEl<HTMLElement>('kpiIncasso'),
  kpiIncassoDelta: getEl<HTMLElement>('kpiIncassoDelta'),
  kpiPresenze: getEl<HTMLElement>('kpiPresenze'),
  kpiPresenzeDelta: getEl<HTMLElement>('kpiPresenzeDelta'),
  kpiAvgTicket: getEl<HTMLElement>('kpiAvgTicket'),
  kpiAvgTicketDelta: getEl<HTMLElement>('kpiAvgTicketDelta'),
  kpiItalianShare: getEl<HTMLElement>('kpiItalianShare'),
  kpiItalianSub: getEl<HTMLElement>('kpiItalianSub'),
  kpiLeaderTitle: getEl<HTMLElement>('kpiLeaderTitle'),
  kpiLeaderSub: getEl<HTMLElement>('kpiLeaderSub'),
  podiumPosters: getOptionalEl<HTMLElement>('podiumPosters'),
  reportSentimentBadge: getEl<HTMLElement>('reportSentimentBadge'),
  reportDateBadge: getEl<HTMLElement>('reportDateBadge'),
  reportHeadline: getEl<HTMLElement>('reportSectionTitle'),
  editorialHero: getEl<HTMLElement>('editorialHero'),
  heroPulseLabel: getEl<HTMLElement>('heroPulseLabel'),
  heroPulseValue: getEl<HTMLElement>('heroPulseValue'),
  heroPulseDelta: getEl<HTMLElement>('heroPulseDelta'),
  heroPulseCaption: getEl<HTMLElement>('heroPulseCaption'),
  reportProse: getEl<HTMLElement>('reportProse'),
  insightsGrid: getEl<HTMLElement>('insightsGrid'),
  copyMdBtn: getEl<HTMLButtonElement>('copyMdBtn'),
  downloadMdBtn: getEl<HTMLButtonElement>('downloadMdBtn'),
  downloadCsvBtn: getEl<HTMLButtonElement>('downloadCsvBtn'),
  printReportBtn: getEl<HTMLButtonElement>('printReportBtn'),
  tableChapterIndex: getEl<HTMLElement>('tableChapterIndex'),
  topChartTitle: getEl<HTMLElement>('topChartTitle'),
  topChartMetricGroup: getEl<HTMLElement>('topChartMetricGroup'),
  dailyChartModeGroup: getEl<HTMLElement>('dailyChartModeGroup'),
  dailyModeMarketBtn: getEl<HTMLButtonElement>('dailyModeMarketBtn'),
  dailyChartTitle: getEl<HTMLElement>('dailyChartTitle'),
  dailyChartSub: getEl<HTMLElement>('dailyChartSub'),
  topFilmsCanvas: getEl<HTMLCanvasElement>('topFilmsChart'),
  dailyTrendCanvas: getEl<HTMLCanvasElement>('dailyTrendChart'),
  distributorsCanvas: getEl<HTMLCanvasElement>('distributorsChart'),
  countriesCanvas: getEl<HTMLCanvasElement>('countriesChart'),
  searchInput: getEl<HTMLInputElement>('searchInput'),
  countryFilterGroup: getEl<HTMLElement>('countryFilterGroup'),
  sortSelect: getEl<HTMLSelectElement>('sortSelect'),
  filmsTableBody: getEl<HTMLTableSectionElement>('filmsTableBody'),
  drawerBackdrop: getEl<HTMLElement>('drawerBackdrop'),
  filmDrawer: getEl<HTMLElement>('filmDrawer'),
  drawerWash: getEl<HTMLElement>('drawerWash'),
  drawerPosterWrap: getEl<HTMLElement>('drawerPosterWrap'),
  drawerPosterSwitch: getOptionalEl<HTMLElement>('drawerPosterSwitch'),
  drawerPalette: getEl<HTMLElement>('drawerPalette'),
  closeDrawerBtn: getEl<HTMLButtonElement>('closeDrawerBtn'),
  drawerBadges: getEl<HTMLElement>('drawerBadges'),
  drawerTitle: getEl<HTMLElement>('drawerTitle'),
  drawerMeta: getEl<HTMLElement>('drawerMeta'),
  drawerKpis: getEl<HTMLElement>('drawerKpis'),
  drawerVerdict: getEl<HTMLElement>('drawerVerdict'),
  drawerActions: getOptionalEl<HTMLElement>('drawerActions'),
  drawerChartBox: getOptionalEl<HTMLElement>('drawerChartBox'),
  drawerChartTitle: getEl<HTMLElement>('drawerChartTitle'),
  drawerFilmCanvas: getEl<HTMLCanvasElement>('drawerFilmChart'),
  toast: getEl<HTMLElement>('toast')
};

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(msg: string): void {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2600);
}

function getMonogram(title = ''): string {
  const words = String(title).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'BO';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function isDarkTheme(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

function getPaletteInk(palette: ColorPalette | null | undefined): string | undefined {
  if (isDarkTheme()) {
    return palette?.lightAccent || palette?.primary;
  }
  return palette?.inkAccent || palette?.primary;
}

function syncThemeToggleUi(): void {
  if (!els.themeToggleBtn) return;
  const dark = isDarkTheme();
  els.themeToggleBtn.setAttribute('aria-pressed', dark ? 'true' : 'false');
  els.themeToggleBtn.setAttribute(
    'aria-label',
    dark ? 'Attiva modalità chiara' : 'Attiva modalità scura'
  );
  const label = els.themeToggleBtn.querySelector('.theme-toggle-label');
  if (label) {
    label.textContent = dark ? 'Chiaro' : 'Scuro';
  }
}

function applyTheme(theme: 'dark' | 'light', { persist = false }: { persist?: boolean } = {}): void {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = normalized;
  if (persist) {
    try {
      window.localStorage.setItem('bo_theme', normalized);
    } catch {
      // Ignore storage errors
    }
  }
  syncThemeToggleUi();
  if (state.analysis) {
    renderCharts();
  }
  if (state.selectedFilmId !== null && (state.analysis || state.selectedArchiveFilm)) {
    const film =
      state.selectedArchiveFilm ||
      state.analysis?.films.find((f) => f.progFilm === state.selectedFilmId);
    const palette =
      state.visuals.get(state.selectedFilmId)?.palette ||
      (film ? fallbackPaletteForTitle(film.titolo) : null);
    if (state.drawerHistory.length) {
      renderDrawerFilmChart(els.drawerFilmCanvas, state.drawerHistory, getPaletteInk(palette));
    }
  }
}

function applyAtmosphere(
  c1: string,
  c2: string,
  c3: string,
  { focused = false }: { focused?: boolean } = {}
): void {
  const root = document.documentElement.style;
  if (c1) root.setProperty('--wash-1', c1);
  if (c2) root.setProperty('--wash-2', c2);
  if (c3) root.setProperty('--wash-3', c3);
  document.body.classList.toggle('atmosphere-focused', Boolean(focused));
}

function updateDefaultAtmosphereFromTop3(): void {
  if (!state.analysis) return;
  const top3 = state.analysis.films.slice(0, 3);
  const p1 = top3[0] ? state.visuals.get(top3[0].progFilm)?.palette : undefined;
  const p2 = top3[1] ? state.visuals.get(top3[1].progFilm)?.palette : undefined;
  const p3 = top3[2] ? state.visuals.get(top3[2].progFilm)?.palette : undefined;

  const c1 = p1?.primary || state.defaultAtmosphere[0];
  const c2 = p2?.primary || p1?.secondary || state.defaultAtmosphere[1];
  const c3 = p3?.primary || p2?.secondary || p1?.secondary || state.defaultAtmosphere[2];

  state.defaultAtmosphere = [c1, c2, c3];
  if (state.selectedFilmId === null) {
    applyAtmosphere(c1, c2, c3, { focused: false });
  }
}

function getMymoviesFallbackUrls(rawUrl: string, preferThumb = false): string[] {
  if (!rawUrl) return [];
  const clean = String(rawUrl).replace(/%2F/gi, '/');
  const m = clean.match(/^(https:\/\/pad\.mymovies\.it\/filmclub\/[^?#]+)\/[^/?#]+(\?.*)?$/i);
  if (!m) return [clean];
  const base = m[1];
  const qs = m[2] || '';
  return [
    ...new Set(
      preferThumb
        ? [`${base}/mini.jpg${qs}`, `${base}/imm.jpg${qs}`, `${base}/locandina.jpg${qs}`, `${base}/imm2.jpg${qs}`]
        : [`${base}/imm.jpg${qs}`, `${base}/locandina.jpg${qs}`, `${base}/mini.jpg${qs}`, `${base}/imm2.jpg${qs}`]
    )
  ];
}

function attachPosterFallback(
  img: HTMLImageElement,
  fallbacks: string | string[] | undefined,
  onExhausted?: () => void
): void {
  const queue = (Array.isArray(fallbacks) ? fallbacks : fallbacks ? [fallbacks] : []).filter(
    (u) => u && u !== img.src
  );
  let idx = 0;
  img.addEventListener('error', () => {
    while (idx < queue.length) {
      const next = queue[idx];
      idx += 1;
      if (next && next !== img.src) {
        img.src = next;
        return;
      }
    }
    if (onExhausted) onExhausted();
  });
}

function showMonogramInContainer(container: HTMLElement | null, className: string, title: string): void {
  if (!container) return;
  container.innerHTML = '';
  const mono = document.createElement('span');
  mono.className = className;
  mono.textContent = getMonogram(title);
  container.appendChild(mono);
}

function getFilmKeyForVisual(film: VisualFilmInput): number | string {
  return film.progFilm ?? film.slug ?? film.titolo;
}

function renderPodiumPosters(): void {
  if (!state.analysis || !els.podiumPosters) return;
  const top3 = state.analysis.films.slice(0, 3);
  els.podiumPosters.innerHTML = '';

  for (const f of top3) {
    const visual = state.visuals.get(f.progFilm);
    const palette = visual?.palette || fallbackPaletteForTitle(f.titolo);

    const card = document.createElement('article');
    card.className = 'podium-card';
    card.tabIndex = 0;
    card.style.setProperty('--card-primary', palette.primary);
    card.style.setProperty('--card-secondary', palette.secondary);
    card.style.setProperty('--card-ink', palette.inkAccent);
    card.style.setProperty('--card-ink-dark', palette.lightAccent || palette.primary);
    card.addEventListener('click', () => openDrawer(f.progFilm));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDrawer(f.progFilm);
      }
    });
    const focusPodium = () => {
      const p = state.visuals.get(f.progFilm)?.palette || palette;
      applyAtmosphere(p.primary, p.secondary, p.primary, { focused: true });
    };
    const blurPodium = () => {
      if (state.selectedFilmId === null) {
        applyAtmosphere(...state.defaultAtmosphere, { focused: false });
      }
    };
    card.addEventListener('mouseenter', focusPodium);
    card.addEventListener('focus', focusPodium);
    card.addEventListener('mouseleave', blurPodium);
    card.addEventListener('blur', blurPodium);

    const box = document.createElement('div');
    box.className = 'podium-poster-box';
    if (visual?.posterUrl) {
      const img = document.createElement('img');
      img.className = 'podium-poster';
      img.src = visual.posterUrl;
      img.alt = `Locandina ${f.titolo}`;
      img.loading = 'eager';
      attachPosterFallback(
        img,
        visual.fallbackUrls?.length ? visual.fallbackUrls : visual.fallbackPosterUrl,
        () => showMonogramInContainer(box, 'poster-monogram', f.titolo)
      );
      box.appendChild(img);
    } else {
      const mono = document.createElement('span');
      mono.className = 'poster-monogram';
      mono.textContent = getMonogram(f.titolo);
      box.appendChild(mono);
    }

    const info = document.createElement('div');
    info.className = 'podium-info';

    const rankRow = document.createElement('div');
    rankRow.className = 'podium-rank-row';

    const rank = document.createElement('span');
    rank.className = 'podium-rank';
    rank.textContent = `#${f.pos}`;

    const swatches = document.createElement('span');
    swatches.className = 'podium-swatches';
    swatches.innerHTML = `
      <span class="swatch-dot" style="background:${palette.primary}" title="${palette.primary}"></span>
      <span class="swatch-dot" style="background:${palette.secondary}" title="${palette.secondary}"></span>
    `;
    rankRow.append(rank, swatches);

    const title = document.createElement('h3');
    title.className = 'podium-title';
    title.textContent = f.titolo;

    const meta = document.createElement('span');
    meta.className = 'podium-meta';
    meta.textContent = `${formatEur(f.incasso, true)} • ${formatInt(f.presenze)} pres.`;

    info.append(rankRow, title, meta);
    card.append(box, info);
    els.podiumPosters.appendChild(card);
  }
}

function updateRowVisual(film: VisualFilmInput, visual: FilmVisual): void {
  const key = String(getFilmKeyForVisual(film));
  const containers = [els.filmsTableBody, els.archiveTableBody].filter(
    (el): el is HTMLTableSectionElement => el !== null
  );
  for (const container of containers) {
    const thumbBox = container.querySelector<HTMLElement>(`[data-film-thumb="${CSS.escape(key)}"]`);
    if (thumbBox) {
      thumbBox.innerHTML = '';
      if (visual.thumbUrl) {
        const img = document.createElement('img');
        img.className = 'film-poster-thumb';
        img.src = visual.thumbUrl;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        attachPosterFallback(
          img,
          visual.thumbFallbackUrls?.length
            ? visual.thumbFallbackUrls
            : visual.fallbackUrls?.length
              ? visual.fallbackUrls
              : visual.fallbackPosterUrl,
          () => showMonogramInContainer(thumbBox, 'film-thumb-mono', film.titolo)
        );
        thumbBox.appendChild(img);
      } else {
        const mono = document.createElement('span');
        mono.className = 'film-thumb-mono';
        mono.textContent = getMonogram(film.titolo);
        thumbBox.appendChild(mono);
      }
    }
    const rowEl = container.querySelector<HTMLTableRowElement>(`tr[data-film-id="${CSS.escape(key)}"]`);
    if (rowEl && visual.palette) {
      if (visual.palette.primary) rowEl.style.setProperty('--row-color', visual.palette.primary);
      if (visual.palette.secondary) rowEl.style.setProperty('--row-secondary', visual.palette.secondary);
      if (visual.palette.inkAccent) rowEl.style.setProperty('--row-ink', visual.palette.inkAccent);
      if (visual.palette.lightAccent || visual.palette.primary) {
        rowEl.style.setProperty('--row-ink-dark', visual.palette.lightAccent || visual.palette.primary);
      }
    }
  }
}

function hydrateVisuals(films: AnalyzedFilm[]): void {
  if (state.visualController) {
    state.visualController.abort();
  }
  const controller = new AbortController();
  state.visualController = controller;
  const targets = films.slice(0, 20);

  resolveFilmsVisuals(targets, {
    concurrency: 6,
    paletteLimit: 3,
    signal: controller.signal,
    onUpdate: (film, visual) => {
      const key = getFilmKeyForVisual(film);
      state.visuals.set(key, visual);
      updateRowVisual(film, visual);
      const isTop3 = state.analysis?.films.slice(0, 3).some((t) => t.progFilm === film.progFilm);
      if (isTop3) {
        renderPodiumPosters();
        updateDefaultAtmosphereFromTop3();
      }
      if (state.selectedFilmId === key) {
        const p = applyDrawerVisual(film, visual);
        renderDrawerFilmChart(els.drawerFilmCanvas, state.drawerHistory, getPaletteInk(p));
      }
    }
  });
}

function setLoading(active: boolean): void {
  if (active) {
    els.loadingBar.classList.remove('done');
    els.loadingBar.classList.add('active');
  } else {
    els.loadingBar.classList.remove('active');
    els.loadingBar.classList.add('done');
    setTimeout(() => els.loadingBar.classList.remove('done'), 250);
  }
}

function syncUrl(): void {
  const url = new URL(window.location.href);
  if (state.viewMode === 'top50') {
    url.searchParams.set('view', 'top50');
    if (state.activeWeekendId) url.searchParams.set('weekend', state.activeWeekendId);
    url.searchParams.delete('from');
    url.searchParams.delete('to');
    url.searchParams.delete('q');
    url.searchParams.delete('cat');
    url.searchParams.delete('src');
  } else if (state.viewMode === 'archive') {
    url.searchParams.set('view', 'archive');
    url.searchParams.delete('weekend');
    url.searchParams.delete('from');
    url.searchParams.delete('to');
    if (state.archiveSource === 'mymovies') {
      url.searchParams.set('src', 'mymovies');
    } else {
      url.searchParams.delete('src');
    }
    const q = state.archiveQuery.trim();
    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');
    if (state.archiveCategory && state.archiveCategory !== 'ALL') {
      url.searchParams.set('cat', state.archiveCategory);
    } else {
      url.searchParams.delete('cat');
    }
  } else {
    url.searchParams.delete('view');
    url.searchParams.delete('weekend');
    url.searchParams.delete('q');
    url.searchParams.delete('cat');
    url.searchParams.delete('src');
    if (state.from) url.searchParams.set('from', state.from);
    if (state.to) url.searchParams.set('to', state.to);
  }
  window.history.replaceState({}, '', url);
}

function updateModeUi(): void {
  const isTop50 = state.viewMode === 'top50';
  const isArchive = state.viewMode === 'archive';
  const isTop10 = !isTop50 && !isArchive;
  document.body.classList.toggle('mode-top50', isTop50);
  document.body.classList.toggle('mode-archive', isArchive);
  if (!isTop10) {
    document.body.classList.remove('mode-long-period');
  }

  for (const btn of els.modeBtns) {
    const active = btn.dataset.view === state.viewMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  }

  els.top10Controls.classList.toggle('hidden', !isTop10);
  if (els.dayStripSection) {
    els.dayStripSection.classList.toggle('hidden', !isTop10);
  }
  els.top50Controls.classList.toggle('hidden', !isTop50);
  if (!isTop50 && els.top50MissingNotice) {
    els.top50MissingNotice.classList.add('hidden');
  }
  if (els.archiveControls) {
    els.archiveControls.classList.toggle('hidden', !isArchive);
  }
  if (els.archiveContent) {
    els.archiveContent.classList.toggle('hidden', !isArchive);
  }
  if (isArchive) {
    els.dashboardContent.classList.add('hidden');
  } else {
    disconnectArchivePosterObserver();
  }

  els.heroPulseLabel.textContent = isTop50 ? 'INCASSO TOP 50' : 'INCASSO TOP 10';
  els.kpiIncassoLabel.textContent = isTop50 ? 'Incasso Top 50' : 'Incasso Top 10';
  els.tableChapterIndex.textContent = isTop50
    ? '02 / CLASSIFICA TOP 50 WEEKEND'
    : '02 / CLASSIFICA TOP 10';
  els.topChartTitle.textContent = isTop50 ? 'Primi 10 della Top 50' : 'Confronto Top 10';
  els.dailyModeMarketBtn.textContent = isTop50 ? 'Totale Top 50' : 'Totale Top 10';

  if (!isTop50 && state.topChartMetric === 'avgPerCinema') {
    state.topChartMetric = 'incasso';
    for (const b of els.topChartMetricGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', (b as HTMLElement).dataset.metric === 'incasso');
    }
  }
  if (!isTop50 && (state.sortKey.startsWith('avgPerCinema') || state.sortKey.startsWith('cinemas'))) {
    state.sortKey = 'pos:asc';
    els.sortSelect.value = 'pos:asc';
  }
}

function updateActivePresetButtons(): void {
  for (const btn of els.presetBtns) {
    btn.classList.toggle('active', btn.dataset.preset === state.activePreset);
  }
}

function renderTop50WeekendButtons(): void {
  els.top50WeekendList.innerHTML = '';
  const gaps = state.top50Gaps?.internalGapAfterIds || new Set<string>();
  for (const item of state.top50Index) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-btn ${item.id === state.activeWeekendId ? 'active' : ''}`;
    btn.dataset.weekend = item.id;
    btn.textContent = `${formatItalianDayShort(item.from)}–${formatItalianDayShort(item.to)}`;
    btn.addEventListener('click', () => loadTop50Weekend(item.id));
    els.top50WeekendList.appendChild(btn);

    if (gaps.has(item.id)) {
      const gapMark = document.createElement('span');
      gapMark.className = 'weekend-gap';
      gapMark.title = 'Settimana intermedia non pubblicata';
      gapMark.textContent = '···';
      els.top50WeekendList.appendChild(gapMark);
    }
  }
}

function computePresetRange(preset: string, anchorDate: string): PresetRangeResult {
  if (preset === 'latest-day') {
    return { from: anchorDate, to: anchorDate, orderByPresenze: false };
  }
  if (preset === 'current-week') {
    return { ...getCurrentWeekRange(anchorDate), orderByPresenze: false };
  }
  if (preset === 'last-weekend') {
    return { ...getLastWeekendRange(anchorDate), orderByPresenze: false };
  }
  if (preset === 'season') {
    const cfg = state.config;
    if (cfg && cfg.currentSeasonDateFrom && cfg.currentSeasonDateTo) {
      const clampedTo =
        anchorDate && cfg.currentSeasonDateTo > anchorDate
          ? anchorDate
          : cfg.currentSeasonDateTo;
      const compareTo =
        clampedTo !== cfg.currentSeasonDateTo
          ? shiftYearIso(clampedTo, -1)
          : cfg.previousSeasonDateTo || shiftYearIso(clampedTo, -1);
      return {
        from: cfg.currentSeasonDateFrom,
        to: clampedTo,
        orderByPresenze: true,
        compareFrom: cfg.previousSeasonDateFrom || shiftYearIso(cfg.currentSeasonDateFrom, -1),
        compareTo
      };
    }
    const seasonStart = `${anchorDate.slice(0, 4)}-11-01`;
    return {
      from: seasonStart,
      to: anchorDate,
      orderByPresenze: true,
      compareFrom: shiftYearIso(seasonStart, -1),
      compareTo: shiftYearIso(anchorDate, -1)
    };
  }
  if (preset === 'year') {
    const yr = getCurrentYearRange(anchorDate);
    return {
      ...yr,
      orderByPresenze: false,
      compareFrom: shiftYearIso(yr.from, -1),
      compareTo: shiftYearIso(yr.to, -1)
    };
  }
  return { from: addDays(anchorDate, -6), to: anchorDate, orderByPresenze: false };
}

function formatDeltaHtml(pctValue: number | null | undefined, suffix = 'vs periodo prec.'): string {
  if (pctValue === null || pctValue === undefined) {
    return `<span>Nessun confronto disponibile</span>`;
  }
  const cls = pctValue >= 0 ? 'delta-pos' : 'delta-neg';
  return `<span class="${cls}">${formatSignedPct(pctValue)}</span> <span>${suffix}</span>`;
}

function renderKpis(analysis: BoxOfficeAnalysis): void {
  const { meta, kpis, italianShare, highlights } = analysis;
  const isTop50 = meta.mode === 'top50';
  const suffix = isTop50
    ? state.prevIsNonConsecutive
      ? 'vs ult. disp.'
      : 'vs weekend prec.'
    : 'vs periodo prec.';

  els.kpiIncasso.textContent = formatEur(kpis.totalIncasso, true);
  els.kpiIncassoDelta.innerHTML = formatDeltaHtml(kpis.incassoDeltaPct, suffix);

  els.kpiPresenze.textContent = formatInt(kpis.totalPresenze);
  els.kpiPresenzeDelta.innerHTML = formatDeltaHtml(kpis.presenzeDeltaPct, suffix);

  els.kpiAvgTicket.textContent = formatEur(kpis.avgTicket);
  if (kpis.avgTicketDeltaEur !== null) {
    const cls = kpis.avgTicketDeltaEur >= 0 ? 'delta-pos' : 'delta-neg';
    els.kpiAvgTicketDelta.innerHTML = `<span class="${cls}">${formatSignedEur(kpis.avgTicketDeltaEur)}</span> <span>${suffix}</span>`;
  } else {
    els.kpiAvgTicketDelta.textContent = isTop50 ? 'Media ponderata Top 50' : 'Media ponderata Top 10';
  }

  els.kpiItalianShare.textContent = formatPct(italianShare.incassoPct);
  els.kpiItalianSub.textContent = `${italianShare.filmCount} film (ITA + COP) • ${formatEur(italianShare.incasso, true)}`;

  if (highlights.leaderByPresenze) {
    const l = highlights.leaderByPresenze;
    els.kpiLeaderTitle.textContent = l.titolo;
    if (highlights.splitLeaders && highlights.leaderByIncasso) {
      els.kpiLeaderSub.textContent = `#1 presenze (${formatInt(l.presenze)}) • #1 incassi: ${highlights.leaderByIncasso.titolo}`;
    } else if (isTop50 && l.cinemas > 0) {
      els.kpiLeaderSub.textContent = `${formatPct(l.incassoShare)} degli incassi • ${formatInt(l.cinemas)} sale`;
    } else {
      els.kpiLeaderSub.textContent = `${formatPct(l.incassoShare)} degli incassi • ${formatEur(l.incasso, true)}`;
    }
  }
}

function formatCompactPulseEur(value: number): string {
  const n = Number(value) || 0;
  if (n >= 1000000) {
    return `${(n / 1000000).toFixed(2).replace('.', ',')} M€`;
  }
  if (n >= 10000) {
    return `${Math.round(n / 1000)}k €`;
  }
  return formatEur(n, true);
}

function renderReport(analysis: BoxOfficeAnalysis, report: BoxOfficeReport): void {
  const { meta, kpis } = analysis;
  els.reportSentimentBadge.textContent = report.sentiment.label;
  els.reportSentimentBadge.className = `sentiment-tag badge-${report.sentiment.tone}`;
  els.reportDateBadge.textContent = formatItalianRange(meta.from, meta.to);
  els.reportHeadline.textContent = report.headline;

  let mood = 'stable';
  if (meta.hasPrevious && kpis.incassoDeltaPct !== null) {
    if (kpis.incassoDeltaPct >= 5) mood = 'expanding';
    else if (kpis.incassoDeltaPct <= -5) mood = 'contracting';
  }
  els.editorialHero.dataset.mood = mood;

  els.heroPulseValue.textContent = formatCompactPulseEur(kpis.totalIncasso);
  if (meta.hasPrevious && kpis.incassoDeltaPct !== null && meta.prevFrom && meta.prevTo) {
    els.heroPulseDelta.textContent = formatSignedPct(kpis.incassoDeltaPct);
    els.heroPulseDelta.className = `hero-pulse-delta mono ${kpis.incassoDeltaPct >= 0 ? 'positive' : 'negative'}`;
    els.heroPulseCaption.textContent = `vs ${formatItalianRange(meta.prevFrom, meta.prevTo)}`;
  } else {
    els.heroPulseDelta.textContent = 'Stabile';
    els.heroPulseDelta.className = 'hero-pulse-delta mono neutral';
    els.heroPulseCaption.textContent = `${formatInt(kpis.totalPresenze)} presenze`;
  }

  els.reportProse.innerHTML = '';
  for (const p of report.executiveParagraphs) {
    const node = document.createElement('p');
    node.textContent = p;
    els.reportProse.appendChild(node);
  }

  els.insightsGrid.innerHTML = '';
  for (const item of report.insights) {
    const card = document.createElement('article');
    card.className = 'insight-card';

    const top = document.createElement('div');
    top.className = 'insight-top';

    const cat = document.createElement('span');
    cat.className = 'insight-cat';
    cat.textContent = item.category;

    const metric = document.createElement('span');
    metric.className = 'insight-metric';
    metric.textContent = item.metric;

    top.append(cat, metric);

    const title = document.createElement('h3');
    title.className = 'insight-title';
    title.textContent = item.title;

    const body = document.createElement('p');
    body.className = 'insight-body';
    body.textContent = item.body;

    card.append(top, title, body);
    els.insightsGrid.appendChild(card);
  }
}

function renderCharts(): void {
  if (!state.analysis) return;
  const isTop50 = state.analysis.meta.mode === 'top50';
  renderTopFilmsChart(els.topFilmsCanvas, state.analysis.films, state.topChartMetric);

  if (isTop50) {
    els.dailyChartTitle.textContent = 'Andamento Weekend Top 50';
    els.dailyChartSub.textContent = `Confronto tra i ${state.trendSeries.length} fine settimana archiviati`;
  } else if (state.trendIsTrailing) {
    els.dailyChartTitle.textContent = 'Andamento Ultimi 7 Giorni';
    els.dailyChartSub.textContent = 'Serie giornaliera conclusa alla data selezionata';
  } else {
    els.dailyChartTitle.textContent = 'Andamento Giornaliero';
    els.dailyChartSub.textContent = `Incassi e presenze nel periodo (${state.trendSeries.length} giorni)`;
  }

  renderDailyTrendChart(
    els.dailyTrendCanvas,
    state.trendSeries,
    state.analysis.films,
    state.dailyChartMode
  );
  renderDistributorsChart(els.distributorsCanvas, state.analysis.byDistributor);
  renderCountriesChart(els.countriesCanvas, state.analysis.byCountry);
}

function getFilteredSortedFilms(): AnalyzedFilm[] {
  if (!state.analysis) return [];
  const q = state.searchQuery.trim().toLowerCase();

  let list = state.analysis.films.filter((f) => {
    if (state.countryFilter === 'ITA' && f.nazione !== 'ITA' && f.nazione !== 'COP') return false;
    if (state.countryFilter === 'USA' && f.nazione !== 'USA') return false;
    if (state.countryFilter === 'OTHER' && ['ITA', 'COP', 'USA'].includes(f.nazione)) return false;
    if (q) {
      return (
        f.titolo.toLowerCase().includes(q) ||
        f.distribuzione.toLowerCase().includes(q) ||
        f.nazione.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const [key, dir] = state.sortKey.split(':');
  const mult = dir === 'asc' ? 1 : -1;
  list = [...list].sort((a, b) => {
    switch (key) {
      case 'releaseIso':
        return a.releaseIso.localeCompare(b.releaseIso) * mult;
      case 'incasso':
        return (a.incasso - b.incasso) * mult;
      case 'presenze':
        return (a.presenze - b.presenze) * mult;
      case 'avgPerCinema':
        return (a.avgPerCinema - b.avgPerCinema) * mult;
      case 'cinemas':
        return (a.cinemas - b.cinemas) * mult;
      case 'avgTicket':
        return (a.avgTicket - b.avgTicket) * mult;
      case 'allIncasso':
        return (a.allIncasso - b.allIncasso) * mult;
      case 'pos':
      default:
        return (a.pos - b.pos) * mult;
    }
  });
  return list;
}

function renderTable(): void {
  if (!state.analysis) return;
  const isTop50 = state.analysis.meta.mode === 'top50';
  const isLongPeriod = Boolean(state.analysis.meta.isLongPeriod);
  document.body.classList.toggle('mode-long-period', isLongPeriod);
  const rows = getFilteredSortedFilms();
  els.filmsTableBody.innerHTML = '';

  if (!rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = isTop50 ? 12 : isLongPeriod ? 8 : 10;
    td.style.textAlign = 'center';
    td.style.padding = '24px';
    td.style.color = 'var(--ink-muted)';
    td.textContent = 'Nessun film corrisponde ai filtri selezionati.';
    tr.appendChild(td);
    els.filmsTableBody.appendChild(tr);
    return;
  }

  const maxIncasso = Math.max(...state.analysis.films.map((x) => x.incasso), 1);

  for (const f of rows) {
    const ratio = Math.max(0, Math.min(1, f.incasso / maxIncasso));
    const dynWght = Math.round(300 + ratio * 480);
    const dynWghtDark = Math.round(260 + ratio * 440);
    const dynWdth = Math.round(75 + ratio * 25);
    const dynOpsz = Math.round(18 + ratio * 66);
    const dynSize = `${(0.94 + ratio * 0.28).toFixed(3)}rem`;

    const tr = document.createElement('tr');
    tr.tabIndex = 0;
    tr.dataset.filmId = String(f.progFilm);
    const existingVisual = state.visuals.get(f.progFilm);
    const rowPalette = existingVisual?.palette || fallbackPaletteForTitle(f.titolo);
    tr.style.setProperty('--row-color', rowPalette.primary);
    tr.style.setProperty('--row-secondary', rowPalette.secondary);
    tr.style.setProperty('--row-ink', rowPalette.inkAccent);
    tr.style.setProperty('--row-ink-dark', rowPalette.lightAccent || rowPalette.primary);

    tr.addEventListener('click', () => openDrawer(f.progFilm));
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDrawer(f.progFilm);
      }
    });
    const focusRow = () => {
      const p = state.visuals.get(f.progFilm)?.palette || rowPalette;
      applyAtmosphere(p.primary, p.secondary, p.primary, { focused: true });
    };
    const blurRow = () => {
      if (state.selectedFilmId === null) {
        applyAtmosphere(...state.defaultAtmosphere, { focused: false });
      }
    };
    tr.addEventListener('mouseenter', focusRow);
    tr.addEventListener('focus', focusRow);
    tr.addEventListener('mouseleave', blurRow);
    tr.addEventListener('blur', blurRow);

    // 1. Rank
    const tdPos = document.createElement('td');
    tdPos.className = 'num';
    const rankPill = document.createElement('span');
    rankPill.className = `rank-pill ${f.pos === 1 ? 'rank-1' : ''}`;
    rankPill.textContent = String(f.pos);
    tdPos.appendChild(rankPill);

    // 2. Rank variation
    const tdVar = document.createElement('td');
    tdVar.className = 'center col-period-compare';
    if (f.isNewEntry) {
      tdVar.innerHTML = `<span class="badge badge-cyan">NEW</span>`;
    } else if (f.rankDelta !== null && f.rankDelta > 0) {
      tdVar.innerHTML = `<span class="var-up">▲${f.rankDelta}</span>`;
    } else if (f.rankDelta !== null && f.rankDelta < 0) {
      tdVar.innerHTML = `<span class="var-down">▼${Math.abs(f.rankDelta)}</span>`;
    } else if (f.rankDelta === 0) {
      tdVar.innerHTML = `<span class="var-eq">=</span>`;
    } else {
      tdVar.innerHTML = `<span class="var-eq">—</span>`;
    }

    // 3. Poster thumb + Title + Dist + Tag
    const tdFilm = document.createElement('td');
    const rowWrap = document.createElement('div');
    rowWrap.className = 'film-row-wrap';

    const thumbBox = document.createElement('div');
    thumbBox.className = 'film-thumb-box';
    thumbBox.dataset.filmThumb = String(f.progFilm);
    const rowThumbCandidates = existingVisual?.thumbUrl
      ? [
          existingVisual.thumbUrl,
          ...(existingVisual.thumbFallbackUrls?.length
            ? existingVisual.thumbFallbackUrls
            : existingVisual.fallbackUrls?.length
              ? existingVisual.fallbackUrls
              : existingVisual.fallbackPosterUrl
                ? [existingVisual.fallbackPosterUrl]
                : [])
        ]
      : getItalianPosterCandidatesSync(f)?.thumbUrls || [];
    if (rowThumbCandidates.length) {
      const img = document.createElement('img');
      img.className = 'film-poster-thumb';
      img.src = rowThumbCandidates[0];
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      attachPosterFallback(img, rowThumbCandidates.slice(1), () =>
        showMonogramInContainer(thumbBox, 'film-thumb-mono', f.titolo)
      );
      thumbBox.appendChild(img);
    } else {
      const mono = document.createElement('span');
      mono.className = 'film-thumb-mono';
      mono.textContent = getMonogram(f.titolo);
      thumbBox.appendChild(mono);
    }

    const filmCell = document.createElement('div');
    filmCell.className = 'film-cell';

    const titleRow = document.createElement('div');
    titleRow.className = 'film-title-row';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'film-title';
    titleSpan.textContent = f.titolo;
    titleSpan.style.setProperty('--film-wght', String(dynWght));
    titleSpan.style.setProperty('--film-wght-dark', String(dynWghtDark));
    titleSpan.style.setProperty('--film-wdth', String(dynWdth));
    titleSpan.style.setProperty('--film-opsz', String(dynOpsz));
    titleSpan.style.setProperty('--film-size', dynSize);

    titleRow.append(titleSpan);
    if (f.statusTag && f.statusTone) {
      const statusBadge = document.createElement('span');
      statusBadge.className = `badge badge-${f.statusTone}`;
      statusBadge.textContent = f.statusTag;
      titleRow.append(statusBadge);
    }

    const distSpan = document.createElement('span');
    distSpan.className = 'film-dist';
    distSpan.textContent = f.distribuzione;

    filmCell.append(titleRow, distSpan);
    rowWrap.append(thumbBox, filmCell);
    tdFilm.appendChild(rowWrap);

    // 4. Country
    const tdNat = document.createElement('td');
    tdNat.className = 'center';
    const chip = document.createElement('span');
    chip.className = 'country-chip';
    chip.textContent = f.nazione;
    chip.title = f.countryLabel;
    tdNat.appendChild(chip);

    // 5. Release date
    const tdRelease = document.createElement('td');
    if (f.isPreview) {
      tdRelease.innerHTML = `<span>${f.releaseIso ? formatItalianDate(f.releaseIso) : 'Anteprima'}</span><br><small style="color:var(--violet-ink)">Anteprima</small>`;
    } else if (f.releaseIso) {
      const weekLabel = f.weeksLabel
        ? `Sett. ${f.weeksLabel}`
        : f.weeksInTheaters
          ? `Sett. ${f.weeksInTheaters}`
          : '';
      tdRelease.innerHTML = `<span>${formatItalianDate(f.releaseIso)}</span><br><small style="color:var(--ink-muted)">${weekLabel}</small>`;
    } else {
      tdRelease.textContent = '—';
    }

    // 5b. Top 50 Screens + Avg per cinema
    const tdCinemas = document.createElement('td');
    tdCinemas.className = 'num col-top50-only';
    tdCinemas.textContent = f.cinemas ? formatInt(f.cinemas) : '—';

    const tdAvgCinema = document.createElement('td');
    tdAvgCinema.className = 'num col-top50-only';
    tdAvgCinema.textContent = f.avgPerCinema ? formatEur(f.avgPerCinema, true) : '—';

    // 6. Period incasso
    const tdInc = document.createElement('td');
    tdInc.className = 'num';
    tdInc.innerHTML = `<strong>${formatEur(f.incasso, isTop50)}</strong>`;

    // 7. Delta %
    const tdDelta = document.createElement('td');
    tdDelta.className = 'num col-period-compare';
    if (f.incassoDeltaPct === null) {
      tdDelta.innerHTML = `<span style="color:var(--ink-muted)">—</span>`;
    } else {
      const cls = f.incassoDeltaPct >= 0 ? 'delta-pos' : 'delta-neg';
      tdDelta.innerHTML = `<span class="${cls}">${formatSignedPct(f.incassoDeltaPct)}</span>`;
    }

    // 8. Presenze
    const tdPres = document.createElement('td');
    tdPres.className = 'num';
    tdPres.textContent = formatInt(f.presenze);

    // 9. Avg ticket
    const tdAvg = document.createElement('td');
    tdAvg.className = 'num';
    tdAvg.textContent = formatEur(f.avgTicket);

    // 10. All time cumulative
    const tdAll = document.createElement('td');
    tdAll.className = 'num';
    tdAll.innerHTML = `<div>${formatEur(f.allIncasso, isTop50)}</div><small style="color:var(--ink-muted)">${formatInt(f.allPresenze)} pres.</small>`;

    tr.append(
      tdPos,
      tdVar,
      tdFilm,
      tdNat,
      tdRelease,
      tdCinemas,
      tdAvgCinema,
      tdInc,
      tdDelta,
      tdPres,
      tdAvg,
      tdAll
    );
    els.filmsTableBody.appendChild(tr);
  }
}

function applyDrawerVisual(film: VisualFilmInput, visual: FilmVisual | undefined): ColorPalette {
  const palette = visual?.palette || fallbackPaletteForTitle(film.titolo);
  els.filmDrawer.style.setProperty('--drawer-c1', palette.primary);
  els.filmDrawer.style.setProperty('--drawer-c2', palette.secondary);
  els.filmDrawer.style.setProperty('--drawer-ink', palette.inkAccent);
  els.filmDrawer.style.setProperty('--drawer-ink-dark', palette.lightAccent || palette.primary);
  applyAtmosphere(palette.primary, palette.secondary, palette.primary, { focused: true });

  const itUrl = visual?.itPosterUrl || '';
  const imdbUrl = visual?.imdbPosterUrl || '';
  const hasBoth = Boolean(itUrl && imdbUrl && itUrl !== imdbUrl);

  let activeUrl = visual?.posterUrl || '';
  let activeFallbacks = visual?.fallbackUrls?.length
    ? visual.fallbackUrls
    : visual?.fallbackPosterUrl
      ? [visual.fallbackPosterUrl]
      : [];
  if (hasBoth) {
    if (state.drawerPosterPref === 'imdb') {
      activeUrl = imdbUrl;
      activeFallbacks = [];
    } else {
      activeUrl = itUrl;
      activeFallbacks = visual?.fallbackUrls?.length
        ? visual.fallbackUrls
        : getMymoviesFallbackUrls(itUrl);
    }
  } else if (itUrl) {
    activeUrl = itUrl;
    activeFallbacks = visual?.fallbackUrls?.length
      ? visual.fallbackUrls
      : getMymoviesFallbackUrls(itUrl);
  } else if (imdbUrl) {
    activeUrl = imdbUrl;
    activeFallbacks = [];
  }

  els.drawerPosterWrap.innerHTML = '';
  if (activeUrl) {
    const img = document.createElement('img');
    img.className = 'drawer-poster-img';
    img.src = activeUrl;
    img.alt = `Locandina ${film.titolo}`;
    attachPosterFallback(img, activeFallbacks, () =>
      showMonogramInContainer(els.drawerPosterWrap, 'poster-monogram', film.titolo)
    );
    els.drawerPosterWrap.appendChild(img);
  } else {
    const mono = document.createElement('span');
    mono.className = 'poster-monogram';
    mono.textContent = getMonogram(film.titolo);
    els.drawerPosterWrap.appendChild(mono);
  }

  if (els.drawerPosterSwitch) {
    els.drawerPosterSwitch.innerHTML = '';
    if (hasBoth) {
      const currentPref = state.drawerPosterPref === 'imdb' ? 'imdb' : 'it';
      const btnIt = document.createElement('button');
      btnIt.type = 'button';
      btnIt.className = `poster-switch-btn ${currentPref === 'it' ? 'active' : ''}`;
      btnIt.textContent = 'IT';
      btnIt.title = 'Locandina italiana (MYmovies)';
      btnIt.addEventListener('click', () => {
        state.drawerPosterPref = 'it';
        applyDrawerVisual(film, visual);
      });

      const btnImdb = document.createElement('button');
      btnImdb.type = 'button';
      btnImdb.className = `poster-switch-btn ${currentPref === 'imdb' ? 'active' : ''}`;
      btnImdb.textContent = 'IMDb';
      btnImdb.title = 'Locandina internazionale (IMDb)';
      btnImdb.addEventListener('click', () => {
        state.drawerPosterPref = 'imdb';
        applyDrawerVisual(film, visual);
      });

      els.drawerPosterSwitch.append(btnIt, btnImdb);
      els.drawerPosterSwitch.classList.remove('hidden');
    } else if (itUrl) {
      const tag = document.createElement('span');
      tag.className = 'poster-origin-badge';
      tag.textContent = 'Locandina IT';
      els.drawerPosterSwitch.appendChild(tag);
      els.drawerPosterSwitch.classList.remove('hidden');
    } else {
      els.drawerPosterSwitch.classList.add('hidden');
    }
  }

  els.drawerPalette.innerHTML = `
    <span class="drawer-swatch">
      <span class="drawer-swatch-chip" style="background:${palette.primary}"></span>
      ${palette.primary.toUpperCase()}
    </span>
    <span class="drawer-swatch">
      <span class="drawer-swatch-chip" style="background:${palette.secondary}"></span>
      ${palette.secondary.toUpperCase()}
    </span>
  `;

  return palette;
}

function hydrateDrawerVisualWithBothPosters(film: VisualFilmInput): ColorPalette {
  const key = getFilmKeyForVisual(film);
  const existing = state.visuals.get(key);
  const initialPalette = applyDrawerVisual(film, existing);
  if (!existing || (existing.itPosterUrl && !existing.imdbChecked)) {
    resolveFilmVisual(film, { includeImdbIfItalian: true })
      .then((visual) => {
        state.visuals.set(key, visual);
        updateRowVisual(film, visual);
        if (state.selectedFilmId === key) {
          const p = applyDrawerVisual(film, visual);
          if (state.drawerHistory.length) {
            renderDrawerFilmChart(els.drawerFilmCanvas, state.drawerHistory, getPaletteInk(p));
          }
          if (visual.regia && els.drawerMeta && !els.drawerMeta.textContent?.includes('Regia:')) {
            els.drawerMeta.textContent += ` • Regia: ${visual.regia}`;
          }
          if (
            visual.mymoviesUrl &&
            els.drawerActions &&
            !els.drawerActions.querySelector('[data-mymovies-link]')
          ) {
            const mmLink = document.createElement('a');
            mmLink.dataset.mymoviesLink = '1';
            mmLink.className = 'action-link';
            mmLink.href = visual.mymoviesUrl;
            mmLink.target = '_blank';
            mmLink.rel = 'noopener noreferrer';
            mmLink.textContent = 'Scheda MYmovies ↗';
            els.drawerActions.appendChild(mmLink);
            els.drawerActions.classList.remove('hidden');
          }
        }
      })
      .catch(() => {});
  }
  return initialPalette;
}

function openDrawer(progFilm: number): void {
  if (!state.analysis) return;
  const film = state.analysis.films.find((f) => f.progFilm === progFilm);
  if (!film) return;
  const isTop50 = state.analysis.meta.mode === 'top50';
  if (state.drawerController) {
    state.drawerController.abort();
    state.drawerController = null;
  }
  state.selectedArchiveFilm = null;
  state.selectedFilmId = progFilm;
  state.drawerPosterPref = 'auto';
  if (els.drawerActions) {
    els.drawerActions.innerHTML = '';
    els.drawerActions.classList.add('hidden');
  }
  if (els.drawerChartBox) {
    els.drawerChartBox.classList.remove('hidden');
  }

  const existingVisual = state.visuals.get(progFilm);
  const initialPalette = hydrateDrawerVisualWithBothPosters(film);

  const statusBadgeHtml =
    film.statusTag && film.statusTone
      ? `<span class="badge badge-${film.statusTone}">${film.statusTag}</span>`
      : '';
  els.drawerBadges.innerHTML = `
    <span class="badge badge-gold">#${film.pos} in classifica</span>
    ${statusBadgeHtml}
    <span class="country-chip">${film.nazione}</span>
  `;
  els.drawerTitle.textContent = film.titolo;
  const regiaSuffix = existingVisual?.regia ? ` • Regia: ${existingVisual.regia}` : '';
  els.drawerMeta.textContent = `${film.distribuzione} • Prima programmazione: ${film.releaseIso ? formatItalianDate(film.releaseIso) : 'n.d.'}${regiaSuffix}`;

  if (existingVisual?.mymoviesUrl && els.drawerActions) {
    const mmLink = document.createElement('a');
    mmLink.dataset.mymoviesLink = '1';
    mmLink.className = 'action-link';
    mmLink.href = existingVisual.mymoviesUrl;
    mmLink.target = '_blank';
    mmLink.rel = 'noopener noreferrer';
    mmLink.textContent = 'Scheda MYmovies ↗';
    els.drawerActions.appendChild(mmLink);
    els.drawerActions.classList.remove('hidden');
  }

  const screenKpis = isTop50
    ? `
      <div class="drawer-kpi">
        <span>Sale</span>
        <strong>${formatInt(film.cinemas)}</strong>
      </div>
      <div class="drawer-kpi">
        <span>Media per sala</span>
        <strong>${formatEur(film.avgPerCinema, true)}</strong>
      </div>
    `
    : '';

  els.drawerKpis.innerHTML = `
    <div class="drawer-kpi">
      <span>Incasso periodo</span>
      <strong>${formatEur(film.incasso, isTop50)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Presenze periodo</span>
      <strong>${formatInt(film.presenze)}</strong>
    </div>
    ${screenKpis}
    <div class="drawer-kpi">
      <span>Biglietto medio</span>
      <strong>${formatEur(film.avgTicket)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Quota classifica</span>
      <strong>${formatPct(film.incassoShare)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Cumulativo totale</span>
      <strong>${formatEur(film.allIncasso, isTop50)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Presenze totali</span>
      <strong>${formatInt(film.allPresenze)}</strong>
    </div>
  `;

  const deltaTxt =
    film.incassoDeltaPct !== null
      ? ` Variazione sul periodo precedente: ${formatSignedPct(film.incassoDeltaPct)}.`
      : '';
  els.drawerVerdict.textContent = `${film.verdict}${deltaTxt} Il periodo rappresenta il ${formatPct(film.periodShareOfCumulative)} dell'incasso complessivo finora registrato.`;

  els.drawerChartTitle.textContent = isTop50
    ? 'Andamento nei weekend archiviati'
    : 'Andamento giornaliero nel periodo';

  const history: FilmDailyHistoryPoint[] = state.trendSeries
    .filter((point) => !point.missing)
    .map((point) => {
      const match = point.items.find(
        (d) => d.progFilm === film.progFilm || d.titolo === film.titolo
      );
      return {
        date: point.date,
        label: point.label,
        incasso: match ? match.incasso : 0,
        presenze: match ? match.presenze : 0,
        pos: match ? match.pos : null
      };
    });

  state.drawerHistory = history;
  els.drawerBackdrop.classList.remove('hidden');
  els.filmDrawer.classList.remove('hidden');
  renderDrawerFilmChart(els.drawerFilmCanvas, history, getPaletteInk(initialPalette));
}

function closeDrawer(): void {
  if (state.drawerController) {
    state.drawerController.abort();
    state.drawerController = null;
  }
  state.selectedFilmId = null;
  state.selectedArchiveFilm = null;
  state.drawerHistory = [];
  if (els.drawerActions) {
    els.drawerActions.innerHTML = '';
    els.drawerActions.classList.add('hidden');
  }
  els.drawerBackdrop.classList.add('hidden');
  els.filmDrawer.classList.add('hidden');
  applyAtmosphere(...state.defaultAtmosphere, { focused: false });
}

function getCategoryDisplayLabel(cat: string): string {
  return cat === '__NONE__' ? 'Senza categoria' : cat;
}

function getActiveArchiveCollection(): {
  films: (ArchiveFilm | MymoviesFilm)[];
  years: string[];
  categories: ArchiveCategory[];
} {
  if (state.archiveSource === 'mymovies') {
    return {
      films: state.mymoviesFilms,
      years: state.mymoviesYears,
      categories: state.mymoviesCategories
    };
  }
  return {
    films: state.archiveFilms,
    years: state.archiveYears,
    categories: state.archiveCategories
  };
}

function renderArchiveCategoryBar(): void {
  if (!els.archiveCategoryBar) return;
  els.archiveCategoryBar.innerHTML = '';
  const { films, categories } = getActiveArchiveCollection();

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `cat-chip ${state.archiveCategory === 'ALL' ? 'active' : ''}`;
  allBtn.innerHTML = `<span>Tutte</span><span class="cat-chip-count">${formatInt(films.length)}</span>`;
  allBtn.addEventListener('click', () => {
    state.archiveCategory = 'ALL';
    state.archiveLimit = 100;
    syncUrl();
    renderArchiveCategoryBar();
    renderArchiveView();
  });
  els.archiveCategoryBar.appendChild(allBtn);

  for (const item of categories) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-chip ${state.archiveCategory === item.name ? 'active' : ''}`;
    btn.dataset.category = item.name;
    const labelSpan = document.createElement('span');
    labelSpan.textContent = getCategoryDisplayLabel(item.name);
    const countSpan = document.createElement('span');
    countSpan.className = 'cat-chip-count';
    countSpan.textContent = formatInt(item.count);
    btn.append(labelSpan, countSpan);
    btn.addEventListener('click', () => {
      state.archiveCategory = item.name;
      state.archiveLimit = 100;
      syncUrl();
      renderArchiveCategoryBar();
      renderArchiveView();
    });
    els.archiveCategoryBar.appendChild(btn);
  }
}

function syncArchiveSourceControls(): void {
  const isMm = state.archiveSource === 'mymovies';
  if (els.archiveSourceGroup) {
    for (const b of els.archiveSourceGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', (b as HTMLElement).dataset.source === state.archiveSource);
    }
  }
  if (els.archiveSearchInput) {
    els.archiveSearchInput.placeholder = isMm
      ? 'Cerca su MYmovies Top 20 dal 2006 (titolo, regista, genere)...'
      : 'Cerca tra tutti i film dal 1994 (es. Madoka, Gladiatore, 01 Distribution)...';
  }
  if (els.archiveCountryFilterGroup) {
    els.archiveCountryFilterGroup.classList.toggle('hidden', isMm);
  }

  const { years } = getActiveArchiveCollection();
  if (els.archiveYearSelect) {
    els.archiveYearSelect.innerHTML = '<option value="ALL">Tutti gli anni</option>';
    for (const y of years) {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      els.archiveYearSelect.appendChild(opt);
    }
    if (!years.includes(state.archiveYear)) {
      state.archiveYear = 'ALL';
    }
    els.archiveYearSelect.value = state.archiveYear;
  }

  if (els.archiveTableHeadRow) {
    els.archiveTableHeadRow.innerHTML = isMm
      ? `
        <th class="num">#</th>
        <th>Film &amp; Regia</th>
        <th class="center">Naz.</th>
        <th class="center">Anno</th>
        <th class="center">Picco</th>
        <th class="num">Sett. Top 20</th>
        <th class="num">Miglior weekend</th>
        <th class="num">Incasso totale</th>
      `
      : `
        <th class="num">#</th>
        <th>Film &amp; Distribuzione</th>
        <th class="center">Naz.</th>
        <th>Uscita</th>
        <th class="center">Picco</th>
        <th class="num">Gg Top 10</th>
        <th class="num">Miglior giorno</th>
        <th class="num">Presenze totali</th>
        <th class="num">Incasso totale</th>
      `;
  }
}

function sortReleaseIso(a: string, b: string, mult: number): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b) * mult;
}

function getFilteredCinetelFilms(): ArchiveFilm[] {
  const qNorm = normalizeSearchText(state.archiveQuery);
  const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];

  const list = state.archiveFilms.filter((f) => {
    if (state.archiveCountry === 'ITA' && f.nazione !== 'ITA' && f.nazione !== 'COP') return false;
    if (state.archiveCountry === 'USA' && f.nazione !== 'USA') return false;
    if (state.archiveCountry === 'OTHER' && ['ITA', 'COP', 'USA'].includes(f.nazione)) return false;
    if (state.archiveYear !== 'ALL' && f.releaseYear !== state.archiveYear) return false;
    if (state.archiveCategory === '__NONE__') {
      if (f.genres.length > 0) return false;
    } else if (state.archiveCategory !== 'ALL') {
      if (!f.genres.includes(state.archiveCategory)) return false;
    }
    if (tokens.length) {
      return tokens.every((t) => f.searchText.includes(t));
    }
    return true;
  });

  const [key, dir] = state.archiveSort.split(':');
  const mult = dir === 'asc' ? 1 : -1;

  return [...list].sort((a, b) => {
    switch (key) {
      case 'titolo':
        return a.titolo.localeCompare(b.titolo, 'it') * mult;
      case 'releaseIso':
        return sortReleaseIso(a.releaseIso, b.releaseIso, mult);
      case 'allPresenze':
        return (a.allPresenze - b.allPresenze) * mult;
      case 'bestDayIncasso':
        return (a.bestDayIncasso - b.bestDayIncasso) * mult;
      case 'daysInTop10':
        return (a.daysInTop10 - b.daysInTop10) * mult;
      case 'avgTicket':
        return (a.avgTicket - b.avgTicket) * mult;
      case 'allIncasso':
      default:
        return (a.allIncasso - b.allIncasso) * mult;
    }
  });
}

function getFilteredMymoviesFilms(): MymoviesFilm[] {
  const qNorm = normalizeSearchText(state.archiveQuery);
  const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];

  const list = state.mymoviesFilms.filter((f) => {
    if (state.archiveYear !== 'ALL' && f.releaseYear !== state.archiveYear) return false;
    if (state.archiveCategory === '__NONE__') {
      if (f.genres.length > 0) return false;
    } else if (state.archiveCategory !== 'ALL') {
      if (!f.genres.includes(state.archiveCategory)) return false;
    }
    if (tokens.length) {
      return tokens.every((t) => f.searchText.includes(t));
    }
    return true;
  });

  const [key, dir] = state.archiveSort.split(':');
  const mult = dir === 'asc' ? 1 : -1;

  return [...list].sort((a, b) => {
    switch (key) {
      case 'titolo':
        return a.titolo.localeCompare(b.titolo, 'it') * mult;
      case 'releaseIso':
        return sortReleaseIso(a.releaseIso, b.releaseIso, mult);
      case 'bestDayIncasso':
        return (a.bestWeekendIncasso - b.bestWeekendIncasso) * mult;
      case 'daysInTop10':
        return (a.weeksInTop20 - b.weeksInTop20) * mult;
      case 'allPresenze':
      case 'avgTicket':
      case 'allIncasso':
      default:
        return (a.allIncasso - b.allIncasso) * mult;
    }
  });
}

function disconnectArchivePosterObserver(): void {
  if (state.archivePosterObserver) {
    state.archivePosterObserver.disconnect();
    state.archivePosterObserver = null;
  }
}

function hydrateArchiveRowsOnScroll(pendingByKey: Map<string, ArchiveFilm>): void {
  disconnectArchivePosterObserver();
  if (state.archiveHydrateTimer) {
    clearTimeout(state.archiveHydrateTimer);
  }
  if (!pendingByKey.size || !els.archiveTableBody) return;

  if (state.visualController) {
    state.visualController.abort();
  }
  const controller = new AbortController();
  state.visualController = controller;

  const queue: ArchiveFilm[] = [];
  let activeWorkers = 0;
  const maxWorkers = 6;

  const pump = (): void => {
    while (activeWorkers < maxWorkers && queue.length > 0 && !controller.signal.aborted) {
      const film = queue.shift();
      if (!film) break;
      activeWorkers += 1;
      resolveFilmVisual(film, { signal: controller.signal, skipPalette: true })
        .then((visual) => {
          if (controller.signal.aborted) return;
          const key = getFilmKeyForVisual(film);
          state.visuals.set(key, visual);
          updateRowVisual(film, visual);
          if (state.selectedFilmId === key && state.selectedArchiveFilm) {
            const p = applyDrawerVisual(film, visual);
            if (state.drawerHistory.length) {
              renderDrawerFilmChart(els.drawerFilmCanvas, state.drawerHistory, getPaletteInk(p));
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          activeWorkers -= 1;
          pump();
        });
    }
  };

  if (typeof IntersectionObserver !== 'undefined') {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const key = (entry.target as HTMLElement).dataset.filmId;
          observer.unobserve(entry.target);
          if (!key) continue;
          const film = pendingByKey.get(key);
          if (!film) continue;
          pendingByKey.delete(key);
          queue.push(film);
        }
        pump();
      },
      { rootMargin: '500px 0px' }
    );
    state.archivePosterObserver = observer;

    for (const key of pendingByKey.keys()) {
      const row = els.archiveTableBody.querySelector(`tr[data-film-id="${CSS.escape(key)}"]`);
      if (row) observer.observe(row);
    }
  } else {
    for (const film of [...pendingByKey.values()].slice(0, 30)) {
      queue.push(film);
    }
    pump();
  }
}

function renderArchiveView(): void {
  const isMm = state.archiveSource === 'mymovies';
  const archiveTableBody = els.archiveTableBody;
  if ((isMm ? !state.mymoviesLoaded : !state.archiveLoaded) || !archiveTableBody) return;

  const totalCount = isMm ? state.mymoviesFilms.length : state.archiveFilms.length;
  const cinetelFiltered = isMm ? [] : getFilteredCinetelFilms();
  const mymoviesFiltered = isMm ? getFilteredMymoviesFilms() : [];
  state.archiveFilteredCinetel = cinetelFiltered;
  state.archiveFilteredMymovies = mymoviesFiltered;

  const filtered: (ArchiveFilm | MymoviesFilm)[] = isMm ? mymoviesFiltered : cinetelFiltered;

  const hasQuery = Boolean(state.archiveQuery.trim());
  const hasCategory = state.archiveCategory !== 'ALL';
  const hasFilters =
    hasQuery ||
    hasCategory ||
    (!isMm && state.archiveCountry !== 'ALL') ||
    state.archiveYear !== 'ALL';

  if (els.archiveSearchClearBtn) {
    els.archiveSearchClearBtn.classList.toggle('hidden', !hasQuery);
  }
  if (els.archiveResetFiltersBtn) {
    els.archiveResetFiltersBtn.classList.toggle('hidden', !hasFilters);
  }

  const catLabel = hasCategory ? getCategoryDisplayLabel(state.archiveCategory) : '';
  const baseTitle = isMm ? 'MYmovies Top 20 Italia (2006–oggi)' : 'Tutti i film dal 1994';
  if (hasQuery && hasCategory) {
    els.archiveHeadline.textContent = `Risultati per “${state.archiveQuery.trim()}” in ${catLabel}`;
  } else if (hasQuery) {
    els.archiveHeadline.textContent = `Risultati per “${state.archiveQuery.trim()}”`;
  } else if (hasCategory && state.archiveYear !== 'ALL') {
    els.archiveHeadline.textContent = `${catLabel} • ${state.archiveYear}`;
  } else if (hasCategory) {
    els.archiveHeadline.textContent = `${isMm ? 'MYmovies' : 'Archivio'} • ${catLabel}`;
  } else if (state.archiveYear !== 'ALL') {
    els.archiveHeadline.textContent = `${isMm ? 'MYmovies Top 20' : 'Archivio film'} del ${state.archiveYear}`;
  } else {
    els.archiveHeadline.textContent = baseTitle;
  }

  els.archiveSubtitle.textContent = isMm
    ? 'Storico completo dei weekend Top 20 Italia di MYmovies con locandine ufficiali italiane, registi e generi.'
    : 'Incassi cumulativi aggiornati anche per i titoli usciti dalla Top 10 giornaliera.';

  const totalIncasso = filtered.reduce((s, f) => s + f.allIncasso, 0);
  const leader = filtered.length
    ? filtered.reduce((best, f) => (f.allIncasso > best.allIncasso ? f : best), filtered[0])
    : null;

  els.archiveKpiCount.textContent = formatInt(filtered.length);
  els.archiveKpiCountSub.textContent = `su ${formatInt(totalCount)} in archivio`;
  els.archiveKpiIncasso.textContent = formatCompactPulseEur(totalIncasso);
  els.archiveKpiIncassoSub.textContent =
    filtered.length === totalCount ? 'Totale intero archivio' : 'Somma risultati filtrati';

  if (isMm) {
    const totalWeeks = mymoviesFiltered.reduce((s, f) => s + (f.weeksInTop20 || 0), 0);
    els.archiveKpiPresenze.textContent = formatInt(totalWeeks);
    els.archiveKpiPresenzeSub.textContent = 'Presenze settimanali in Top 20';
  } else {
    const totalPresenze = cinetelFiltered.reduce((s, f) => s + f.allPresenze, 0);
    els.archiveKpiPresenze.textContent = formatInt(totalPresenze);
    els.archiveKpiPresenzeSub.textContent =
      totalPresenze > 0 ? `Biglietto medio: ${formatEur(totalIncasso / totalPresenze)}` : '—';
  }

  if (leader) {
    els.archiveKpiLeader.textContent = leader.titolo;
    els.archiveKpiLeaderSub.textContent = `${formatCompactPulseEur(leader.allIncasso)} • ${leader.releaseYear || 'n.d.'}`;
  } else {
    els.archiveKpiLeader.textContent = '—';
    els.archiveKpiLeaderSub.textContent = 'Nessun risultato';
  }

  archiveTableBody.innerHTML = '';

  if (!filtered.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = isMm ? 8 : 9;
    td.style.textAlign = 'center';
    td.style.padding = '28px';
    td.style.color = 'var(--ink-muted)';
    td.textContent = 'Nessun film trovato nell’archivio con questi filtri.';
    tr.appendChild(td);
    archiveTableBody.appendChild(tr);
    els.archiveLoadMoreWrap.classList.add('hidden');
    return;
  }

  const visible = filtered.slice(0, state.archiveLimit);
  const maxIncasso = Math.max(...visible.map((x) => x.allIncasso), 1);
  const pendingPosterLookups = new Map<string, ArchiveFilm>();

  visible.forEach((f, idx) => {
    const filmKey = getFilmKeyForVisual(f);
    const ratio = Math.max(0, Math.min(1, f.allIncasso / maxIncasso));
    const dynWght = Math.round(320 + ratio * 440);
    const dynWghtDark = Math.round(280 + ratio * 400);
    const dynWdth = Math.round(78 + ratio * 22);
    const dynOpsz = Math.round(18 + ratio * 62);
    const dynSize = `${(0.94 + ratio * 0.24).toFixed(3)}rem`;

    const tr = document.createElement('tr');
    tr.tabIndex = 0;
    tr.dataset.filmId = String(filmKey);
    const existingVisual = state.visuals.get(filmKey);
    const rowPalette = existingVisual?.palette || fallbackPaletteForTitle(f.titolo);
    tr.style.setProperty('--row-color', rowPalette.primary);
    tr.style.setProperty('--row-secondary', rowPalette.secondary);
    tr.style.setProperty('--row-ink', rowPalette.inkAccent);
    tr.style.setProperty('--row-ink-dark', rowPalette.lightAccent || rowPalette.primary);

    const openFn = () =>
      'progFilm' in f ? openArchiveDrawer(f) : openMymoviesDrawer(f);
    tr.addEventListener('click', openFn);
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openFn();
      }
    });
    const focusRow = () => {
      const p = state.visuals.get(filmKey)?.palette || rowPalette;
      applyAtmosphere(p.primary, p.secondary, p.primary, { focused: true });
    };
    const blurRow = () => {
      if (state.selectedFilmId === null) {
        applyAtmosphere(...state.defaultAtmosphere, { focused: false });
      }
    };
    tr.addEventListener('mouseenter', focusRow);
    tr.addEventListener('focus', focusRow);
    tr.addEventListener('mouseleave', blurRow);
    tr.addEventListener('blur', blurRow);

    const tdRank = document.createElement('td');
    tdRank.className = 'num';
    tdRank.innerHTML = `<span class="rank-pill ${idx === 0 ? 'rank-1' : ''}">${idx + 1}</span>`;

    const tdFilm = document.createElement('td');
    const rowWrap = document.createElement('div');
    rowWrap.className = 'film-row-wrap';

    const thumbBox = document.createElement('div');
    thumbBox.className = 'film-thumb-box';
    thumbBox.dataset.filmThumb = String(filmKey);
    const itSync = existingVisual?.thumbUrl ? null : getItalianPosterCandidatesSync(f);
    const mmPosterUrl = !('progFilm' in f) && f.posterUrl ? f.posterUrl : '';
    const thumbCandidates = existingVisual?.thumbUrl
      ? [
          existingVisual.thumbUrl,
          ...(existingVisual.thumbFallbackUrls?.length
            ? existingVisual.thumbFallbackUrls
            : existingVisual.fallbackUrls?.length
              ? existingVisual.fallbackUrls
              : existingVisual.fallbackPosterUrl
                ? [existingVisual.fallbackPosterUrl]
                : [])
        ]
      : itSync?.thumbUrls || (mmPosterUrl ? getMymoviesFallbackUrls(mmPosterUrl, true) : []);
    if (thumbCandidates.length) {
      const img = document.createElement('img');
      img.className = 'film-poster-thumb';
      img.src = thumbCandidates[0];
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      attachPosterFallback(img, thumbCandidates.slice(1), () =>
        showMonogramInContainer(thumbBox, 'film-thumb-mono', f.titolo)
      );
      thumbBox.appendChild(img);
    } else {
      const mono = document.createElement('span');
      mono.className = 'film-thumb-mono';
      mono.textContent = getMonogram(f.titolo);
      thumbBox.appendChild(mono);
      if (!existingVisual && 'progFilm' in f) {
        pendingPosterLookups.set(String(filmKey), f);
      }
    }

    const filmCell = document.createElement('div');
    filmCell.className = 'film-cell';

    const titleRow = document.createElement('div');
    titleRow.className = 'film-title-row';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'film-title';
    titleSpan.textContent = f.titolo;
    titleSpan.style.setProperty('--film-wght', String(dynWght));
    titleSpan.style.setProperty('--film-wght-dark', String(dynWghtDark));
    titleSpan.style.setProperty('--film-wdth', String(dynWdth));
    titleSpan.style.setProperty('--film-opsz', String(dynOpsz));
    titleSpan.style.setProperty('--film-size', dynSize);
    titleRow.appendChild(titleSpan);

    const distSpan = document.createElement('span');
    distSpan.className = 'film-dist';
    distSpan.textContent = 'progFilm' in f
      ? `${f.distribuzione} • #${f.progFilm}`
      : f.regia || 'Regia non indicata';

    filmCell.append(titleRow, distSpan);
    if (Array.isArray(f.genres) && f.genres.length) {
      const genresRow = document.createElement('div');
      genresRow.className = 'film-genres-inline';
      for (const g of f.genres.slice(0, 3)) {
        const tag = document.createElement('span');
        tag.className = 'genre-mini-tag';
        tag.textContent = g;
        genresRow.appendChild(tag);
      }
      filmCell.appendChild(genresRow);
    }
    rowWrap.append(thumbBox, filmCell);
    tdFilm.appendChild(rowWrap);

    const tdNat = document.createElement('td');
    tdNat.className = 'center';
    tdNat.innerHTML = `<span class="country-chip">${f.nazione || '—'}</span>`;

    const tdRelease = document.createElement('td');
    if (isMm) {
      tdRelease.className = 'center';
      tdRelease.textContent = f.releaseYear || '—';
    } else {
      tdRelease.textContent = f.releaseIso ? formatItalianDate(f.releaseIso) : '—';
    }

    const tdPeak = document.createElement('td');
    tdPeak.className = 'center';
    tdPeak.innerHTML = f.peakPos
      ? `<span class="rank-pill ${f.peakPos === 1 ? 'rank-1' : ''}">#${f.peakPos}</span>`
      : '—';

    if (!('progFilm' in f)) {
      const tdWeeks = document.createElement('td');
      tdWeeks.className = 'num';
      tdWeeks.textContent = f.weeksInTop20 ? formatInt(f.weeksInTop20) : '—';

      const tdBest = document.createElement('td');
      tdBest.className = 'num';
      tdBest.innerHTML = f.bestWeekendIncasso
        ? `<div>${formatEur(f.bestWeekendIncasso, true)}</div><small style="color:var(--ink-muted)">${f.bestWeekendDate ? formatItalianDate(f.bestWeekendDate) : ''}</small>`
        : '—';

      const tdInc = document.createElement('td');
      tdInc.className = 'num';
      tdInc.innerHTML = `<strong>${formatEur(f.allIncasso, true)}</strong>`;

      tr.append(tdRank, tdFilm, tdNat, tdRelease, tdPeak, tdWeeks, tdBest, tdInc);
    } else {
      const tdDays = document.createElement('td');
      tdDays.className = 'num';
      tdDays.textContent = f.daysInTop10 ? formatInt(f.daysInTop10) : '—';

      const tdBest = document.createElement('td');
      tdBest.className = 'num';
      tdBest.innerHTML = f.bestDayIncasso
        ? `<div>${formatEur(f.bestDayIncasso, true)}</div><small style="color:var(--ink-muted)">${f.bestDayDate ? formatItalianDate(f.bestDayDate) : ''}</small>`
        : '—';

      const tdPres = document.createElement('td');
      tdPres.className = 'num';
      tdPres.textContent = formatInt(f.allPresenze);

      const tdInc = document.createElement('td');
      tdInc.className = 'num';
      tdInc.innerHTML = `<strong>${formatEur(f.allIncasso, false)}</strong>`;

      tr.append(tdRank, tdFilm, tdNat, tdRelease, tdPeak, tdDays, tdBest, tdPres, tdInc);
    }

    archiveTableBody.appendChild(tr);
  });

  const remaining = filtered.length - visible.length;
  if (remaining > 0) {
    const nextBatch = Math.min(100, remaining);
    els.archiveLoadMoreBtn.textContent = `Mostra altri ${nextBatch} titoli (${formatInt(remaining)} rimanenti)`;
    els.archiveLoadMoreWrap.classList.remove('hidden');
  } else {
    els.archiveLoadMoreWrap.classList.add('hidden');
  }

  hydrateArchiveRowsOnScroll(pendingPosterLookups);
}

function openMymoviesDrawer(film: MymoviesFilm): void {
  if (state.drawerController) {
    state.drawerController.abort();
    state.drawerController = null;
  }
  state.selectedFilmId = film.slug;
  state.selectedArchiveFilm = film;
  state.drawerPosterPref = 'auto';
  state.drawerHistory = [];

  hydrateDrawerVisualWithBothPosters(film);

  els.drawerBadges.innerHTML = `
    <span class="badge badge-gold">Picco #${film.peakPos || '—'}</span>
    <span class="badge badge-neutral">${formatInt(film.weeksInTop20)} sett. in Top 20</span>
    ${film.nazione ? `<span class="country-chip">${film.nazione}</span>` : ''}
    ${film.genere ? `<span class="badge badge-neutral">${film.genere}</span>` : ''}
  `;
  els.drawerTitle.textContent = film.titolo;
  els.drawerMeta.textContent = `${film.regia ? `Regia: ${film.regia} • ` : ''}${film.anno || 'n.d.'}`;

  const span =
    film.firstWeekend && film.lastWeekend
      ? film.firstWeekend === film.lastWeekend
        ? formatItalianDate(film.firstWeekend)
        : `${formatItalianDate(film.firstWeekend)} – ${formatItalianDate(film.lastWeekend)}`
      : 'n.d.';

  els.drawerKpis.innerHTML = `
    <div class="drawer-kpi">
      <span>Incasso totale</span>
      <strong>${formatEur(film.allIncasso, true)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Miglior weekend</span>
      <strong>${film.bestWeekendIncasso > 0 ? formatEur(film.bestWeekendIncasso, true) : '—'}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Posizione massima</span>
      <strong>#${film.peakPos || '—'}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Settimane in Top 20</span>
      <strong>${formatInt(film.weeksInTop20)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Data miglior weekend</span>
      <strong>${film.bestWeekendDate ? formatItalianDate(film.bestWeekendDate) : '—'}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Periodo in Top 20</span>
      <strong>${span}</strong>
    </div>
  `;

  els.drawerVerdict.textContent = `Dati dalla classifica Top 20 Weekend Italia di MYmovies. Il miglior fine settimana registrato è ${formatEur(film.bestWeekendIncasso, true)} (${film.bestWeekendDate ? formatItalianDate(film.bestWeekendDate) : 'n.d.'}), con un totale cumulativo riportato di ${formatEur(film.allIncasso, true)}.`;

  if (els.drawerActions) {
    els.drawerActions.innerHTML = '';
    if (film.url) {
      const mmLink = document.createElement('a');
      mmLink.dataset.mymoviesLink = '1';
      mmLink.className = 'action-link';
      mmLink.href = film.url;
      mmLink.target = '_blank';
      mmLink.rel = 'noopener noreferrer';
      mmLink.textContent = 'Scheda MYmovies ↗';
      els.drawerActions.appendChild(mmLink);
      els.drawerActions.classList.remove('hidden');
    } else {
      els.drawerActions.classList.add('hidden');
    }
  }

  if (els.drawerChartBox) {
    els.drawerChartBox.classList.add('hidden');
  }

  els.drawerBackdrop.classList.remove('hidden');
  els.filmDrawer.classList.remove('hidden');
}

function openArchiveDrawer(film: ArchiveFilm): void {
  if (state.drawerController) {
    state.drawerController.abort();
    state.drawerController = null;
  }
  state.selectedFilmId = film.progFilm;
  state.selectedArchiveFilm = film;
  state.drawerPosterPref = 'auto';
  state.drawerHistory = [];

  const existingVisual = state.visuals.get(film.progFilm);
  const initialPalette = hydrateDrawerVisualWithBothPosters(film);

  const genreBadgesHtml = Array.isArray(film.genres)
    ? film.genres.map((g) => `<span class="badge badge-neutral">${g}</span>`).join('')
    : '';
  els.drawerBadges.innerHTML = `
    <span class="badge badge-gold">Picco #${film.peakPos || '—'}</span>
    <span class="badge badge-neutral">${formatInt(film.daysInTop10)} gg in Top 10</span>
    <span class="country-chip">${film.nazione}</span>
    ${genreBadgesHtml}
  `;
  els.drawerTitle.textContent = film.titolo;
  const regiaSuffix = existingVisual?.regia ? ` • Regia: ${existingVisual.regia}` : '';
  els.drawerMeta.textContent = `${film.distribuzione} • Prima programmazione: ${film.releaseIso ? formatItalianDate(film.releaseIso) : 'n.d.'} • ID #${film.progFilm}${regiaSuffix}`;

  const top10Span =
    film.firstTop10Date && film.lastTop10Date
      ? film.firstTop10Date === film.lastTop10Date
        ? formatItalianDate(film.firstTop10Date)
        : `${formatItalianDate(film.firstTop10Date)} – ${formatItalianDate(film.lastTop10Date)}`
      : 'n.d.';

  els.drawerKpis.innerHTML = `
    <div class="drawer-kpi">
      <span>Incasso totale</span>
      <strong>${formatEur(film.allIncasso, false)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Presenze totali</span>
      <strong>${formatInt(film.allPresenze)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Biglietto medio</span>
      <strong>${film.avgTicket > 0 ? formatEur(film.avgTicket) : '—'}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Miglior giorno</span>
      <strong>${film.bestDayIncasso > 0 ? formatEur(film.bestDayIncasso, true) : '—'}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Periodo in Top 10</span>
      <strong>${top10Span}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Data ancora / agg.</span>
      <strong>${film.anchorDate ? formatItalianDate(film.anchorDate) : '—'}</strong>
    </div>
  `;

  if (film.daysInTop10 === 1 && film.anchorDate) {
    els.drawerVerdict.textContent = `Entrato in Top 10 il ${formatItalianDate(film.anchorDate)} (#${film.peakPos}): il totale cumulativo (${formatEur(film.allIncasso, false)}) viene mantenuto aggiornato tramite questa data ancora anche dopo l’uscita dalla classifica. Ultimo controllo: ${film.lastCheckedDate ? formatItalianDate(film.lastCheckedDate) : 'n.d.'}.`;
  } else {
    els.drawerVerdict.textContent = `Il film ha raggiunto la posizione #${film.peakPos} restando in Top 10 per ${formatInt(film.daysInTop10)} giorni. Il miglior incasso giornaliero registrato in classifica è ${formatEur(film.bestDayIncasso, false)} (${film.bestDayDate ? formatItalianDate(film.bestDayDate) : 'n.d.'}). Ultimo controllo totale: ${film.lastCheckedDate ? formatItalianDate(film.lastCheckedDate) : 'n.d.'}.`;
  }

  if (els.drawerActions) {
    els.drawerActions.innerHTML = '';
    let hasActions = false;
    if (film.anchorDate) {
      const targetDate = film.anchorDate;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'action-link';
      btn.textContent = `Apri la classifica live del ${formatItalianDate(targetDate)} →`;
      btn.addEventListener('click', () => {
        closeDrawer();
        state.activePreset = '';
        updateActivePresetButtons();
        loadPeriod(targetDate, targetDate);
      });
      els.drawerActions.appendChild(btn);
      hasActions = true;
    }
    if (existingVisual?.mymoviesUrl) {
      const mmLink = document.createElement('a');
      mmLink.dataset.mymoviesLink = '1';
      mmLink.className = 'action-link';
      mmLink.href = existingVisual.mymoviesUrl;
      mmLink.target = '_blank';
      mmLink.rel = 'noopener noreferrer';
      mmLink.textContent = 'Scheda MYmovies ↗';
      els.drawerActions.appendChild(mmLink);
      hasActions = true;
    }
    if (film.imdbId) {
      const imdbLink = document.createElement('a');
      imdbLink.className = 'action-link';
      imdbLink.href = `https://www.imdb.com/title/${encodeURIComponent(film.imdbId)}/`;
      imdbLink.target = '_blank';
      imdbLink.rel = 'noopener noreferrer';
      imdbLink.textContent = 'Scheda IMDb ↗';
      els.drawerActions.appendChild(imdbLink);
      hasActions = true;
    }
    els.drawerActions.classList.toggle('hidden', !hasActions);
  }

  els.drawerBackdrop.classList.remove('hidden');
  els.filmDrawer.classList.remove('hidden');

  if (film.daysInTop10 >= 2 && film.firstTop10Date && film.lastTop10Date) {
    if (els.drawerChartBox) els.drawerChartBox.classList.remove('hidden');
    const totalSpan = diffDays(film.firstTop10Date, film.lastTop10Date);
    let winFrom = film.firstTop10Date;
    let winTo = film.lastTop10Date;
    if (totalSpan > 13) {
      const center = film.bestDayDate || film.firstTop10Date;
      winFrom = addDays(center, -6);
      winTo = addDays(center, 7);
      if (winFrom < film.firstTop10Date) {
        winFrom = film.firstTop10Date;
        winTo = addDays(winFrom, 13);
      }
      if (winTo > film.lastTop10Date) {
        winTo = film.lastTop10Date;
        winFrom = addDays(winTo, -13);
      }
    }

    els.drawerChartTitle.textContent = `Corsa in Top 10 (${formatItalianRange(winFrom, winTo)})`;
    const drawerCtrl = new AbortController();
    state.drawerController = drawerCtrl;

    const dates = enumerateDates(winFrom, winTo);
    fetchDailySeries(dates, { signal: drawerCtrl.signal, concurrency: 4 })
      .then((series) => {
        if (drawerCtrl.signal.aborted || state.selectedFilmId !== film.progFilm) return;
        const history: FilmDailyHistoryPoint[] = series.map((point) => {
          const match = point.items.find(
            (d) => d.progFilm === film.progFilm || d.titolo === film.titolo
          );
          return {
            date: point.date,
            label: formatItalianDayShort(point.date),
            incasso: match ? match.incasso : 0,
            presenze: match ? match.presenze : 0,
            pos: match ? match.pos : null
          };
        });
        state.drawerHistory = history;
        const pal = state.visuals.get(film.progFilm)?.palette || initialPalette;
        renderDrawerFilmChart(els.drawerFilmCanvas, history, getPaletteInk(pal));
      })
      .catch((err) => {
        if (isAbortError(err)) return;
        if (els.drawerChartBox) els.drawerChartBox.classList.add('hidden');
      });
  } else if (els.drawerChartBox) {
    els.drawerChartBox.classList.add('hidden');
  }
}

async function loadArchiveView({ focusSearch = false }: { focusSearch?: boolean } = {}): Promise<void> {
  if (state.controller) {
    state.controller.abort();
  }
  const controller = new AbortController();
  state.controller = controller;
  const { signal } = controller;

  closeDrawer();
  state.viewMode = 'archive';
  updateModeUi();
  hideBanner();
  syncUrl();

  const isMm = state.archiveSource === 'mymovies';

  if (isMm ? !state.mymoviesLoaded : !state.archiveLoaded) {
    setLoading(true);
    try {
      if (isMm) {
        const [{ films, meta, years, categories }] = await Promise.all([
          fetchMymoviesArchive({ signal }),
          preloadItalianPosterIndex()
        ]);
        if (signal.aborted) return;
        state.mymoviesFilms = films;
        state.mymoviesMeta = meta;
        state.mymoviesYears = years;
        state.mymoviesCategories = categories || [];
        state.mymoviesLoaded = true;
      } else {
        const [{ films, meta, years, categories }] = await Promise.all([
          fetchCinetelArchive({ signal }),
          preloadItalianPosterIndex()
        ]);
        if (signal.aborted) return;
        state.archiveFilms = films;
        state.archiveMeta = meta;
        state.archiveYears = years;
        state.archiveCategories = categories || [];
        state.archiveLoaded = true;
        if (els.archiveDownloadSqliteLink && meta?.releaseAssetUrl) {
          els.archiveDownloadSqliteLink.href = meta.releaseAssetUrl;
        }
      }
    } catch (err) {
      if (isAbortError(err)) return;
      showBanner({
        message: `Impossibile caricare l'archivio storico: ${errorMessage(err)}`,
        isError: true,
        actionLabel: 'Riprova',
        onAction: () => {
          void loadArchiveView({ focusSearch });
        }
      });
      setLoading(false);
      return;
    } finally {
      if (!signal.aborted) {
        setLoading(false);
      }
    }
  }

  syncArchiveSourceControls();
  renderArchiveCategoryBar();

  if (isMm) {
    const m = state.mymoviesMeta;
    if (m?.oldestSyncedWeekend && m?.latestSyncedWeekend) {
      els.periodMetaText.textContent = `MYmovies Top 20 • ${formatInt(state.mymoviesFilms.length)} film • ${formatItalianDate(m.oldestSyncedWeekend)} – ${formatItalianDate(m.latestSyncedWeekend)}`;
    } else {
      els.periodMetaText.textContent = `MYmovies Top 20 • ${formatInt(state.mymoviesFilms.length)} film`;
    }
  } else {
    const m = state.archiveMeta;
    if (m?.oldestSyncedDate && m?.latestSyncedDate) {
      els.periodMetaText.textContent = `${formatInt(state.archiveFilms.length)} film • ${formatItalianDate(m.oldestSyncedDate)} – ${formatItalianDate(m.latestSyncedDate)} • Storico completo`;
    } else {
      els.periodMetaText.textContent = `${formatInt(state.archiveFilms.length)} film in archivio`;
    }
  }

  renderArchiveView();

  if (focusSearch && els.archiveSearchInput) {
    setTimeout(() => els.archiveSearchInput?.focus(), 40);
  }
}

function showBanner({ message, isError = false, actionLabel, onAction }: BannerOptions): void {
  els.stateBanner.innerHTML = '';
  els.stateBanner.classList.remove('hidden', 'error');
  if (isError) els.stateBanner.classList.add('error');

  const p = document.createElement('div');
  p.textContent = message;
  els.stateBanner.appendChild(p);

  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = actionLabel;
    btn.addEventListener('click', onAction);
    els.stateBanner.appendChild(btn);
  }
}

function hideBanner(): void {
  els.stateBanner.classList.add('hidden');
}

function syncDateInputLimits(): void {
  if (!state.latestDate) return;
  els.fromDateInput.max = state.latestDate;
  els.toDateInput.max = state.latestDate;
}

function initDayStripRange(): void {
  if (!state.latestDate) return;
  state.dayStripEnd = state.latestDate;
  state.dayStripStart = addDays(state.latestDate, -44);
}

function updateDayStripNavState(): void {
  const track = els.dayStripTrack;
  if (!track || !els.dayStripPrevBtn || !els.dayStripNextBtn) return;
  const maxScrollLeft = Math.max(0, track.scrollWidth - track.clientWidth);
  els.dayStripPrevBtn.disabled = track.scrollLeft <= 2;
  els.dayStripNextBtn.disabled = maxScrollLeft <= 2 || track.scrollLeft >= maxScrollLeft - 2;
}

function updateDayStripSelection({
  scroll = false,
  behavior = 'smooth'
}: { scroll?: boolean; behavior?: ScrollBehavior } = {}): void {
  const track = els.dayStripTrack;
  if (!track) return;
  const isSingleDay = Boolean(state.from && state.to && state.from === state.to);
  const isRange = Boolean(state.from && state.to && state.from !== state.to);
  let focusChip: HTMLButtonElement | null = null;

  for (const chip of track.querySelectorAll<HTMLButtonElement>('.day-chip[data-date]')) {
    const date = chip.dataset.date || '';
    const isActive = isSingleDay && date === state.from;
    const inRange = isRange && date >= state.from && date <= state.to;
    const isEdge = inRange && (date === state.from || date === state.to);

    chip.classList.toggle('active', isActive);
    chip.classList.toggle('in-range', inRange);
    chip.classList.toggle('range-edge', isEdge);
    chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');

    if (isActive || (isRange && date === state.to)) {
      focusChip = chip;
    }
  }

  if (scroll) {
    if (behavior === 'auto' && state.to === state.latestDate) {
      const prevBehavior = track.style.scrollBehavior;
      track.style.scrollBehavior = 'auto';
      track.scrollLeft = track.scrollWidth;
      track.style.scrollBehavior = prevBehavior;
    } else if (focusChip) {
      focusChip.scrollIntoView({ behavior, inline: 'center', block: 'nearest' });
    } else if (behavior === 'auto') {
      const prevBehavior = track.style.scrollBehavior;
      track.style.scrollBehavior = 'auto';
      track.scrollLeft = track.scrollWidth;
      track.style.scrollBehavior = prevBehavior;
    }
  }

  updateDayStripNavState();
}

function renderDayStrip({
  scrollToActive = false,
  scrollBehavior = 'auto'
}: { scrollToActive?: boolean; scrollBehavior?: ScrollBehavior } = {}): void {
  const track = els.dayStripTrack;
  if (!track || !state.dayStripStart || !state.dayStripEnd) return;
  track.innerHTML = '';

  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'day-strip-more';
  moreBtn.title = 'Carica i 30 giorni precedenti';
  moreBtn.setAttribute('aria-label', 'Carica i 30 giorni precedenti');
  moreBtn.innerHTML = '<span>←</span><span>+30g</span>';
  moreBtn.addEventListener('click', () => {
    const prevWidth = track.scrollWidth;
    const prevLeft = track.scrollLeft;
    state.dayStripStart = addDays(state.dayStripStart, -30);
    renderDayStrip({ scrollToActive: false });
    const prevBehavior = track.style.scrollBehavior;
    track.style.scrollBehavior = 'auto';
    track.scrollLeft = prevLeft + (track.scrollWidth - prevWidth);
    track.style.scrollBehavior = prevBehavior;
    updateDayStripNavState();
  });
  track.appendChild(moreBtn);

  const dates = enumerateDates(state.dayStripStart, state.dayStripEnd);
  dates.forEach((date, index) => {
    const parts = getItalianDateParts(date);
    if (index === 0 || parts.day === 1) {
      const divider = document.createElement('span');
      divider.className = 'day-strip-month mono';
      divider.setAttribute('aria-hidden', 'true');
      const yearSuffix =
        index === 0 || parts.monthIndex === 0 ? ` '${String(parts.year).slice(-2)}` : '';
      divider.textContent = `${parts.monthShort.toUpperCase()}${yearSuffix}`;
      track.appendChild(divider);
    }

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'day-chip';
    if (parts.isWeekend) chip.classList.add('is-weekend');
    if (date === state.latestDate) chip.classList.add('is-latest');
    chip.dataset.date = date;
    chip.setAttribute('aria-pressed', 'false');
    chip.setAttribute(
      'aria-label',
      date === state.latestDate
        ? `Ultimo giorno disponibile: ${formatItalianDate(date)}`
        : `Box office del ${formatItalianDate(date)}`
    );
    chip.title = formatItalianDate(date);
    chip.innerHTML = `
      <span class="day-chip-dow">${parts.weekdayShort}</span>
      <span class="day-chip-num">${parts.day}</span>
      <span class="day-chip-month">${parts.monthShort}</span>
    `;
    chip.addEventListener('click', () => {
      state.activePreset = date === state.latestDate ? 'latest-day' : '';
      updateActivePresetButtons();
      void loadPeriod(date, date);
    });
    chip.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const enabled = [
        ...track.querySelectorAll<HTMLButtonElement>('.day-chip[data-date]:not(:disabled)')
      ];
      const idx = enabled.indexOf(chip);
      if (idx === -1) return;
      const target = enabled[idx + (e.key === 'ArrowRight' ? 1 : -1)];
      if (target) target.focus();
    });
    track.appendChild(chip);
  });

  if (state.dayStripEnd === state.latestDate && els.dayStripHint) {
    const now = new Date();
    const { isoDate: todayRome } = getRomeDateTimeParts(now);
    const yesterdayRome = addDays(todayRome, -1);

    if (yesterdayRome > state.latestDate) {
      const yParts = getItalianDateParts(yesterdayRome);
      if (yParts.day === 1) {
        const divider = document.createElement('span');
        divider.className = 'day-strip-month mono';
        divider.setAttribute('aria-hidden', 'true');
        const yearSuffix = yParts.monthIndex === 0 ? ` '${String(yParts.year).slice(-2)}` : '';
        divider.textContent = `${yParts.monthShort.toUpperCase()}${yearSuffix}`;
        track.appendChild(divider);
      }

      const beforeRelease = isBeforeDailyReleaseHour(now);
      const releaseLabel = `${String(DAILY_RELEASE_HOUR).padStart(2, '0')}:00`;
      const lockedChip = document.createElement('button');
      lockedChip.type = 'button';
      lockedChip.className = 'day-chip is-locked';
      if (yParts.isWeekend) lockedChip.classList.add('is-weekend');
      lockedChip.disabled = true;
      lockedChip.title = beforeRelease
        ? `Box office del ${formatItalianDate(yesterdayRome)} disponibile dopo le ${releaseLabel}`
        : `Box office del ${formatItalianDate(yesterdayRome)} non ancora pubblicato`;
      lockedChip.setAttribute('aria-label', lockedChip.title);
      lockedChip.innerHTML = `
        <span class="day-chip-dow">${yParts.weekdayShort}</span>
        <span class="day-chip-num">${yParts.day}</span>
        <span class="day-chip-lock">${beforeRelease ? releaseLabel : 'attesa'}</span>
      `;
      track.appendChild(lockedChip);

      els.dayStripHint.textContent = beforeRelease
        ? `${formatItalianDayShort(yesterdayRome)} disponibile dopo le ${releaseLabel}`
        : `${formatItalianDayShort(yesterdayRome)} non ancora pubblicato`;
      els.dayStripHint.classList.add('is-gated');
    } else {
      els.dayStripHint.textContent = 'Scorri e seleziona un giorno';
      els.dayStripHint.classList.remove('is-gated');
    }
  } else if (els.dayStripHint) {
    els.dayStripHint.textContent = 'Scorri e seleziona un giorno';
    els.dayStripHint.classList.remove('is-gated');
  }

  updateDayStripSelection({ scroll: scrollToActive, behavior: scrollBehavior });
}

function ensureDateInDayStrip(targetIso: string): void {
  if (!targetIso || !state.latestDate) return;
  if (!state.dayStripStart || !state.dayStripEnd) {
    initDayStripRange();
    renderDayStrip({ scrollToActive: false });
    return;
  }
  if (targetIso < state.dayStripStart) {
    if (diffDays(targetIso, state.latestDate) <= 365) {
      state.dayStripStart = addDays(targetIso, -14);
      state.dayStripEnd = state.latestDate;
    } else {
      state.dayStripStart = addDays(targetIso, -22);
      const endCandidate = addDays(targetIso, 22);
      state.dayStripEnd = endCandidate > state.latestDate ? state.latestDate : endCandidate;
    }
    renderDayStrip({ scrollToActive: false });
  } else if (targetIso > state.dayStripEnd && targetIso <= state.latestDate) {
    state.dayStripStart = addDays(state.latestDate, -44);
    state.dayStripEnd = state.latestDate;
    renderDayStrip({ scrollToActive: false });
  }
}

function scheduleDailyReleaseRefresh(now: Date = new Date()): void {
  if (state.releaseTimer) {
    clearTimeout(state.releaseTimer);
    state.releaseTimer = null;
  }
  if (!isBeforeDailyReleaseHour(now)) return;
  const delayMs = msUntilDailyRelease(now);
  if (delayMs <= 0 || delayMs > 6 * 3600 * 1000) return;

  state.releaseTimer = setTimeout(async () => {
    state.releaseTimer = null;
    try {
      const freshMax = getMaxAvailableBoxOfficeDate();
      state.maxDailyDate = freshMax;
      const { latestDate } = await findLatestAvailableDate(freshMax, 3);
      if (latestDate && (!state.latestDate || latestDate > state.latestDate)) {
        state.latestDate = latestDate;
        syncDateInputLimits();
        initDayStripRange();
        renderDayStrip({ scrollToActive: false });
        els.liveStatus.classList.remove('error');
        els.liveStatusText.textContent = `Dati live • agg. al ${formatItalianDate(state.latestDate)}`;
        showToast('Nuovo box office giornaliero disponibile');
      } else {
        renderDayStrip({ scrollToActive: false });
      }
    } catch {
      renderDayStrip({ scrollToActive: false });
    }
  }, delayMs);
}

async function loadPeriod(
  from: string,
  to: string,
  { orderByPresenze = false, compareFrom, compareTo }: LoadPeriodOptions = {}
): Promise<void> {
  if (state.controller) {
    state.controller.abort();
  }
  const controller = new AbortController();
  state.controller = controller;
  const { signal } = controller;

  state.viewMode = 'top10';
  updateModeUi();

  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    showBanner({
      message: 'Intervallo di date non valido. Verifica il formato YYYY-MM-DD.',
      isError: true
    });
    return;
  }

  if (from > to) {
    [from, to] = [to, from];
  }

  const now = new Date();
  const maxDailyDate = getMaxAvailableBoxOfficeDate(now);
  state.maxDailyDate = maxDailyDate;
  const effectiveMax =
    state.latestDate && state.latestDate < maxDailyDate ? state.latestDate : maxDailyDate;

  if (to > maxDailyDate) {
    to = effectiveMax;
    if (from > to) from = to;
    const releaseLabel = `${String(DAILY_RELEASE_HOUR).padStart(2, '0')}:00`;
    if (isBeforeDailyReleaseHour(now)) {
      showToast(
        `Box office giornaliero disponibile dopo le ${releaseLabel} — mostrato fino al ${formatItalianDate(to)}`
      );
    } else {
      showToast(`Data non ancora disponibile — mostrato fino al ${formatItalianDate(to)}`);
    }
  }

  state.from = from;
  state.to = to;
  els.fromDateInput.value = from;
  els.toDateInput.value = to;
  ensureDateInDayStrip(state.to);
  updateDayStripSelection({ scroll: true });
  syncUrl();

  const contiguous = getPreviousPeriod(from, to);
  const daysCount = contiguous.daysCount;
  const prevFrom = compareFrom && isValidIsoDate(compareFrom) ? compareFrom : contiguous.prevFrom;
  const prevTo = compareTo && isValidIsoDate(compareTo) ? compareTo : contiguous.prevTo;
  els.periodMetaText.textContent = `${daysCount} ${daysCount === 1 ? 'giorno' : 'giorni'} • Confronto: ${formatItalianRange(prevFrom, prevTo)}`;

  setLoading(true);
  hideBanner();

  try {
    let trendDates: string[];
    let trendIsTrailing = false;
    if (daysCount === 1) {
      trendDates = enumerateDates(addDays(to, -6), to);
      trendIsTrailing = true;
    } else if (daysCount <= 14) {
      trendDates = enumerateDates(from, to);
    } else {
      trendDates = enumerateDates(addDays(to, -13), to);
      trendIsTrailing = true;
    }

    const [current, previous, dailySeries] = await Promise.all([
      fetchBoxOffice(from, to, { orderByPresenze, signal }),
      fetchBoxOffice(prevFrom, prevTo, { orderByPresenze, signal }),
      fetchDailySeries(trendDates, { signal, concurrency: 4 })
    ]);

    if (signal.aborted) return;

    if (!current.length) {
      els.dashboardContent.classList.add('hidden');
      const fallbackDate = state.latestDate;
      showBanner({
        message: `Nessun dato disponibile per ${formatItalianRange(from, to)}.`,
        actionLabel: fallbackDate
          ? `Vai all'ultimo giorno disponibile (${formatItalianDate(fallbackDate)})`
          : null,
        onAction: fallbackDate
          ? () => {
              state.activePreset = 'latest-day';
              updateActivePresetButtons();
              void loadPeriod(fallbackDate, fallbackDate);
            }
          : null
      });
      setLoading(false);
      return;
    }

    els.dashboardContent.classList.remove('hidden');

    const analysis = analyzeBoxOffice({
      mode: 'top10',
      current,
      previous,
      dailySeries: trendIsTrailing ? [] : dailySeries,
      from,
      to,
      prevFrom,
      prevTo
    });
    const report = generateReport(analysis);

    state.analysis = analysis;
    state.report = report;
    state.trendSeries = dailySeries;
    state.trendIsTrailing = trendIsTrailing;

    renderKpis(analysis);
    renderPodiumPosters();
    renderReport(analysis, report);
    renderCharts();
    renderTable();
    hydrateVisuals(analysis.films);
  } catch (err) {
    if (isAbortError(err)) return;
    els.liveStatus.classList.add('error');
    showBanner({
      message: `Impossibile recuperare i dati: ${errorMessage(err)}`,
      isError: true,
      actionLabel: 'Riprova',
      onAction: () => {
        void loadPeriod(from, to, { orderByPresenze, compareFrom, compareTo });
      }
    });
  } finally {
    if (!signal.aborted) {
      setLoading(false);
    }
  }
}

async function loadTop50Weekend(weekendId?: string): Promise<void> {
  if (state.controller) {
    state.controller.abort();
  }
  const controller = new AbortController();
  state.controller = controller;
  const { signal } = controller;

  state.viewMode = 'top50';
  updateModeUi();

  if (!state.top50Index.length) {
    els.dashboardContent.classList.add('hidden');
    showBanner({
      message:
        'Nessun archivio Top 50 trovato. Esegui "npm run sync:top50" per scaricare i PDF da Cinecittà News.',
      isError: true
    });
    return;
  }

  const targetMeta =
    state.top50Index.find((x) => x.id === weekendId) || state.top50Index[0];
  state.activeWeekendId = targetMeta.id;
  state.top50Gaps = detectTop50Gaps(state.top50Index, todayIsoDate());
  renderTop50WeekendButtons();
  syncUrl();

  if (state.top50Gaps.missingLatest) {
    const ml = state.top50Gaps.missingLatest;
    els.top50MissingText.textContent = `Top 50 per il weekend ${formatItalianRange(ml.from, ml.to)} non ancora disponibile — verrà ritentato automaticamente venerdì.`;
    els.top50MissingFallbackBtn.onclick = () => {
      state.activePreset = '';
      updateActivePresetButtons();
      void loadPeriod(ml.from, ml.to);
    };
    els.top50MissingNotice.classList.remove('hidden');
  } else {
    els.top50MissingNotice.classList.add('hidden');
  }

  if (targetMeta.pdfUrl) {
    els.top50PdfLink.href = targetMeta.pdfUrl;
    els.top50PdfLink.classList.remove('hidden');
  } else {
    els.top50PdfLink.classList.add('hidden');
  }

  const idxInDesc = state.top50Index.findIndex((x) => x.id === targetMeta.id);
  const prevMeta = idxInDesc >= 0 ? state.top50Index[idxInDesc + 1] || null : null;
  state.prevIsNonConsecutive = Boolean(prevMeta && diffDays(prevMeta.to, targetMeta.to) > 10);

  if (prevMeta) {
    const gapNote = state.prevIsNonConsecutive ? ' (settimana intermedia non disponibile)' : '';
    els.periodMetaText.textContent = `Top 50 Weekend • Fonte: Cinecittà News • Confronto: ${formatItalianRange(prevMeta.from, prevMeta.to)}${gapNote}`;
  } else {
    els.periodMetaText.textContent = `Top 50 Weekend • Fonte: Cinecittà News`;
  }

  setLoading(true);
  hideBanner();

  try {
    if (!state.top50Archive.length) {
      state.top50Archive = await fetchTop50Archive(state.top50Index, { signal });
    }
    if (signal.aborted) return;

    const currentPayload =
      state.top50Archive.find((w) => w.id === targetMeta.id) ||
      (await fetchTop50Weekend(targetMeta.id, { signal }));
    const prevPayload = prevMeta
      ? state.top50Archive.find((w) => w.id === prevMeta.id) ||
        (await fetchTop50Weekend(prevMeta.id, { signal }).catch(() => null))
      : null;

    if (signal.aborted) return;

    els.dashboardContent.classList.remove('hidden');

    const archivedPoints: DailySeriesPoint[] = state.top50Archive.map((w) => ({
      date: w.to,
      label: `${formatItalianDayShort(w.from)}–${formatItalianDayShort(w.to)}`,
      items: w.films,
      missing: false,
      totalIncasso: w.films.reduce((s, f) => s + f.incasso, 0),
      totalPresenze: w.films.reduce((s, f) => s + f.presenze, 0)
    }));

    const missingPoints: DailySeriesPoint[] = (state.top50Gaps?.missingRangesChronological || []).map(
      (m) => ({
        date: m.to,
        label: `${formatItalianDayShort(m.from)}–${formatItalianDayShort(m.to)} (n.d.)`,
        items: [],
        missing: true,
        totalIncasso: null,
        totalPresenze: null
      })
    );

    const trendSeries = [...archivedPoints, ...missingPoints].sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    const analysis = analyzeBoxOffice({
      mode: 'top50',
      current: currentPayload.films,
      previous: prevPayload ? prevPayload.films : [],
      dailySeries: trendSeries,
      from: currentPayload.from,
      to: currentPayload.to,
      prevFrom: prevPayload ? prevPayload.from : null,
      prevTo: prevPayload ? prevPayload.to : null,
      pdfUrl: currentPayload.pdfUrl ?? null
    });
    const report = generateReport(analysis);

    state.analysis = analysis;
    state.report = report;
    state.trendSeries = trendSeries;
    state.trendIsTrailing = false;

    renderKpis(analysis);
    renderPodiumPosters();
    renderReport(analysis, report);
    renderCharts();
    renderTable();
    hydrateVisuals(analysis.films);
  } catch (err) {
    if (isAbortError(err)) return;
    showBanner({
      message: `Impossibile caricare i dati Top 50: ${errorMessage(err)}`,
      isError: true,
      actionLabel: 'Riprova',
      onAction: () => {
        void loadTop50Weekend(targetMeta.id);
      }
    });
  } finally {
    if (!signal.aborted) {
      setLoading(false);
    }
  }
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function bindEvents(): void {
  if (els.themeToggleBtn) {
    els.themeToggleBtn.addEventListener('click', () => {
      applyTheme(isDarkTheme() ? 'light' : 'dark', { persist: true });
    });
  }

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSchemeChange = (e: MediaQueryListEvent) => {
      let saved: string | null = null;
      try {
        saved = window.localStorage.getItem('bo_theme');
      } catch {
        saved = null;
      }
      if (saved !== 'dark' && saved !== 'light') {
        applyTheme(e.matches ? 'dark' : 'light', { persist: false });
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onSchemeChange);
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(onSchemeChange);
    }
  }

  for (const btn of els.modeBtns) {
    btn.addEventListener('click', () => {
      const targetView = btn.dataset.view;
      if (targetView === 'top50') {
        void loadTop50Weekend(state.activeWeekendId || state.top50Index[0]?.id);
      } else if (targetView === 'archive') {
        void loadArchiveView({ focusSearch: true });
      } else {
        const range: PresetRangeResult =
          state.from && state.to
            ? { from: state.from, to: state.to, orderByPresenze: false }
            : computePresetRange(
                state.activePreset || 'last-7',
                state.latestDate || getMaxAvailableBoxOfficeDate()
              );
        void loadPeriod(range.from, range.to, range);
      }
    });
  }

  if (els.archiveSourceGroup) {
    els.archiveSourceGroup.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.seg-btn');
      if (!btn || btn.dataset.source === state.archiveSource) return;
      state.archiveSource = btn.dataset.source === 'mymovies' ? 'mymovies' : 'cinetel';
      state.archiveCategory = 'ALL';
      state.archiveYear = 'ALL';
      state.archiveLimit = 100;
      void loadArchiveView();
    });
  }

  if (els.archiveSearchInput) {
    els.archiveSearchInput.addEventListener('input', (e) => {
      state.archiveQuery = (e.target as HTMLInputElement).value;
      state.archiveLimit = 100;
      syncUrl();
      renderArchiveView();
    });
  }

  if (els.archiveSearchClearBtn) {
    els.archiveSearchClearBtn.addEventListener('click', () => {
      state.archiveQuery = '';
      state.archiveLimit = 100;
      if (els.archiveSearchInput) {
        els.archiveSearchInput.value = '';
        els.archiveSearchInput.focus();
      }
      syncUrl();
      renderArchiveView();
    });
  }

  if (els.archiveCountryFilterGroup) {
    els.archiveCountryFilterGroup.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.seg-btn');
      if (!btn) return;
      state.archiveCountry = (btn.dataset.country || 'ALL') as CountryFilter;
      state.archiveLimit = 100;
      for (const b of els.archiveCountryFilterGroup?.querySelectorAll('.seg-btn') ?? []) {
        b.classList.toggle('active', b === btn);
      }
      renderArchiveView();
    });
  }

  if (els.archiveYearSelect) {
    els.archiveYearSelect.addEventListener('change', (e) => {
      state.archiveYear = (e.target as HTMLSelectElement).value;
      state.archiveLimit = 100;
      renderArchiveView();
    });
  }

  if (els.archiveSortSelect) {
    els.archiveSortSelect.addEventListener('change', (e) => {
      state.archiveSort = (e.target as HTMLSelectElement).value;
      state.archiveLimit = 100;
      renderArchiveView();
    });
  }

  if (els.archiveResetFiltersBtn) {
    els.archiveResetFiltersBtn.addEventListener('click', () => {
      state.archiveQuery = '';
      state.archiveCountry = 'ALL';
      state.archiveYear = 'ALL';
      state.archiveCategory = 'ALL';
      state.archiveSort = 'allIncasso:desc';
      state.archiveLimit = 100;
      if (els.archiveSearchInput) els.archiveSearchInput.value = '';
      if (els.archiveYearSelect) els.archiveYearSelect.value = 'ALL';
      if (els.archiveSortSelect) els.archiveSortSelect.value = 'allIncasso:desc';
      if (els.archiveCountryFilterGroup) {
        for (const b of els.archiveCountryFilterGroup.querySelectorAll('.seg-btn')) {
          b.classList.toggle('active', (b as HTMLElement).dataset.country === 'ALL');
        }
      }
      renderArchiveCategoryBar();
      syncUrl();
      renderArchiveView();
    });
  }

  if (els.archiveExportCsvBtn) {
    els.archiveExportCsvBtn.addEventListener('click', () => {
      const isMm = state.archiveSource === 'mymovies';
      const count = isMm
        ? state.archiveFilteredMymovies.length
        : state.archiveFilteredCinetel.length;
      if (!count) return;
      const csv = isMm
        ? mymoviesFilmsToCsv(state.archiveFilteredMymovies)
        : archiveFilmsToCsv(state.archiveFilteredCinetel);
      const suffix =
        state.archiveYear !== 'ALL' ? `-${state.archiveYear}` : isMm ? '-2006-oggi' : '-1994-oggi';
      const prefix = isMm ? 'boxoffice-mymovies' : 'boxoffice-archivio';
      downloadTextFile(`${prefix}${suffix}.csv`, csv, 'text/csv;charset=utf-8');
      showToast(`Esportati ${formatInt(count)} film in CSV`);
    });
  }

  if (els.archiveLoadMoreBtn) {
    els.archiveLoadMoreBtn.addEventListener('click', () => {
      state.archiveLimit += 100;
      renderArchiveView();
    });
  }

  for (const btn of els.presetBtns) {
    btn.addEventListener('click', () => {
      const anchor = state.latestDate || getMaxAvailableBoxOfficeDate();
      state.activePreset = btn.dataset.preset || '';
      updateActivePresetButtons();
      const range = computePresetRange(state.activePreset, anchor);
      void loadPeriod(range.from, range.to, range);
    });
  }

  if (els.dayStripPrevBtn && els.dayStripNextBtn && els.dayStripTrack) {
    const track = els.dayStripTrack;
    const scrollStripBy = (direction: number) => {
      const step = Math.max(240, Math.round(track.clientWidth * 0.65));
      track.scrollBy({ left: direction * step, behavior: 'smooth' });
    };
    els.dayStripPrevBtn.addEventListener('click', () => scrollStripBy(-1));
    els.dayStripNextBtn.addEventListener('click', () => scrollStripBy(1));
    track.addEventListener('scroll', updateDayStripNavState, { passive: true });
    window.addEventListener('resize', updateDayStripNavState);
  }

  els.dateForm.addEventListener('submit', (e) => {
    e.preventDefault();
    state.activePreset = '';
    updateActivePresetButtons();
    void loadPeriod(els.fromDateInput.value, els.toDateInput.value);
  });

  els.topChartMetricGroup.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.seg-btn');
    if (!btn) return;
    state.topChartMetric = (btn.dataset.metric || 'incasso') as TopChartMetric;
    for (const b of els.topChartMetricGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b === btn);
    }
    if (state.analysis) {
      renderTopFilmsChart(els.topFilmsCanvas, state.analysis.films, state.topChartMetric);
    }
  });

  els.dailyChartModeGroup.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.seg-btn');
    if (!btn) return;
    state.dailyChartMode = (btn.dataset.mode || 'market') as DailyChartMode;
    for (const b of els.dailyChartModeGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b === btn);
    }
    if (state.analysis) {
      renderDailyTrendChart(
        els.dailyTrendCanvas,
        state.trendSeries,
        state.analysis.films,
        state.dailyChartMode
      );
    }
  });

  els.searchInput.addEventListener('input', (e) => {
    state.searchQuery = (e.target as HTMLInputElement).value;
    renderTable();
  });

  els.countryFilterGroup.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.seg-btn');
    if (!btn) return;
    state.countryFilter = (btn.dataset.country || 'ALL') as CountryFilter;
    for (const b of els.countryFilterGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b === btn);
    }
    renderTable();
  });

  els.sortSelect.addEventListener('change', (e) => {
    state.sortKey = (e.target as HTMLSelectElement).value;
    renderTable();
  });

  els.copyMdBtn.addEventListener('click', async () => {
    if (!state.analysis || !state.report) return;
    const md = reportToMarkdown(state.analysis, state.report);
    try {
      await navigator.clipboard.writeText(md);
      showToast('Report Markdown copiato negli appunti');
    } catch {
      const prefix = state.analysis.meta.mode === 'top50' ? 'boxoffice-top50' : 'boxoffice-top10';
      downloadTextFile(
        `${prefix}-${state.analysis.meta.from}_${state.analysis.meta.to}.md`,
        md,
        'text/markdown;charset=utf-8'
      );
      showToast('Report Markdown scaricato');
    }
  });

  els.downloadMdBtn.addEventListener('click', () => {
    if (!state.analysis || !state.report) return;
    const md = reportToMarkdown(state.analysis, state.report);
    const prefix = state.analysis.meta.mode === 'top50' ? 'boxoffice-top50' : 'boxoffice-top10';
    downloadTextFile(
      `${prefix}-${state.analysis.meta.from}_${state.analysis.meta.to}.md`,
      md,
      'text/markdown;charset=utf-8'
    );
    showToast('File Markdown scaricato');
  });

  els.downloadCsvBtn.addEventListener('click', () => {
    if (!state.analysis) return;
    const csv = filmsToCsv(state.analysis);
    const prefix = state.analysis.meta.mode === 'top50' ? 'boxoffice-top50' : 'boxoffice-top10';
    downloadTextFile(
      `${prefix}-${state.analysis.meta.from}_${state.analysis.meta.to}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showToast('File CSV scaricato');
  });

  els.printReportBtn.addEventListener('click', () => {
    window.print();
  });

  els.closeDrawerBtn.addEventListener('click', closeDrawer);
  els.drawerBackdrop.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selectedFilmId !== null) {
      closeDrawer();
    }
  });
}

async function init(): Promise<void> {
  bindEvents();
  syncThemeToggleUi();
  setLoading(true);

  const params = new URLSearchParams(window.location.search);
  const urlView = params.get('view');
  const urlSrc = params.get('src') || 'cinetel';
  const urlQuery = params.get('q') || '';
  const urlCat = params.get('cat') || 'ALL';
  const urlWeekend = params.get('weekend');
  const urlFrom = params.get('from');
  const urlTo = params.get('to');

  const now = new Date();
  const maxDailyDate = getMaxAvailableBoxOfficeDate(now);
  state.maxDailyDate = maxDailyDate;

  const [configRes, top50Idx] = await Promise.all([
    fetchConfiguration().catch(() => null),
    fetchTop50Index(),
    preloadItalianPosterIndex()
  ]);

  state.top50Index = top50Idx;
  if (top50Idx.length) {
    state.activeWeekendId =
      urlWeekend && top50Idx.some((x) => x.id === urlWeekend) ? urlWeekend : top50Idx[0].id;
    renderTop50WeekendButtons();
  }

  try {
    const hasValidConfig = Boolean(configRes && isValidIsoDate(configRes.currentSeasonDateTo));
    if (configRes && hasValidConfig) {
      state.config = configRes;
    }
    const candidateDate =
      configRes && hasValidConfig && configRes.currentSeasonDateTo < maxDailyDate
        ? configRes.currentSeasonDateTo
        : maxDailyDate;
    const { latestDate } = await findLatestAvailableDate(candidateDate, 10);
    state.latestDate = latestDate || candidateDate;
    els.liveStatus.classList.remove('error');
    els.liveStatusText.textContent = `Dati live • agg. al ${formatItalianDate(state.latestDate)}`;
  } catch {
    state.latestDate = maxDailyDate;
    els.liveStatus.classList.add('error');
    els.liveStatusText.textContent = 'Errore rilevamento ultimo giorno';
  }

  syncDateInputLimits();
  initDayStripRange();
  renderDayStrip({ scrollToActive: true, scrollBehavior: 'auto' });
  scheduleDailyReleaseRefresh(now);

  if (urlView === 'archive') {
    state.archiveSource = urlSrc === 'mymovies' ? 'mymovies' : 'cinetel';
    state.archiveQuery = urlQuery;
    state.archiveCategory = urlCat || 'ALL';
    if (els.archiveSearchInput) {
      els.archiveSearchInput.value = urlQuery;
    }
    await loadArchiveView();
    return;
  }

  if (urlView === 'top50' && state.top50Index.length) {
    await loadTop50Weekend(state.activeWeekendId);
    return;
  }

  if (urlFrom && urlTo && isValidIsoDate(urlFrom) && isValidIsoDate(urlTo)) {
    state.activePreset = '';
    updateActivePresetButtons();
    await loadPeriod(urlFrom, urlTo);
  } else {
    state.activePreset = 'last-7';
    updateActivePresetButtons();
    const range = computePresetRange('last-7', state.latestDate || maxDailyDate);
    await loadPeriod(range.from, range.to, range);
  }
}

void init();
