# Documentazione API Cinetel (`api30.cinetel.it`)

Documentazione tecnica ricavata dall'ispezione delle chiamate di rete effettuate da [`https://cinetel.it/homepage`](https://cinetel.it/homepage) e delle risposte live del backend.

- **Base URL:** `https://api30.cinetel.it/api`
- **CORS:** Abilitato con `Access-Control-Allow-Origin: *` (accessibile direttamente da browser senza proxy).
- **Date senza dati pubblicati:** `GET /Home/boxoffice/...` restituisce `HTTP 204 No Content` con corpo vuoto (es. la giornata odierna prima della pubblicazione consolidata).

---

## 1. Query eseguite all'apertura di `https://cinetel.it/homepage`

Al caricamento iniziale, la homepage pubblica di Cinetel effettua **6 chiamate `GET`** verso `api30.cinetel.it`:

| # | Sezione Homepage | Endpoint chiamato | Note |
| --- | --- | --- | --- |
| 1 | Inizializzazione app | `GET /api/Home/configuration` | Restituisce le date di stagione corrente e precedente (inclusa l'ultima data consolidata `currentSeasonDateTo`) |
| 2 | *Box Office al {ieri}* | `GET /api/Home/boxoffice/{yesterday}/{yesterday}/false` | Top 10 dell'ultimo giorno consolidato |
| 3 | *Box Office Settimana Corrente* | `GET /api/Home/boxoffice/{monday}/{yesterday}/false` | Top 10 dal lunedì della settimana corrente all'ultimo giorno disponibile |
| 4 | *Biglietto d'oro* | `GET /api/Home/boxoffice/{currentSeasonDateFrom}/{currentSeasonDateTo}/true` | Stagione corrente; è l'unica query in homepage che passa `OrderByPresenze = true` |
| 5 | *Box Office Anno Corrente* | `GET /api/Home/boxoffice/{YYYY}-01-01/{yesterday}/false` | Top 10 dal 1° gennaio dell'anno corrente all'ultimo giorno disponibile |
| 6 | *Studi e Ricerche* | `GET /api/Home/studiericerche/5` | Ultimi 5 documenti PDF pubblicati |

---

## 2. Endpoint Pubblici

### 2.1 `GET /api/Home/configuration`

Fornisce l'intervallo ufficiale della stagione **Biglietto d'oro** corrente e il corrispondente intervallo dell'anno precedente, oltre all'ultima data consolidata (`currentSeasonDateTo`).

**Esempio di risposta (`200 OK`):**
```json
{
  "currentSeasonDateFrom": "2026-11-01T00:00:00",
  "currentSeasonDateTo": "2026-12-15T00:00:00+01:00",
  "previousSeasonDateFrom": "2025-11-01T00:00:00",
  "previousSeasonDateTo": "2025-12-15T00:00:00+01:00"
}
```

---

### 2.2 `GET /api/Home/boxoffice/{dateFrom}/{dateTo}/{OrderByPresenze}`

Restituisce la **Top 10** dei film al box office italiano per l'intervallo specificato.

#### Parametri di path
| Parametro | Tipo | Descrizione |
| --- | --- | --- |
| `dateFrom` | `YYYY-MM-DD` | Data di inizio intervallo (inclusiva) |
| `dateTo` | `YYYY-MM-DD` | Data di fine intervallo (inclusiva) |
| `OrderByPresenze` | `true` \| `false` | Parametro booleano validato da ASP.NET Core (`{"errors":{"OrderByPresenze":["The value '...' is not valid."]}}`). Il frontend Cinetel passa `true` solo per *Biglietto d'oro* e `false` per giorno/settimana/anno. **Nota empirica:** attualmente il backend restituisce gli stessi 10 record ordinati per `presenze` decrescenti sia con `true` sia con `false`. |

#### Schema degli elementi (array di max 10 oggetti)

```json
{
  "progFilm": 22440,
  "pos": 1,
  "titolo": "DUNE - PARTE TRE",
  "primaProg": "2027-08-01T00:00:00",
  "nazione": "USA",
  "distribuzione": "WARNER BROS. ITALIA",
  "incasso": 313955.8,
  "presenze": 32989,
  "allIncasso": 313988.3,
  "allPresenze": 32993,
  "incassoGGMenoUno": 0,
  "numSale": 0,
  "anteprima": false
}
```

| Campo | Tipo | Significato e note operative |
| --- | --- | --- |
| `progFilm` | `number` | Identificativo univoco del film nel database Cinetel |
| `pos` | `number` | Posizione in classifica (1–10), **ordinata per `presenze`**, non sempre per `incasso` |
| `titolo` | `string` | Titolo ufficiale italiano del film |
| `primaProg` | `string` (ISO) | Data di prima programmazione ufficiale; per le anteprime può essere nel futuro (es. `2027-08-01T00:00:00`) |
| `nazione` | `string` | Codice paese a 3 lettere (`ITA`, `COP` = co-produzione, `USA`, `GBR`, `FRA`, `JPN`, ecc.) |
| `distribuzione` | `string` | Casa di distribuzione italiana |
| `incasso` | `number` | Incasso in EUR nell'intervallo `dateFrom..dateTo` |
| `presenze` | `number` | Biglietti venduti (spettatori) nell'intervallo `dateFrom..dateTo` |
| `allIncasso` | `number` | **Cumulativo totale** in EUR dall'uscita fino all'ultimo aggiornamento (non congelato a `dateTo`) |
| `allPresenze` | `number` | **Presenze totali** cumulative dall'uscita |
| `incassoGGMenoUno` | `number` | Sempre `0` su questo endpoint pubblico |
| `numSale` | `number` | Sempre `0` su questo endpoint pubblico |
| `anteprima` | `boolean` | Flag anteprima (alcune proiezioni anticipate hanno comunque `anteprima: false` e `primaProg > dateTo`) |

#### Copertura storica verificata
- **Prima data disponibile:** **`1994-08-01`** (`1994-07-31` e tutte le date precedenti restituiscono `HTTP 204 No Content`).
- **Valuta storica:** gli importi precedenti all'adozione dell'euro risultano già convertiti in EUR.
- **Giorni senza dati:** le giornate di chiusura sale (es. lockdown 2020 come `2020-04-15`) o i giorni non ancora consolidati restituiscono `HTTP 204 No Content`.
- **Aggiornamento retroattivo dei cumulativi:** `allIncasso` e `allPresenze` restituiscono **sempre il totale aggiornato alla data corrente**, anche interrogando una data vecchia. Di conseguenza, qualsiasi film entrato almeno una volta in Top 10 resta monitorabile nel tempo interrogando una sua *data ancora* (es. `2026-12-10` per *Puella Magi Madoka Magica The Movie*, `progFilm: 23015`, uscito dalla Top 10 già il `2026-12-11` ma ancora aggiornato interrogando il `2026-12-10`).

---

### 2.3 `GET /api/Home/studiericerche/{maxRecord}` & Download PDF

- `GET /api/Home/studiericerche/5` restituisce gli ultimi 5 studi; `0` restituisce l'elenco completo.
- **Schema risposta:** array di `{ "titolo": string, "url": string }`.
- **Download file:** `POST /api/Utility/ScaricaFile` con body JSON `{"fullUrl": "<url>"}` restituisce il PDF binario (`application/pdf`).

---

### 2.4 Statistiche Campione Cinetel & Pagine CMS

- `GET /api/Home/CampioneCinetel/Evoluzione` — Serie storica dal 1995:
  `anno`, `numCitta`, `numCinema`, `numSale`, `incassoCinetel`, `incassoSIAE`, `incassoPercCinetelSIAE`, `presenzeCinetel`, `presenzeSIAE`, `presenzePercCinetelSIAE`.
- `GET /api/Home/CampioneCinetel/Anno` — Ripartizione regionale: `regione`, `numCitta`, `numCinema`, `numSale`.
- `GET /api/Home/CampioneCinetel/AnnoDettaglio` — Ripartizione regionale per tipologia: `+ numMonoSala`, `numMultiSala`, `numCityplex`, `numMultiplex`.
- `GET /api/Home/pagine/{slug}` — Pagine informative (`storia-di-cinetel`, `chi-siamo`, `contatti`, `informativa-sulla-privacy`, `linee-guida`, `borsa-film`, `campione-cinetel`, `consenso`) -> `{ titolo, sottoTitolo, body }`.
- `GET /api/Home/staff-cinetel` — Elenco staff `{ nomeCompleto, url }`.

---

## 3. Endpoint Riservati agli Abbonati (Autenticazione JWT)

Dall'analisi del client Angular di Cinetel, le viste avanzate richiedono autenticazione tramite `POST /api/Token` (con `POST /api/Token/refresh-token` e `POST /api/Token/logout`):

- **Box Office avanzato (`POST`):** `/BoxOffice`, `/BoxOffice/Avanzata`, `/BoxOffice/Cinema`, `/BoxOffice/Arene`, `/BoxOffice/Citta`, `/BoxOffice/CittaAvanzata`, `/BoxOffice/Distribuzione`, `/BoxOffice/Agenzia`, `/BoxOffice/Nazionalita`, `/BoxOffice/PerCinema`, `/BoxOffice/PerFilm`, `/BoxOffice/PerTitolo`, `/BoxOffice/PerFilmCinema`, `/BoxOffice/PerFilmData`, `/BoxOffice/PerFilmGG`, `/BoxOffice/PerFilmCitta`, `/BoxOffice/AreneProgrammazione`, `/BoxOffice/AreneClassifica`, `/BoxOffice/AreneTotaleArene`.
- **Schede Film:** `GET /Film/{progFilm}`, `GET /Film/IncassiPresenze/{progFilm}`, `POST /Film/Ricerca`.
- **RealTime:** `GET /RealTime`, `/RealTime/BoxOffice`, `/RealTime/BoxOffice/{progFilm}`, `/RealTime/DatiAgenzia`, `/RealTime/DatiAgenzia/{idAgenzia}`, `/RealTime/DatiAgenziaMobile/{idAgenzia}`, `/RealTime/DatiCinemaMobile/{idAgenzia}/{idCinema}`.
- **Reportistica & Anagrafiche:** `GET /Report/Zonali/{from}/{to}`, `/Report/Nazionali/{from}`, `/Report/PreferitiZonali`, `/Report/PreferitiNazionali`, `/Report/FileInfo/...`, `/Report/Download/{id}` e `GET /Utility/Nazioni`, `/Utility/Citta`, `/Utility/Distribuzione`, `/Utility/Agenzia`, `/Utility/Genere`, `/Utility/MajorUSA`, ecc.
