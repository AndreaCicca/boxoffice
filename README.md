<div align="center">

# 🎬 Box Office Italia

**Il botteghino italiano, raccontato come una rivista.**

Dashboard web e generatore CLI di report sul Box Office italiano: dati live **Cinetel (Top 10)** e archivio storico **Top 50 Weekend** estratto dai PDF ufficiali di **Cinecittà News**.

[![Sync Top 50](https://github.com/AndreaCicca/boxoffice/actions/workflows/sync-top50.yml/badge.svg)](https://github.com/AndreaCicca/boxoffice/actions/workflows/sync-top50.yml)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Chart.js](https://img.shields.io/badge/Chart.js-4-FF6384?logo=chartdotjs&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white)

[Funzionalità](#funzionalità) · [Architettura](#architettura) · [Avvio rapido](#avvio-rapido) · [Comandi](#comandi) · [Automazione](#automazione) · [Contribuire](#contribuire)

</div>

---

## Funzionalità

- **Doppia vista integrata** — **Classifica Live (Top 10)** con preset rapidi e intervalli personalizzati, più **Weekend Top 50** con numero di sale, media per sala, confronto sul weekend precedente e link al PDF originale.
- **Design editoriale & locandine** — Tipografia variabile dinamica, tema chiaro/scuro e sfumature atmosferiche estratte dai poster dei film tramite proxy IMDb.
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
│   └── sync-top50.yml          # Sync settimanale Top 50 su runner macOS
├── api/
│   └── imdb-suggest.js         # Serverless proxy per ricerca locandine IMDb
├── docs/
│   └── CINETEL_API.md          # Documentazione endpoint Cinetel
├── public/data/top50/          # Archivio JSON statico Top 50 Weekend + index.json
├── scripts/
│   ├── generate-report.mjs     # Generatore report CLI (Markdown)
│   ├── ocr-pdf.swift           # Estrattore OCR nativo (Apple Vision)
│   └── sync-cinecitta-top50.mjs
├── src/
│   ├── components/charts.js    # Grafici Chart.js
│   ├── lib/                    # Client API, analytics, color extractor, poster & report
│   ├── styles/main.css         # Stili editoriali, dark mode e variabili tipografiche
│   └── main.js                 # Entry point applicativo
├── index.html
└── vite.config.js
```

</details>

## Avvio rapido

### Prerequisiti

- **Node.js** `>= 20` (consigliato `24`, usato in CI) e `npm`
- **macOS** *(solo se esegui `npm run sync:top50`, che utilizza Apple Vision via Swift)*

### Installazione

```bash
git clone https://github.com/AndreaCicca/boxoffice.git
cd boxoffice
npm install
npm run dev
```

Apri `http://localhost:5173`.

> [!TIP]
> Puoi aprire direttamente la vista storica passando i parametri in query string, ad esempio `http://localhost:5173/?view=top50`.

## Comandi

| Comando | Descrizione |
| --- | --- |
| `npm run dev` | Avvia il server di sviluppo Vite (porta `5173`) con proxy IMDb integrato |
| `npm run build` | Genera la build di produzione in `dist/` |
| `npm run preview` | Anteprima locale della build di produzione |
| `npm run report` | Genera un report testuale/Markdown da terminale |
| `npm run sync:top50` | Scarica e analizza i nuovi PDF Top 50 di Cinecittà News *(macOS)* |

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
```

</details>

## Automazione

Ogni **venerdì alle 09:00 UTC**, il workflow [.github/workflows/sync-top50.yml](.github/workflows/sync-top50.yml) su `macos-latest` scarica gli eventuali nuovi PDF di Cinecittà News, recupera in automatico i weekend mancanti e aggiorna `public/data/top50/`. Ogni push su `main` attiva il deploy automatico su **Vercel**.

> [!NOTE]
> Il workflow supporta anche l'avvio manuale (`workflow_dispatch`) con le opzioni `force_resync` e `pdf_url` dalla scheda **Actions** di GitHub.

## Contribuire

I contributi e le segnalazioni sono benvenuti:

1. Fai un **fork** del repository e crea un branch dedicato (`git checkout -b feat/mia-modifica`).
2. Applica le modifiche e verifica che la build passi con `npm run build`.
3. Apri una [Pull Request](https://github.com/AndreaCicca/boxoffice/pulls) descrivendo l'intervento.

Per bug o proposte di nuove funzionalità, apri una [Issue](https://github.com/AndreaCicca/boxoffice/issues).

## Fonti dati & Note

- Dati giornalieri live: **Cinetel** (vedi [docs/CINETEL_API.md](docs/CINETEL_API.md)).
- Dati Top 50 Weekend: PDF pubblici di **Cinecittà News**.
- Locandine: endpoint pubblico di suggerimenti **IMDb** proxato via `api/imdb-suggest.js`.

*Progetto indipendente a scopo informativo/editoriale, non affiliato a Cinetel né a Cinecittà News.*
