import { formatItalianDate, formatItalianRange } from './dates.js';
import {
  formatEur,
  formatInt,
  formatPct,
  formatSignedEur,
  formatSignedPct
} from './analytics.js';

function getSentiment(incassoDeltaPct, hasPrevious) {
  if (!hasPrevious || incassoDeltaPct === null) {
    return { tone: 'neutral', label: 'Istantanea di periodo' };
  }
  if (incassoDeltaPct >= 5) {
    return { tone: 'positive', label: 'Mercato in espansione' };
  }
  if (incassoDeltaPct <= -5) {
    return { tone: 'negative', label: 'Mercato in contrazione' };
  }
  return { tone: 'neutral', label: 'Mercato sostanzialmente stabile' };
}

/**
 * Generate an automatic Italian editorial report from analyzed box office data.
 */
export function generateReport(analysis) {
  const { meta, kpis, films, italianShare, highlights, byCountry } = analysis;
  const rangeLabel = formatItalianRange(meta.from, meta.to);
  const prevRangeLabel = formatItalianRange(meta.prevFrom, meta.prevTo);
  const sentiment = getSentiment(kpis.incassoDeltaPct, meta.hasPrevious);

  if (!films.length) {
    return {
      headline: `Nessun dato disponibile per ${rangeLabel}`,
      sentiment: { tone: 'neutral', label: 'Dati non pubblicati' },
      executiveParagraphs: [
        `Cinetel non ha ancora pubblicato rilevazioni per il periodo ${rangeLabel} (risposta vuota o HTTP 204).`
      ],
      insights: []
    };
  }

  const { leaderByPresenze, leaderByIncasso, splitLeaders } = highlights;

  let headline;
  if (splitLeaders) {
    headline = `${leaderByPresenze.titolo} guida per presenze, ma ${leaderByIncasso.titolo} incassa di più`;
  } else {
    headline = `${leaderByPresenze.titolo} domina il box office (${formatPct(leaderByPresenze.incassoShare)} degli incassi Top 10)`;
  }

  // Paragraph 1: Market Overview
  const dayWord = meta.daysCount === 1 ? 'nella giornata del' : `nel periodo (${meta.daysCount} giorni)`;
  let p1 = `La Top 10 Cinetel ${dayWord} ${rangeLabel} registra ${formatEur(kpis.totalIncasso)} di incasso complessivo e ${formatInt(kpis.totalPresenze)} spettatori in sala, con un prezzo medio del biglietto di ${formatEur(kpis.avgTicket)}.`;
  if (meta.hasPrevious && kpis.incassoDeltaPct !== null) {
    const dir = kpis.incassoDeltaPct >= 0 ? 'in crescita' : 'in calo';
    p1 += ` Rispetto al periodo equivalente precedente (${prevRangeLabel}), il botteghino risulta ${dir} del ${formatPct(Math.abs(kpis.incassoDeltaPct))} a valore (${formatSignedPct(kpis.presenzeDeltaPct)} sulle presenze).`;
  }
  p1 += ` I primi tre titoli concentrano il ${formatPct(kpis.top3IncassoShare)} degli incassi della Top 10.`;

  // Paragraph 2: Leadership & Chart Dynamics
  let p2;
  if (splitLeaders) {
    p2 = `La classifica ufficiale Cinetel — ordinata per biglietti venduti — vede al 1° posto ${leaderByPresenze.titolo} (${leaderByPresenze.distribuzione}) con ${formatInt(leaderByPresenze.presenze)} presenze e ${formatEur(leaderByPresenze.incasso)} (biglietto medio ${formatEur(leaderByPresenze.avgTicket)}). Tuttavia, al 2° posto per presenze, ${leaderByIncasso.titolo} (${leaderByIncasso.distribuzione}) conquista il primato negli incassi con ${formatEur(leaderByIncasso.incasso)} grazie a un biglietto medio più alto (${formatEur(leaderByIncasso.avgTicket)} su ${formatInt(leaderByIncasso.presenze)} ingressi).`;
  } else {
    p2 = `In vetta alla classifica si impone ${leaderByPresenze.titolo} (${leaderByPresenze.distribuzione}), che raccoglie ${formatEur(leaderByPresenze.incasso)} con ${formatInt(leaderByPresenze.presenze)} presenze (${formatPct(leaderByPresenze.presenzeShare)} del pubblico Top 10).`;
    if (leaderByPresenze.isPreview) {
      p2 += ` Si tratta di un risultato ottenuto in anteprima rispetto all'uscita ufficiale prevista per il ${formatItalianDate(leaderByPresenze.releaseIso)}.`;
    } else if (leaderByPresenze.allIncasso > 0) {
      p2 += ` Il titolo raggiunge così ${formatEur(leaderByPresenze.allIncasso)} di cumulativo totale (${formatInt(leaderByPresenze.allPresenze)} spettatori).`;
    }
  }

  if (highlights.previews.length > 0 && !leaderByPresenze.isPreview) {
    const pv = highlights.previews[0];
    p2 += ` Da segnalare anche l'anteprima di ${pv.titolo} al #${pv.pos} con ${formatEur(pv.incasso)}.`;
  } else if (highlights.newEntries.length > 0) {
    const ne = highlights.newEntries[0];
    p2 += ` Tra le novità spicca l'ingresso di ${ne.titolo} al #${ne.pos} (${formatEur(ne.incasso)}).`;
  }

  // Paragraph 3: Market Composition
  const usaEntry = byCountry.find((c) => c.code === 'USA');
  let p3 = `Sul fronte produttivo, il cinema italiano e le co-produzioni (ITA + COP) rappresentano ${italianShare.filmCount} ${italianShare.filmCount === 1 ? 'titolo' : 'titoli'} in Top 10 e valgono il ${formatPct(italianShare.incassoPct)} degli incassi (${formatEur(italianShare.incasso)}), con il ${formatPct(italianShare.presenzePct)} delle presenze.`;
  if (usaEntry) {
    p3 += ` Le produzioni statunitensi coprono invece il ${formatPct(usaEntry.sharePct)} del totale (${usaEntry.filmCount} ${usaEntry.filmCount === 1 ? 'film' : 'film'}).`;
  }
  if (highlights.topDistributor) {
    p3 += ` Tra i distributori guida ${highlights.topDistributor.name} con una quota del ${formatPct(highlights.topDistributor.sharePct)} (${highlights.topDistributor.filmCount} ${highlights.topDistributor.filmCount === 1 ? 'titolo' : 'titoli'}).`;
  }

  // Structured Insight Cards
  const insights = [];

  if (highlights.previews.length > 0) {
    const pvList = highlights.previews.map((f) => `${f.titolo} (#${f.pos}, ${formatEur(f.incasso)})`).join('; ');
    insights.push({
      category: 'Anteprime',
      tone: 'violet',
      title: `${highlights.previews.length} ${highlights.previews.length === 1 ? 'titolo in anteprima' : 'titoli in anteprima'}`,
      metric: formatEur(highlights.previews.reduce((s, f) => s + f.incasso, 0), true),
      body: pvList
    });
  } else if (highlights.newEntries.length > 0) {
    const neList = highlights.newEntries.slice(0, 3).map((f) => `${f.titolo} (#${f.pos})`).join(', ');
    insights.push({
      category: 'Novità in sala',
      tone: 'cyan',
      title: `${highlights.newEntries.length} ${highlights.newEntries.length === 1 ? 'nuovo ingresso' : 'nuovi ingressi'} in Top 10`,
      metric: formatEur(highlights.newEntries.reduce((s, f) => s + f.incasso, 0), true),
      body: `Nuovi arrivi nel periodo: ${neList}.`
    });
  }

  if (highlights.biggestGainer) {
    const g = highlights.biggestGainer;
    insights.push({
      category: 'Miglior slancio',
      tone: 'emerald',
      title: g.titolo,
      metric: formatSignedPct(g.incassoDeltaPct),
      body: `Cresce da ${formatEur(g.prevIncasso)} a ${formatEur(g.incasso)} rispetto a ${prevRangeLabel}.`
    });
  }

  if (highlights.biggestDropper) {
    const d = highlights.biggestDropper;
    insights.push({
      category: 'Maggior flessione',
      tone: 'rose',
      title: d.titolo,
      metric: formatSignedPct(d.incassoDeltaPct),
      body: `Scende da ${formatEur(d.prevIncasso)} a ${formatEur(d.incasso)} rispetto al periodo precedente.`
    });
  }

  if (highlights.highestAvgTicket && highlights.lowestAvgTicket && highlights.highestAvgTicket.progFilm !== highlights.lowestAvgTicket.progFilm) {
    insights.push({
      category: 'Prezzo medio biglietto',
      tone: 'amber',
      title: `Forbice da ${formatEur(highlights.lowestAvgTicket.avgTicket)} a ${formatEur(highlights.highestAvgTicket.avgTicket)}`,
      metric: formatEur(kpis.avgTicket),
      body: `Media più alta per ${highlights.highestAvgTicket.titolo}, più accessibile per ${highlights.lowestAvgTicket.titolo}.`
    });
  }

  if (highlights.topDistributor) {
    const td = highlights.topDistributor;
    insights.push({
      category: 'Distributore leader',
      tone: 'gold',
      title: td.name,
      metric: formatPct(td.sharePct),
      body: `${formatEur(td.incasso)} con ${td.filmCount} ${td.filmCount === 1 ? 'titolo' : 'titoli'} in Top 10 (${td.titles.join(', ')}).`
    });
  }

  if (highlights.highestCumulative) {
    const hc = highlights.highestCumulative;
    insights.push({
      category: 'Cumulativo totale più alto',
      tone: 'slate',
      title: hc.titolo,
      metric: formatEur(hc.allIncasso, true),
      body: `${formatInt(hc.allPresenze)} spettatori complessivi dall'uscita (${hc.releaseIso ? formatItalianDate(hc.releaseIso) : 'n.d.'}).`
    });
  }

  return {
    headline,
    sentiment,
    executiveParagraphs: [p1, p2, p3],
    insights: insights.slice(0, 6)
  };
}

