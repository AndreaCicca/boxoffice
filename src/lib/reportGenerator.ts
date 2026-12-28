import type {
  BoxOfficeAnalysis,
  BoxOfficeReport,
  ReportInsight,
  ReportSentiment
} from '../types/boxoffice.ts';
import { formatItalianDate, formatItalianRange } from './dates.ts';
import {
  formatEur,
  formatInt,
  formatPct,
  formatSignedEur,
  formatSignedPct
} from './analytics.ts';

function getSentiment(incassoDeltaPct: number | null, hasPrevious: boolean): ReportSentiment {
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
export function generateReport(analysis: BoxOfficeAnalysis): BoxOfficeReport {
  const { meta, kpis, films, italianShare, highlights, byCountry } = analysis;
  const isTop50 = meta.mode === 'top50';
  const scopeLabel = isTop50 ? 'Top 50 Weekend' : 'Top 10';
  const rangeLabel = formatItalianRange(meta.from, meta.to);
  const prevRangeLabel =
    meta.prevFrom && meta.prevTo ? formatItalianRange(meta.prevFrom, meta.prevTo) : '';
  const sentiment = getSentiment(kpis.incassoDeltaPct, meta.hasPrevious);

  const { leaderByPresenze, leaderByIncasso, splitLeaders } = highlights;

  if (!films.length || !leaderByPresenze || !leaderByIncasso) {
    return {
      headline: `Nessun dato disponibile per ${rangeLabel}`,
      sentiment: { tone: 'neutral', label: 'Dati non disponibili' },
      executiveParagraphs: [
        `Non risultano ancora rilevazioni pubblicate per il periodo ${rangeLabel}.`
      ],
      insights: []
    };
  }

  let headline: string;
  if (splitLeaders) {
    headline = `${leaderByPresenze.titolo} guida per presenze, ma ${leaderByIncasso.titolo} incassa di più`;
  } else {
    headline = `${leaderByPresenze.titolo} domina il box office (${formatPct(leaderByPresenze.incassoShare)} degli incassi ${scopeLabel})`;
  }

  // Paragraph 1: Market Overview
  const dayWord =
    meta.daysCount === 1
      ? 'nella giornata del'
      : isTop50
        ? 'nel fine settimana'
        : `nel periodo (${meta.daysCount} giorni)`;
  let p1 = `La ${scopeLabel} ${dayWord} ${rangeLabel} registra ${formatEur(kpis.totalIncasso, isTop50)} di incasso complessivo e ${formatInt(kpis.totalPresenze)} spettatori in sala, con un prezzo medio del biglietto di ${formatEur(kpis.avgTicket)}.`;
  if (meta.hasPrevious && kpis.incassoDeltaPct !== null && prevRangeLabel) {
    const dir = kpis.incassoDeltaPct >= 0 ? 'in crescita' : 'in calo';
    p1 += ` Rispetto al periodo precedente (${prevRangeLabel}), il botteghino risulta ${dir} del ${formatPct(Math.abs(kpis.incassoDeltaPct))} a valore (${formatSignedPct(kpis.presenzeDeltaPct)} sulle presenze).`;
  }
  p1 += ` I primi tre titoli concentrano il ${formatPct(kpis.top3IncassoShare)} degli incassi della ${scopeLabel}.`;

  // Paragraph 2: Leadership & Chart Dynamics
  let p2: string;
  if (splitLeaders) {
    p2 = `La classifica — ordinata per biglietti venduti — vede al 1° posto ${leaderByPresenze.titolo} (${leaderByPresenze.distribuzione}) con ${formatInt(leaderByPresenze.presenze)} presenze e ${formatEur(leaderByPresenze.incasso, isTop50)} (biglietto medio ${formatEur(leaderByPresenze.avgTicket)}). Tuttavia, al 2° posto per presenze, ${leaderByIncasso.titolo} (${leaderByIncasso.distribuzione}) conquista il primato negli incassi con ${formatEur(leaderByIncasso.incasso, isTop50)} grazie a un biglietto medio più alto (${formatEur(leaderByIncasso.avgTicket)} su ${formatInt(leaderByIncasso.presenze)} ingressi).`;
  } else {
    p2 = `In vetta alla classifica si impone ${leaderByPresenze.titolo} (${leaderByPresenze.distribuzione}), che raccoglie ${formatEur(leaderByPresenze.incasso, isTop50)} con ${formatInt(leaderByPresenze.presenze)} presenze (${formatPct(leaderByPresenze.presenzeShare)} del pubblico ${scopeLabel}).`;
    if (isTop50 && leaderByPresenze.cinemas > 0) {
      p2 += ` Distribuito su ${formatInt(leaderByPresenze.cinemas)} sale, ottiene una media di ${formatEur(leaderByPresenze.avgPerCinema, true)} per cinema.`;
    } else if (leaderByPresenze.isPreview) {
      p2 += ` Si tratta di un risultato ottenuto in anteprima rispetto all'uscita ufficiale prevista per il ${formatItalianDate(leaderByPresenze.releaseIso)}.`;
    } else if (leaderByPresenze.allIncasso > 0) {
      p2 += ` Il titolo raggiunge così ${formatEur(leaderByPresenze.allIncasso, isTop50)} di cumulativo totale (${formatInt(leaderByPresenze.allPresenze)} spettatori).`;
    }
  }

  if (
    isTop50 &&
    highlights.bestAvgPerCinema &&
    highlights.bestAvgPerCinema.progFilm !== leaderByPresenze.progFilm
  ) {
    const best = highlights.bestAvgPerCinema;
    p2 += ` La miglior resa per sala appartiene a ${best.titolo} con ${formatEur(best.avgPerCinema, true)} su ${formatInt(best.cinemas)} cinema.`;
  } else if (highlights.previews.length > 0 && !leaderByPresenze.isPreview) {
    const pv = highlights.previews[0];
    p2 += ` Da segnalare anche l'anteprima di ${pv.titolo} al #${pv.pos} con ${formatEur(pv.incasso, isTop50)}.`;
  } else if (highlights.newEntries.length > 0) {
    const ne = highlights.newEntries[0];
    p2 += ` Tra le novità spicca l'ingresso di ${ne.titolo} al #${ne.pos} (${formatEur(ne.incasso, isTop50)}).`;
  }

  // Paragraph 3: Market Composition
  const usaEntry = byCountry.find((c) => c.code === 'USA');
  let p3 = `Sul fronte produttivo, il cinema italiano e le co-produzioni (ITA + COP) rappresentano ${italianShare.filmCount} ${italianShare.filmCount === 1 ? 'titolo' : 'titoli'} in ${scopeLabel} e valgono il ${formatPct(italianShare.incassoPct)} degli incassi (${formatEur(italianShare.incasso, isTop50)}), con il ${formatPct(italianShare.presenzePct)} delle presenze.`;
  if (usaEntry) {
    p3 += ` Le produzioni statunitensi coprono invece il ${formatPct(usaEntry.sharePct)} del totale (${usaEntry.filmCount} film).`;
  }
  if (highlights.topDistributor) {
    p3 += ` Tra i distributori guida ${highlights.topDistributor.name} con una quota del ${formatPct(highlights.topDistributor.sharePct)} (${highlights.topDistributor.filmCount} ${highlights.topDistributor.filmCount === 1 ? 'titolo' : 'titoli'}).`;
  }

  // Structured Insight Cards
  const insights: ReportInsight[] = [];

  if (isTop50 && highlights.bestAvgPerCinema) {
    const best = highlights.bestAvgPerCinema;
    insights.push({
      category: 'Miglior media per sala',
      tone: 'amber',
      title: best.titolo,
      metric: formatEur(best.avgPerCinema, true),
      body: `${formatEur(best.incasso, true)} su ${formatInt(best.cinemas)} sale (${formatInt(best.presenze)} spettatori).`
    });
  }

  if (highlights.previews.length > 0) {
    const pvList = highlights.previews
      .slice(0, 3)
      .map((f) => `${f.titolo} (#${f.pos}, ${formatEur(f.incasso, true)})`)
      .join('; ');
    insights.push({
      category: 'Anteprime',
      tone: 'violet',
      title: `${highlights.previews.length} ${highlights.previews.length === 1 ? 'titolo in anteprima' : 'titoli in anteprima'}`,
      metric: formatEur(
        highlights.previews.reduce((s, f) => s + f.incasso, 0),
        true
      ),
      body: pvList
    });
  } else if (highlights.newEntries.length > 0) {
    const neList = highlights.newEntries
      .slice(0, 3)
      .map((f) => `${f.titolo} (#${f.pos})`)
      .join(', ');
    insights.push({
      category: 'Novità in sala',
      tone: 'cyan',
      title: `${highlights.newEntries.length} ${highlights.newEntries.length === 1 ? 'nuovo ingresso' : 'nuovi ingressi'}`,
      metric: formatEur(
        highlights.newEntries.reduce((s, f) => s + f.incasso, 0),
        true
      ),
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
      body: g.prevIncasso
        ? `Cresce da ${formatEur(g.prevIncasso, isTop50)} a ${formatEur(g.incasso, isTop50)} sul periodo precedente.`
        : `Forte incremento rispetto al weekend precedente.`
    });
  }

  if (highlights.biggestDropper) {
    const d = highlights.biggestDropper;
    insights.push({
      category: 'Maggior flessione',
      tone: 'rose',
      title: d.titolo,
      metric: formatSignedPct(d.incassoDeltaPct),
      body: d.prevIncasso
        ? `Scende da ${formatEur(d.prevIncasso, isTop50)} a ${formatEur(d.incasso, isTop50)} rispetto al periodo precedente.`
        : `Contrazione rispetto al weekend precedente.`
    });
  }

  if (
    highlights.highestAvgTicket &&
    highlights.lowestAvgTicket &&
    highlights.highestAvgTicket.progFilm !== highlights.lowestAvgTicket.progFilm
  ) {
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
      body: `${formatEur(td.incasso, isTop50)} con ${td.filmCount} ${td.filmCount === 1 ? 'titolo' : 'titoli'} in classifica.`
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
 * Render full report and ranking table as Markdown.
 */
export function reportToMarkdown(analysis: BoxOfficeAnalysis, report: BoxOfficeReport): string {
  const { meta, kpis, films, byDistributor, italianShare } = analysis;
  const isTop50 = meta.mode === 'top50';
  const scopeLabel = isTop50 ? 'Top 50 Weekend' : 'Top 10';
  const rangeLabel = formatItalianRange(meta.from, meta.to);
  const prevRangeLabel =
    meta.prevFrom && meta.prevTo ? formatItalianRange(meta.prevFrom, meta.prevTo) : 'Periodo prec.';

  const lines: string[] = [];
  lines.push(`# Report Box Office Italia (${scopeLabel}) — ${rangeLabel}`);
  lines.push('');
  lines.push(`**Stato mercato:** ${report.sentiment.label}`);
  lines.push(`**Titolo chiave:** ${report.headline}`);
  lines.push('');
  lines.push(`## Riepilogo KPI (${scopeLabel})`);
  lines.push('');
  lines.push('| Indicatore | Valore | Confronto vs ' + prevRangeLabel + ' |');
  lines.push('| --- | ---: | ---: |');
  lines.push(
    `| Incasso ${scopeLabel} | ${formatEur(kpis.totalIncasso, isTop50)} | ${formatSignedPct(kpis.incassoDeltaPct)} |`
  );
  lines.push(
    `| Presenze ${scopeLabel} | ${formatInt(kpis.totalPresenze)} | ${formatSignedPct(kpis.presenzeDeltaPct)} |`
  );
  lines.push(
    `| Biglietto medio | ${formatEur(kpis.avgTicket)} | ${formatSignedEur(kpis.avgTicketDeltaEur)} |`
  );
  if (isTop50 && kpis.totalCinemas > 0) {
    lines.push(`| Sale monitorate (somma presenze film) | ${formatInt(kpis.totalCinemas)} | — |`);
  }
  lines.push(
    `| Quota cinema italiano (ITA + COP) | ${formatPct(italianShare.incassoPct)} (${italianShare.filmCount} film) | — |`
  );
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

  lines.push(`## Classifica ${scopeLabel}`);
  lines.push('');
  const hideCompareCols = !isTop50 && Boolean(meta.isLongPeriod);
  if (isTop50) {
    lines.push(
      '| # | Var. | Titolo | Naz. | Distribuzione | Sale | Media/sala | Incasso | Δ% | Presenze | Cumulativo |'
    );
    lines.push('| ---: | :---: | --- | :---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  } else if (hideCompareCols) {
    lines.push(
      '| # | Titolo | Naz. | Distribuzione | Incasso | Presenze | Bigl. medio | Cumulativo totale |'
    );
    lines.push('| ---: | --- | :---: | --- | ---: | ---: | ---: | ---: |');
  } else {
    lines.push(
      '| # | Var. | Titolo | Naz. | Distribuzione | Incasso | Δ% | Presenze | Bigl. medio | Cumulativo totale |'
    );
    lines.push('| ---: | :---: | --- | :---: | --- | ---: | ---: | ---: | ---: | ---: |');
  }

  for (const f of films) {
    let varStr = '—';
    if (f.isNewEntry) varStr = 'NEW';
    else if (f.rankDelta !== null && f.rankDelta > 0) varStr = `▲${f.rankDelta}`;
    else if (f.rankDelta !== null && f.rankDelta < 0) varStr = `▼${Math.abs(f.rankDelta)}`;
    else if (f.rankDelta === 0) varStr = '=';

    if (isTop50) {
      lines.push(
        `| ${f.pos} | ${varStr} | ${f.titolo} | ${f.nazione} | ${f.distribuzione} | ${formatInt(f.cinemas)} | ${formatEur(f.avgPerCinema, true)} | ${formatEur(f.incasso, true)} | ${formatSignedPct(f.incassoDeltaPct)} | ${formatInt(f.presenze)} | ${formatEur(f.allIncasso, true)} |`
      );
    } else if (hideCompareCols) {
      lines.push(
        `| ${f.pos} | ${f.titolo} | ${f.nazione} | ${f.distribuzione} | ${formatEur(f.incasso)} | ${formatInt(f.presenze)} | ${formatEur(f.avgTicket)} | ${formatEur(f.allIncasso)} |`
      );
    } else {
      lines.push(
        `| ${f.pos} | ${varStr} | ${f.titolo} | ${f.nazione} | ${f.distribuzione} | ${formatEur(f.incasso)} | ${formatSignedPct(f.incassoDeltaPct)} | ${formatInt(f.presenze)} | ${formatEur(f.avgTicket)} | ${formatEur(f.allIncasso)} |`
      );
    }
  }
  lines.push('');

  lines.push(`## Quote per Distributore (${scopeLabel})`);
  lines.push('');
  lines.push('| Distributore | Film | Incasso | Quota % |');
  lines.push('| --- | ---: | ---: | ---: |');
  for (const d of byDistributor) {
    lines.push(
      `| ${d.name} | ${d.filmCount} | ${formatEur(d.incasso, isTop50)} | ${formatPct(d.sharePct)} |`
    );
  }
  lines.push('');
  if (isTop50) {
    lines.push('---');
    lines.push(
      meta.pdfUrl
        ? `*Fonte: Cinecittà News — Top 50 Weekend (${meta.pdfUrl})*`
        : '*Fonte: Cinecittà News — Top 50 Weekend*'
    );
  }

  return lines.join('\n');
}

/**
 * Export enriched films as UTF-8 BOM CSV for Excel/Numbers.
 */
export function filmsToCsv(analysis: BoxOfficeAnalysis): string {
  const isTop50 = analysis.meta.mode === 'top50';
  const headers = [
    'Posizione',
    'Titolo',
    'Stato',
    'Nazione',
    'Distribuzione',
    'Prima Programmazione',
    ...(isTop50 ? ['Sale', 'Media per Sala (EUR)'] : []),
    'Incasso Periodo (EUR)',
    'Variazione Incasso %',
    'Presenze Periodo',
    'Biglietto Medio (EUR)',
    'Quota Incasso %',
    'Cumulativo Totale (EUR)',
    'Presenze Totali'
  ];

  const escapeCsv = (val: string | number | null | undefined): string => {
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
    ...(isTop50 ? [f.cinemas, f.avgPerCinema.toFixed(0)] : []),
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
