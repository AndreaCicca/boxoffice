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

const EDITORIAL_PALETTE_LIGHT = [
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

const EDITORIAL_PALETTE_DARK = [
  '#F3EFE6',
  '#F06449',
  '#E2AE48',
  '#52C97E',
  '#8EA4BA',
  '#B6ACA0',
  '#5CC3E0',
  '#7D776E',
  '#A992F8',
  '#4F4B45'
];

function getChartTheme() {
  const isDark =
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';

  if (isDark) {
    return {
      isDark: true,
      ink: '#F3EFE6',
      inkSecondary: '#B6B0A4',
      grid: 'rgba(243, 239, 230, 0.10)',
      paper: '#0E0D0C',
      vermilion: '#F06449',
      vermilionRgba: (a) => `rgba(240, 100, 73, ${a})`,
      bronze: '#E2AE48',
      barMain: '#D8D1C4',
      barMarket: 'rgba(243, 239, 230, 0.82)',
      top3: ['#F06449', '#F3EFE6', '#52C97E'],
      palette: EDITORIAL_PALETTE_DARK,
      tooltip: {
        backgroundColor: '#1C1A18',
        titleColor: '#F3EFE6',
        bodyColor: '#E4DFD4',
        borderColor: 'rgba(243, 239, 230, 0.20)',
        borderWidth: 1,
        cornerRadius: 3,
        padding: 10
      }
    };
  }

  return {
    isDark: false,
    ink: '#141413',
    inkSecondary: '#4E4D48',
    grid: 'rgba(20, 20, 19, 0.08)',
    paper: '#FAF9F6',
    vermilion: '#C43723',
    vermilionRgba: (a) => `rgba(196, 55, 35, ${a})`,
    bronze: '#9B6A12',
    barMain: '#242321',
    barMarket: 'rgba(20, 20, 19, 0.85)',
    top3: ['#C43723', '#141413', '#166534'],
    palette: EDITORIAL_PALETTE_LIGHT,
    tooltip: {
      backgroundColor: '#141413',
      titleColor: '#F6F4EE',
      bodyColor: '#F6F4EE',
      borderColor: 'rgba(20, 20, 19, 0.2)',
      borderWidth: 1,
      cornerRadius: 3,
      padding: 10
    }
  };
}

function truncate(str, max = 28) {
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

const instances = new Map();

function upsertChart(id, canvas, config) {
  Chart.defaults.color = getChartTheme().inkSecondary;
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

  const theme = getChartTheme();
  const leadColor = metric === 'allIncasso' ? theme.bronze : theme.vermilion;
  const barColors = sorted.map((_, idx) => (idx === 0 ? leadColor : theme.barMain));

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
          ...theme.tooltip,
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
          grid: { color: theme.grid },
          border: { display: false },
          ticks: {
            color: theme.inkSecondary,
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
          ticks: { color: theme.ink, font: { size: 11, weight: '500' } }
        }
      }
    }
  });
}

export function renderDailyTrendChart(canvas, dailySeries, films, mode = 'market') {
  const theme = getChartTheme();
  const labels = dailySeries.map((d) => d.label || formatItalianDayShort(d.date, true));

  if (mode === 'top3') {
    const top3 = films.slice(0, 3);
    const top3Colors = theme.top3;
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
          legend: { position: 'top', labels: { boxWidth: 10, color: theme.ink } },
          tooltip: {
            ...theme.tooltip,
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
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: theme.inkSecondary }
          },
          y: {
            grid: { color: theme.grid },
            border: { display: false },
            ticks: {
              color: theme.inkSecondary,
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
          backgroundColor: theme.barMarket,
          borderRadius: 2,
          yAxisID: 'y'
        },
        {
          type: 'line',
          label: 'Presenze',
          data: dailySeries.map((d) => (d.missing ? null : d.totalPresenze)),
          borderColor: theme.vermilion,
          backgroundColor: theme.vermilion,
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
        legend: { position: 'top', labels: { boxWidth: 10, color: theme.ink } },
        tooltip: {
          ...theme.tooltip,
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
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: theme.inkSecondary }
        },
        y: {
          position: 'left',
          grid: { color: theme.grid },
          border: { display: false },
          ticks: {
            color: theme.inkSecondary,
            callback: (v) => (v >= 1000 ? `€${(v / 1000).toFixed(0)}k` : `€${v}`)
          }
        },
        y1: {
          position: 'right',
          grid: { drawOnChartArea: false },
          border: { display: false },
          ticks: {
            color: theme.inkSecondary,
            callback: (v) => formatInt(v)
          }
        }
      }
    }
  });
}

export function renderDistributorsChart(canvas, byDistributor) {
  const theme = getChartTheme();
  const top = byDistributor.slice(0, 8);
  upsertChart('distributors', canvas, {
    type: 'bar',
    data: {
      labels: top.map((d) => truncate(d.name, 22)),
      datasets: [
        {
          data: top.map((d) => d.incasso),
          backgroundColor: top.map((_, i) => theme.palette[i % theme.palette.length]),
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
          ...theme.tooltip,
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
          grid: { color: theme.grid },
          border: { display: false },
          ticks: {
            color: theme.inkSecondary,
            callback: (v) => (v >= 1000 ? `€${(v / 1000).toFixed(0)}k` : `€${v}`)
          }
        },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: theme.ink, font: { size: 11, weight: '500' } }
        }
      }
    }
  });
}

export function renderCountriesChart(canvas, byCountry) {
  const theme = getChartTheme();
  upsertChart('countries', canvas, {
    type: 'doughnut',
    data: {
      labels: byCountry.map((c) => `${c.label} (${c.code})`),
      datasets: [
        {
          data: byCountry.map((c) => c.incasso),
          backgroundColor: byCountry.map((_, i) => theme.palette[i % theme.palette.length]),
          borderColor: theme.paper,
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
          labels: { color: theme.ink, boxWidth: 11, padding: 12 }
        },
        tooltip: {
          ...theme.tooltip,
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

function hexToRgba(hex, alpha, fallbackRgba) {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return fallbackRgba || `rgba(196, 55, 35, ${alpha})`;
}

export function renderDrawerFilmChart(canvas, dailyHistory, accentColor) {
  const theme = getChartTheme();
  const strokeColor =
    typeof accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(accentColor)
      ? accentColor
      : theme.vermilion;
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
          backgroundColor: hexToRgba(strokeColor, theme.isDark ? 0.2 : 0.14, theme.vermilionRgba(0.14)),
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
          ...theme.tooltip,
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
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: theme.inkSecondary }
        },
        y: {
          grid: { color: theme.grid },
          border: { display: false },
          ticks: {
            color: theme.inkSecondary,
            callback: (v) => (v >= 1000 ? `€${(v / 1000).toFixed(0)}k` : `€${v}`)
          }
        }
      }
    }
  });
}
