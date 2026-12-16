# Box Office Italia

Applicazione web e generatore CLI di **report automatici sul Box Office italiano**, con dati giornalieri live (Top 10) e archivio **Top 50 Weekend** estratto dai PDF ufficiali pubblicati da **Cinecittà News**.

## Funzionalità principali

- **Doppia vista integrata**:
  - **Classifica Live (Top 10)** con preset rapidi (*Ultimo giorno*, *Settimana corrente*, *Ultimo Weekend*, *Ultimi 7 giorni*, *Biglietto d'oro*, *Anno corrente*) e intervalli personalizzati.
  - **Weekend Top 50 · Cinecittà News** con dettaglio di **50 posizioni**, numero di **sale** e **media per sala**, confronto diretto sul weekend precedente e link al PDF originale.
- **Design editoriale minimale & tipografia dinamica**:
  - Palette su carta calda (`#F6F4EE`) con `Bricolage Grotesque` (asse variabile controllato dall'andamento del mercato e dal peso degli incassi), `Newsreader` per la cronaca narrativa e `JetBrains Mono` per i dati numerici.
- **Report editoriale automatico in italiano**:
  - Sintesi esecutiva sullo stato del mercato, distinzione automatica tra `#1 per presenze` e `#1 per incassi` quando differiscono, miglior media per sala, quota cinema italiano (`ITA + COP`) e distributore leader.
- **Grafici interattivi (Chart.js)**, scheda laterale di dettaglio per singolo titolo ed esportazione in **Markdown (`.md`)**, **CSV** e **PDF (stampa)**.

## Sincronizzazione Top 50 da Cinecittà News

Su macOS, lo script dedicato scarica i PDF settimanali di Cinecittà News (es. `https://cinecittanews.it/wp-content/uploads/2026/11/link-1.pdf`), li analizza con Apple Vision OCR (`scripts/ocr-pdf.swift`) e genera i JSON statici in `public/data/top50/`:

```bash
# Sincronizza gli ultimi 6 weekend pubblicati da Cinecittà News
npm run sync:top50

# Oppure aggiungi un PDF specifico
npm run sync:top50 -- https://cinecittanews.it/wp-content/uploads/2026/11/link-1.pdf
```

## Avvio locale

```bash
npm install
npm run dev
```

Apri `http://localhost:5173` (oppure `http://localhost:5173/?view=top50&weekend=2026-11-05_2026-11-08`).

## Build di produzione e CLI Report

```bash
npm run build
npm run report
npm run report -- 2026-12-10 2026-12-11
```
