# Provoz VPS a nasazování

Postup pro produkční a beta instanci MeshCore CZ Live Map. Nasazené buildy,
ověření a ID rollbacku jsou v [RELEASES.md](RELEASES.md). Aktuální produkční
a beta vydání 2.0, použité zálohy a ověření zachování dat popisuje
[RELEASE-2.0.md](../RELEASE-2.0.md).

## Topologie

| | Produkce | Beta |
|---|---|---|
| URL | `https://mapa.meshcore.cz/` | `https://mapa.meshcore.cz/beta/` |
| Systemd služba | `meshcore-live-map.service` | `meshcore-live-map-stage.service` |
| Adresář aplikace | `/opt/meshcore-live-map` | `/opt/meshcore-live-map-stage` |
| Interní port | `127.0.0.1:4173` | `127.0.0.1:4174` |
| Data | `<APP_DIR>/data/` | `<APP_DIR>/data/` |
| Uploads | `<APP_DIR>/uploads/` | `<APP_DIR>/uploads/` |
| Plné zálohy | `<APP_DIR>/backups/` | `<APP_DIR>/backups/` |
| Zálohy uživatelského obsahu | `<APP_DIR>/backups/user/` | `<APP_DIR>/backups/user/` |
| Frontend zálohy | `<APP_DIR>/frontend-backups/` | `<APP_DIR>/frontend-backups/` |

Obě instance běží pod uživatelem `meshcore-map`, používají Node.js 20.19+ a
sdílejí doménu i `localStorage` v prohlížeči, ale mají oddělené databáze,
služby a adresáře. `main` je společný zdroj pro obě prostředí. Schválený
beta build může předcházet vydání do produkce.

Repozitář spravuje pouze mapu. Jiné aplikace na VPS nejsou součástí této
dokumentace ani deploy skriptů.

### Procesy a workery

- `server.mjs` – webový proces, API, SSE, statistiky a orchestrace.
- `ingest.mjs` – samostatný potomek pro MQTT příjem a zápis archivních dávek;
  zapíná se `MQTT_INGEST_MODE=child`.
- `metrics-worker.mjs` – sběr metrik a statistik z CoreScope v samostatném
  worker threadu; `METRICS_MODE=worker`. Neúspěšný sběr nodů opakuje s backoffem.
- `nodes-worker.mjs` + `nodes-response.mjs` – čtou SQLite pouze pro čtení,
  připravují obohacený JSON `/api/nodes` a drží poslední platnou odpověď.
- `neighbors-worker.mjs` – výpočty 24h sousedů mimo webový proces.

Konfigurace systemd a storage drop-inů je v `deploy/meshcore-live-map*.service`
a `deploy/meshcore-live-map*-storage.conf`. Storage drop-in nastavuje
`MQTT_INGEST_MODE=child`, `METRICS_MODE=worker` a `EVENT_LOOP_DIAGNOSTICS=1`
(diagnostika event loopu je dostupná v `/api/health`).

## Instalace na nový VPS

Na novém Debianu nebo Ubuntu spusť instalační skript jako root. Příklad pro
produkční instanci s konfigurací Nginx:

```bash
sudo apt-get update
sudo apt-get install -y git
sudo git clone https://github.com/radektkacik/Meshcore-LiveMap.git /opt/meshcore-live-map
cd /opt/meshcore-live-map
sudo DOMAIN=mapa.example.cz INSTALL_NGINX=1 bash deploy/install-vps.sh
```

Skript připraví systémové závislosti, uživatele a adresáře, sestaví frontend,
nainstaluje systemd službu s rollbackem a ověří `/api/health`. Existující
`.env` a data zachová. Výchozí hodnoty pro produkci:

| Nastavení | Výchozí hodnota |
| --- | --- |
| `APP_DIR` | `/opt/meshcore-live-map` |
| `APP_USER` / `APP_GROUP` | `meshcore-map` |
| `SERVICE` / `PORT` | `meshcore-live-map.service` / `4173` |
| `NODE_MAJOR` | `22` |
| `SKIP_APT` | `0`; hodnota `1` přeskočí instalaci balíčků |
| `INSTALL_NGINX` | `0`; hodnota `1` vyžaduje `DOMAIN` a produkční instanci |
| `FORCE_NGINX` | `0`; hodnota `1` povolí přepsání existující konfigurace Nginx |

