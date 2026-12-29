# MeshCore CZ Live Map

Živá mapa paketových tras české sítě MeshCore. Paketový provoz přijímá živě z
MQTT; veřejné API služby [CoreScope](https://analyzer.meshcore.cz/) poskytuje
seznam nodů, statistiky a resolver hop prefixů.

## Spuštění a vývoj

Projekt vyžaduje Node.js 20.19+.

### Rychlý náhled frontendu

Pro vývoj rozhraní bez lokálního serveru:

```bash
npm ci
npm run dev
```

Vite v tomto režimu proxyuje `/api` na CoreScope; s `VITE_BETA=1` jdou vybraná
čtení (nody, výšky a terénní dlaždice) na betu. Běží jen frontend, takže
`/events/packets` (živé SSE), zápisy a lokální data (fotky, komentáře,
node-info, feedback) v tomto režimu nefungují.

Rozhraní 2.1.1 je výchozí v produkci i na betě. Původní rozhraní vrátí volba v
Nastavení nebo jednorázově parametr `?preview=0`. Další odkazy pro porovnání
jsou v [HANDOFF.md](HANDOFF.md).

### Plné lokální spuštění

Pro kompletní aplikaci s vlastním serverem, SQLite a MQTT:

```bash
cp .env.example .env
# doplň MQTT_URL, MQTT_USERNAME, MQTT_PASSWORD a případné tokeny
npm ci
npm run build
npm start
```

`npm start` načte `.env` (soubor necommituj) a server bude dostupný na
`http://localhost:4173`; port lze změnit proměnnou `PORT`. Build vytváří
stránku `/changelog` z [CHANGELOG.md](CHANGELOG.md).

Pravidla práce jsou v [AGENTS.md](AGENTS.md).
Stav vývoje je v [roadmapě](ROADMAP-2.0.md), technická měření v [REFACTOR.md](REFACTOR.md).

## Nasazení

[Instalace VPS](deploy/VPS.md#instalace-na-nový-vps),
[aktualizace a rollback](deploy/VPS.md#nasazování) a
[historie nasazení](deploy/RELEASES.md).

## Datový tok

- `/api/nodes?limit=2000` načte všechny známé nody a jejich souřadnice. Bez
  explicitního limitu CoreScope vrací pouze prvních 50 položek. Sběr z CoreScope
  a obohacení metrikami, CzHealth telemetrií a 24h počty advertů běží ve
  workerech (`metrics-worker.mjs` a `nodes-worker.mjs`); `nodes-worker.mjs`
  připravuje a serializuje hotový JSON mimo webový proces. Server drží
  poslední připravený snapshot v `nodes-response.mjs` a požadavky obsluhuje
  bez čekání na CoreScope. Při selhání aktualizace vrátí poslední platnou
  odpověď s `X-Data-Stale: 1`, neúspěšný sběr se opakuje s rostoucím odstupem.
  Raw cache nodů se drží 7 dní v `data/nodes-cache.json`.
- `/api/node-detail?key=<public_key>` sloučí detail z Analyzeru
  (`/api/nodes/<key>`, `/health`, `/neighbors`, `/paths`, `/clock-skew`) do
  jedné odpovědi s cache 5 minut. Klient z něj v detailu nodu zobrazuje total
  packets, packets today, avg hops/SNR, přímé observery, poslední adverty,
  trasy přes nod a clock skew. Při výpadku vrátí poslední cache s
  `X-Data-Stale: 1`.
- `GET /api/node-info?key=<public_key>` vrací zveřejněný uživatelský text k nodu
  (hardware, baterie, panel, anténa…). `POST /api/node-info` s JSON
  `{key, text, author, password?, token?}` jej uloží; první text u nodu se
  zveřejní ihned a prohlížeč dostane **token vlastníka**, který si uloží.
  Majitel (platný token nebo správné heslo) zveřejní další změnu ihned
  a může info také smazat; změna bez platného tokenu a bez správného hesla se
  uloží jako návrh (`status: "pending"`) a zveřejní se až po schválení
  správcem. Smazat info může také správce. Heslo je
  nepovinné (6–128 znaků); server ukládá jen scrypt hash a umožní jím správu
  i z jiného zařízení. Text má 5–1000 znaků, autor je nepovinný. Ukládá se do
  `data/node-info.sqlite`; správce v `/admin/node-info` schvaluje, zamítá,
  maže a může text i přímo upravit (uložení se zveřejní ihned a zruší případný
  čekající návrh). Platí limit 10 úprav/h, 50/den a 5s pauza na IP.
  Zapomenutý token ani heslo se neobnovují; správce může info smazat a
  uživatel jej založí znovu.
- `GET /admin/repeater-import` je ruční import textu z veřejné DokuWiki
  stránky `meshcore.cz/repeatery:<slug>`. Server zkusí odvodit slug z názvu
  nodu, zobrazí náhled a správce potvrdí uložení. Importuje se jen text,
  ne fotky; zdroj a licence se zobrazují u nodu. Adresa je omezená na
  `meshcore.cz` a namespace `repeatery`.
- `GET /admin/repeater-sync` je ruční porovnání uloženého info s aktuální
  wiki stránkou. Zobrazí rozdíly textu a nové obrázky; správce potvrdí,
  co se má převzít. `GET /admin/repeater-sync-all` udělá stejné porovnání pro
  všechny importované nody a umožní hromadný sync. Nic se nespouští automaticky
  ani pravidelně.
- `GET /api/comments?key=<public_key>` vrací komentáře k nodu, `GET
  /api/comments/count?key=<public_key>` jen jejich počet. `POST /api/comments`
  s JSON `{key, text, author}` je zveřejní ihned. Text má 2–500 znaků, autor je
  nepovinný; platí limit 10 komentářů/h, 200/den a 15s pauza na IP. Data jsou
  v `data/comments.sqlite`. Správce je může mazat v `/admin/comments`; nový
  komentář mu přijde i do Telegramu.
- `/api/recent?seconds=30` vrací posledních N sekund živých paketů z paměťového
  kruhového bufferu (max. 120 s) jako jeden JSON. Klient ho načte paralelně
  s nody, všechny prefixy vyřeší jedním dávkovým requestem a trasy vykreslí
  najednou, místo aby zpracovával stovky SSE událostí po jednom.
- `/api/packet-history?hours=24|168|720|8760` vrací historii paketů/h.
  Do 168 h (7 dní) používá hodinové hodnoty ze surových vzorků v
  `stats_samples`, delší období (30 dní, 1 rok) z denních agregátů v
  `stats_daily` (denní intervaly od místní půlnoci). Server ukládá `packetsLastHour`
  z Analyzeru každých 5 minut;
  surová data drží 30 dní, hodinové agregáty 730 dní a denní 1825 dní
  (`STATS_HOURLY_RETENTION_DAYS`, `STATS_DAILY_RETENTION_DAYS`). Chybějící
  hodiny/dny jsou `null` (mezera), žádný dopočet; starší data než 30 dní před
  nasazením agregace nelze zpětně doplnit.
- `/api/stats` se ukládá do `data/stats-cache.json` (24 h). Při výpadku
  Analyzeru se vydá poslední známá odpověď s `X-Data-Stale: 1`; pokud cache
  chybí, server dopočítá `packetsLastHour` z lokální DB (unikátní hashe za
  poslední hodinu dostupných dat) a odpoví s `partial: true` a
  `X-Data-Source: local`. Klient stale/partial hodnotu zobrazí oranžově a
  zkusí obnovu za 60 s.
- Backend odebírá MQTT topic `meshcore/+/+/packets`, dekóduje raw hlavičku a
  path a posílá pakety prohlížeči přes SSE endpoint `/events/packets`. Nový
  klient se připojuje s `?replay=0` a historii dostane přes `/api/recent`;
  po reconnectu si snapshot znovu načte. Replay buffer má nejvýše 5 000 paketů
  a SSE endpoint chrání limity klientů a odpojením pomalých příjemců. MQTT
  spojení používá keepalive 30 s; po výpadku se reconnectuje s backoffem
  3–60 s a jitterem, takže výpadek brokeru nezpůsobí smyčku stovek připojení.
- `/api/resolve-hops` převádí path prefixy na repeatery a souřadnice.
  Prázdné nebo `no_match` odpovědi se v cache drží jen 60 s (klient je ukládá
  jako `null` s TTL 120 s), takže nově přidaný repeater se v trasách rozpozná
  bez dlouhého čekání. Rozpoznané prefixy zůstávají v cache standardně.
- Aplikace obsahuje panel **Companion · skutečný trace**. Po ručním připojení rádia
  přes Web Bluetooth nebo Web Serial lze klikáním vybrat až 20 hopů v pořadí
  a tlačítkem odeslat skutečný MeshCore TRACE paket. Výsledná cesta a SNR se
  zobrazí v panelu i na mapě; pouhé klikání nic nevysílá. TRACE používá
  dvoubajtové prefixy a odmítne prefix známý jako nejednoznačný v seznamu nodů.
  Vyžaduje HTTPS a Chromium s odpovídající podporou; dostupnost řízení závisí
  také na verzi Companion Radio firmwaru.
- Backend každých 5 minut stahuje z CoreScope poslední rozřešené trasy a ukládá
  je do SQLite (`data/packets.sqlite`). Deduplikuje se podle dvojice hash paketu
  a observer, takže se data přes restart serveru i opakované stahování drží.
  Retence je 7 dní (konfigurovatelné přes `PACKET_RETENTION_MS`,
  `PACKET_MAX_ROWS` a `PACKET_COLLECT_MS`).
- `GET /api/feedback/public` vrací veřejnou knihu návštěv — jen zprávy označené
  `isPublic`, bez kontaktu, IP a user-agenta. Správce může zprávu skrýt přes
  `POST /api/feedback/moderate` s tokenem, ID a hodnotou `hidden` v těle
  požadavku; GET mutace jsou zakázané.
- `POST /api/feedback` ukládá zpětnou vazbu (typ, zpráva, nepovinný kontakt) do
  `data/feedback.sqlite`; platí limity: 15 zpráv za hodinu na IP, pauza 30 s mezi
  zprávami, 300 za den celkem a strop 5 000 uložených zpráv. IP se bere z socketu a `X-Forwarded-For`
  se použije jen od důvěryhodného peeru (loopback nebo `TRUST_PROXY=1`), aby se
  limit nedal obejít podvrženou hlavičkou. Administrace je na
  `GET /api/feedback/view?token=<FEEDBACK_TOKEN>` (HTML) nebo
  `GET /api/feedback?token=<FEEDBACK_TOKEN>` (JSON). Bez správného tokenu vrací 404.
- `GET /api/photos?key=<public_key>` vrací schválené fotky nodu. `GET
  /api/photos/nodes` vrací počty schválených fotek podle nodů (`nodeKey`,
  `count`, `coverId` zvolené fotky) pro přepínač „Jen nody s fotkou“ v HUD
  a malý náhled v tooltipu při najetí na nod. `GET /api/photos/all` vrací
  nejnovější schválené fotky všech nodů včetně `nodeKey` a `nodeName`; používá
  je fotogalerie otevíraná tlačítkem „Galerie“ vedle filtru nebo odkazem
  `?gallery=1`. Galerii konkrétního nodu lze otevřít přes
  `?gallery=1&galleryNode=<public_key>`; galerie u každé nodové sekce nabízí
  tlačítko „Sdílet“ pro zkopírování tohoto odkazu. Fotky mají anonymní hodnocení `likes`/`dislikes`;
  `POST /api/photos/:id/vote` s hlavičkou `X-Photo-Voter` a tělem
  `{ "value": 1 | -1 | 0 }` hlas uloží, změní nebo zruší. Jeden prohlížeč má
  jeden hlas na fotku, server ukládá jen jeho hash. Hlasování je ve výchozím
  stavu zapnuté; vypnout ho lze přes `PHOTO_VOTING=0`. Správce může v `/admin/photos`
  u schválené fotky zvolit „Nastavit jako náhled“; bez volby se použije
  nejnovější schválená fotka. `POST /api/photos`
  přijímá binární JPEG/PNG/WebP (max 5 MB) s hlavičkami `X-Photo-Key`,
  `X-Photo-Author` a `X-Photo-Consent: 1`; volitelný `X-Photo-Caption` lze
  zadat u každé fotky (např. hardware, baterie, panel). Klient umožní vybrat až 5 fotek
  najednou a posílá je postupně s `X-Photo-Batch-Size`, `X-Photo-Batch-Index`
  a `X-Photo-Batch-Id`; volitelná hlavička `X-Photo-Cover: 1` označí fotku,
  která má být náhledem nodu. U pending fotky se náhled nastaví po schválení;
   správce může volbu kdykoli přepsat. Server mezi fotkami stejné dávky
   přeskočí 10s pauzu a Telegram notifikaci pošle jednou za dávku. Ve výchozím stavu se fotka
   uloží jako `pending` a zobrazí se až po schválení. S `PHOTO_AUTO_APPROVE=1`
   se ihned uloží jako `approved`, zobrazí se v galerii a správce ji může
   dodatečně smazat. `GET /api/photos/config` vrací `{ autoApprove }`.
   Každá nahraná fotka dostane jedinečný správcovský token uložený v
   `localStorage` tohoto prohlížeče; server uchovává pouze jeho hash. Volitelné
   heslo pro správu (8–128 znaků) se ukládá jako scrypt hash a umožní fotku
   upravit nebo smazat i z jiného zařízení či po ztrátě tokenu. Akce „Upravit /
   smazat vlastní fotku“ je v lightboxu; starší fotky nahrané před touto funkcí
   může spravovat pouze administrátor.
 - Detail nodu je dostupný na `/nod/<public_key>`.
  Popup na mapě je zkrácený; plné info, fotky, komentáře a síťové údaje jsou
  v podstránce s taby.
  U nodu lze zobrazit a stáhnout PNG s QR odkazem na tento profil. Profil nabízí
  tlačítko pro soukromý vzkaz správci; formulář automaticky připojí jméno a
  identifikátor nodu a veřejné zveřejnění je v tomto režimu vypnuté.
- Administrace je na `GET /admin`. Přihlašuje se heslem
  `ADMIN_PASSWORD`; když není nastavené, použije se `FEEDBACK_TOKEN`, případně
  `PHOTO_TOKEN`. Po přihlášení drží server HttpOnly session cookie 12 hodin
  (`ADMIN_SESSION_SECRET`, `ADMIN_SESSION_TTL_MS`). Sekce: přehled, fotky
  (čekající/schválené/skryté/vše/žádosti) a zpětná vazba. Staré tokenové URL
  `/api/photos/view?token=…` a `/api/feedback/view?token=…` zůstávají funkční pro čtení.
- Moderace fotek je i nadále dostupná na `GET /api/photos/view?token=<PHOTO_TOKEN>`
  (fallback `FEEDBACK_TOKEN`), odkud lze fotky schválit, skrýt nebo smazat; samotné
  akce se odesílají přes `POST /api/photos/moderate` s tokenem v těle požadavku
  (nebo přes admin session). Stejně tak změna viditelnosti zpětné vazby používá
  `POST /api/feedback/moderate`; GET mutace nejsou povolené. Volba
  náhledu je v nové administraci `/admin/photos`. Soubory i
  `photos.sqlite` jsou v `uploads/` mimo `data/`, takže se nedostanou do plných
  deploy záloh; zálohuje je týdenní cron do `backups/user/` (viz `deploy/VPS.md`).
  Platí limity: 8 fotek/hodinu na IP, 30/den, 12 fotek na nod, 2 GB celkem
  a max. 2400 px na delší straně (klient posílá max. 2000 px).
  HEIC/HEIF z iPhonu prohlížeč převede přes `libheif-js` (WASM) na WebP,
  takže se nemusí ručně exportovat jako JPEG.
- `POST /api/photos/report` (JSON `photoId`, `reason`, `message`, `contact`)
  založí žádost o smazání nebo nahlášení fotky. Žádosti se zobrazují v tabu
  „Žádosti“ v administraci fotek; správce může fotku smazat nebo žádost zamítnout.
  Limit je 5 žádostí za hodinu na IP.
- Provozní monitoring: `MONITOR_ALERTS=1` zapne kontrolu MQTT, stáří paketů,
  zaplnění disku, dostupnosti zadaných health URL a expirace TLS certifikátů.
  Kontroly se posílají do Telegramu; seznam URL se nastavuje v `MONITOR_URLS`
  (čárkou oddělené). Výchozí interval je 5 minut, timeout 30 s a alert se
  pošle až po dvou neúspěšných kontrolách; stejný alert se opakuje po 1 hodině.
- Volitelné Telegram notifikace pro správce: `TELEGRAM_BOT_TOKEN` a
  `TELEGRAM_CHAT_ID`. Upozornění chodí na novou fotku čekající na schválení,
  žádost o smazání fotky a volitelně (`TELEGRAM_NOTIFY_FEEDBACK=1`) i na novou
  zprávu v knize návštěv a nový komentář k nodu (`TELEGRAM_NOTIFY_COMMENTS=0`
  notifikace vypne). Zprávy obsahují počty čekajících položek; odkaz
  do administrace lze zapnout přes `TELEGRAM_ADMIN_LINK=1` (odkaz už neobsahuje
  token, vede na `/admin`). Volitelně lze fotky, žádosti a změny info nodu
  schvalovat tlačítky přímo v Telegramu (`TELEGRAM_INTERACTIVE=1`). U automaticky zveřejněných fotek notifikace vede
  na schválené fotky a obsahuje upozornění, že je možné je smazat.
  `PUBLIC_BASE_URL` určuje základ odkazu.
- Animace tras je ve výchozím stavu řešená canvas rendererem (jedna kresba,
  posun `lineDashOffset` bez CSS animací). Méně výkonnou SVG variantu s CSS
  animací `stroke-dashoffset` lze zapnout parametrem `?anim=svg`. Animaci lze
  vypnout přepínačem v panelu.
- `/api/visit-stats?days=<n>` vrací interní statistiku návštěv mapy (návštěvy,
  unikátní návštěvníci přes denní hash IP a maximální souběžný počet diváků).
  Ukládá se do `data/visits.sqlite`; raw IP se neukládá.
- `/api/node-history?key=<public_key>&days=7` vrací hodinové vzorky metrik
  vybraného nodu z `data/node-metrics.sqlite`; detail si načítá 14 dní pro graf
  **Historie užitečnosti**. Každý vzorek nese `active` a `lastActivityAt`;
  výpadek komunikace nastane, když je ticho déle než 24 h podle novějšího z
  `last_seen` a `last_heard`. Starší řádky bez uložené aktivity přebírají
  nejbližší následující známou aktivitu. Graf v úsecích výpadku přeruší křivku,
  podbarví je oranžově a v tooltipu i souhrnu ukáže jejich délku; sedmidenní a
  měsíční průměry se nemění.
- `/api/node-health?key=<public_key>&days=7` vrací CzHealth telemetrii nodu
  (napětí, teplota, vlhkost, proud a konfiguraci baterie). Podrobnosti viz
  [Telemetrie (CzHealth)](#telemetrie-czhealth).
- `/api/history?since=<ms>&limit=<n>` vrací uložené trasy z vlastní databáze.
  Na něm stojí archivní okna 5 min / 1 h / 24 h a sousedská analýza, takže
  fungují i pro starší data a po restartu.
- `/api/packet-routes?hash=<hash>` vrací všechny observery, kteří daný paket
  zaznamenali, z `data/packets.sqlite` (bez ohledu na to, zda jsou v aktuálním
  feedu). Klik na položku Aktivity zobrazí seznam výskytů a všechny trasy.
- `/api/search?hash=<prefix>` hledá v `data/packets.sqlite` hashe začínající
  zadaným hex prefixem (2–64 znaků) a vrací nejnovější výskyt každého z nich.
  Používá ho globální hledání v HUD.
- `/api/health` vrací diagnostiku: uptime, stav MQTT, počet reconnectů a stáří
  posledního paketu, stáří cache nodů a statistik, počet SSE streamů a velikosti
  SQLite databází. Vrací vždy HTTP 200; `status` je `ok`, nebo `degraded`.
- Zápisová API (`POST`, `PUT`, `PATCH`, `DELETE`) ověřují `Origin`/`Referer`
  a `Host`. Fotky, komentáře, node info ani feedback proto nelze nahrávat
  z cizí domény nebo cizího reverse proxy. Povolené domény lze rozšířit přes
  `WRITE_ALLOWED_ORIGINS` a `WRITE_ALLOWED_HOSTS`.
- Živá streamová data (`/events/packets`, `/api/recent`, `/api/history`,
  `/api/packets`, `/api/packet-routes`, `/api/search`, `/api/resolve-hops`)
  jsou stejnou kontrolou omezena na vlastní domény. Cizí server je nemůže dál
  šířit.
- Drahá veřejná čtení mají per-IP limit na minutu: detail nodu, výšky, seznam
  fotek, nody, health a historie nodu i paketů. Limity lze upravit přes
  `NODE_DETAIL_RATE_LIMIT`, `ELEVATION_RATE_LIMIT`, `PHOTO_LIST_RATE_LIMIT`,
  `NODES_RATE_LIMIT`, `NODE_HEALTH_RATE_LIMIT`, `NODE_HISTORY_RATE_LIMIT`
  a `PACKET_HISTORY_RATE_LIMIT`.
- `/api/recent` sdílí limit `LIVE_READ_RATE_LIMIT` (120/min/IP) s ostatními
  živými API; `/api/resolve-hops` má samostatný `RESOLVE_HOPS_RATE_LIMIT` (300/min/IP).
- Upload fotek server plně dekóduje a znovu zakóduje přes `sharp`, bez metadat
  a připojených dat. Poškozené obrázky a animace odmítne; souběžně zpracovává
  nejvýše dvě fotky, aby dekódování nevyčerpalo paměť.
- Volitelná ochrana veřejných zápisů Cloudflare Turnstile se zapíná přes
  `TURNSTILE_ENABLED=1` až po nastavení `TURNSTILE_SITE_KEY` a `TURNSTILE_SECRET_KEY`
  v serverovém prostředí. Widget v režimu Managed vytvořte pro doménu
  `mapa.meshcore.cz` (společná pro produkci i betu). Secret nikdy nepatří do gitu
  ani do klientského buildu. Klient načítá ověření až při zápisu, s viditelným
  widgetem pouze pokud Cloudflare požaduje interakci. Každý zápis a každá fotka
  dávky dostanou nový jednorázový token; server ověří úspěch, hostname a akci
  `map_write`. Bez tokenu zápis neprojde; při výpadku ověřování vrátí 503.
  Chráněné jsou nové fotky, reporty, hlasy, komentáře, feedback a uložení node info.
  Správa/mazání vlastníkem, admin a Telegram dál používají vlastní oprávnění.
  Bez klíčů ponechte `TURNSTILE_ENABLED=0`; v tom případě nejde o aktivní ochranu.
  Turnstile omezuje automatizované zápisy, nikoli kopírování veřejného streamu.
- Podezřelé události se logují jako JSON řádky do `SECURITY_LOG_PATH`
  (výchozí `data/security-events.log`, rotace po 2 MB): pokusy o zápis nebo čtení
  živých dat z cizí domény, OPTIONS sondy na živých endpointech, překročení
  rate limitů, chybná admin hesla a neplatný Telegram webhook secret. První
  výskyt kategorie a překročení `SECURITY_ALERT_BURST` událostí v okně
  `SECURITY_ALERT_WINDOW_MS` pošle okamžité upozornění na Telegram.
- Hledání v HUD prohledává nody, observery, hashe paketů (živé trasy i lokální
  archiv) a veřejné kanály; výsledek se otevře přímo na mapě. V Preview 2.0
  tlačítko Export nabízí časový rozsah, filtry role / typu paketů / velikosti
  hashe / hledání a formáty CSV, JSON a GeoJSON včetně Síťového reportu;
  v klasickém rozhraní zůstává skryté.
- Režim Live zobrazuje výhradně živé pakety z MQTT (SSE). Při výpadku MQTT se
  tedy nevykreslují žádné trasy — žádná zastaralá cache se nepoužívá.
- Proti nereálným trasám: u přímých tras (`Direct`, `TransportDirect`) se
  observer na konec nepřidává (není součástí cesty); při nejednoznačném prefixu
  (víc kandidátů bez jasně nejbližšího) se trasa v daném místě přeruší; chybějící
  hop trasu přeruší místo spojení přes celou mapu.
- Každý observer publikuje vlastní MQTT pozorování. Aktivní trasy se identifikují
  kombinací hashe paketu a observeru; novější varianta stejné trasy nahradí
  předchozí. Feed seskupuje záznamy podle hashe paketu a kliknutím zobrazí
  všechny observery, kteří paket zaznamenali. Zobrazení všech tras přepne mapu
  do režimu pouze vybraného paketu – živý provoz se skryje a vybrané trasy
  zůstanou, dokud se neklikne na „Zrušit výběr“ nebo Escape.
- Lokální proxy je nutná, protože Analyzer neposílá CORS hlavičky.

Trasy se vykreslují pro všechny délky hop prefixů (včetně 1B). U hopu, který
Analyzer neoznačí jako jednoznačný (`unique_prefix`) a má více kandidátů, se
vybere prostorově nejbližší nod k předchozímu bodu trasy. Bez předchozího bodu
se kolidující prefix nepoužije. Cesty delší než 32 prefixů se ignorují.
Hop, pro který by vznikl skok delší než 170 km u 1B tras nebo 300 km u 2B+
tras, se přeskočí; vzdálenostní limit blokuje zjevně chybné dálkové skoky.
Od 140 km se hop navíc označí jako dlouhý skok.
Nastavení zobrazení 1B tras se ukládá do `localStorage`. Filtry velikosti hashe
lze zapnout pro 1B, 2B a 3B samostatně; role nodů mají vlastní přepínače.
Archivní okna (5 min / 1 h / 24 h) kreslí uloženou historii z `/api/history`.
Přepínače pouze filtrují společný route store; po opětovném zapnutí se dosud
neexpirované trasy, feed a poslední trasy nodů znovu zobrazí.

Z typů paketů jsou ve výchozím stavu viditelné zprávy (`DIRECT`, `CHANNEL`),
`ADVERT` a diagnostické `TRACE`. `PATH` se nekreslí vůbec (jeho trasy bývají
z velké části nerozřešené a působí nereálně) a přepínač ostatních typů zobrazí
jen `REQ`, `RESPONSE`, `ACK`, `DATA` a `CONTROL`. `TRACE` se barví podle SNR.
Trasy `TRACE` s 1B prefixy se zobrazují vždy, i když je filtr 1B vypnutý –
jinak by typicky nebyly vidět žádné trace pakety.

Viditelnost trasy je pevně nastavená na 60 sekund bez postupného slábnutí; po
uplynutí této doby se trasa odstraní okamžitě. Současně se vykresluje vždy
nejvýše 350 nejnovějších živých tras, aby špičkový provoz nezhoršil plynulost mapy. Trasy nad tento strop zůstávají dostupné v popupu nodu.
Podklady lze přepínat: OpenStreetMap (raster), OpenFreeMap (vektor),
OpenTopoMap a satelitní snímky Esri. Vektorové podklady se
načítají lazy přes MapLibre GL až při prvním přepnutí.

Stejný paket může během floodu postupně získávat delší nebo odlišnou cestu.
Aplikace proto novější cestou aktualizuje aktivní trasu danou kombinací hashe
paketu a observeru.

Živé trasy se kreslí na canvas (ne SVG). Čárkování se posouvá jedním společným
`lineDashOffset`. Animace je omezená na 10 FPS a neběží bez aktivních tras, ve
skrytém tabu.

Rozhraní používá kompaktní plovoucí HUD nad mapou, vyhledávání nodů a samostatný
panel posledních tras. Panel Aktivity lze zvětšit tažením za levý horní roh
(nebo klávesami se šipkami po fokusu na roh); velikost se ukládá do
`localStorage`, dvojklik nebo Home ji vrátí na výchozí. Kliknutí na nod otevře popup se stavem, časy pozorování,
relay statistikami, dostupnou telemetrií a veřejným klíčem. HUD lze kliknutím na
symbol sbalit.

Velikost písma v celé aplikaci se mění pětistupňovým přepínačem (výchozí
„Malé“); volba se ukládá do `localStorage` a veškeré texty řídí CSS proměnná
`--font-scale`. V síťových statistikách je výchozí metrikou „Užitečnost“.

Popup při otevření ukazuje také poslední trasu zachycenou přes daný nod od
načtení stránky: typ a čas paketu, délku hop hashe, celý seznam nodů a pozici
  daného nodu v trase. Tlačítko trasu vykreslí jako samostatnou očíslovanou vrstvu
  na mapě; vrstva automaticky zmizí po 20 sekundách nebo po kliknutí do mapy. Veřejný
klíč lze z popupu zkopírovat do schránky.

Popup umí lokálně vygenerovat QR kontakt ve formátu dokumentovaném MeshCore:
`meshcore://contact/add?name=...&public_key=...&type=...`. QR lze naskenovat
mobilní aplikací a žádná data se při jeho vytvoření neposílají externí službě.

Nod je označen jako aktivní, pokud během poslední hodiny odeslal advert, byl
slyšen nebo přes něj podle Analyzeru prošel relay provoz (`last_relayed`).
Top 5 % / 5–15 % používá sedmidenní průměr metrik uložený v SQLite a zahrnuje nody
aktivní během posledních 24 hodin. Server načítá metriky každých 15 minut,
ukládá nejvýše jeden aktualizovaný vzorek za hodinu a historii drží 30 dní v
`data/node-metrics.sqlite`.

Posledních až 200 zobrazených živých tras se ukládá do `localStorage` (max. 15
minut). Po refreshi stránky se okamžitě vykreslí přerušovaně s odznakem
„z cache“ a po příchodu živých tras se nahradí; tím se nečeká na první paket
s trasou, pokud je feed zrovna tichý nebo je nedostupný Analyzer.

Kliknutí na metriku „Paketů/h“ otevře graf 24 h / 7 dní ze skutečných vzorků
Analyzeru. Server je ukládá každých 5 minut do `node-metrics.sqlite` (retence
30 dní); mezery znamenají výpadek nebo dobu před začátkem sběru. Aktuální hodina
je neúplná.

## LiveMap 2.1.1, analytika a export

Od 17. 12. 2026 je MeshCore LiveMap 2.1.1 výchozím rozhraním v produkci i na
betě (`?preview=2` ho vynutí). Původní rozhraní lze kdykoli zvolit v Nastavení
(„Původní rozhraní“) nebo jednorázově parametrem `?preview=0`; volba se ukládá
ve sdíleném klíči `meshcorePreviewMode` a ostatní `meshcore*` klíče zůstávají
zachované. Popis rozvržení a ovládání je v [PREVIEW-2.0.md](PREVIEW-2.0.md).

- **Panely a čas:** levý panel se sbalitelnými sekcemi, ukotvený pravý detail
  nodu/trasy/paketu, mobilní spodní panel, časová okna Živě / 15 min / 1 h /
  6 h / 24 h a přehrávání historie po úsecích s pauzou,
  krokem, rychlostí, posuvníkem a porovnáním proti předchozímu oknu.
- **Analytika:** Přehled sítě (`/api/network-overview`), Zdraví sítě
  (`/api/network-health` – spojitost spojů, mezery v pozorování, neobvyklé změny SNR nebo
  aktivity s doloženým výpočtem) a aktivita nodu v archivu
  (`/api/node-activity`).
- **Mapa aktivity:** režimy Provoz, Nody, Observeři, Spoje (hustota spojů),
  SNR, Telemetrie a Růst sítě. Data jsou za 24 h z archivu, nodů, observerů a
  sítě. Mapa vybírá až 1 000 spojů podle provozu nebo počtu měření TRACE.
  SNR spoje se počítá pouze z měření příslušného skoku TRACE.
- **Export a reporty:** v Preview časový rozsah (okno mapy, 1 h, 24 h, 7 dní,
  30 dní, vlastní), filtry role, typu paketů, velikosti hashe a hledání.
  Síťový report (CSV/JSON) přes `/api/network-report` obsahuje souhrn, spoje,
  mezery a anomálie. Uvádí zkrácení detailů a dostupnost archivu.
  Z jiného archivního rozsahu lze vyexportovat až 20 000 tras po filtrování.
- **Observery:** vrstva Observer je ve výchozím stavu zapnutá (`observers=0`
  ji vypne). Přesní observeři se kreslí jako poloprůhledné zelené kolečko
  stejného průměru pod markerem nodu, přibližní jako čárkovaný zelený kruh
  s oblastí podle IATA; stav je v popupu a tooltipu.
- **Mapové podklady:** Výchozí je Základní mapa (OpenStreetMap). Uloženou
  volbu zachováme a odkaz s platným parametrem `base` má přednost.
  Volitelná je Zimní mapa s reliéfem a vrstevnicemi, OSM Vector
  (OpenFreeMap), OpenTopoMap a satelitní snímky Esri.
- **Motiv:** světlý a tmavý režim včetně Zimní mapy, nových analytických
  panelů, exportu a přehrávání historie.

## Telemetrie (CzHealth)

V produkci a na betě je zdrojem telemetrie **CzHealth-Hub** s
`CZ_HEALTH_SOURCE=hub` v `.env`. Server mapy každých 5 minut
stahuje nové změny do vlastní databáze `CZ_HEALTH_HUB_DB_PATH`
(`data/czhealth-hub.sqlite`), ukládá kurzor ve stejné transakci jako data a mapa
čte pouze z této databáze. Výchozí `.env.example` má `CZ_HEALTH_SOURCE=legacy`
(původní MQTT dekodér v3/v4); Hub zapni až po vyplnění přístupových údajů.

Vyžaduje serverové proměnné `CZHEALTH_API_KEY`, `CZHEALTH_CF_CLIENT_ID`,
`CZHEALTH_CF_CLIENT_SECRET` a volitelně `CZHEALTH_API_URL`. Klíče ani služební
token nepatří do repozitáře, logů ani do prohlížeče.

- `GET /api/node-health?key=<public_key>&days=7` vrací vzorky (napětí, teplota,
  vlhkost, proud, zdroj napětí), konfiguraci baterie, firmware, desku, dobu běhu,
  důvod startu/vypnutí a regiony. Grafy proudu a vlhkosti se zobrazí, jen když
  pro ně existují data.
- Denní `stats` z Hubu se u dostupných repeaterů zobrazí jako sekce Provoz
  (šum, TX/RX airtime, pakety, duplicity); bez dat se sekce nezobrazuje.
- U křivek napětí a proudu se odstraňují krátké propady o jeden až dva vzorky
  (vzorky při vysílání); špičky nahoru zůstávají.
- Kompaktní i rozšířené grafy zdraví kreslí referenční čáry a legendu: u baterie
  hranici varování a kritickou mez podle chemie a počtu článků, u teploty **Bod
  mrazu** 0 °C a u proudu **Nulový proud** 0 mA. U baterie se `auto` počítá jako
  Li-ion a `lto-vlastik` jen při zdroji BMS; bez známé chemie nebo počtu článků
  se čáry baterie nekreslí. Čáry jsou tenké přerušované (1 px) a v tmavém motivu
  mají vlastní barvy.
- Stav baterie se vyhodnocuje podle chemie a napětí: Li-ion 4050/3600/3400 mV,
  LiFePO4 3350/3200/3000 mV, LTO 2600/2400/2200 mV a Pb 2100/2050/1950 mV
  (úrovně full/ok/warn/critical). Typ `auto` se počítá jako Li-ion; `other`,
  Na-ion a neznámé typy stav nemají. Typ `lto-vlastik` se hodnotí jen při
  zdroji BMS (u ADC/INA jde o výstup měniče).
- Filtr „Jen nody s telemetrií“ a „Stav telemetrie“ nabízejí stavy Plná,
  Baterie OK, `< Baterie OK`, Nízká, Kritická a Stará data. Volba
  `< Baterie OK` zobrazí pouze nody s nízkou nebo kritickou baterií.
- Volba „Hodnota na mapě“ zobrazí u každého nodu teplotu nebo napětí (tučně,
  bez jména a pozadí); překrývající se popisky se skládají do kompaktní mřížky.
- V režimu „Jen nody s telemetrií“ obklopí každý nod kruh s odhadem nabití
  baterie v procentech. Odhad se počítá z napětí na článek podle křivky chemie
  (Li-ion/`auto`, LiFePO4, LTO, Pb); barva kruhu odpovídá skutečnému stavu
  baterie. Bez známé chemie, počtu článků nebo napětí se zobrazí neutrální kruh
  s `–`. Procenta jsou orientační, protože napětí závisí na zátěži a teplotě.
- Zdravotní data se považují za čerstvá 48 hodin, konfigurace 8 dní; po
  překročení se stav zobrazí jako „Stará data“.

## Hlídané nody a Upozornění

- V detailu a popupu nodu lze nod označit hvězdičkou jako hlídaný; stav se
  ukládá v prohlížeči. Na mapě je k dispozici filtr **Jen hlídané nody** a v
  seznamu nodů volba **Pouze hlídané**.
- Tlačítko **Upozornění** otevře přehled nodů vyžadujících pozornost: kritická
  nebo nízká baterie, stará telemetrie, brownout či vypnutí kvůli nízkému
  napětí, restart watchdogem nebo po pádu, výrazný pokles aktivity, dlouhá
  neaktivita (72 h) a změna firmware (14 dní). Hlídané nody jsou nahoře;
  červený odznak tlačítka počítá jen hlídané nody s nálezem. Kliknutím na
  položku se otevře detail nodu.
- Adresa stránky se průběžně aktualizuje podle aktuálního pohledu (mapa,
  filtry, podklad, časové okno, režim Mapa aktivity, hledání, vybraný nod či
  paket a filtr hlídaných nodů). Po obnovení stránky i při navigaci zpět/vpřed
  se stav obnoví; parametry LOS, galerie a rendereru zůstávají zachované.

## Telegram notifikace

Volitelná upozornění správci na novou fotku čekající na schválení, žádost
o smazání fotky, změnu uživatelského info nodu a případně novou zprávu v knize
návštěv nebo nový komentář k nodu. `TELEGRAM_NOTIFY_NODE_INFO=0` vypne
upozornění na změny info nodu, `TELEGRAM_NOTIFY_COMMENTS=0` upozornění na nové
komentáře.

1. V Telegramu vytvořte bota přes `@BotFather` (`/newbot`) a získejte token.
2. Botovi napište `/start`, potom načtěte `chat.id` z
   `https://api.telegram.org/bot<TOKEN>/getUpdates`.
3. Do `.env` doplňte:

```bash
TELEGRAM_BOT_TOKEN=123456:ABC...
TELEGRAM_CHAT_ID=123456789
PUBLIC_BASE_URL=https://mapa.meshcore.cz
TELEGRAM_NOTIFY_PHOTOS=1
TELEGRAM_NOTIFY_REPORTS=1
TELEGRAM_NOTIFY_NODE_INFO=1
TELEGRAM_NOTIFY_COMMENTS=1
TELEGRAM_NOTIFY_FEEDBACK=0
TELEGRAM_ADMIN_LINK=0
TELEGRAM_SILENT=0
```

`TELEGRAM_ADMIN_LINK=1` přidá do zprávy odkaz do administrace `/admin`
(bez tokenu). Po změně `.env` restartujte službu. Stav je vidět v `/api/health`
v poli `notifications.telegram`.

### Schvalování přímo z Telegramu

Volitelně lze žádosti a čekající změny potvrdit tlačítky přímo v Telegramu:

```bash
TELEGRAM_INTERACTIVE=1
TELEGRAM_WEBHOOK_SECRET=vygenerujte-napriklad-openssl-rand-hex-32
# Volitelné: omezí tlačítka na konkrétní Telegram user ID
TELEGRAM_ADMIN_USER_IDS=990790915
```

Po restartu aplikace se webhook sám zaregistruje na
`PUBLIC_BASE_URL/api/telegram/webhook` a ověří ho tajným tokenem. Tlačítka se
přidají k:

- nové fotce čekající na schválení: **Schválit** / **Smazat**,
- žádosti o smazání nebo nahlášení fotky: **Smazat fotku** / **Zamítnout žádost**,
- čekající změně uživatelského info nodu: **Schválit změnu** / **Zamítnout**.

Webhook může být pro jednoho bota jen jeden. Proto zapínejte
`TELEGRAM_INTERACTIVE` pouze na jedné instanci. Pokud používáte skupinový chat, nastavte `TELEGRAM_ADMIN_USER_IDS`,
jinak jsou tlačítka povolena jen pro chat ID z `TELEGRAM_CHAT_ID`.

## Přímá viditelnost (LOS)

Tlačítko **LOS** zapne nástroj přímé viditelnosti mezi dvěma body. Oba konce se
vyberou kliknutím do mapy nebo na nod; výchozí výška antény je 2 m. Nástroj
spočítá terénní profil a Fresnelovu zónu (poměr zásahu je nastavitelný) a zobrazí
profil s překážkami, světlost vůči terénu a Fresnelově zóně a odhad linkového
rozpočtu (frekvence, výkon, zisky, ztráty, citlivost, požadovaná rezerva).
Výškový profil bere z `/api/elevation`; odkaz na konkrétní výpočet lze sdílet.

## Pokrytí terénu

Tlačítko **Pokrytí** zapne režim, ve kterém kliknutí do mapy nebo na nod spočítá
terénní viditelnost z daného bodu. Volitelná je výška antény, rádius a frekvence
(pro částečný zásah Fresnelovy zóny). Výsledek se zobrazí jako překryv nad mapou:

- zelená – přímá viditelnost,
- oranžová – viditelnost s částečným zásahem Fresnelovy zóny,
- bez barvy – terén blokuje.

Výpočet běží ve Web Workeru a používá výškové dlaždice Mapzen Terrarium
(45–90 m/px), které server proxyuje a kešuje na `/api/terrain/{z}/{x}/{y}.png`.
Jde o terénní model: budovy, les, difrakce a rádiové ztráty se nezapočítávají.
Pro 20 km okolí se načítá řádově jednotky MB dlaždic, výsledek je orientační.

## Testy

`npm run check` spouští testy aplikace, nasazení a build. GitHub Actions
ověřuje Node 20 a 22. Kontroly před commitem uvádí [AGENTS.md](AGENTS.md).

### Testy mapy v Chromium

Po `npm ci` stačí jednou nainstalovat prohlížeč. Na Linuxu bez systémových
knihoven lze při instalaci Playwrightu přidat `--with-deps` (vyžaduje oprávnění správce).

```bash
npx playwright install chromium --only-shell
npm run test:e2e
VISUAL=1 npm run test:e2e
```

Playwright sestaví dočasnou betu na loopbacku. Používá syntetické nody,
pakety, místní SSE a jednobarevné dlaždice. Externí požadavky stránky
zachytí před odesláním. Běžný běh uloží snímky do `test-results/`.
GitHub Actions spouští funkční scénáře na Node 22 odděleně od `npm run check`.

Režim `VISUAL=1` porovnává snímky s `e2e/baseline/` (Linux, Chromium,
české prostředí). Při rozdílech nejprve ověř verzi prohlížeče a dostupná
písma. Po schválené změně vzhledu obnov předlohy příkazem
`VISUAL=1 npm run test:e2e -- --update-snapshots` a prohlédni změny.

### Mobilní vizuální testy

```bash
npx playwright install --with-deps chromium webkit --only-shell
npm run test:mobile
VISUAL=1 npm run test:mobile
```

Chromium emuluje Pixel 7 a Galaxy S24, WebKit iPhone SE a iPhone 15 Pro.
Testy ověří rozměry mapy, horní lištu a dotykové ovládání. Uloží mapu,
otevřené menu, tmavý motiv a zobrazení na šířku do `test-results/mobile/`.
Používají stejné místní testovací prostředí jako ostatní scénáře.

Workflow `Mobile map` porovnává snímky při pull requestech, při pushi do
`main` a `integration/livemap-refactor-beta` a v pondělí v 05:17 UTC.
Výsledky jsou 14 dní v artefaktu `mobile-map`. Kvůli rozdílům v písmech
CI toleruje 2 % odlišných pixelů, místní porovnání je přísnější.
Po schválené změně vzhledu spusť `VISUAL=1 npm run test:mobile -- --update-snapshots`
a zkontroluj změny v `e2e/baseline/mobile/`.

## Licence

Kód projektu je dostupný pod licencí MIT – viz [`LICENSE`](LICENSE).
HEIC/HEIF dekódování v prohlížeči používá [`libheif-js`](https://github.com/catdad-experiments/libheif-js) (LGPL-3.0), načítaný dynamicky jen při nahrání HEIC fotky.
Copyright (c) 2026 MeshCore.cz.

Licence se vztahuje na zdrojový kód tohoto repozitáře. Závislosti
(`leaflet`, `better-sqlite3`, `mqtt`, `qrcode`, `@michaelhart/meshcore-decoder`)
mají vlastní licence. Data z CoreScope, MQTT feed, dlaždice OpenStreetMap,
OpenTopoMap, Esri a Mapzen Terrarium a služba Open-Meteo se řídí podmínkami
svých poskytovatelů; MIT licence je nepřebírá. Ikona selfh.st je použita pod
CC BY 4.0.

Odkaz na licenci je i v GUI v poznámce pod legendou (`LICENSE.txt`).
