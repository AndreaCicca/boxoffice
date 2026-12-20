import './styles/main.css';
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
} from './lib/dates.js';
import {
  fetchBoxOffice,
  fetchConfiguration,
  fetchDailySeries,
  findLatestAvailableDate
} from './lib/cinetelApi.js';
import {
  fetchTop50Archive,
  fetchTop50Index,
  fetchTop50Weekend
} from './lib/top50Api.js';
import {
  analyzeBoxOffice,
  formatEur,
  formatInt,
  formatPct,
  formatSignedEur,
  formatSignedPct
} from './lib/analytics.js';
import { filmsToCsv, generateReport, reportToMarkdown } from './lib/reportGenerator.js';
import { resolveFilmsVisuals, resolveFilmVisual } from './lib/posterApi.js';
import { fallbackPaletteForTitle } from './lib/colorExtractor.js';
import {
  renderCountriesChart,
  renderDailyTrendChart,
  renderDistributorsChart,
  renderDrawerFilmChart,
  renderTopFilmsChart
} from './components/charts.js';

const state = {
  viewMode: 'top10', // 'top10' | 'top50'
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
  drawerHistory: [],
  visuals: new Map(),
  defaultAtmosphere: ['#d96b43', '#3b82a6', '#d89b3c'],
  visualController: null,
  controller: null
};

const els = {
  loadingBar: document.getElementById('loadingBar'),
  liveStatus: document.getElementById('liveStatus'),
  liveStatusText: document.getElementById('liveStatusText'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  viewModeSwitcher: document.getElementById('viewModeSwitcher'),
  modeBtns: [...document.querySelectorAll('.mode-btn')],
  top10Controls: document.getElementById('top10Controls'),
  dayStripSection: document.getElementById('dayStripSection'),
  dayStripHint: document.getElementById('dayStripHint'),
  dayStripPrevBtn: document.getElementById('dayStripPrevBtn'),
  dayStripNextBtn: document.getElementById('dayStripNextBtn'),
  dayStripTrack: document.getElementById('dayStripTrack'),
  top50Controls: document.getElementById('top50Controls'),
  top50WeekendList: document.getElementById('top50WeekendList'),
  top50PdfLink: document.getElementById('top50PdfLink'),
  top50MissingNotice: document.getElementById('top50MissingNotice'),
  top50MissingText: document.getElementById('top50MissingText'),
  top50MissingFallbackBtn: document.getElementById('top50MissingFallbackBtn'),
  presetBtns: [...document.querySelectorAll('.preset-btn[data-preset]')],
  dateForm: document.getElementById('dateForm'),
  fromDateInput: document.getElementById('fromDateInput'),
  toDateInput: document.getElementById('toDateInput'),
  periodMetaText: document.getElementById('periodMetaText'),
  stateBanner: document.getElementById('stateBanner'),
  dashboardContent: document.getElementById('dashboardContent'),
  kpiIncassoLabel: document.getElementById('kpiIncassoLabel'),
  kpiIncasso: document.getElementById('kpiIncasso'),
  kpiIncassoDelta: document.getElementById('kpiIncassoDelta'),
  kpiPresenze: document.getElementById('kpiPresenze'),
  kpiPresenzeDelta: document.getElementById('kpiPresenzeDelta'),
  kpiAvgTicket: document.getElementById('kpiAvgTicket'),
  kpiAvgTicketDelta: document.getElementById('kpiAvgTicketDelta'),
  kpiItalianShare: document.getElementById('kpiItalianShare'),
  kpiItalianSub: document.getElementById('kpiItalianSub'),
  kpiLeaderTitle: document.getElementById('kpiLeaderTitle'),
  kpiLeaderSub: document.getElementById('kpiLeaderSub'),
  podiumPosters: document.getElementById('podiumPosters'),
  reportSentimentBadge: document.getElementById('reportSentimentBadge'),
  reportDateBadge: document.getElementById('reportDateBadge'),
  reportHeadline: document.getElementById('reportSectionTitle'),
  editorialHero: document.getElementById('editorialHero'),
  heroPulseLabel: document.getElementById('heroPulseLabel'),
  heroPulseValue: document.getElementById('heroPulseValue'),
  heroPulseDelta: document.getElementById('heroPulseDelta'),
  heroPulseCaption: document.getElementById('heroPulseCaption'),
  reportProse: document.getElementById('reportProse'),
  insightsGrid: document.getElementById('insightsGrid'),
  copyMdBtn: document.getElementById('copyMdBtn'),
  downloadMdBtn: document.getElementById('downloadMdBtn'),
  downloadCsvBtn: document.getElementById('downloadCsvBtn'),
  printReportBtn: document.getElementById('printReportBtn'),
  tableChapterIndex: document.getElementById('tableChapterIndex'),
  topChartTitle: document.getElementById('topChartTitle'),
  topChartMetricGroup: document.getElementById('topChartMetricGroup'),
  dailyChartModeGroup: document.getElementById('dailyChartModeGroup'),
  dailyModeMarketBtn: document.getElementById('dailyModeMarketBtn'),
  dailyChartTitle: document.getElementById('dailyChartTitle'),
  dailyChartSub: document.getElementById('dailyChartSub'),
  topFilmsCanvas: document.getElementById('topFilmsChart'),
  dailyTrendCanvas: document.getElementById('dailyTrendChart'),
  distributorsCanvas: document.getElementById('distributorsChart'),
  countriesCanvas: document.getElementById('countriesChart'),
  searchInput: document.getElementById('searchInput'),
  countryFilterGroup: document.getElementById('countryFilterGroup'),
  sortSelect: document.getElementById('sortSelect'),
  filmsTableBody: document.getElementById('filmsTableBody'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  filmDrawer: document.getElementById('filmDrawer'),
  drawerWash: document.getElementById('drawerWash'),
  drawerPosterWrap: document.getElementById('drawerPosterWrap'),
  drawerPalette: document.getElementById('drawerPalette'),
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  drawerBadges: document.getElementById('drawerBadges'),
  drawerTitle: document.getElementById('drawerTitle'),
  drawerMeta: document.getElementById('drawerMeta'),
  drawerKpis: document.getElementById('drawerKpis'),
  drawerVerdict: document.getElementById('drawerVerdict'),
  drawerChartTitle: document.getElementById('drawerChartTitle'),
  drawerFilmCanvas: document.getElementById('drawerFilmChart'),
  toast: document.getElementById('toast')
};

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2600);
}