Doplň serverovou konfiguraci podle `.env.example`, restartuj příslušnou
službu a ověř [zdraví instance](#kontrola-po-nasazení). Minimálně pro živý
provoz vyplň `MQTT_URL`, `MQTT_USERNAME` a `MQTT_PASSWORD`; pro telemetrii z
CzHealth-Hubu nastav `CZ_HEALTH_SOURCE=hub` a `CZHEALTH_API_KEY`,
`CZHEALTH_CF_CLIENT_ID`, `CZHEALTH_CF_CLIENT_SECRET` (podrobnosti v README).
Při migraci přenes `.env`, `data/` a `uploads/`.

Instalátor připravuje HTTP. Pro HTTPS lze použít balíčky `certbot` a
`python3-certbot-nginx` a příkaz `sudo certbot --nginx -d mapa.example.cz`.
Konfigurace reverzní proxy a Cloudflare jsou v `deploy/nginx-*.conf`. Pokud
se zobrazuje výchozí stránka Nginx, zkontroluj `sites-enabled/default`.
Cesty vyhrazené v `deploy/nginx-cms-block.conf` vracejí 404 přímo z Nginx.
Při přidání funkční routy se shodným prefixem uprav tento seznam.

## Nasazování

Nasazuj vždy z čistého pracovního stromu odpovídajícího commitu. Lokálně
potřebuješ `DEPLOY_HOST` a SSH klíč (`SSH_KEY`, výchozí `./cntb`); na VPS musí
být Python 3, Linux s `renameat2` a `/opt` na stejném souborovém systému jako
aplikace. Pro běžný provoz používej aktualizační skripty. Nasazení a rollback
téže instance používají společný zámek. Aktualizační skripty Nginx nemění.

```bash
# produkce
DEPLOY_HOST=root@your-server ./deploy/update-vps.sh --auto

# beta
DEPLOY_HOST=root@your-server ./deploy/update-vps-staging.sh --frontend

# návrat frontendu na předchozí build
./deploy/update-vps-staging.sh --rollback-frontend RELEASE_ID
```

Lokálně lze `DEPLOY_HOST` uložit do gitignorovaného `.deploy.env` (práva 600);
skript si ho načte, pokud proměnná není v prostředí. Skutečný host, klíče a
tokeny nikdy necommituj ani nevkládej do issue/PR.

Režimy:

- `--auto` (výchozí) porovná backendový fingerprint (všechny trackované `.mjs`
  v kořeni, `package.json`, `package-lock.json` a storage drop-in). Při shodě
  vymění jen frontend, při rozdílu udělá plný deploy.
- `--frontend` atomicky vymění `dist/` bez restartu služby a MQTT. Při
  rozdílném backendu skončí chybou. Zachová soubory dvou předchozích buildů
  pro otevřené stránky, ukládá zálohy do `frontend-backups/<RELEASE_ID>/`
  (posledních 20) a po výměně ověří `/`, `/api/version` a `/api/health`.
  Při neúspěšné kontrole výměnu vrátí. Prohlížeč po zjištění nové verze
  automaticky obnoví stránku.
- `--full` připraví kód a závislosti, zastaví službu a uloží předchozí verzi
  a `data/` včetně SQLite WAL do `backups/<RELEASE_ID>.snapshot/`. Během
  kopírování nesmí do dat zapisovat jiný proces. Potom vymění runtime a
  frontend a spustí službu. Po úspěšné kontrole uloží
  `backups/<RELEASE_ID>.tar.gz` (retence 20). Při chybě komprese ponechá
  snapshot. Při neúspěšném startu obnoví předchozí verzi i data a data
  neúspěšného běhu uchová v `<RELEASE_ID>.failed-data/`.
- `--rollback-frontend RELEASE_ID` vrátí frontend ze zálohy; vyžaduje shodný
  backend. Ruční návrat celé instance z archivu řeší `deploy/rollback-vps.sh`.

Plné zálohy zachycují stav před releasem. Obsahují aplikaci a `data/`.
`node_modules/`, `.env` a `uploads/` jsou mimo archiv. Při shodném lockfile
rollback ponechá závislosti, při změně je nainstaluje přes `npm ci --omit=dev`.
Ruční rollback z archivu ponechá současná data. Plný deploy aktualizuje
`/root/rollback-meshcore.sh` pro produkci nebo `/root/rollback-meshcore-stage.sh`
pro betu. Fotky a uživatelská data z `uploads/` zálohuje samostatný týdenní
cron do `backups/user/` (viz [Zálohy uživatelského obsahu](#zálohy-uživatelského-obsahu)).

### Nový modul nebo změna schématu

- Přidej soubor do Gitu a ověř `git ls-files '*.mjs'`; deploy bere jen
  trackované `.mjs` v kořeni.
- Při změně systemd prostředí aktualizuj příslušný `storage.conf` v `deploy/`;
  plný deploy ho nainstaluje a udělá `daemon-reload`.
- Databázové migrace musí být zpětně kompatibilní s daty v záloze; plný deploy
  při selhání obnoví snapshot dat.

### Kontrolní seznam před vydáním 2.0

1. **Čistý strom a regrese:** `git status` bez změn, `npm run check`
   (unit testy, `test:deploy`, build) a `npm run test:e2e` včetně
   `e2e/release.spec.js` (desktop/mobil, rAF, longtask, SSE zátěž a paměť).
2. **Kompatibilita uložených voleb:** `node --test test/settings-compatibility.test.mjs`.
   Ověř, že produkce ignoruje `meshcorePreviewMode`, migrace `meshcoreFontSize`
   nemění klasický klíč, staré `meshcoreBaseLayer=versatiles` přepne na výchozí
   podklad, `meshcoreWinterRelief` / `meshcoreWinterContours` zvládnou staré
   hodnoty a `observers=0` vypne výchozí vrstvu observerů. E2E scénář
   `legacy stored settings from older builds load cleanly in Preview` pokrývá
   kombinaci starých klíčů v jednom prohlížeči.
3. **Zálohy:** plný deploy uloží archiv `backups/<RELEASE_ID>.tar.gz` (retence
   20, práva `600`) a snapshot dat obsahuje SQLite i WAL. Po nasazení zkontroluj
   `ls -l backups/` a `tar -tzf backups/<RELEASE_ID>.tar.gz | head`; archiv
   neobsahuje `.env`, `uploads/` ani `node_modules/`. `PRAGMA quick_check`
   ověř na kopii databáze, ne na živém souboru.
4. **Rollback:** `npm run test:deploy` ověřuje výměnu frontendu, návrat
   `--rollback-frontend`, obnovu po neúspěšném probe i po neúspěšném startu
   služby včetně dat a odmítnutí rollbacku s jiným backendem. Před vydáním 2.0
   proveď na betě cvičný návrat celé instance přes
   `/root/rollback-meshcore-stage.sh <RELEASE_ID>` (záloha z posledního
   plného deploye), poté ověř `/api/version`, `/api/health`, MQTT a živý paket.
   Na produkci používej `/root/rollback-meshcore.sh <RELEASE_ID>` jen se
   schválením; `data/` se při rollbacku nemění.
5. **Ověření celku na betě:** zkontroluj `/api/version`, `/api/health`, MQTT,
   čerstvost nodes/stats, světlý i tmavý motiv, Zimní mapu, Preview 2.0,
   analytické panely, export/report a reconnect SSE. Křížově otestuj desktop
   a mobil na dostupných prohlížečích; betu a produkci sdílí `localStorage`,
   proto při ručním testu ukládej a obnov jen konkrétní změněné klíče.
6. **Produkční vydání:** až po schválení a úspěšném křížovém ověření spusť
   z čisté větve `./deploy/update-vps.sh --auto` (případně `--full`), ověř
   veřejné `/api/version` a `/api/health`, zkontroluj nový archiv v `backups/`
   a zapiš release do `deploy/RELEASES.md` a uživatelské změny do
   `CHANGELOG.md`.

## Kontrola po nasazení

Na VPS (bez veřejného vystavení interních portů):

```bash
systemctl show meshcore-live-map -p MainPID -p ActiveEnterTimestamp
curl -fsS http://127.0.0.1:4173/api/version
curl -fsS http://127.0.0.1:4173/api/health
curl -fsS http://127.0.0.1:4174/api/version
curl -fsS http://127.0.0.1:4174/api/health
```

Kontroluj:

- `status` = `ok`, `mqtt.connected` = `true`, `mqtt.lastPacketAgeSec` je malý,
- `caches.nodes` a `caches.stats` jsou čerstvé; `X-Data-Stale` znamená fallback,
  ne nutně chybu nasazení,
- `eventLoop.recentMaxMs` a počet reconnectů MQTT nejsou abnormální,
- u frontend-only deploye zůstal `MainPID` a `ActiveEnterTimestamp` stejný,
- v Nginx logu nejsou nové `5xx` odpovědi.

Veřejně ověř `https://mapa.meshcore.cz/api/version` a
`https://mapa.meshcore.cz/beta/api/version`, případně načti mapu v prohlížeči.
Při chybě veřejné kontroly po úspěšné interní kontrole ověř `/api/version`
před opakováním nasazení.
Beta a produkce sdílejí `localStorage`; při ručním testu ukládej a obnov jen
konkrétní změněné klíče a nepublikuj skutečné komentáře ani fotky.

### Známé provozní stavy

- CoreScope může občas překročit timeout 5 s u statistik; server vydá poslední
  platný snapshot s `X-Data-Stale: 1`. Řeší bod 5 v `REFACTOR.md`.
- `/api/resolve-hops` může být pomalý kvůli upstreamu; klient respektuje
  `Retry-After`. Řeší bod 6 v `REFACTOR.md`.
- Po restartu se žebříček změn užitečnosti dopočítá z uložené cache nodů;
  neúspěšný sběr nodů se opakuje za 30 s s rostoucím odstupem.

## Zálohy uživatelského obsahu

Fotky a uživatelské databáze zálohuje systémový cron
`/etc/cron.d/meshcore-user-backup` každou neděli ve 03:15 přes
`/usr/local/sbin/meshcore-backup-user-data.py --all --retention-days 31`.
Instalační skript tento cron i skript nainstaluje; na existujícím VPS se
aktualizují při změně `deploy/backup-user-data.py`.

- Pro produkci i betu vytváří `<APP_DIR>/backups/user/user-YYYYMMDDTHHMMSSZ.tar.gz`
  (adresář `700`, archiv `600`, vlastník root).
- Archiv obsahuje `uploads/files/...` (fotky), konzistentní snapshot
  `uploads/photos.sqlite` (popisky fotek, náhledy, hlasy, reporty) a snapshoty
  `data/node-info.sqlite` (popisky nodů), `comments.sqlite`, `feedback.sqlite`
  a `visits.sqlite` plus `backup.json`. SQLite snapshoty vznikají přes SQLite
  backup API a ověřují se `PRAGMA quick_check`; `-wal`/`-shm` soubory se do
  archivu nedávají. `.env` se záměrně nezálohuje.
- Retence je 31 dní: starší `user-*.tar.gz` se mažou při dalším úspěšném běhu.
  Log je `/var/log/meshcore-user-backup.log`; ruční spuštění:
  `sudo /usr/local/sbin/meshcore-backup-user-data.py --all --retention-days 31`.
- Archivy jsou na stejném VPS disku jako data; pro ochranu proti ztrátě serveru
  je vhodné je občas zkopírovat i mimo VPS.

Obnova (nejdřív zastav službu, ať do dat nikdo nezapisuje; archiv přepíše
současné soubory):
```bash
systemctl stop meshcore-live-map
tar -xzf /opt/meshcore-live-map/backups/user/user-20261227T031500Z.tar.gz -C /opt/meshcore-live-map
chown -R meshcore-map:meshcore-map /opt/meshcore-live-map/data /opt/meshcore-live-map/uploads
systemctl start meshcore-live-map
```
Pro betu použij `meshcore-live-map-stage` a `/opt/meshcore-live-map-stage`.
Pokud chceš obnovit jen některé DB nebo fotky, rozbal z archivu jen konkrétní
cesty. Obnova přepíše i novější popisky, komentáře a fotky — nejdřív si případně
udělej aktuální zálohu.

## Logy a údržba

```bash
systemctl status meshcore-live-map meshcore-live-map-stage --no-pager
journalctl -u meshcore-live-map -u meshcore-live-map-stage -f
journalctl -u meshcore-live-map --since "24 hours ago" -p err
journalctl -u nginx --since "24 hours ago" | grep -E " (500|502|503|504) "
```

Provozní zásady:

- Blokace klientských IP pro web patří do `deploy/nginx-cms-block.conf`
  (`deny <IP>;`), protože Nginx má `real_ip` z Cloudflare a platí i pro provoz
  přes proxy. UFW naopak blokuje jen přímá spojení (SSH apod.), ne HTTP přes
  Cloudflare. Scanner cesty v tomto snippetu vracejí 404 přímo v Nginx.
- SSH jen klíčem, bez hesla; UFW povoluje jen potřebné porty, fail2ban chrání
  SSH, AppArmor je zapnutý a bezpečnostní aktualizace OS jsou automatické.
- Tajemství patří jen do serverového `.env` (práva omez na vlastníka) a do
  lokálního `.deploy.env`/`cntb`; nikdy do gitu, logů, chatu ani issue.
- Plné zálohy jsou v `backups/` s právy pouze pro root (adresář `700`, archivy
  `600`); obsahují databáze. Deploy skripty tato práva nastavují automaticky.
  Fotky, popisky nodů, komentáře a feedback zálohuje týdenní cron do
  `backups/user/` s retencí 31 dní; občas zkontroluj log
  `/var/log/meshcore-user-backup.log` a ověř `tar -tzf backups/user/...`.
  Občas ověř `PRAGMA quick_check` SQLite databází a jednou za čas zkus obnovu
  z archivu.
- Po plném nasazení zkontroluj, že v `backups/` vznikl nový archiv, a poznamenej
  release do `deploy/RELEASES.md`. Významné uživatelské změny patří do
  `CHANGELOG.md`.
- Před předáním nebo změnou backendu ověř `npm run check` a čistý working tree.
