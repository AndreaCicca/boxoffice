import {
  Chart,
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  DoughnutController,
  ArcElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler
} from 'chart.js';
import { formatEur, formatInt, formatPct } from '../lib/analytics.js';
import { formatItalianDayShort } from '../lib/dates.js';

Chart.register(
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  DoughnutController,
  ArcElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler
);

Chart.defaults.color = '#5A5954';
Chart.defaults.font.family = "'Bricolage Grotesque', -apple-system, sans-serif";

const EDITORIAL_PALETTE = [
  '#141413',
  '#C43723',
  '#9B6A12',
  '#166534',
  '#475569',
  '#78716C',
  '#0E6280',
  '#A8A29E',
  '#5B3CC4',
  '#D6D3CD'
];

const TOOLTIP_STYLE = {
  backgroundColor: '#141413',
  titleColor: '#F6F4EE',
  bodyColor: '#F6F4EE',
  borderColor: 'rgba(20, 20, 19, 0.2)',
  borderWidth: 1,
  cornerRadius: 3,
  padding: 10
};

const GRID_COLOR = 'rgba(20, 20, 19, 0.08)';

function truncate(str, max = 28) {
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

const instances = new Map();

function upsertChart(id, canvas, config) {
  const existing = instances.get(id);
  if (existing) {
    existing.destroy();
  }
  const chart = new Chart(canvas, config);
  instances.set(id, chart);
  return chart;
}

export function renderTopFilmsChart(canvas, films, metric = 'incasso') {
  const sorted = [...films]
    .sort((a, b) => {
      if (metric === 'presenze') return b.presenze - a.presenze;
      if (metric === 'avgPerCinema') return b.avgPerCinema - a.avgPerCinema;
      if (metric === 'allIncasso') return b.allIncasso - a.allIncasso;
      if (metric === 'avgTicket') return b.avgTicket - a.avgTicket;
      return b.incasso - a.incasso;
    })
    .slice(0, 10);

  const labels = sorted.map((f) => `${f.pos}. ${truncate(f.titolo, 26)}`);
  const values = sorted.map((f) => {
    if (metric === 'presenze') return f.presenze;
    if (metric === 'avgPerCinema') return f.avgPerCinema;
    if (metric === 'allIncasso') return f.allIncasso;
    if (metric === 'avgTicket') return f.avgTicket;
    return f.incasso;
  });

  const leadColor = metric === 'allIncasso' ? '#9B6A12' : '#C43723';
  const barColors = sorted.map((_, idx) => (idx === 0 ? leadColor : '#242321'));

  upsertChart('topFilms', canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: barColors,
          borderRadius: 2,
          barThickness: 16
        }
      ]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...TOOLTIP_STYLE,
          callbacks: {
            label(ctx) {
              const v = ctx.parsed.x;
              if (metric === 'presenze') return ` ${formatInt(v)} spettatori`;
              if (metric === 'avgPerCinema') return ` ${formatEur(v, true)} / sala`;
              return ` ${formatEur(v)}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: GRID_COLOR },
          border: { display: false },
          ticks: {
            color: '#5A5954',
            callback(val) {
              if (metric === 'presenze') return formatInt(val);
              if (metric === 'avgTicket') return `€${Number(val).toFixed(0)}`;
              if (val >= 1000000) return `€${(val / 1000000).toFixed(1)}M`;
              if (val >= 1000) return `€${(val / 1000).toFixed(0)}k`;
              return `€${val}`;
            }
          }
        },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: '#141413', font: { size: 11, weight: '500' } }
        }
      }
    }
  });
}

export function renderDailyTrendChart(canvas, dailySeries, films, mode = 'market') {
  const labels = dailySeries.map((d) => d.label || formatItalianDayShort(d.date, true));

  if (mode === 'top3') {
    const top3 = films.slice(0, 3);
    const top3Colors = ['#C43723', '#141413', '#166534'];
    const datasets = top3.map((film, idx) => ({
      type: 'line',
      label: truncate(film.titolo, 24),
      data: dailySeries.map((day) => {
        if (day.missing) return null;
        const hit = day.items.find(
          (x) => x.progFilm === film.progFilm || x.titolo === film.titolo
        );
        return hit ? hit.incasso : 0;
      }),
      borderColor: top3Colors[idx],
      backgroundColor: top3Colors[idx],
      spanGaps: false,
      tension: 0.28,
      pointRadius: 3.5,
      borderWidth: 2.2
    }));

    upsertChart('dailyTrend', canvas, {
      type: 'line',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 10, color: '#141413' } },
          tooltip: {
            ...TOOLTIP_STYLE,
            callbacks: {
              label(ctx) {
                if (ctx.parsed.y === null || ctx.parsed.y === undefined) {
                  return ` ${ctx.dataset.label}: dato non disponibile`;
                }
                return ` ${ctx.dataset.label}: ${formatEur(ctx.parsed.y)}`;
              }
            }
          }
        },
        scales: {
          x: { grid: { display: false }, border: { display: false } },
          y: {
            grid: { color: GRID_COLOR },
            border: { display: false },
            ticks: {
              callback: (v) => (v >= 1000 ? `€${(v / 1000).toFixed(0)}k` : `€${v}`)
            }
          }
        }
      }
    });
    return;
  }

  upsertChart('dailyTrend', canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: 'Incasso (€)',
          data: dailySeries.map((d) => (d.missing ? null : d.totalIncasso)),
          backgroundColor: 'rgba(20, 20, 19, 0.85)',
          borderRadius: 2,
          yAxisID: 'y'
        },
        {
          type: 'line',
          label: 'Presenze',
          data: dailySeries.map((d) => (d.missing ? null : d.totalPresenze)),
          borderColor: '#C43723',
          backgroundColor: '#C43723',
          spanGaps: false,
          tension: 0.28,
          pointRadius: 3.5,
          borderWidth: 2.2,
          yAxisID: 'y1'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', labels: { boxWidth: 10, color: '#141413' } },
        tooltip: {
          ...TOOLTIP_STYLE,
          callbacks: {
            label(ctx) {
              if (ctx.parsed.y === null || ctx.parsed.y === undefined) {
                return ctx.datasetIndex === 0 ? ' Incasso: non pubblicato' : ' Presenze: non pubblicato';
              }
              if (ctx.datasetIndex === 0) return ` Incasso: ${formatEur(ctx.parsed.y)}`;
              return ` Presenze: ${formatInt(ctx.parsed.y)}`;
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false }, border: { display: false } },
        y: {
          position: 'left',
          grid: { color: GRID_COLOR },
          border: { display: false },
          ticks: {
            callback: (v) => (v >= 1000 ? `€${(v / 1000).toFixed(0)}k` : `€${v}`)
          }
        },
        y1: {
          position: 'right',
          grid: { drawOnChartArea: false },
          border: { display: false },
          ticks: {
            callback: (v) => formatInt(v)
          }
        }
      }
    }
  });
}

export function renderDistributorsChart(canvas, byDistributor) {
  const top = byDistributor.slice(0, 8);
  upsertChart('distributors', canvas, {
    type: 'bar',
    data: {
      labels: top.map((d) => truncate(d.name, 22)),
      datasets: [
        {
          data: top.map((d) => d.incasso),
          backgroundColor: top.map((_, i) => EDITORIAL_PALETTE[i % EDITORIAL_PALETTE.length]),
          borderRadius: 2,
          barThickness: 16
        }
      ]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...TOOLTIP_STYLE,
          callbacks: {
            label(ctx) {
              const item = top[ctx.dataIndex];
              return ` ${formatEur(item.incasso)} (${formatPct(item.sharePct)})`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: GRID_COLOR },
          border: { display: false },
          ticks: {
            callback: (v) => (v >= 1000 ? `€${(v / 1000).toFixed(0)}k` : `€${v}`)
          }
        },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: '#141413', font: { size: 11, weight: '500' } }
        }
      }
    }
  });
}

export function renderCountriesChart(canvas, byCountry) {
  upsertChart('countries', canvas, {
    type: 'doughnut',
    data: {
      labels: byCountry.map((c) => `${c.label} (${c.code})`),
      datasets: [
        {
          data: byCountry.map((c) => c.incasso),
          backgroundColor: byCountry.map((_, i) => EDITORIAL_PALETTE[i % EDITORIAL_PALETTE.length]),
          borderColor: '#F6F4EE',
          borderWidth: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '64%',
      plugins: {
        legend: {
          position: 'right',
          labels: { color: '#141413', boxWidth: 11, padding: 12 }
        },
        tooltip: {
          ...TOOLTIP_STYLE,
          callbacks: {
            label(ctx) {
              const item = byCountry[ctx.dataIndex];
              return ` ${formatEur(item.incasso)} (${formatPct(item.sharePct)})`;
            }
          }
        }
      }
    }
  });
}

function hexToRgba(hex, alpha) {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(196, 55, 35, ${alpha})`;
}

export function renderDrawerFilmChart(canvas, dailyHistory, accentColor = '#C43723') {
  const strokeColor =
    typeof accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(accentColor)
      ? accentColor
      : '#C43723';
  upsertChart('drawerFilm', canvas, {
    type: 'line',
    data: {
      labels: dailyHistory.map((d) => d.label || formatItalianDayShort(d.date, true)),
      datasets: [
        {
          label: 'Incasso (€)',
          data: dailyHistory.map((d) => d.incasso),
          borderColor: strokeColor,
          pointBackgroundColor: strokeColor,
          backgroundColor: hexToRgba(strokeColor, 0.14),
          fill: true,
          tension: 0.28,
          pointRadius: 3.5,
          borderWidth: 2.2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...TOOLTIP_STYLE,
          callbacks: {
            label(ctx) {
              const point = dailyHistory[ctx.dataIndex];
              const posTxt = point.pos ? ` • #${point.pos}` : ' • fuori Top 10';
              return ` ${formatEur(point.incasso)} (${formatInt(point.presenze)} pres.${posTxt})`;
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false }, border: { display: false } },
        y: {
          grid: { color: GRID_COLOR },
          border: { display: false },
          ticks: {
            callback: (v) => (v >= 1000 ? `€${(v / 1000).toFixed(0)}k` : `€${v}`)
          }
        }
      }
    }
  });
}
