# MeshCore LiveMap 2.0 — produkční vydání

Datum: 17. 12. 2026
Větev: `main` (commit `ecfc1aa`, předchozí produkční kód `3076aa1`)

## Nasazené buildy

| Prostředí | URL | Release | Build | Commit |
| --- | --- | --- | --- | --- |
| Produkce | `https://mapa.meshcore.cz/` | `20261217T170850Z` (frontend oprava Telemetrie; předtím `20261217T161759Z` / `20261217T143054Z` / plné nasazení `20261217T142848Z`) | `20261217-1708-ebed910` | `ebed910` |
| Beta | `https://mapa.meshcore.cz/beta/` | `20261217T170850Z` (frontend oprava Telemetrie; předtím `20261217T161759Z` / plné nasazení `20261217T143129Z`) | `20261217-1708-ebed910` | `ebed910` |

Produkční backend byl nejprve plně aktualizován na `3076aa1` (release
`20261217T142848Z`, od zastavení po úspěšný probe 8,25 s), poté byl nasazen
frontend `ecfc1aa` s výchozí Zimní mapou (release `20261217T143054Z`, bez
restartu). Beta byla sjednocena plným nasazením na stejný kód (od zastavení po
úspěšný probe 4,76 s). Dne 17. 12. večer byly na obě prostředí bez restartu
nasazeny frontend opravy: `0c1ebe2` – novinkové tečky u Nody a Statistiky se
skryjí už po otevření panelu a stav se uloží v prohlížeči; `ebed910` – režim
Telemetrie v Mapě aktivity kreslí kolečka nad markery nodů, takže jsou na mapě
vidět.

## Zálohy před nasazením

- Ruční plná záloha produkce před vydáním:
  `/opt/meshcore-live-map/backups/20261217T142618Z-pre-2.0-manual.tar.gz`
  (205 MB, práva `600`, obsahuje runtime, `dist`, konzistentní SQLite zálohy
  přes online backup API, cache soubory a `uploads/`; bez `.env` a
  `node_modules`). Všechny SQLite databáze prošly `PRAGMA quick_check` =
  `ok`; v archivu je 164 souborů uploadů.
- Plná záloha vytvořená produkčním deploy skriptem:
  `/opt/meshcore-live-map/backups/20261217T142848Z.tar.gz`
  (176 862 841 B, práva `600`; runtime, `dist`, data včetně SQLite WAL; bez
  `.env`, `node_modules` a `uploads/`).
- Beta záloha vytvořená plným deploy skriptem:
  `/opt/meshcore-live-map-stage/backups/20261217T143129Z.tar.gz`.

## Zachování dat

Data, fotky, uživatelské popisy i komentáře zůstaly při nasazení na místě
(`data/` a `uploads/` se nenahrazují). Kontrola před/po nasazení:

| Data | Před nasazením | Po nasazení |
| --- | --- | --- |
| Komentáře (`comments.sqlite`) | 15 | 15 |
| Uživatelské popisy (`node-info.sqlite`) | 80 | 80 |
| Kniha návštěv (`feedback.sqlite`) | 28 | 28 |
| Fotky (`uploads/`) | 164 souborů | 164 souborů (stejné názvy) |
| Návštěvy (`visits.sqlite`) | 9 434 unikátních, 94 denních záznamů | beze změny |
| Archiv tras (`packets.sqlite`) | 500 204 záznamů | 500 553 (živý provoz pokračuje) |

## Co je součástí 2.0

- **Výchozí rozhraní 2.0** v produkci i na betě: levý panel se sbalitelnými
  sekcemi, ukotvený pravý detail nodu/trasy/paketu, horní lišta s hledáním a
  stavem, časová osa a vlastní období, přehrávání historie a porovnání oken.
- **Původní rozhraní** zůstává dostupné v Nastavení („Původní rozhraní“);
  volba se ukládá do `meshcorePreviewMode`. `?preview=0` nebo
  `?preview=classic` původní rozhraní vynutí pro dané otevření, `?preview=2`
  vynutí 2.0. Sdílené `meshcore*` klíče zůstávají kompatibilní.
- **Zimní mapa je výchozí podklad** včetně stínovaného reliéfu, vrstevnic a
  popisků výšek; další podklady (OSM, OSM Vector, OpenTopoMap, satelit) jsou
  dostupné v panelu. Starší automaticky uložené `osm` se převede na Zimní mapu,
  dokud uživatel podklad ručně nezmění (`meshcoreBaseLayerExplicit`).
- **Analytika a historie:** Přehled sítě, Zdraví sítě, aktivita nodu v archivu,
  Link Analytics, Mapa aktivity (Provoz / Nody / Observeři / Spoje / SNR /
  Telemetrie / Růst sítě), Export a Síťový report CSV/JSON, tmavý motiv a
  mobilní 2.0.
- **Observery:** výchozí vrstva, stejně velká oranžová poloprůhledná kolečka
  pod nody; přibližní observeři jen s čárkovaným kolečkem bez velké plochy
  oblasti a skupiny bez číselného markeru (počet v tooltipu a popupu).
- **Pokrytí terénu:** maximální rádius 200 km, výchozí 100 km.
- **Opravy:** scrollování ukotveného detailu nodu, kompatibilita starších
  uložených voleb, tmavé kontrasty, odstranění VersaTiles, příprava CSP pro
  terénní dlaždice i v produkci.

## Ověření

- `npm run check`: 383 testů / 380 úspěšných / 3 přeskočené, 6/6 deploy testů,
  produkční build OK.
- `npm run test:e2e`: 67/67 scénářů Chromium (včetně testu výchozího 2.0,
  přepnutí na původní rozhraní, výchozí Zimní mapy, observerů, analytiky,
  exportu, tmavého motivu a release zátěžových testů).
- Produkce: `/api/version` = `20261217-1430-ecfc1aa`, health `ok`, MQTT
  připojeno, živé pakety proudí, `/api/network-health`, `/api/node-activity`
  a nové routy odpovídají; CSP obsahuje terénní S3 zdroj; Nginx bez nových 5xx.
- Beta: `/api/version` = `20261217-1431-ecfc1aa`, health `ok`, MQTT připojeno.

## Návrat (rollback)

- Produkční frontend zpět na předchozí build:
  `./deploy/update-vps.sh --rollback-frontend 20261217T143054Z`
  (vrátí `20261217-1428-3076aa1`, backend zůstává kompatibilní).
- Produkce celá instance z plné zálohy (data zůstávají):
  `/root/rollback-meshcore.sh 20261217T142848Z`
- Beta celá instance:
  `/root/rollback-meshcore-stage.sh 20261217T143129Z`
- Ruční záloha před 2.0 pro obnovu včetně uploadů je připravena v
  `/opt/meshcore-live-map/backups/20261217T142618Z-pre-2.0-manual.tar.gz`.

## Další sledování

- Průběžně sledovat health, MQTT reconnecty, čerstvost nodes/stats a případné
  chyby v `journalctl`; známý fallback `stats` se `X-Data-Stale: 1` je popsán
  v [deploy/VPS.md](deploy/VPS.md).
- Křížové testování na fyzických telefonech a dalších prohlížečích zůstává
  doporučené; automatizované desktopové a mobilní scénáře prošly.
