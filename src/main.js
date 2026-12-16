import './styles/main.css';
import {
  addDays,
  enumerateDates,
  formatItalianDate,
  formatItalianRange,
  getCurrentWeekRange,
  getCurrentYearRange,
  getLastWeekendRange,
  getPreviousPeriod,
  isValidIsoDate,
  shiftYearIso,
  todayIsoDate
} from './lib/dates.js';
import {
  buildBoxOfficeUrl,
  fetchBoxOffice,
  fetchConfiguration,
  fetchDailySeries,
  findLatestAvailableDate
} from './lib/cinetelApi.js';
import {
  analyzeBoxOffice,
  formatEur,
  formatInt,
  formatPct,
  formatSignedEur,
  formatSignedPct
} from './lib/analytics.js';
import { filmsToCsv, generateReport, reportToMarkdown } from './lib/reportGenerator.js';
import {
  renderCountriesChart,
  renderDailyTrendChart,
  renderDistributorsChart,
  renderDrawerFilmChart,
  renderTopFilmsChart
} from './components/charts.js';

const state = {
  from: '',
  to: '',
  latestDate: null,
  config: null,
  activePreset: 'last-7',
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
  controller: null
};

const els = {
  loadingBar: document.getElementById('loadingBar'),
  liveStatus: document.getElementById('liveStatus'),
  liveStatusText: document.getElementById('liveStatusText'),
  presetBtns: [...document.querySelectorAll('.preset-btn')],
  dateForm: document.getElementById('dateForm'),
  fromDateInput: document.getElementById('fromDateInput'),
  toDateInput: document.getElementById('toDateInput'),
  apiEndpointLink: document.getElementById('apiEndpointLink'),
  periodMetaText: document.getElementById('periodMetaText'),
  stateBanner: document.getElementById('stateBanner'),
  dashboardContent: document.getElementById('dashboardContent'),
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
  reportSentimentBadge: document.getElementById('reportSentimentBadge'),
  reportDateBadge: document.getElementById('reportDateBadge'),
  reportHeadline: document.getElementById('reportSectionTitle'),
  editorialHero: document.getElementById('editorialHero'),
  heroPulseValue: document.getElementById('heroPulseValue'),
  heroPulseDelta: document.getElementById('heroPulseDelta'),
  heroPulseCaption: document.getElementById('heroPulseCaption'),
  reportProse: document.getElementById('reportProse'),
  insightsGrid: document.getElementById('insightsGrid'),
  copyMdBtn: document.getElementById('copyMdBtn'),
  downloadMdBtn: document.getElementById('downloadMdBtn'),
  downloadCsvBtn: document.getElementById('downloadCsvBtn'),
  printReportBtn: document.getElementById('printReportBtn'),
  topChartMetricGroup: document.getElementById('topChartMetricGroup'),
  dailyChartModeGroup: document.getElementById('dailyChartModeGroup'),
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
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  drawerBadges: document.getElementById('drawerBadges'),
  drawerTitle: document.getElementById('drawerTitle'),
  drawerMeta: document.getElementById('drawerMeta'),
  drawerKpis: document.getElementById('drawerKpis'),
  drawerVerdict: document.getElementById('drawerVerdict'),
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

function syncUrl(from, to) {
  const url = new URL(window.location.href);
  url.searchParams.set('from', from);
  url.searchParams.set('to', to);
  window.history.replaceState({}, '', url);
}

function updateActivePresetButtons() {
  for (const btn of els.presetBtns) {
    btn.classList.toggle('active', btn.dataset.preset === state.activePreset);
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
      return {
        from: cfg.currentSeasonDateFrom,
        to: cfg.currentSeasonDateTo,
        orderByPresenze: true,
        compareFrom: cfg.previousSeasonDateFrom || shiftYearIso(cfg.currentSeasonDateFrom, -1),
        compareTo: cfg.previousSeasonDateTo || shiftYearIso(cfg.currentSeasonDateTo, -1)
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
  const { kpis, italianShare, highlights } = analysis;
  els.kpiIncasso.textContent = formatEur(kpis.totalIncasso, true);
  els.kpiIncassoDelta.innerHTML = formatDeltaHtml(kpis.incassoDeltaPct);

  els.kpiPresenze.textContent = formatInt(kpis.totalPresenze);
  els.kpiPresenzeDelta.innerHTML = formatDeltaHtml(kpis.presenzeDeltaPct);

  els.kpiAvgTicket.textContent = formatEur(kpis.avgTicket);
  if (kpis.avgTicketDeltaEur !== null) {
    const cls = kpis.avgTicketDeltaEur >= 0 ? 'delta-pos' : 'delta-neg';
    els.kpiAvgTicketDelta.innerHTML = `<span class="${cls}">${formatSignedEur(kpis.avgTicketDeltaEur)}</span> <span>vs periodo prec.</span>`;
  } else {
    els.kpiAvgTicketDelta.textContent = 'Media ponderata Top 10';
  }

  els.kpiItalianShare.textContent = formatPct(italianShare.incassoPct);
  els.kpiItalianSub.textContent = `${italianShare.filmCount} film (ITA + COP) • ${formatEur(italianShare.incasso, true)}`;

  if (highlights.leaderByPresenze) {
    const l = highlights.leaderByPresenze;
    els.kpiLeaderTitle.textContent = l.titolo;
    if (highlights.splitLeaders) {
      els.kpiLeaderSub.textContent = `#1 presenze (${formatInt(l.presenze)}) • #1 incassi: ${highlights.leaderByIncasso.titolo}`;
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
  if (meta.hasPrevious && kpis.incassoDeltaPct !== null) {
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
  renderTopFilmsChart(els.topFilmsCanvas, state.analysis.films, state.topChartMetric);

  if (state.trendIsTrailing) {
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
  const rows = getFilteredSortedFilms();
  els.filmsTableBody.innerHTML = '';

  if (!rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 10;
    td.style.textAlign = 'center';
    td.style.padding = '24px';
    td.style.color = '#8a8880';
    td.textContent = 'Nessun film corrisponde ai filtri selezionati.';
    tr.appendChild(td);
    els.filmsTableBody.appendChild(tr);
    return;
  }

  const maxIncasso = Math.max(...state.analysis.films.map((x) => x.incasso), 1);

  for (const f of rows) {
    const ratio = Math.max(0, Math.min(1, f.incasso / maxIncasso));
    const dynWght = Math.round(380 + ratio * 380);
    const dynWdth = Math.round(78 + ratio * 22);
    const dynSize = `${(0.95 + ratio * 0.25).toFixed(3)}rem`;
    const tr = document.createElement('tr');
    tr.tabIndex = 0;
    tr.addEventListener('click', () => openDrawer(f.progFilm));
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDrawer(f.progFilm);
      }
    });

    // 1. Rank
    const tdPos = document.createElement('td');
    tdPos.className = 'num';
    const rankPill = document.createElement('span');
    rankPill.className = `rank-pill ${f.pos === 1 ? 'rank-1' : ''}`;
    rankPill.textContent = String(f.pos);
    tdPos.appendChild(rankPill);

    // 2. Rank variation
    const tdVar = document.createElement('td');
    tdVar.className = 'center';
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

    // 3. Title + Dist + Tag
    const tdFilm = document.createElement('td');
    const filmCell = document.createElement('div');
    filmCell.className = 'film-cell';

    const titleRow = document.createElement('div');
    titleRow.className = 'film-title-row';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'film-title';
    titleSpan.textContent = f.titolo;
    titleSpan.style.setProperty('--film-wght', String(dynWght));
    titleSpan.style.setProperty('--film-wdth', String(dynWdth));
    titleSpan.style.setProperty('--film-size', dynSize);

    const statusBadge = document.createElement('span');
    statusBadge.className = `badge badge-${f.statusTone}`;
    statusBadge.textContent = f.statusTag;

    titleRow.append(titleSpan, statusBadge);

    const distSpan = document.createElement('span');
    distSpan.className = 'film-dist';
    distSpan.textContent = f.distribuzione;

    filmCell.append(titleRow, distSpan);
    tdFilm.appendChild(filmCell);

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
      const weekLabel = f.weeksInTheaters ? `Sett. ${f.weeksInTheaters}` : '';
      tdRelease.innerHTML = `<span>${formatItalianDate(f.releaseIso)}</span><br><small style="color:var(--ink-muted)">${weekLabel}</small>`;
    } else {
      tdRelease.textContent = '—';
    }

    // 6. Period incasso + share bar
    const tdInc = document.createElement('td');
    tdInc.className = 'num';
    tdInc.innerHTML = `
      <div class="share-bar-wrap">
        <strong>${formatEur(f.incasso)}</strong>
        <div class="share-bar-track">
          <div class="share-bar-fill" style="width:${Math.min(100, f.incassoShare).toFixed(1)}%"></div>
        </div>
      </div>
    `;

    // 7. Delta %
    const tdDelta = document.createElement('td');
    tdDelta.className = 'num';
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
    tdAll.innerHTML = `<div>${formatEur(f.allIncasso)}</div><small style="color:var(--ink-muted)">${formatInt(f.allPresenze)} pres.</small>`;

    tr.append(tdPos, tdVar, tdFilm, tdNat, tdRelease, tdInc, tdDelta, tdPres, tdAvg, tdAll);
    els.filmsTableBody.appendChild(tr);
  }
}

function openDrawer(progFilm) {
  if (!state.analysis) return;
  const film = state.analysis.films.find((f) => f.progFilm === progFilm);
  if (!film) return;
  state.selectedFilmId = progFilm;

  els.drawerBadges.innerHTML = `
    <span class="badge badge-gold">#${film.pos} in classifica</span>
    <span class="badge badge-${film.statusTone}">${film.statusTag}</span>
    <span class="country-chip">${film.nazione}</span>
  `;
  els.drawerTitle.textContent = film.titolo;
  els.drawerMeta.textContent = `${film.distribuzione} • Prima programmazione: ${film.releaseIso ? formatItalianDate(film.releaseIso) : 'n.d.'}`;

  els.drawerKpis.innerHTML = `
    <div class="drawer-kpi">
      <span>Incasso periodo</span>
      <strong>${formatEur(film.incasso)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Presenze periodo</span>
      <strong>${formatInt(film.presenze)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Biglietto medio</span>
      <strong>${formatEur(film.avgTicket)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Quota Top 10</span>
      <strong>${formatPct(film.incassoShare)}</strong>
    </div>
    <div class="drawer-kpi">
      <span>Cumulativo totale</span>
      <strong>${formatEur(film.allIncasso)}</strong>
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

  const history = state.trendSeries.map((day) => {
    const match = day.items.find((d) => d.progFilm === film.progFilm);
    return {
      date: day.date,
      incasso: match ? match.incasso : 0,
      presenze: match ? match.presenze : 0,
      pos: match ? match.pos : null
    };
  });

  els.drawerBackdrop.classList.remove('hidden');
  els.filmDrawer.classList.remove('hidden');
  renderDrawerFilmChart(els.drawerFilmCanvas, history);
}

function closeDrawer() {
  state.selectedFilmId = null;
  els.drawerBackdrop.classList.add('hidden');
  els.filmDrawer.classList.add('hidden');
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
    btn.className = 'btn btn-primary';
    btn.textContent = actionLabel;
    btn.addEventListener('click', onAction);
    els.stateBanner.appendChild(btn);
  }
}

function hideBanner() {
  els.stateBanner.classList.add('hidden');
}

async function loadPeriod(from, to, { orderByPresenze = false, compareFrom, compareTo } = {}) {
  if (state.controller) {
    state.controller.abort();
  }
  const controller = new AbortController();
  state.controller = controller;
  const { signal } = controller;

  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    showBanner({ message: 'Intervallo di date non valido. Verifica il formato YYYY-MM-DD.', isError: true });
    return;
  }

  if (from > to) {
    [from, to] = [to, from];
  }

  state.from = from;
  state.to = to;
  els.fromDateInput.value = from;
  els.toDateInput.value = to;
  syncUrl(from, to);

  const apiUrl = buildBoxOfficeUrl(from, to, orderByPresenze);
  els.apiEndpointLink.href = apiUrl;
  els.apiEndpointLink.textContent = apiUrl;

  const contiguous = getPreviousPeriod(from, to);
  const daysCount = contiguous.daysCount;
  const prevFrom = compareFrom && isValidIsoDate(compareFrom) ? compareFrom : contiguous.prevFrom;
  const prevTo = compareTo && isValidIsoDate(compareTo) ? compareTo : contiguous.prevTo;
  els.periodMetaText.textContent = `${daysCount} ${daysCount === 1 ? 'giorno' : 'giorni'} • Confronto: ${formatItalianRange(prevFrom, prevTo)}`;

  setLoading(true);
  hideBanner();

  try {
    // Build daily series dates (if single day or > 14 days, sample trailing 7 or up to 14 days)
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
        message: `Nessun dato pubblicato da Cinetel per ${formatItalianRange(from, to)} (HTTP 204 No Content).`,
        actionLabel: state.latestDate ? `Vai all'ultimo giorno disponibile (${formatItalianDate(state.latestDate)})` : null,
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
      current,
      previous,
      dailySeries: trendIsTrailing ? [] : dailySeries,
      from,
      to,
      prevFrom,
      prevTo,
      apiUrl
    });
    const report = generateReport(analysis);

    state.analysis = analysis;
    state.report = report;
    state.trendSeries = dailySeries;
    state.trendIsTrailing = trendIsTrailing;

    renderKpis(analysis);
    renderReport(analysis, report);
    renderCharts();
    renderTable();
  } catch (err) {
    if (err.name === 'AbortError') return;
    els.liveStatus.classList.add('error');
    showBanner({
      message: `Impossibile recuperare i dati da Cinetel: ${err.message}`,
      isError: true,
      actionLabel: 'Riprova',
      onAction: () => loadPeriod(from, to)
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
  for (const btn of els.presetBtns) {
    btn.addEventListener('click', () => {
      const anchor = state.latestDate || todayIsoDate();
      state.activePreset = btn.dataset.preset;
      updateActivePresetButtons();
      const range = computePresetRange(state.activePreset, anchor);
      loadPeriod(range.from, range.to, range);
    });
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
      downloadTextFile(`boxoffice-${state.from}_${state.to}.md`, md, 'text/markdown;charset=utf-8');
      showToast('Report Markdown scaricato');
    }
  });

  els.downloadMdBtn.addEventListener('click', () => {
    if (!state.analysis || !state.report) return;
    const md = reportToMarkdown(state.analysis, state.report);
    downloadTextFile(`boxoffice-${state.from}_${state.to}.md`, md, 'text/markdown;charset=utf-8');
    showToast('File Markdown scaricato');
  });

  els.downloadCsvBtn.addEventListener('click', () => {
    if (!state.analysis) return;
    const csv = filmsToCsv(state.analysis);
    downloadTextFile(`cinetel-top10-${state.from}_${state.to}.csv`, csv, 'text/csv;charset=utf-8');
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
  setLoading(true);

  const params = new URLSearchParams(window.location.search);
  const urlFrom = params.get('from');
  const urlTo = params.get('to');

  const today = todayIsoDate();
  try {
    const config = await fetchConfiguration();
    state.config = config;
    const latestFromConfig = isValidIsoDate(config.currentSeasonDateTo)
      ? config.currentSeasonDateTo
      : null;

    if (latestFromConfig) {
      state.latestDate = latestFromConfig;
    } else {
      const { latestDate } = await findLatestAvailableDate(today, 10);
      state.latestDate = latestDate || addDays(today, -1);
    }

    els.liveStatus.classList.remove('error');
    els.liveStatusText.textContent = `Dati live Cinetel • agg. al ${formatItalianDate(state.latestDate)}`;
  } catch {
    try {
      const { latestDate } = await findLatestAvailableDate(today, 10);
      state.latestDate = latestDate || addDays(today, -1);
      els.liveStatus.classList.remove('error');
      els.liveStatusText.textContent = latestDate
        ? `Dati live Cinetel • agg. al ${formatItalianDate(latestDate)}`
        : 'Dati live Cinetel';
    } catch {
      state.latestDate = addDays(today, -1);
      els.liveStatus.classList.add('error');
      els.liveStatusText.textContent = 'Errore rilevamento ultimo giorno';
    }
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
