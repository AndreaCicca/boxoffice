# Cinetel Box Office Intelligence

Applicazione web e generatore CLI di **report automatici sul Box Office italiano** alimentata in tempo reale dalle API pubbliche Cinetel (`https://api30.cinetel.it/api`).

Per la documentazione completa di tutte le query e gli endpoint Cinetel osservati su [`https://cinetel.it/homepage`](https://cinetel.it/homepage), vedi **[docs/CINETEL_API.md](docs/CINETEL_API.md)**.

## Funzionalità principali

- **Integrazione con `/api/Home/configuration`**: rileva istantaneamente l'ultima data consolidata pubblicata da Cinetel e gli intervalli ufficiali della stagione **Biglietto d'oro** (corrente e anno precedente), con fallback automatico su `HTTP 204 No Content`.
- **Preset ufficiali Cinetel + intervalli personalizzati**:
  - **Ultimo giorno**, **Settimana corrente** (lunedì → ultimo giorno, come in homepage Cinetel), **Ultimo Weekend** (giovedì–domenica), **Ultimi 7 giorni**, **Biglietto d'oro** (`OrderByPresenze = true` con confronto anno su anno) e **Anno corrente** (da inizio anno con confronto YoY).
- **Report editoriale automatico in italiano**:
  - Sintesi esecutiva sullo stato del mercato rispetto al periodo equivalente precedente (o anno precedente per stagione/anno).
  - Segnalazione automatica della distinzione tra `#1 per presenze` (criterio ufficiale Cinetel) e `#1 per incassi` quando differiscono.
  - Schede automatiche su anteprime, nuove uscite, maggiori crescite/cali, forbice del prezzo medio, distributore leader e quota cinema italiano (`ITA + COP`).
- **Grafici interattivi (Chart.js)**:
  - Confronto Top 10 per incasso, presenze, cumulativo totale e biglietto medio.
  - Andamento giornaliero (mercato complessivo o confronto Top 3 film).
  - Quote di mercato per distributore e per nazionalità.
- **Tabella interattiva + Scheda Film**: ricerca, filtro per nazionalità, ordinamento multiplo e drawer laterale con storico giornaliero del singolo titolo.
- **Esportazione**: copia o download del report in **Markdown (`.md`)**, esportazione dati in **CSV** e stampa ottimizzata **PDF**.
- **Deep link condivisibili**: parametri URL `?from=YYYY-MM-DD&to=YYYY-MM-DD`.

## Avvio locale

```bash
npm install
npm run dev
```

Apri `http://localhost:5173` (oppure con intervallo specifico `http://localhost:5173/?from=2026-12-10&to=2026-12-11`).

## Build di produzione

```bash
npm run build
npm run preview
```

## Report automatico da terminale (CLI)

Puoi generare lo stesso report in Markdown direttamente da riga di comando:

```bash
# Ultimi 7 giorni disponibili (rileva automaticamente l'ultima data pubblicata via /Home/configuration)
npm run report

# Solo l'ultimo giorno disponibile
npm run report -- --day

# Intervallo specifico (es. 10-11 dicembre 2026)
npm run report -- 2026-12-10 2026-12-11

# Salvataggio su file
npm run report -- 2026-12-10 2026-12-11 --out report-boxoffice.md
```

## Deploy su GitHub Pages

Il repository include il workflow `.github/workflows/deploy.yml` configurato per pubblicare automaticamente la cartella `dist/` su GitHub Pages ad ogni push sul branch `main`.
