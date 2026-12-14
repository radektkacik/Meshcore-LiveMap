# Provoz VPS a nasazování

Tento dokument popisuje produkční a beta instanci MeshCore CZ Live Map. Neobsahuje
skutečný `DEPLOY_HOST`, SSH klíče ani hodnoty z `.env`. Ty zůstávají pouze
v lokálním gitignorovaném `.deploy.env`, v `cntb` a v serverovém `.env`.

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
| Frontend zálohy | `<APP_DIR>/frontend-backups/` | `<APP_DIR>/frontend-backups/` |

Obě instance běží pod uživatelem `meshcore-map`, používají Node.js 20.19+ a
sdílejí doménu i `localStorage` v prohlížeči, ale mají oddělené databáze,
služby a adresáře. Produkce a beta mají být na stejné verzi kódu; rozdíl je
pouze v základu URL a označení bety. `main` je společný zdroj pro obě prostředí.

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
- Runtime moduly jsou verzované `.mjs` soubory v kořeni repozitáře. Nový modul
  musí být přidán do Gitu před nasazením, jinak se do runtime nepřenese.

Konfigurace systemd a storage drop-inů je v `deploy/meshcore-live-map*.service`
a `deploy/meshcore-live-map*-storage.conf`. Storage drop-in nastavuje
`MQTT_INGEST_MODE=child`, `METRICS_MODE=worker` a `EVENT_LOOP_DIAGNOSTICS=1`
(diagnostika event loopu je dostupná v `/api/health`).

## Nasazování

Nasazuj vždy z čistého pracovního stromu odpovídajícího commitu. Lokálně
potřebuješ `DEPLOY_HOST` a SSH klíč (`SSH_KEY`, výchozí `./cntb`); na VPS musí
být Python 3, Linux s `renameat2` a `/opt` na stejném souborovém systému jako
aplikace. Skripty samy nenačítají `.deploy.env` do gitu a Nginx nemění.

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
- `--frontend` povolí pouze výměnu `dist/` bez restartu služby a MQTT. Při
  rozdílném backendu skončí chybou. Zachová soubory dvou předchozích buildů
  pro otevřené stránky, ukládá zálohy do `frontend-backups/<RELEASE_ID>/`
  (posledních 20) a po výměně ověří `/`, `/api/version` a `/api/health`.
- `--full` zastaví službu, zazálohuje `data/` včetně SQLite WAL, vymění runtime
  a `dist/`, podle potřeby přeinstaluje `node_modules` a spustí službu.
  Po úspěšném startu zkomprimuje snapshot do `backups/<RELEASE_ID>.tar.gz`
  (retence 20). Při selhání vrátí předchozí verzi a data; Nginx se nemění.
- `--rollback-frontend RELEASE_ID` vrátí frontend ze zálohy; vyžaduje shodný
  backend. Ruční návrat celé instance z archivu řeší `deploy/rollback-vps.sh`.

Plné zálohy obsahují aplikaci a `data/`, ale ne `node_modules/`; `.env` a
`uploads/` se do záloh nezahrnují. Při změně lockfile se závislosti doinstalují
přes `npm ci --omit=dev`. Plný deploy aktualizuje `/root/rollback-meshcore.sh`
(produkce) nebo `/root/rollback-meshcore-stage.sh` (beta).

Bootstrap nové instance řeší `deploy/install-vps.sh` (viz README). Běžný
provoz používej přes `deploy/update-vps*.sh`, ne instalační skript.

### Nový modul nebo změna schématu

- Přidej soubor do Gitu a ověř `git ls-files '*.mjs'`; deploy bere jen
  trackované `.mjs` v kořeni.
- Při změně systemd prostředí aktualizuj příslušný `storage.conf` v `deploy/`;
  plný deploy ho nainstaluje a udělá `daemon-reload`.
- Databázové migrace musí být zpětně kompatibilní s daty v záloze; plný deploy
  při selhání obnoví snapshot dat.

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
Beta a produkce sdílejí `localStorage`; při ručním testu ukládej a obnov jen
konkrétní změněné klíče a nepublikuj skutečné komentáře ani fotky.

### Známé provozní stavy

- CoreScope může občas překročit timeout 5 s u statistik; server vydá poslední
  platný snapshot s `X-Data-Stale: 1`. Řeší bod 5 v `REFACTOR.md`.
- `/api/resolve-hops` může být pomalý kvůli upstreamu; klient respektuje
  `Retry-After`. Řeší bod 6 v `REFACTOR.md`.
- Po restartu se žebříček změn užitečnosti dopočítá z uložené cache nodů;
  neúspěšný sběr nodů se opakuje za 30 s s rostoucím odstupem.

## Logy a údržba

```bash
systemctl status meshcore-live-map meshcore-live-map-stage --no-pager
journalctl -u meshcore-live-map -u meshcore-live-map-stage -f
journalctl -u meshcore-live-map --since "24 hours ago" -p err
journalctl -u nginx --since "24 hours ago" | grep -E " (500|502|503|504) "
```

Provozní zásady:

- SSH jen klíčem, bez hesla; UFW povoluje jen potřebné porty, fail2ban chrání
  SSH, AppArmor je zapnutý a bezpečnostní aktualizace OS jsou automatické.
- Tajemství patří jen do serverového `.env` (práva omez na vlastníka) a do
  lokálního `.deploy.env`/`cntb`; nikdy do gitu, logů, chatu ani issue.
- Plné zálohy jsou v `backups/` s právy pouze pro root (adresář `700`, archivy
  `600`); obsahují databáze. Deploy skripty tato práva nastavují automaticky.
  Občas ověř `PRAGMA quick_check` SQLite databází a jednou za čas zkus obnovu
  z archivu.
- Po plném nasazení zkontroluj, že v `backups/` vznikl nový archiv, a poznamenej
  release do `deploy/RELEASES.md`. Významné uživatelské změny patří do
  `CHANGELOG.md`.
- Před předáním nebo změnou backendu ověř `npm run check` a čistý working tree.