/**
 * Render full report and Top 10 table as Markdown.
 */
export function reportToMarkdown(analysis, report) {
  const { meta, kpis, films, byDistributor, italianShare } = analysis;
  const rangeLabel = formatItalianRange(meta.from, meta.to);
  const prevRangeLabel = formatItalianRange(meta.prevFrom, meta.prevTo);

  const lines = [];
  lines.push(`# Report Box Office Italia — ${rangeLabel}`);
  lines.push('');
  lines.push(`**Stato mercato:** ${report.sentiment.label}`);
  lines.push(`**Titolo chiave:** ${report.headline}`);
  lines.push('');
  lines.push('## Riepilogo KPI (Top 10 Cinetel)');
  lines.push('');
  lines.push('| Indicatore | Valore | Confronto vs ' + prevRangeLabel + ' |');
  lines.push('| --- | ---: | ---: |');
  lines.push(`| Incasso Top 10 | ${formatEur(kpis.totalIncasso)} | ${formatSignedPct(kpis.incassoDeltaPct)} |`);
  lines.push(`| Presenze Top 10 | ${formatInt(kpis.totalPresenze)} | ${formatSignedPct(kpis.presenzeDeltaPct)} |`);
  lines.push(`| Biglietto medio | ${formatEur(kpis.avgTicket)} | ${formatSignedEur(kpis.avgTicketDeltaEur)} |`);
  lines.push(`| Quota cinema italiano (ITA + COP) | ${formatPct(italianShare.incassoPct)} (${italianShare.filmCount} film) | — |`);
  lines.push(`| Concentrazione Top 3 | ${formatPct(kpis.top3IncassoShare)} | — |`);
  lines.push('');
  lines.push('## Sintesi editoriale');
  lines.push('');
  for (const p of report.executiveParagraphs) {
    lines.push(p);
    lines.push('');
  }

  if (report.insights.length > 0) {
    lines.push('## Punti chiave');
    lines.push('');
    for (const item of report.insights) {
      lines.push(`- **${item.category} — ${item.title} (${item.metric}):** ${item.body}`);
    }
    lines.push('');
  }

  lines.push('## Classifica Top 10');
  lines.push('');
  lines.push('| # | Var. | Titolo | Naz. | Distribuzione | Incasso | Δ% | Presenze | Bigl. medio | Cumulativo totale |');
  lines.push('| ---: | :---: | --- | :---: | --- | ---: | ---: | ---: | ---: | ---: |');
  for (const f of films) {
    let varStr = '—';
    if (f.isNewEntry) varStr = 'NEW';
    else if (f.rankDelta > 0) varStr = `▲${f.rankDelta}`;
    else if (f.rankDelta < 0) varStr = `▼${Math.abs(f.rankDelta)}`;
    else if (f.rankDelta === 0) varStr = '=';

    lines.push(
      `| ${f.pos} | ${varStr} | ${f.titolo} | ${f.nazione} | ${f.distribuzione} | ${formatEur(f.incasso)} | ${formatSignedPct(f.incassoDeltaPct)} | ${formatInt(f.presenze)} | ${formatEur(f.avgTicket)} | ${formatEur(f.allIncasso)} |`
    );
  }
  lines.push('');

  lines.push('## Quote per Distributore (Top 10)');
  lines.push('');
  lines.push('| Distributore | Film | Incasso | Quota % |');
  lines.push('| --- | ---: | ---: | ---: |');
  for (const d of byDistributor) {
    lines.push(`| ${d.name} | ${d.filmCount} | ${formatEur(d.incasso)} | ${formatPct(d.sharePct)} |`);
  }
  lines.push('');
  lines.push(`---`);
  lines.push(`*Fonte: API Cinetel (${meta.apiUrl})*`);

  return lines.join('\n');
}

/**
 * Export enriched Top 10 films as UTF-8 BOM CSV for Excel/Numbers.
 */
export function filmsToCsv(analysis) {
  const headers = [
    'Posizione',
    'Titolo',
    'Stato',
    'Nazione',
    'Distribuzione',
    'Prima Programmazione',
    'Incasso Periodo (EUR)',
    'Variazione Incasso %',
    'Presenze Periodo',
    'Biglietto Medio (EUR)',
    'Quota Incasso %',
    'Cumulativo Totale (EUR)',
    'Presenze Totali'
  ];

  const escapeCsv = (val) => {
    const s = String(val ?? '');
    if (s.includes('"') || s.includes(',') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = analysis.films.map((f) => [
    f.pos,
    f.titolo,
    f.statusTag,
    f.nazione,
    f.distribuzione,
    f.releaseIso,
    f.incasso.toFixed(2),
    f.incassoDeltaPct !== null ? f.incassoDeltaPct.toFixed(1) : '',
    f.presenze,
    f.avgTicket.toFixed(2),
    f.incassoShare.toFixed(1),
    f.allIncasso.toFixed(2),
    f.allPresenze
  ]);

  const csvContent = [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');
  return `\uFEFF${csvContent}`;
}
