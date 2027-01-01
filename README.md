<div align="center">

# 🎬 Box Office Italia

**Il botteghino italiano, raccontato come una rivista.**

Dashboard web e generatore CLI di report sul Box Office italiano: dati live **Cinetel (Top 10)** e archivio storico **Top 50 Weekend** estratto dai PDF ufficiali di **Cinecittà News**.

[![Sync Top 50](https://github.com/AndreaCicca/boxoffice/actions/workflows/sync-top50.yml/badge.svg)](https://github.com/AndreaCicca/boxoffice/actions/workflows/sync-top50.yml)
[![Design System: Carta](https://img.shields.io/badge/Design_System-Carta-F2A990?labelColor=171614)](https://github.com/AndreaCicca/carta)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Chart.js](https://img.shields.io/badge/Chart.js-4-FF6384?logo=chartdotjs&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white)

[Funzionalità](#funzionalità) · [Architettura](#architettura) · [Avvio rapido](#avvio-rapido) · [Comandi](#comandi) · [Automazione](#automazione) · [Contribuire](#contribuire)

</div>

---

## Funzionalità

- **Tripla vista integrata** — **Classifica Live (Top 10)** con preset rapidi e intervalli personalizzati, **Weekend Top 50** con numero di sale, media per sala, confronto sul weekend precedente e link al PDF originale, e **Archivio Storico** con doppia fonte (**Cinetel 1994–oggi** e **MYmovies Top 20 Weekend Italia 2006–oggi**), categorie/generi, export CSV, link al database SQLite e **locandine ufficiali italiane** (con toggle `IT` / `IMDb` nel drawer).
- **Design editoriale & locandine** — Basato sul design system **[Carta](https://github.com/AndreaCicca/carta)** (`packages/carta`), con tipografia variabile dinamica, palette pastello, tema chiaro/scuro, adapter **Chart.js** e sfumature atmosferiche estratte dai poster dei film tramite proxy IMDb.
- **Cronaca automatica in italiano** — Sintesi esecutiva sullo stato del mercato, distinzione tra `#1` per incassi e `#1` per presenze, miglior media copia, quota cinema italiano (`ITA + COP`) e distributore leader.
- **Analisi ed export** — Grafici interattivi (Chart.js), schede laterali di dettaglio per singolo titolo ed esportazione in **Markdown**, **CSV** e **PDF**.

## Architettura

```mermaid
flowchart LR
  Cinetel["Cinetel Live API"] --> App["Web App (Vite + Chart.js)"]
  IMDb["Proxy IMDb (/api/imdb-suggest)"] --> App
  PDF["Cinecittà News (PDF Top 50)"] --> OCR["GitHub Actions · Apple Vision OCR"]
  OCR --> JSON["public/data/top50/*.json"]
  JSON --> App
  App --> Export["Export Markdown · CSV · PDF"]
```

Per i dettagli sugli endpoint Cinetel interrogati dall'app consulta [docs/CINETEL_API.md](docs/CINETEL_API.md).

<details>
<summary><strong>📁 Struttura del progetto</strong></summary>

```text
.
├── .github/workflows/
│   ├── sync-cinetel-db.yml     # Sync giornaliero storico Cinetel + Release SQLite/CSV
│   └── sync-top50.yml          # Sync settimanale Top 50 su runner macOS
├── api/
│   └── imdb-suggest.ts         # Serverless proxy per ricerca locandine IMDb
├── data/cinetel/               # Archivio JSON partizionato (daily/, snapshots/, state.json)
├── docs/
│   └── CINETEL_API.md          # Documentazione endpoint Cinetel
├── packages/
│   └── carta/                  # Git submodule del design system Carta
├── public/data/
│   ├── cinetel/                # Catalogo pubblico film (films.json) e meta.json
│   └── top50/                  # Archivio JSON statico Top 50 Weekend + index.json
├── scripts/
│   ├── build-cinetel-sqlite.ts # Costruisce SQLite, CSV e release notes (node:sqlite)
│   ├── generate-report.ts      # Generatore report CLI (Markdown)
│   ├── ocr-pdf.swift           # Estrattore OCR nativo (Apple Vision)
│   ├── sync-cinecitta-top50.ts
│   └── sync-cinetel-db.ts      # Sync incrementale, backfill 1994–oggi e refresh date ancora
├── src/
│   ├── components/charts.ts    # Grafici Chart.js
│   ├── lib/                    # Client API, analytics, color extractor, poster & report
│   ├── styles/main.css         # Stili di dominio sopra @carta/styles/*
│   ├── types/boxoffice.ts      # Tipi TypeScript condivisi
│   └── main.ts                 # Entry point applicativo
├── index.html
├── tsconfig.json
└── vite.config.ts
```

</details>

## Avvio rapido

### Prerequisiti

- **Node.js** `>= 20` (consigliato `24`, usato in CI) e `npm`
- **macOS** *(solo se esegui `npm run sync:top50`, che utilizza Apple Vision via Swift)*

### Installazione

```bash
git clone --recurse-submodules https://github.com/AndreaCicca/boxoffice.git
cd boxoffice
npm install
npm run dev
```

Se hai già clonato il repository senza `--recurse-submodules`:

```bash
git submodule update --init --recursive
# Per aggiornamenti successivi:
git pull --recurse-submodules
```

Apri `http://localhost:5173`.

> [!TIP]
> Puoi aprire direttamente la vista storica passando i parametri in query string, ad esempio `http://localhost:5173/?view=top50`.

## Comandi

| Comando | Descrizione |
| --- | --- |
| `npm run dev` | Avvia il server di sviluppo Vite (porta `5173`) con proxy IMDb integrato |
| `npm run typecheck` | Esegue il controllo dei tipi TypeScript (`tsc --noEmit`) |
| `npm run build` | Esegue il typecheck e genera la build di produzione in `dist/` |
| `npm run preview` | Anteprima locale della build di produzione |
| `npm run report` | Genera un report testuale/Markdown da terminale |
| `npm run sync:top50` | Scarica e analizza i nuovi PDF Top 50 di Cinecittà News *(macOS)* |
| `npm run sync:db` | Sincronizza lo storico Cinetel (`data/cinetel/` e `public/data/cinetel/`) |
| `npm run enrich:genres` | Arricchisce i generi/categorie dai dataset pubblici IMDb (`data/cinetel/genres.json`) |
| `npm run sync:mymovies` | Sincronizza lo storico MYmovies Top 20 Italia (`2006–oggi`) e le locandine italiane |
| `npm run build:db` | Genera `build/cinetel-boxoffice.sqlite`, `cinetel-films.csv` e `mymovies-films.csv` |

<details>
<summary><strong>⚙️ Opzioni avanzate CLI & Sync</strong></summary>

```bash
# Report CLI su un intervallo di date specifico
npm run report -- 2026-12-10 2026-12-11

# Report del singolo giorno salvato su file
npm run report -- --day --out report.md

# Ricalcolo completo dei PDF Top 50 già archiviati
npm run sync:top50 -- --force

# Importazione di uno specifico PDF Cinecittà News
npm run sync:top50 -- https://cinecittanews.it/wp-content/uploads/2026/11/link-1.pdf

# Backfill storico completo dal 1994-08-01 (resumabile per anno)
npm run sync:db -- --backfill-all

# Sync su intervallo esplicito + build SQLite/CSV locale
npm run sync:db -- --from 2026-12-01 --to 2026-12-15 && npm run build:db

# Refresh di tutti i film tramite date ancora (greedy set cover)
npm run sync:db -- --refresh-all-anchors
```

</details>

## Automazione

### Database storico Cinetel (giornaliero)

Ogni **giorno alle 06:30 UTC** (dopo il rilascio Cinetel delle 06:00 ora di Roma), il workflow [.github/workflows/sync-cinetel-db.yml](.github/workflows/sync-cinetel-db.yml) esegue:

1. **Sync incrementale e backfill** (`1994-08-01` → oggi) in JSON partizionati per anno (`data/cinetel/daily/`, `data/cinetel/snapshots/`, `public/data/cinetel/films.json`).
2. **Refresh tramite date ancora** (*greedy set cover*): interroga il numero minimo di date storiche necessarie a mantenere aggiornati `allIncasso` e `allPresenze` anche per i film già usciti dalla Top 10, tracciandone i delta giornalieri in `snapshots/{YYYY}.json`.
3. **Build SQLite e CSV** con `node:sqlite` (zero dipendenze aggiuntive) e pubblicazione sulla GitHub Release rolling **`database-latest`**:
   - [`cinetel-boxoffice.sqlite`](https://github.com/AndreaCicca/boxoffice/releases/download/database-latest/cinetel-boxoffice.sqlite)
   - [`cinetel-films.csv`](https://github.com/AndreaCicca/boxoffice/releases/download/database-latest/cinetel-films.csv)
   - [`meta.json`](https://github.com/AndreaCicca/boxoffice/releases/download/database-latest/meta.json)

### Top 50 Weekend (settimanale)

Ogni **venerdì alle 09:00 UTC**, il workflow [.github/workflows/sync-top50.yml](.github/workflows/sync-top50.yml) su `macos-latest` scarica gli eventuali nuovi PDF di Cinecittà News, recupera in automatico i weekend mancanti e aggiorna `public/data/top50/`. Ogni push su `main` attiva il deploy automatico su **Vercel**.

> [!NOTE]
> Entrambi i workflow supportano l'avvio manuale (`workflow_dispatch`) dalla scheda **Actions** di GitHub (incluso `backfill_all` e `refresh_all_anchors` per il database Cinetel, e `force_resync`/`pdf_url` per la Top 50).

## Contribuire

I contributi e le segnalazioni sono benvenuti:

1. Fai un **fork** del repository e crea un branch dedicato (`git checkout -b feat/mia-modifica`).
2. Applica le modifiche e verifica che la build passi con `npm run build`.
3. Apri una [Pull Request](https://github.com/AndreaCicca/boxoffice/pulls) descrivendo l'intervento.

Per bug o proposte di nuove funzionalità, apri una [Issue](https://github.com/AndreaCicca/boxoffice/issues).

## Fonti dati & Note

- Dati giornalieri live: **Cinetel** (vedi [docs/CINETEL_API.md](docs/CINETEL_API.md)).
- Dati Top 50 Weekend: PDF pubblici di **Cinecittà News**.
- Locandine: endpoint pubblico di suggerimenti **IMDb** proxato via `api/imdb-suggest.ts`.

*Progetto indipendente a scopo informativo/editoriale, non affiliato a Cinetel né a Cinecittà News.*
