# Předání pro Codex – MeshCore LiveMap 2.0

## Aktuální stav

- Větev: `main` i `integration/livemap-refactor-beta` jsou synchronizované na commitu `e73337d`, vše je pushnuté na `origin`.
- Pracovní strom je čistý.
- Produkční i beta build: **`20261217-1708-ebed910`** (release `20261217T170850Z`, frontend bez restartu).
- Produkční backend: `3076aa1` z plného nasazení `20261217T142848Z`; beta backend odpovídá stejnému kódu.
- Aktuální produkční a beta stav je popsaný v [RELEASE-2.0.md](RELEASE-2.0.md), [ROADMAP-2.0.md](ROADMAP-2.0.md) a [deploy/RELEASES.md](deploy/RELEASES.md).

## Co je hotové

- MeshCore LiveMap 2.0 je výchozí rozhraní v produkci i na betě; v Nastavení lze přepnout na Původní rozhraní (`?preview=0` pro jednorázové přepnutí, `?preview=2` vynutí 2.0).
- Výchozím podkladem je Zimní mapa; starší automaticky uložené OSM se převede na Zimní mapu, dokud uživatel podklad ručně nezmění (`meshcoreBaseLayerExplicit`).
- Nasazené jsou všechny body 2.0: analytické panely, Mapa aktivity, přehrávání historie, Export/Síťový report, sledování observerů, tmavý motiv, Pokrytí terénu až 200 km, oprava scrollování detailu nodu.
- Poslední opravy po vydání:
  - `0c1ebe2` – novinkové tečky u Nody a Statistiky se skryjí ihned po otevření panelu a stav se uloží.
  - `ebed910` – režim Telemetrie v Mapě aktivity kreslí kolečka v `activityMapPane` (z-index 610) nad markery nodů.
- Data, fotky, popisy a komentáře zůstaly při nasazení 2.0 zachované: 15 komentářů, 80 uživatelských popisů, 28 vzkazů, 164 souborů fotek, 9 434 unikátních návštěv.

## Ověření

- `npm run check`: 384 testů / 381 úspěšných / 3 přeskočené, 6/6 deploy testů, build OK.
- `npm run test:e2e`: 68/68 scénářů Chromium.
- Produkce i beta: `/api/version` odpovídá buildu `20261217-1708-ebed910`, `/api/health` je `ok`, MQTT připojeno, živé pakety proudí.
- Na produkci bylo živě ověřeno skrytí teček po otevření Nody i Statistik a viditelný canvas Telemetrie v pane z-index 610.

## Zálohy a rollback

- Ruční produkční záloha před 2.0 včetně uploadů:
  `/opt/meshcore-live-map/backups/20261217T142618Z-pre-2.0-manual.tar.gz`
  (205 MB, SQLite `quick_check` = `ok`).
- Plná produkční záloha z deploy skriptu:
  `/opt/meshcore-live-map/backups/20261217T142848Z.tar.gz`.
- Beta záloha z plného deploy:
  `/opt/meshcore-live-map-stage/backups/20261217T143129Z.tar.gz`.
- Frontend rollback na předchozí build:
  - produkce: `./deploy/update-vps.sh --rollback-frontend 20261217T170850Z`
  - beta: `./deploy/update-vps-staging.sh --rollback-frontend 20261217T170850Z`
- Postup a omezení jsou v [deploy/VPS.md](deploy/VPS.md) a [RELEASE-2.0.md](RELEASE-2.0.md).

## Provozní poznatky pro navázání

- VPS je zdravá: 4 CPU, 8 GB RAM bez swapu, dlouhodobě cca 1,4 GB použité paměti, disk 16/145 GB (11 %), služby bez neplánovaných restartů, MQTT reconnecty 0.
- Hlavní sledované riziko je upstream CoreScope: za 24 h ~107 timeoutů sběru statistik v produkci (funguje fallback na poslední platný snapshot a backoff) a pomalé `/api/resolve-hops` (ojediněle 8–15 s, část požadavků končí 499 abortem klienta).
- Event loop má občasné výkyvy stovek ms, od startu peak ~2,36 s; beta worker diagnostika ukázala i vzorky >1 s. Vhodné dále sledovat v rámci bodů 5J–6.
- 502 odpovědi v Nginx byly vázané na plánované restarty/deploye a krátké výpadky upstreamů (Open-Meteo/CoreScope), ne na pád aplikace.
- Beta s nízkým provozem může mít `stats.stale=true` mezi pětiminutovými sběry (soft TTL 60 s); health zůstává `ok`.

## Další kroky

1. Průběžně sledovat zdraví, MQTT reconnecty, čerstvost nodes/stats, chybovost Nginx a upstream CoreScope.
2. Pokračovat v doporučeném křížovém testování na fyzických telefonech a dalších prohlížečích.
3. Případné úpravy dělat z `main`, před commitem spustit `npm run check` a cílené E2E; produkci nasazovat jen se schválením uživatele a z čistého stromu.
4. Před vydáním dalšího backendu ověřit aktuální `deploy/VPS.md` a vytvořit/ověřit zálohu; nikdy necommitovat `.env`, `.deploy.env`, klíče, `data/`, `uploads/` ani provozní tajemství.