function getMonogram(title = '') {
  const words = String(title).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'BO';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function isDarkTheme() {
  return document.documentElement.dataset.theme === 'dark';
}

function getPaletteInk(palette) {
  if (isDarkTheme()) {
    return palette?.lightAccent || palette?.primary;
  }
  return palette?.inkAccent || palette?.primary;
}

function syncThemeToggleUi() {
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

function applyTheme(theme, { persist = false } = {}) {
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
  if (state.selectedFilmId !== null && state.analysis) {
    const film = state.analysis.films.find((f) => f.progFilm === state.selectedFilmId);
    const palette =
      state.visuals.get(state.selectedFilmId)?.palette ||
      (film ? fallbackPaletteForTitle(film.titolo) : null);
    renderDrawerFilmChart(els.drawerFilmCanvas, state.drawerHistory, getPaletteInk(palette));
  }
}

function applyAtmosphere(c1, c2, c3, { focused = false } = {}) {
  const root = document.documentElement.style;
  if (c1) root.setProperty('--wash-1', c1);
  if (c2) root.setProperty('--wash-2', c2);
  if (c3) root.setProperty('--wash-3', c3);
  document.body.classList.toggle('atmosphere-focused', Boolean(focused));
}

function updateDefaultAtmosphereFromTop3() {
  if (!state.analysis) return;
  const top3 = state.analysis.films.slice(0, 3);
  const p1 = state.visuals.get(top3[0]?.progFilm)?.palette;
  const p2 = state.visuals.get(top3[1]?.progFilm)?.palette;
  const p3 = state.visuals.get(top3[2]?.progFilm)?.palette;

  const c1 = p1?.primary || state.defaultAtmosphere[0];
  const c2 = p2?.primary || p1?.secondary || state.defaultAtmosphere[1];
  const c3 = p3?.primary || p2?.secondary || p1?.secondary || state.defaultAtmosphere[2];

  state.defaultAtmosphere = [c1, c2, c3];
  if (state.selectedFilmId === null) {
    applyAtmosphere(c1, c2, c3, { focused: false });
  }
}

function renderPodiumPosters() {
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

function updateRowVisual(film, visual) {
  const thumbBox = els.filmsTableBody.querySelector(`[data-film-thumb="${film.progFilm}"]`);
  if (thumbBox) {
    thumbBox.innerHTML = '';
    if (visual.thumbUrl) {
      const img = document.createElement('img');
      img.className = 'film-poster-thumb';
      img.src = visual.thumbUrl;
      img.alt = '';
      img.loading = 'lazy';
      thumbBox.appendChild(img);
    } else {
      const mono = document.createElement('span');
      mono.className = 'film-thumb-mono';
      mono.textContent = getMonogram(film.titolo);
      thumbBox.appendChild(mono);
    }
  }
  const rowEl = els.filmsTableBody.querySelector(`tr[data-film-id="${film.progFilm}"]`);
  if (rowEl && visual.palette) {
    if (visual.palette.primary) rowEl.style.setProperty('--row-color', visual.palette.primary);
    if (visual.palette.secondary) rowEl.style.setProperty('--row-secondary', visual.palette.secondary);
    if (visual.palette.inkAccent) rowEl.style.setProperty('--row-ink', visual.palette.inkAccent);
    if (visual.palette.lightAccent || visual.palette.primary) {
      rowEl.style.setProperty('--row-ink-dark', visual.palette.lightAccent || visual.palette.primary);
    }
  }
}

function hydrateVisuals(films) {
  if (state.visualController) {
    state.visualController.abort();
  }
  const controller = new AbortController();
  state.visualController = controller;
  const targets = films.slice(0, 20);

  resolveFilmsVisuals(targets, {
    concurrency: 3,
    signal: controller.signal,
    onUpdate: (film, visual) => {
      state.visuals.set(film.progFilm, visual);
      updateRowVisual(film, visual);
      const isTop3 = state.analysis?.films.slice(0, 3).some((t) => t.progFilm === film.progFilm);
      if (isTop3) {
        renderPodiumPosters();
        updateDefaultAtmosphereFromTop3();
      }
      if (state.selectedFilmId === film.progFilm) {
        const p = applyDrawerVisual(film, visual);
        renderDrawerFilmChart(els.drawerFilmCanvas, state.drawerHistory, getPaletteInk(p));
      }
    }
  });
}

function setLoading(active) {
  if (active) {
    els.loadingBar.classList.remove('done');
    els.loadingBar.classList.add('active');
  } else {
    els.loadingBar.classList.remove('active');
    els.loadingBar.classList.add('done');
    setTimeout(() => els.loadingBar.classList.remove('done'), 250);
  }
}

function syncUrl() {
  const url = new URL(window.location.href);
  if (state.viewMode === 'top50') {
    url.searchParams.set('view', 'top50');
    if (state.activeWeekendId) url.searchParams.set('weekend', state.activeWeekendId);
    url.searchParams.delete('from');
    url.searchParams.delete('to');
  } else {
    url.searchParams.delete('view');
    url.searchParams.delete('weekend');
    if (state.from) url.searchParams.set('from', state.from);
    if (state.to) url.searchParams.set('to', state.to);
  }
  window.history.replaceState({}, '', url);
}

function updateModeUi() {
  const isTop50 = state.viewMode === 'top50';
  document.body.classList.toggle('mode-top50', isTop50);
  if (isTop50) {
    document.body.classList.remove('mode-long-period');
  }

  for (const btn of els.modeBtns) {
    const active = btn.dataset.view === state.viewMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  }

  els.top10Controls.classList.toggle('hidden', isTop50);
  if (els.dayStripSection) {
    els.dayStripSection.classList.toggle('hidden', isTop50);
  }
  els.top50Controls.classList.toggle('hidden', !isTop50);
  if (!isTop50 && els.top50MissingNotice) {
    els.top50MissingNotice.classList.add('hidden');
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
      b.classList.toggle('active', b.dataset.metric === 'incasso');
    }
  }
  if (!isTop50 && (state.sortKey.startsWith('avgPerCinema') || state.sortKey.startsWith('cinemas'))) {
    state.sortKey = 'pos:asc';
    els.sortSelect.value = 'pos:asc';
  }
}

function updateActivePresetButtons() {
  for (const btn of els.presetBtns) {
    btn.classList.toggle('active', btn.dataset.preset === state.activePreset);
  }
}

function renderTop50WeekendButtons() {
  els.top50WeekendList.innerHTML = '';
  const gaps = state.top50Gaps?.internalGapAfterIds || new Set();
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

function computePresetRange(preset, anchorDate) {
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

function formatDeltaHtml(pctValue, suffix = 'vs periodo prec.') {
  if (pctValue === null || pctValue === undefined) {
    return `<span>Nessun confronto disponibile</span>`;
  }
  const cls = pctValue >= 0 ? 'delta-pos' : 'delta-neg';
  return `<span class="${cls}">${formatSignedPct(pctValue)}</span> <span>${suffix}</span>`;
}

function renderKpis(analysis) {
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
    if (highlights.splitLeaders) {
      els.kpiLeaderSub.textContent = `#1 presenze (${formatInt(l.presenze)}) • #1 incassi: ${highlights.leaderByIncasso.titolo}`;
    } else if (isTop50 && l.cinemas > 0) {
      els.kpiLeaderSub.textContent = `${formatPct(l.incassoShare)} degli incassi • ${formatInt(l.cinemas)} sale`;
    } else {
      els.kpiLeaderSub.textContent = `${formatPct(l.incassoShare)} degli incassi • ${formatEur(l.incasso, true)}`;
    }
  }
}

function formatCompactPulseEur(value) {
  const n = Number(value) || 0;
  if (n >= 1000000) {
    return `${(n / 1000000).toFixed(2).replace('.', ',')} M€`;
  }
  if (n >= 10000) {
    return `${Math.round(n / 1000)}k €`;
  }
  return formatEur(n, true);
}

function renderReport(analysis, report) {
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

function renderCharts() {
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

function getFilteredSortedFilms() {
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
    if (key === 'releaseIso') {
      return a.releaseIso.localeCompare(b.releaseIso) * mult;
    }
    return ((a[key] ?? 0) - (b[key] ?? 0)) * mult;
  });
  return list;
}

function renderTable() {
  const isTop50 = state.analysis?.meta.mode === 'top50';
  const isLongPeriod = Boolean(state.analysis?.meta.isLongPeriod);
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
    } else if (f.rankDelta > 0) {
      tdVar.innerHTML = `<span class="var-up">▲${f.rankDelta}</span>`;
    } else if (f.rankDelta < 0) {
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
    if (existingVisual?.thumbUrl) {
      const img = document.createElement('img');
      img.className = 'film-poster-thumb';
      img.src = existingVisual.thumbUrl;
      img.alt = '';
      img.loading = 'lazy';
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
    if (f.statusTag) {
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

    // 6. Period incasso + share bar
    const tdInc = document.createElement('td');
    tdInc.className = 'num';
    tdInc.innerHTML = `
      <div class="share-bar-wrap">
        <strong>${formatEur(f.incasso, isTop50)}</strong>
        <div class="share-bar-track">
          <div class="share-bar-fill" style="width:${Math.min(100, f.incassoShare).toFixed(1)}%"></div>
        </div>
      </div>
    `;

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

function applyDrawerVisual(film, visual) {
  const palette = visual?.palette || fallbackPaletteForTitle(film.titolo);
  els.filmDrawer.style.setProperty('--drawer-c1', palette.primary);
  els.filmDrawer.style.setProperty('--drawer-c2', palette.secondary);
  els.filmDrawer.style.setProperty('--drawer-ink', palette.inkAccent);
  els.filmDrawer.style.setProperty('--drawer-ink-dark', palette.lightAccent || palette.primary);
  applyAtmosphere(palette.primary, palette.secondary, palette.primary, { focused: true });

  els.drawerPosterWrap.innerHTML = '';
  if (visual?.posterUrl) {
    const img = document.createElement('img');
    img.className = 'drawer-poster-img';
    img.src = visual.posterUrl;
    img.alt = `Locandina ${film.titolo}`;
    els.drawerPosterWrap.appendChild(img);
  } else {
    const mono = document.createElement('span');
    mono.className = 'poster-monogram';
    mono.textContent = getMonogram(film.titolo);
    els.drawerPosterWrap.appendChild(mono);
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

function openDrawer(progFilm) {
  if (!state.analysis) return;
  const film = state.analysis.films.find((f) => f.progFilm === progFilm);
  if (!film) return;
  const isTop50 = state.analysis.meta.mode === 'top50';
  state.selectedFilmId = progFilm;

  const existingVisual = state.visuals.get(progFilm);
  const initialPalette = applyDrawerVisual(film, existingVisual);
  if (!existingVisual) {
    resolveFilmVisual(film)
      .then((visual) => {
        state.visuals.set(film.progFilm, visual);
        updateRowVisual(film, visual);
        if (state.selectedFilmId === film.progFilm) {
          const p = applyDrawerVisual(film, visual);
          renderDrawerFilmChart(els.drawerFilmCanvas, state.drawerHistory, getPaletteInk(p));
        }
      })
      .catch(() => {});
  }

  const statusBadgeHtml = film.statusTag
    ? `<span class="badge badge-${film.statusTone}">${film.statusTag}</span>`
    : '';
  els.drawerBadges.innerHTML = `
    <span class="badge badge-gold">#${film.pos} in classifica</span>
    ${statusBadgeHtml}
    <span class="country-chip">${film.nazione}</span>
  `;
  els.drawerTitle.textContent = film.titolo;
  els.drawerMeta.textContent = `${film.distribuzione} • Prima programmazione: ${film.releaseIso ? formatItalianDate(film.releaseIso) : 'n.d.'}`;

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

  const history = state.trendSeries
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
  renderDrawerFilmChart(
    els.drawerFilmCanvas,
    history,
    getPaletteInk(initialPalette)
  );
}

function closeDrawer() {
  state.selectedFilmId = null;
  state.drawerHistory = [];
  els.drawerBackdrop.classList.add('hidden');
  els.filmDrawer.classList.add('hidden');
  applyAtmosphere(...state.defaultAtmosphere, { focused: false });
}

function showBanner({ message, isError = false, actionLabel, onAction }) {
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

function hideBanner() {
  els.stateBanner.classList.add('hidden');
}

function syncDateInputLimits() {
  if (!state.latestDate) return;
  els.fromDateInput.max = state.latestDate;
  els.toDateInput.max = state.latestDate;
}

function initDayStripRange() {
  if (!state.latestDate) return;
  state.dayStripEnd = state.latestDate;
  state.dayStripStart = addDays(state.latestDate, -44);
}

function updateDayStripNavState() {
  const track = els.dayStripTrack;
  if (!track || !els.dayStripPrevBtn || !els.dayStripNextBtn) return;
  const maxScrollLeft = Math.max(0, track.scrollWidth - track.clientWidth);
  els.dayStripPrevBtn.disabled = track.scrollLeft <= 2;
  els.dayStripNextBtn.disabled = maxScrollLeft <= 2 || track.scrollLeft >= maxScrollLeft - 2;
}

function updateDayStripSelection({ scroll = false, behavior = 'smooth' } = {}) {
  const track = els.dayStripTrack;
  if (!track) return;
  const isSingleDay = Boolean(state.from && state.to && state.from === state.to);
  const isRange = Boolean(state.from && state.to && state.from !== state.to);
  let focusChip = null;

  for (const chip of track.querySelectorAll('.day-chip[data-date]')) {
    const date = chip.dataset.date;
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

function renderDayStrip({ scrollToActive = false, scrollBehavior = 'auto' } = {}) {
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
      const yearSuffix = index === 0 || parts.monthIndex === 0 ? ` '${String(parts.year).slice(-2)}` : '';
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
      loadPeriod(date, date);
    });
    chip.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const enabled = [...track.querySelectorAll('.day-chip[data-date]:not(:disabled)')];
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

function ensureDateInDayStrip(targetIso) {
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

function scheduleDailyReleaseRefresh(now = new Date()) {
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

async function loadPeriod(from, to, { orderByPresenze = false, compareFrom, compareTo } = {}) {
  if (state.controller) {
    state.controller.abort();
  }
  const controller = new AbortController();
  state.controller = controller;
  const { signal } = controller;

  state.viewMode = 'top10';
  updateModeUi();

  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    showBanner({ message: 'Intervallo di date non valido. Verifica il formato YYYY-MM-DD.', isError: true });
    return;
  }

  if (from > to) {
    [from, to] = [to, from];
  }

  const now = new Date();
  const maxDailyDate = getMaxAvailableBoxOfficeDate(now);
  state.maxDailyDate = maxDailyDate;
  const effectiveMax = state.latestDate && state.latestDate < maxDailyDate ? state.latestDate : maxDailyDate;

  if (to > maxDailyDate) {
    to = effectiveMax;
    if (from > to) from = to;
    const releaseLabel = `${String(DAILY_RELEASE_HOUR).padStart(2, '0')}:00`;
    if (isBeforeDailyReleaseHour(now)) {
      showToast(`Box office giornaliero disponibile dopo le ${releaseLabel} — mostrato fino al ${formatItalianDate(to)}`);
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
    let trendDates;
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
      showBanner({
        message: `Nessun dato disponibile per ${formatItalianRange(from, to)}.`,
        actionLabel: state.latestDate
          ? `Vai all'ultimo giorno disponibile (${formatItalianDate(state.latestDate)})`
          : null,
        onAction: state.latestDate
          ? () => {
              state.activePreset = 'latest-day';
              updateActivePresetButtons();
              loadPeriod(state.latestDate, state.latestDate);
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
    if (err.name === 'AbortError') return;
    els.liveStatus.classList.add('error');
    showBanner({
      message: `Impossibile recuperare i dati: ${err.message}`,
      isError: true,
      actionLabel: 'Riprova',
      onAction: () => loadPeriod(from, to, { orderByPresenze, compareFrom, compareTo })
    });
  } finally {
    if (!signal.aborted) {
      setLoading(false);
    }
  }
}

async function loadTop50Weekend(weekendId) {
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
      message: 'Nessun archivio Top 50 trovato. Esegui "npm run sync:top50" per scaricare i PDF da Cinecittà News.',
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
      loadPeriod(ml.from, ml.to);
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

    const archivedPoints = state.top50Archive.map((w) => ({
      date: w.to,
      label: `${formatItalianDayShort(w.from)}–${formatItalianDayShort(w.to)}`,
      items: w.films,
      missing: false,
      totalIncasso: w.films.reduce((s, f) => s + f.incasso, 0),
      totalPresenze: w.films.reduce((s, f) => s + f.presenze, 0)
    }));

    const missingPoints = (state.top50Gaps?.missingRangesChronological || []).map((m) => ({
      date: m.to,
      label: `${formatItalianDayShort(m.from)}–${formatItalianDayShort(m.to)} (n.d.)`,
      items: [],
      missing: true,
      totalIncasso: null,
      totalPresenze: null
    }));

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
      pdfUrl: currentPayload.pdfUrl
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
    if (err.name === 'AbortError') return;
    showBanner({
      message: `Impossibile caricare i dati Top 50: ${err.message}`,
      isError: true,
      actionLabel: 'Riprova',
      onAction: () => loadTop50Weekend(targetMeta.id)
    });
  } finally {
    if (!signal.aborted) {
      setLoading(false);
    }
  }
}

function downloadTextFile(filename, content, mimeType) {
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

function bindEvents() {
  if (els.themeToggleBtn) {
    els.themeToggleBtn.addEventListener('click', () => {
      applyTheme(isDarkTheme() ? 'light' : 'dark', { persist: true });
    });
  }

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSchemeChange = (e) => {
      let saved = null;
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
        loadTop50Weekend(state.activeWeekendId || state.top50Index[0]?.id);
      } else {
        const range =
          state.from && state.to
            ? { from: state.from, to: state.to }
            : computePresetRange(state.activePreset || 'last-7', state.latestDate || getMaxAvailableBoxOfficeDate());
        loadPeriod(range.from, range.to, range);
      }
    });
  }

  for (const btn of els.presetBtns) {
    btn.addEventListener('click', () => {
      const anchor = state.latestDate || getMaxAvailableBoxOfficeDate();
      state.activePreset = btn.dataset.preset;
      updateActivePresetButtons();
      const range = computePresetRange(state.activePreset, anchor);
      loadPeriod(range.from, range.to, range);
    });
  }

  if (els.dayStripPrevBtn && els.dayStripNextBtn && els.dayStripTrack) {
    const scrollStripBy = (direction) => {
      const step = Math.max(240, Math.round(els.dayStripTrack.clientWidth * 0.65));
      els.dayStripTrack.scrollBy({ left: direction * step, behavior: 'smooth' });
    };
    els.dayStripPrevBtn.addEventListener('click', () => scrollStripBy(-1));
    els.dayStripNextBtn.addEventListener('click', () => scrollStripBy(1));
    els.dayStripTrack.addEventListener('scroll', updateDayStripNavState, { passive: true });
    window.addEventListener('resize', updateDayStripNavState);
  }

  els.dateForm.addEventListener('submit', (e) => {
    e.preventDefault();
    state.activePreset = '';
    updateActivePresetButtons();
    loadPeriod(els.fromDateInput.value, els.toDateInput.value);
  });

  els.topChartMetricGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    state.topChartMetric = btn.dataset.metric;
    for (const b of els.topChartMetricGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b === btn);
    }
    if (state.analysis) {
      renderTopFilmsChart(els.topFilmsCanvas, state.analysis.films, state.topChartMetric);
    }
  });

  els.dailyChartModeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    state.dailyChartMode = btn.dataset.mode;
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
    state.searchQuery = e.target.value;
    renderTable();
  });

  els.countryFilterGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    state.countryFilter = btn.dataset.country;
    for (const b of els.countryFilterGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b === btn);
    }
    renderTable();
  });

  els.sortSelect.addEventListener('change', (e) => {
    state.sortKey = e.target.value;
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

async function init() {
  bindEvents();
  syncThemeToggleUi();
  setLoading(true);

  const params = new URLSearchParams(window.location.search);
  const urlView = params.get('view');
  const urlWeekend = params.get('weekend');
  const urlFrom = params.get('from');
  const urlTo = params.get('to');

  const now = new Date();
  const maxDailyDate = getMaxAvailableBoxOfficeDate(now);
  state.maxDailyDate = maxDailyDate;

  const [configRes, top50Idx] = await Promise.all([
    fetchConfiguration().catch(() => null),
    fetchTop50Index()
  ]);

  state.top50Index = top50Idx;
  if (top50Idx.length) {
    state.activeWeekendId =
      urlWeekend && top50Idx.some((x) => x.id === urlWeekend) ? urlWeekend : top50Idx[0].id;
    renderTop50WeekendButtons();
  }

  try {
    const hasValidConfig = Boolean(configRes && isValidIsoDate(configRes.currentSeasonDateTo));
    if (hasValidConfig) {
      state.config = configRes;
    }
    const candidateDate =
      hasValidConfig && configRes.currentSeasonDateTo < maxDailyDate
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
    const range = computePresetRange('last-7', state.latestDate);
    await loadPeriod(range.from, range.to, range);
  }
}

init();
