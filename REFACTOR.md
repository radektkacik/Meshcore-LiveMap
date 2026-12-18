# MeshCore CZ Live Map – plán refaktoru

Analýza z 12. 12. 2026. Výchozí verze: beta `4920d07`, produkce `e56a0b9`.
Aktuální stav a další kroky uvádí [ROADMAP-2.0.md](ROADMAP-2.0.md). Nasazené buildy eviduje [deploy/RELEASES.md](deploy/RELEASES.md).

## Historický přehled commitů k 15. 12. 2026

- Integrační větev `integration/livemap-refactor-beta` obsahuje následující změny nad `main` (`7483da4`). Větve pro body 2, 5 a 6 ukazují na `616e3f2`. Workflow CI se pro tuto větev spouští od `61e9ba6` při pushi, při otevření pull requestu proti `main` nebo ručně.

| Commit | Oblast | Stav |
| --- | --- | --- |
| `616e3f2` | 5 – statistiky a SQL | Beta od 14. 12., první měření 5J níže |
| `4f2579b` | 9A a 9B – backend | Nasazeno na betu |
| `9dfe66b` | 2 – testy v Chromium | Ověřeno lokálně i v CI |
| `000a97d` | 6 – resolver | První měření na betě v oddílu 6A |
| `66a594c` | 6A – diagnostika | Ověřeno na betě |
| `9233d8f` | 8 – panely | Nasazeno na betu |
| `ba5e0d4` | 10 – detail nodu, telemetrie, historie a komentáře | Plné nasazení bety 15. 12. |
| `94fec64` | Oprava LOS | Frontend bety bez restartu |
| `eb48506` | 11 – živé pakety a kreslení tras | Ověřeno na betě |
| `59f1d81` | 12 – styly komponent | Ověřeno na betě |

Tehdejší lokální kontrola na Node 22 zahrnula 297 úspěšných a 3 přeskočené testy,
25 scénářů Chromium, 5 testů nasazení a oba buildy. [CI pro 66a594c](https://github.com/radektkacik/Meshcore-LiveMap/actions/runs/49618437902) prošlo na Node 20 i 22.
Historické výsledky jednotlivých kroků níže odpovídají době jejich realizace.
Podrobnosti uvádějí [evidence nasazení](deploy/RELEASES.md) a [provozní postupy](deploy/VPS.md).

## Největší přínos

- **Dostupnost při nasazení:** tři produkční restarty 12. 12. trvaly 27, 32 a 33 sekund. Ve stejných minutách Nginx evidoval 120 odpovědí `502` mimo betu.
- **Rychlost `/api/nodes`:** za 24 h do 21:57 CET bylo na produkci 1 149 sestavení cache nad prahem 250 ms. Jen u těchto pomalých sestavení byl medián 344 ms, p95 677 ms a maximum 3 292 ms. Nejvíc času zabralo přidávání metrik a telemetrie.
- **Údržba frontendu:** `src/main.js` měl 8 479 řádků a měnil se ve 44 z posledních 100 neslučovacích commitů. Začít samostatnými panely, živé trasy nechat nakonec.

## Technické zadání a ověření bodů 1–12

Výchozí kontrola [403362d](https://github.com/radektkacik/Meshcore-LiveMap/commit/403362d).
V čisté kopii tohoto commitu na Node 22 prošlo 293 testů (3 přeskočeny),
5 testů nasazení, build a 23/23 scénářů Chromium. [CI pro 61e9ba6](https://github.com/radektkacik/Meshcore-LiveMap/actions/runs/49616502047) prošlo na Node 20 a 22 včetně Chromia na Node 22.
V tomto WSL lze použít lokální knihovny přes
`LD_LIBRARY_PATH="$PWD/node_modules/.playwright/libs/usr/lib/x86_64-linux-gnu" npm run test:e2e`.

Pro mobilní testy jsou v tomto WSL knihovny přímo v cache WebKitu 2405.
Systémová kontrola Playwrightu je v této cestě nenajde. Pouze pro tuto
lokální instalaci funguje následující příkaz z kořene projektu.

```bash
libs="$HOME/.cache/ms-playwright/webkit-2405/minibrowser-wpe/sys/lib"
LD_LIBRARY_PATH="$libs" GIO_EXTRA_MODULES="$libs/gio/modules" \
  PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 VISUAL=1 npm run test:mobile
```

Po výměně verze WebKitu nebo vymazání cache je třeba obnovit knihovny.
Standardní instalace s `--with-deps` a CI používají postup v README.

### Příprava

- [x] **1. Sjednotit betu s produkcí.** [a599411](https://github.com/radektkacik/Meshcore-LiveMap/commit/a599411) – 12. 12. 2026 převzaly beta i `main` produkční kód `c895623` včetně výpočtu advertů ve workeru a diagnostiky `/api/nodes`. Na VPS ověřena shoda kontrolních součtů backendu a souborů závislostí. V prohlížeči ověřeny stejné styly, ovládací prvky, 1 187 nodů a živý příjem na obou instancích. Původní beta je ve větvi `archive/beta-before-align-20261212`.
- [x] **2. Doplnit testy v prohlížeči.** [9dfe66b](https://github.com/radektkacik/Meshcore-LiveMap/commit/9dfe66b) – Scénáře a snímky prošly lokálně i v CI. Použít opakovatelné vzorky paketů. Pokrýt načtení mapy, výpadek a obnovu SSE, trasy, historii, filtry, detail nodu, telemetrii, statistiky, tečky novinek, jazyky a mobilní zobrazení. Pořídit výchozí snímky pro vizuální porovnání.

### Dostupnost a výkon

- [x] **3. Oddělit nasazení frontendu a backendu.** [d5f9e21](https://github.com/radektkacik/Meshcore-LiveMap/commit/d5f9e21) – ověřeno 12. 12. 2026 na betě. Výměna frontendu a návrat na předchozí build bez restartu a reconnectu MQTT, dostupné soubory obou verzí. Plný deploy: 7,68 s od zahájení zastavení po úspěšnou kontrolu webu. Záloha obsahovala všech 33 modulů a 8 databází, všechny prošly `PRAGMA quick_check`. Produkce `20261212-2122-79f34ed`: výměna frontendu bez restartu, 15/15 kontrol verze uspělo.
- [x] **4. Připravovat `/api/nodes` na pozadí.** Beta [27ae02f](https://github.com/radektkacik/Meshcore-LiveMap/commit/27ae02f), produkce [7189623](https://github.com/radektkacik/Meshcore-LiveMap/commit/7189623) – 12. 12. 2026. Worker čte SQLite v režimu pouze pro čtení, obnovuje JSON každých 5 s a při změně zdroje. Ověřena shoda polí a klíčů 1 186 nodů, stáří telemetrie, poslední platná odpověď při chybě a `X-Data-Stale`. Testy: 255 prošlo, 3 přeskočeny.
  - Produkce po nasazení: 62/62 čerstvých odpovědí, `Server-Timing` medián 0,195 ms, p95 0,73 ms, maximum 1 ms. Na localhostu do prvního bajtu medián 6,04 ms, p95 20,58 ms, maximum 71,1 ms. Maximální zpoždění event loopu v posledním minutovém okně 159 ms.
  - Beta před → po (62 dotazů po 1 s, 250 kontrol zdraví po 250 ms, localhost): medián do prvního bajtu 21,87 → 7,26 ms, p95 341,66 → 124,10 ms. Maximum vzrostlo 443 → 1 425 ms, maximum zpoždění event loopu 433 → 816 ms. Cíl obsluhy pod 20 ms bez přenosu nebyl absolutní: `Server-Timing` p95 0,74 ms, maximum 60,43 ms.
  - Kontrolní souběžné měření stejnou zátěží na každé instanci: produkce → beta p95 do prvního bajtu 438,93 → 69,25 ms, maximální zpoždění event loopu 1 106 → 243 ms. Beta `Server-Timing` p95 0,41 ms, maximum 5,45 ms (62/62 pod 20 ms). Příčina ojedinělé špičky v prvním měření nepotvrzena.
- [ ] **5. Prověřit statistiky a SQL agregace.** Na betě probíhá měření 5J, zbývá porovnání s produkcí za 24–48 h. Změřit zvlášť čekání na worker, SQLite a CoreScope. Prověřit plán dotazů pro 24h počty advertů, zvážit průběžné součty. Sjednotit sběr v `collectors.mjs` a `metrics-worker.mjs`. Výchozí stav za 24 h: 40 timeoutů statistik, medián pomalých výpočtů advertů 775 ms. Kontrola 14. 12. 2026: 76 timeoutů statistik za 24 h.
- [ ] **6. Dávkovat resolver napříč živými pakety.** [000a97d](https://github.com/radektkacik/Meshcore-LiveMap/commit/000a97d) – v prvním souběžném měření 65 oproti 90 požadavkům. Zbývá delší měření včetně časů vykreslení. Vyzkoušet společnou frontu 50–100 ms, slučování překryvů a omezení souběhu. Zachovat `Retry-After`. Měřit počet dotazů, zásahy cache, `429` i zpoždění vykreslení. Výchozí stav za 24 h: 70 808 požadavků, 42 odpovědí `429`. Kontrola 14. 12. 2026: 3 121 pomalých `/api/resolve-hops` za 24 h.

### Postupné rozdělení kódu

- [x] **7. Sdílené funkce frontendu.** Beta `f65286b`, produkce `c895623` – `feature-notices.js`, `settings.js` a `api-client.js`. Dne 12. 12. 2026 v obou prostředích ověřeno zachování nastavení a přečtených novinek po obnovení stránky i rychlé přepínání období statistik. Na betě ověřeno také obrácené pořadí odpovědí. Testy: beta 256 úspěšných, produkce 254 úspěšných, v obou 3 přeskočené.
- [x] **8. Vyčlenit samostatné panely z `src/main.js`.** [9233d8f](https://github.com/radektkacik/Meshcore-LiveMap/commit/9233d8f) – Chromium na betě ověřilo zachování filtru baterie, roční graf paketů, profil LOS a přepnutí na pokrytí. Postupně seznam nodů, grafy statistik, LOS a pokrytí. Navázat na stávající controllery a modely.
- [x] **9. Rozdělit backend.** [4f2579b](https://github.com/radektkacik/Meshcore-LiveMap/commit/4f2579b) – 9A a 9B jsou na betě. Lokálně ověřen import z reálného zdroje. Z `http-server.mjs` vyčlenit obsluhu API po oblastech, ponechat společné kontroly metod, oprávnění, původu a limitů. Ze `server.mjs` oddělit Telegram a cache, prověřit nepoužívaný `refreshStatsCache()` a blokující převod fotografií.
- [x] **10. Vyčlenit komentáře, telemetrii, detail nodu a historii.** [ba5e0d4](https://github.com/radektkacik/Meshcore-LiveMap/commit/ba5e0d4) – Na betě ověřeny dva nody, přepnutí na 7 dní, graf historie, síť, otevření komentářů a návrat na živou mapu bez zápisu. Ověřit přepínání nodů a období během načítání, návrat do živé mapy a správnost souhrnů spojů.
- [x] **11. Oddělit živý příjem, zpracování paketů a vykreslování.** [eb48506](https://github.com/radektkacik/Meshcore-LiveMap/commit/eb48506) – Ověřeno na betě a v CI. Ověřit pořadí při startu a obnově spojení, věk paketu, stav přerušení a načítání historie. Zachovat tři režimy tras, rychlost čárkování a mizení po celých úsecích. Nepřemosťovat neznámé hopy, nepřidělovat jim souřadnice, u TRACE ukazovat jen doložená měření. Lokálně ověřeno, viz bod 11 níže.
- [x] **12. Rozdělit `src/style.css` po komponentách.** [59f1d81](https://github.com/radektkacik/Meshcore-LiveMap/commit/59f1d81) – Ověřeno na betě a v CI. Nejprve zachovat pořadí pravidel, pak odstranit duplicity. Porovnat světlý a tmavý režim na počítači i mobilu.

## Ověření každé změny

Jedna funkční změna na commit, samostatně vratná. Spustit odpovídající testy a build, ověřit na betě. U výkonu porovnávat stejnou zátěž a stejné metriky před a po změně. Zachovat vzhled, písmo a ovládání. Na produkční větev přenášet jen odsouhlasené změny, větší změny nasazovat až po schválení.

## 5A – lokální výchozí měření (14. 12. 2026)

Rozpracováno na větvi `refactor/point-5-stats-sql` nad `7483da4`. Bod 5 zůstává otevřený.
Bez změn SQL, schématu, cache a intervalů. Na betě ani v produkci zatím neověřeno.

Volitelná diagnostika `STATS_DIAGNOSTICS=1` vypisuje JSON s `component=stats-diagnostics`.
Ve výchozím stavu je vypnutá. HTTP požadavky rozlišují čerstvou a zastaralou cache a přímý
upstream. Sběr rozlišuje start, interval a vyžádanou obnovu, souběh a fázi selhání.
U vyžádané obnovy ve workeru měří `queueMs` dobu od odeslání zprávy do její obsluhy.
Čas `totalMs` sběru začíná až v kolektoru. Časy hlaviček a těla zahrnují čekání na event loop.
`sqliteMs` zahrnuje zápis, promazání a případné agregace. `publishMs` ve workeru měří odeslání
zprávy, nikoli převzetí serverem. `worker-loop` hlásí minutové p95 a maximum s rozlišením 20 ms.
U advertů je `jsonMs` součástí `queryAndDecodeMs`. Měření každého JSON má vlastní režii.

Reprodukce v kořeni projektu s nainstalovanými závislostmi

```bash
node scripts/benchmark-stats.mjs small 30
node scripts/benchmark-stats.mjs medium 30
node scripts/benchmark-stats.mjs large 30
```

Node 22.23.2, SQLite 3.49.2, WSL2. Dočasný syntetický archiv za 48 h, dva observeři na hash,
přibližně 5 % advertů, bez souběžného zápisu. Tři zahřívací a 30 měřených průchodů.
Každý průchod kontroluje počty i mapu advertů proti generátoru. Časy v ms.

| Řádky | Distinct 24 h p50 | Distinct 1 h p50 | Adverty p50 | Z toho JSON p50 | Celkem p50 | Celkem p95 |
|---:|---:|---:|---:|---:|---:|---:|
| 50 000 | 5,46 | 4,28 | 6,15 | 0,32 | 15,89 | 20,07 |
| 250 000 | 42,93 | 38,52 | 46,03 | 1,43 | 129,32 | 136,06 |
| 1 000 000 | 166,99 | 146,90 | 180,39 | 5,34 | 495,76 | 532,51 |

Oba SQL plány ve všech profilech ukázaly `SCAN packet_routes USING INDEX sqlite_autoindex_packet_routes_1`.
Velký profil záměrně přesahuje výchozí limit 500 000 řádků a nespouští promazání archivu.
Historie používá samostatných 8 640 pětiminutových vzorků. Přechod hodiny a dne je jednotlivé měření.
Worker běží odděleně bez paketové databáze se simulovaným fetch s prodlevou 10 ms a vynecháním prvního sběru.
Benchmark neměří skutečnou síť ani souběh SQL s externím požadavkem. Příčina provozních timeoutů zůstává otevřená.

## 5B – společný sběr statistik (14. 12. 2026)

Lokálně na `refactor/point-5-stats-sql`, bez commitu a nasazení. `stats-collector.mjs`
sdílí načtení, timeout, parsování, zápis, diagnostiku a zpracování chyb. Každá instance má vlastní
ochranu proti souběhu. Plánování a předávání výsledku do cache nebo přes `parentPort` zůstaly
u volajícího. Přímá HTTP cesta, SQL, intervaly a fallback jsou beze změny. Bod 5 zůstává otevřený.

Stejné příkazy jako v 5A, 30 opakování na profil. Časy v ms ve formátu p50 / p95.
Kontrolní 5A je opakování bezprostředně před úpravou. Worker simuluje odezvu 10 ms a běží
odděleně od SQL benchmarku. Profil určuje velikost archivu pouze pro SQL část.

| Profil | Worker kontrolní 5A | Worker 5B | SQL celkem kontrolní 5A | SQL celkem 5B |
|---|---:|---:|---:|---:|
| small | 10,85 / 12,26 | 10,64 / 11,12 | 17,40 / 22,11 | 12,56 / 14,06 |
| medium | 10,85 / 11,66 | 10,64 / 11,24 | 143,95 / 163,40 | 113,85 / 124,98 |
| large | 10,73 / 11,49 | 10,77 / 11,61 | 520,75 / 571,69 | 427,85 / 439,73 |

Rozdíly SQL nelze připsat refaktoringu kolektoru. Měření neprokazuje změnu latence CoreScope.
Lokální ověření na Node 22.23.2 v dočasné kopii zdrojů zahrnovalo kontrolu syntaxe, build,
268 úspěšných a 3 přeskočené testy Node a 5 úspěšných testů nasazovací logiky nad dočasnými daty.
Nové testy porovnávají bajty a typ odpovědi v obou režimech a ověřují další sběr po HTTP chybě,
chybném JSON, timeoutu a selhání zápisu.

## 5C–5G – lokální ověření (14. 12. 2026)

Rozpracované změny na `refactor/point-5-stats-sql`, bez commitu a nasazení.
Bod 5 zůstává otevřený pro kontrolu a ověření na betě.

- **5C** Server sdílí jeden probíhající sběr pro start, interval, zastaralou cache a čekající klienty.
  Čerstvá i zastaralá cache se vracejí okamžitě. Při chybě zůstává pořadí použitelná cache,
  částečná lokální odpověď, chyba upstreamu. Přímý dotaz bez cache nadále sám nezapisuje historii.
  Po selhání se čeká 15, 30, 60, 120, 240 a nejvýše 300 sekund s přídavkem až 10 % v rámci stropu.
  Úspěch interval resetuje. Při vypnutém periodickém sběru další pokus vyvolá až požadavek.
  Koordinace je lokální pro jednu instanci. Horizontální koordinaci bety a produkce nezavádí.
- **5D** Adverty se čtou v pořadí tabulky bez náhodných přístupů z indexu primárního klíče.
  Zůstává plný průchod, přesná deduplikace podle hashe, MAX(decoded_json) a validace klíče.
  Průběžné součty zatím nepřidáváme kvůli opravám řádků a expiraci.
- **5E** Unikátní hashe za hodinu a den používají existující pokrývající index
  `packet_routes_time_hash` a seskupení. Stejný dotaz používá lokální fallback.
  Schéma se nemění. Plán vyžaduje existenci tohoto indexu, který vytváří inicializace archivu.
- **5F** První přepočet historie zpracuje celou retenci. Další přepočty zahrnou nejstarší
  neúplný interval a dotčenou část historie včetně pozdních vzorků. Zůstává původní hranice
  spuštění v UTC a seskupení dnů podle místního času SQLite. Testy porovnávají oba režimy
  po výpadku, restartu, opravě dat a přes změny času.
- **5G** Node 22.23.2, SQLite 3.49.2, lokální testovací kopie. Kontrola syntaxe a build prošly,
  Vite upozornil na velikost balíčku. Node 274 úspěšných, 3 referenční přeskočené, 0 selhání.
  Navíc prošel serverový test v režimu workeru, testy metrik v UTC a America/New_York
  i pět testů nasazovací logiky v dočasných adresářích. Bez spojení s VPS nebo CoreScope.

### Reprodukce a výsledky

```bash
node scripts/benchmark-refresh.mjs
TZ=Europe/Prague node scripts/benchmark-stats.mjs small 30
TZ=Europe/Prague node scripts/benchmark-stats.mjs medium 30
TZ=Europe/Prague node scripts/benchmark-stats.mjs large 30
TZ=Europe/Prague node scripts/benchmark-stats.mjs medium 10 week
```

Simulace bez cache se 100 současnými klienty snížila počet volání ze 100 na 1.
Při 60 s nedostupnosti a 106 požadavcích po sekundě šlo o 61 → 4 volání. První úspěch nastal
v sekundě 60 → 105. Model používá okamžité chyby a nulovou náhodnou odchylku.
Samotný 5C ve stejném mocku workeru jako 5B vykázal mediány 10,80 / 10,81 / 10,95 ms
pro small / medium / large oproti 10,64 / 10,64 / 10,77 ms. Mock nezahrnuje HTTP koordinátor.

Párové měření střídá pořadí původních SQL dotazů 5B a nových dotazů ve stejné syntetické
databázi. Každý průchod ověřuje počty a mapu advertů. Časy celkem v ms.

| Profil | 5B p50 | Nové p50 | 5B p95 | Nové p95 |
|---|---:|---:|---:|---:|
| 50 000 | 14,11 | 7,78 | 16,16 | 9,23 |
| 250 000 | 120,10 | 57,30 | 131,86 | 62,04 |
| 1 000 000 | 436,28 | 245,96 | 497,73 | 280,33 |
| 250 000 za týden, časově řazené | 545,16 | 30,02 | 561,80 | 34,28 |

U milionu řádků byl samostatný 24h počet mírně pomalejší (p50 145,57 → 146,15 ms,
p95 165,88 → 171,18 ms). Hodinový počet klesl ze 129,86 na 3,73 ms a adverty
ze 157,58 na 96,53 ms v mediánu. Samostatná historie s 730 dny hodinových dat
a 30 dny vzorků ve středním profilu vykázala na hranici dne medián hodinového
přepočtu 3,01 → 0,035 ms a denního 16,83 → 0,78 ms. Časové řady se shodovaly.

Na betě porovnat při stejné zátěži podíl timeoutů na pokusech, čas od obnovení upstreamu
do čerstvého snapshotu, počty fallbacků, p95 obou SQL oken, stáří advertů, odezvu API,
SSE a souběžný zápis MQTT. Změny na produkci až po samostatném schválení vlastníkem.
Nové kořenové moduly musí být před sestavením vydání verzované.

## 5H.1 – opravy souběhu a validace (14. 12. 2026)

Lokálně bez commitu nebo nasazení. Při souběhu s plánovaným sběrem nyní požadavek bez cache
uloží jeden historický vzorek i při připojení během čtení těla. Samostatné čtení bez cache
historii nemění. Pokud čtení začne jako první, probíhá případný zápis v hlavním procesu.
Na betě sledovat zpoždění event loopu při obnově po výpadku. Neplatný JSON se před publikací
odmítne, zachová se dosavadní cache a použije běžná obsluha chyb včetně fallbacku a retry.
Log chyby parsování neobsahuje úryvky těla.

Oba nové regresní testy před opravou selhaly a po opravě prošly. Node 22.23.2 v izolované
kopii – 276 úspěšných, 3 referenční přeskočené, 0 selhání. Prošlo také 5 testů nasazovací
logiky, samostatný serverový test v režimu workeru, testy metrik v UTC a America/New_York,
kontrola syntaxe a build s původním upozorněním na velikost balíčku.

Párový benchmark dle 5G, medián tří SQL agregací v ms (referenční 5B → aktuální) vyšel
11,77 → 6,97 pro small, 107,74 → 52,36 pro medium, 439,69 → 251,40 pro large a
541,01 → 28,22 pro medium week. Koordinátor znovu sloučil 100 souběžných požadavků do
jednoho. Při simulaci minutového výpadku se počet volání snížil z 61 na 4 a první úspěch
nastal v sekundě 105 místo 60. Tyto výsledky neměří skutečnou latenci CoreScope.
Před betou zbývá ověřit úplnost verzovaných modulů a nastavení diagnostiky.

## 5H.2 – diagnostika pro betu a kontrola balíčku (14. 12. 2026)

Pouze lokální příprava, bez commitu a nasazení. Přepínač `STATS_DIAGNOSTICS=1` přidán jen
do `deploy/meshcore-live-map-stage-storage.conf`. Diagnostika navíc vyžaduje cestu
`/beta` v PUBLIC_BASE_URL podle stejného pravidla jako /api/version. Při chybějící či
neplatné URL zůstává vypnutá. Benchmark používá syntetickou beta adresu a simulovaný fetch.

H1 vyřešen v lokálním indexu. Git sleduje stats-collector.mjs, stats-diagnostics.mjs
a stats-refresh.mjs. Výběr podle deploy/update-release.sh nyní vrací všech 38 kořenových
modulů. Dočasná kopie z pracovního stromu s tímto výběrem prošla kontrolou 79 importů,
odkazů na workery, syntaxe, beta buildu a čtyř lokálních odkazů z HTML. Použity stávající
lokální závislosti. Samostatný worker s databází v paměti vypsal při zapnuté diagnostice
jeden záznam pro /beta/ a žádný pro /. Při vypnutém přepínači nevypsala nic ani beta.

Node 22.23.2 – 277 testů prošlo, 3 referenční přeskočeny, 0 selhání. Prošel také serverový
test v režimu workeru, 5 testů nasazovací logiky a malý kontrolní běh benchmarku.
Další ověření popisují kroky 5I a 5J.

## 5I a 5J – stav bety

Commit `616e3f2` nasazen na betu, build `20261214-2115-616e3f2`.
Po přechodném stavu degraded dvě kontroly potvrdily ok, připojené MQTT
a čerstvé statistiky.

### 5J – průběžné měření z 15. 12. 2026

Z diagnostiky bety bylo zpracováno 2 500 záznamů bez chyby parsování.
První období pokrývá 14. 12. 21:15:28 až 15. 12. 08:20:00 UTC,
druhé 15. 12. 08:20:28 až 08:47:46 UTC. Frontend LOS od 08:38:58 UTC
nezměnil backend. Hodnoty jsou p50 / p95 v ms podle nejbližšího vyššího pořadí.

| Operace | 616e3f2 | ba5e0d4 |
| --- | ---: | ---: |
| Obnova celkem (170 / 9 vzorků) | 111,49 / 414,65 | 130,86 / 1766,86 |
| Fronta workeru | 0,78 / 9,16 | 1,34 / 1334,28 |
| Čekání na hlavičky CoreScope | 105,21 / 291,70 | 124,55 / 1094,54 |
| SQLite při sběru statistik | 0,62 / 12,61 | 0,68 / 56,43 |
| Adverty včetně dekódování (665 / 29) | 311,96 / 743,38 | 394,33 / 764,28 |
| Unikátní hodnoty (665 / 29) | 176,38 / 276,52 | 203,73 / 448,79 |
| HTTP statistiky (54 / 8) | 0,45 / 4,28 | 0,32 / 0,60 |

Všech 179 obnov skončilo úspěšně, bez zaznamenaného timeoutu.
HTTP vrátilo 17 a 6 čerstvých výsledků, 37 a 2 starší výsledky.
Stav `stale` sám nedokládá chybu ani použití nouzového zdroje.
Maximum zpoždění smyčky workeru dosáhlo 4,47 a 3,55 s.
Prověřit časovou shodu špiček s výpočty advertů a denních agregací.
Po 24–48 hodinách zopakovat měření. Při devíti obnovách je p95 maximem,
vzorky nelze použít jako důkaz regrese. Obě období již obsahují změny SQL.

### 5J – společné okno od 14. 12. 21:15:28 do 15. 12. 18:44:00 UTC

Za 21 h 28 min zaznamenaly služby ve stejném okně 1 timeout sběru statistik
na betě a 10 v produkci. Z 4 722 diagnostických záznamů bety vychází 347
úspěšných obnov z 348. Jednou vypršel čas při čekání na hlavičky CoreScope.
Produkce nemá stejnou diagnostiku a služby mají odlišnou zátěž. Z počtů
timeoutů nelze určit procentuální zrychlení. Zopakovat po 24–48 hodinách.

| Operace | n | p50 (ms) | p95 (ms) | maximum (ms) |
| --- | ---: | ---: | ---: | ---: |
| Úspěšná obnova | 347 | 116,46 | 471,44 | 3 495,12 |
| Fronta workeru při úspěchu | 347 | 1,03 | 9,96 | 1 334,28 |
| Hlavičky CoreScope při úspěchu | 347 | 106,73 | 379,62 | 3 487,89 |
| SQLite při úspěchu | 347 | 0,64 | 12,61 | 121,63 |
| Adverty | 1 290 | 334,92 | 767,84 | 1 350,55 |
| Maxima zpoždění smyčky workeru | 1 288 | 370,67 | 1 155,53 | 5 083,50 |

## Bod 2 – lokální ověření v Chromium

Testy jsou v commitu `9dfe66b`.
Devět scénářů pokrývá mapu a ovládání na desktopu i mobilní šířce,
filtr rolí, detail a telemetrii, tečky regionálního filtru po načtení,
přepnutí češtiny do angličtiny, historii a hledání, statistiky a obnovu
po částečné odpovědi. Po přerušení SSE prohlížeč sám otevře nový stream.
Test ověří nový paket v aktivitě v režimech Canvas i SVG a geometrii SVG.
Dva opakované běhy s vizuální kontrolou prošly (18/18). Předlohy
1440 × 900 a 390 × 844 používají náhradní dlaždice. Nekontrolují externí
mapové služby ani skutečné dotykové zařízení. Node 22 prošel 277 testy,
3 referenční testy přeskočeny. Prošlo 5 testů nasazení a beta build.
CI prošlo na `61e9ba6`.

## Bod 6 – lokální dávkování živých paketů

Commit `000a97d` je na betě od buildu `20261215-0820-ba5e0d4`.
Modul `src/hop-resolver.js` sdílí rozpracované prefixy a čeká od prvního
chybějícího živého prefixu 50 ms. Plná dávka nebo souběh s historií může
odeslat požadavek dříve. Limit je 80 prefixů a dva souběžné požadavky.
Při uvolnění kapacity mají živé prefixy přednost. Pokud oba požadavky
čekají na síť, může doba čekání překročit 50 ms. Historie a snapshot
nemají vlastní časové okno. Při chybě se čekající dávky uvolní bez
přehrávání, probíhající dotazy mohou doběhnout. Další požadavky respektují
nejdelší platný Retry-After. Limit cache zůstává 5 000 a záporná TTL 120 s.

Lokální měření v Chromium opakuje příkaz
`npm run test:e2e -- resolver.spec.js --repeat-each=3 --reporter=list`.
Každý běh posílá přes SSE dvakrát 24 paketů s různými hashi, společným
prvním a 24 různými druhými hopy. Čas zahrnuje odeslání až po přítomnost
geometrie všech SVG tras v DOM. Odpovědi resolveru jsou syntetické.

| Metrika | Původní resolver | Dávkování |
| --- | ---: | ---: |
| Požadavky za první sérii | 24 | 1 |
| Požadavky při opakování | 0 | 0 |
| Čas první série v ms | 72, 79, 76 | 87, 84, 77 |
| Čas opakování v ms | 24, 26, 25 | 18, 30, 28 |
| HTTP 429 v tomto scénáři | 0 | 0 |

Šest jednotkových testů pokrývá také vynucenou 429, souběh s historií,
časování, výpadek sítě, neplatný JSON a expiraci cache. Node 22 prošel
283 testy, 3 referenční přeskočeny. Prošlo všech 10 scénářů Chromium
včetně srovnání snímků, beta build i 5 testů nasazení.

Před uzavřením bodu ověřit na schválené betě četnost 429, počet dotazů,
zásahy cache a p95 doby vykreslení v běžném provozu i při načítání archivu.
Přehled `?perf` zahrnuje počítadla resolver requests, shared, cache a 429.
Pokles chybovosti na VPS z lokálního scénáře určit nelze.

### 6A – diagnostika resolveru a vykreslení

- [x] [66a594c](https://github.com/radektkacik/Meshcore-LiveMap/commit/66a594c) – lokálně, CI a frontend bety bez restartu.
- [x] Chromium 1440 × 900 s `?perf` na betě, živý provoz, archiv a opakované načtení.

V prvních 90 s měl každý režim 60 živých HTTP dotazů bez 429 a 3 645 prefixů.
Žádný vzorek času živého vykreslení se v této relaci nezapočítal. Příčina
není potvrzená. V téže relaci do 94 s se načetl dvakrát pětiminutový archiv.
SVG načetlo 491 a 483 paketů za 294,5 a 268,2 ms, Canvas 492 a 483 za
375,2 a 267,9 ms. Každý režim potřeboval jeden dotaz resolveru při prvním
načtení a žádný při druhém. Počet paketů je velikost odpovědi API.

Po novém otevření stránky (31 s) měly oba režimy 54 vzorků živých tras,
21 živých HTTP dotazů a žádnou 429. Z 762 prefixů bylo v cache 713 v SVG
a 712 v Canvas. Odhad zobrazení p50 / p95 / max v ms vyšel v SVG
49,4 / 137,3 / 166,5 a v Canvas 49,5 / 172,4 / 187,3.

Souběžné měření na betě a v produkci 15. 12. kolem 18:47 UTC v oddělených
kontextech Chromium (Canvas, 1440 × 900, 10 s zahřátí, 90 s měření).
Síťové události prohlížeče za stejné okno bez otevření archivu:

| Prostředí | Pakety SSE | Prefixy v HTTP dotazech | Požadavky resolveru | 429 |
| --- | ---: | ---: | ---: | ---: |
| Beta | 232 | 159 | 65 | 0 |
| Produkce | 232 | 159 | 90 | 0 |

Beta odeslala o 27,8 % méně požadavků. Při odečtu obě mapy hlásily
0 aktivních tras a diagnostika bety neměla žádný živý vzorek. Tento běh
proto neporovnává zpoždění vykreslení. Zopakovat při delším provozu
s viditelnými trasami a ověřit, jak často vznikají relace bez vzorku.

Nová část přehledu vyžaduje současně beta build a parametr `?perf`.
Obnovení stránky zahájí novou relaci. Data zůstávají v paměti prohlížeče.
Pro živou trasu se čas měří od začátku zpracování živého paketu,
pro archiv od začátku načítání okna. Po vložení geometrie se čeká na dva
snímky přes `requestAnimationFrame`. Jde o odhad prvního zobrazení včetně
sítě a resolveru. Skrytí karty, zrušené načtení nebo chybějící viditelná
vrstva vzorek vyřadí. Počet, p50, p95 a maximum v ms vycházejí z posledních
1 000 vzorků každého typu. Percentily používají nejbližší vyšší pořadí.

Počítadla resolveru se sčítají od otevření stránky. `live` označuje živé
pakety, `archive` načtení časového okna a `other` zahrnuje snapshot
a další historii. Prefixy se počítají jednou v každém volání po odstranění
duplicit. `cache` zahrnuje i platnou zápornou cache, `shared` připojení
k rozpracovanému prefixu a `skipped` nové prefixy přeskočené během backoffu.
HTTP dávku a případnou 429 počítáme jednou podle zdrojů v okamžiku odeslání.
Více zdrojů patří do `mixed`. Pozdější připojení už zařazení dávky nemění.

Prošlo `npm run check`, samostatný beta build a všech 25 scénářů Chromium
včetně měření živé trasy a archivu v SVG i Canvas. Tři referenční testy
zůstaly přeskočené.

## Bod 8 – lokální oddělení panelů

Ve větvi `refactor/point-8-panels` jsou vedle změn bodů 2 a 6 samostatné
controllery seznamu nodů, grafu historie paketů, LOS a pokrytí. Hlavní
modul se zmenšil z 8 139 na 6 787 řádků. Čtyři nové scénáře prošly před
přesunem i po něm. Dva další ověřují opravu chybějící funkce
`loadNodeInfoConfig` a zachování rozepsaného popisu při pozdní odpovědi.
Chromium 16/16 včetně snímků, Node 283 úspěšných a 3 přeskočené,
5 testů nasazení i beta build prošly. Commit `9233d8f` byl nasazen v rámci `ba5e0d4`.

## Bod 9A – lokální rozdělení backendu

Na stejné větvi jako bod 8 vznikly moduly `admin-handler.mjs`,
`telegram-admin.mjs` a `upstream-caches.mjs`. Administrace zůstává na
stejném místě ve zpracování požadavku. Telegram registruje webhook až po
spuštění serveru. Cache resolveru a detailu nodu mají vlastní testy TTL,
vyřazování a návratu staršího výsledku. Funkce `refreshStatsCache` je
používaná v obsluze statistik i při sběru mimo worker.

Import obrázků repeaterů používá asynchronní souborové operace a execFile
s limitem 30 s pro convert. Ověřen místní převod syntetického PNG 2400 × 1200
na WebP 2000 × 1000 s dočasně rozbaleným ImageMagick 7 a simulovaným
stažením a úložištěm. Dne 15. 12. ověřena také funkce `importRepeaterPhoto` s fotografií z meshcore.cz
(stránka chmelova), ImageMagick 7 a dočasným lokálním úložištěm SQLite.
Výsledek 958 × 554 px, opakovaný import přeskočen. Bez zápisu na VPS.

Izolovaná kopie pracovního stromu, Node 22 – 285 testů prošlo, 3 přeskočeny,
5 testů nasazení a beta build prošly. Body 9A a 9B sdílejí commit `4f2579b`.

## Bod 9B – lokální rozdělení veřejného API

`http-server.mjs` má po rozdělení 342 řádků místo 1 860. Přesné cesty
obsluhují `node-routes.mjs`, `packet-routes.mjs` a `community-routes.mjs`.
Fotky, terén a předávání požadavků na upstream mají vlastní moduly
`photo-handler.mjs`, `terrain-handler.mjs` a `upstream-handler.mjs`.
Centrální obsluha zachovává kontroly původu, Turnstile, sdílenou funkci
pro limity čtení, povolené cesty upstreamu, SSE a statické soubory.

Dva nové testy v `test/http-security.test.mjs` prošly před přesunem i po něm.
Ověřují směrování včetně neznámých cest, metody, hlavičky, výběr limitů
a kontrolu původu před předáním požadavku. Porovnání syntaktických stromů
potvrdilo shodu přesunutých těl obslužných funkcí.

Lokální kontrola na Node 22 zahrnula 47 kořenových modulů (38 sledovaných
a devět ručně přidaných do dočasné kopie z bodů 9A a 9B). Z 290 testů
prošlo 287 a 3 referenční byly přeskočeny. Prošel samostatný serverový
test v režimu workeru, pět testů nasazení a sestavení pro /beta/.

### Kontrola výběru modulů po bodu 9B

Všech devět modulů je v commitu `4f2579b`. Výběr přes `git ls-files`
zahrnul všech 47 modulů. Beta po nasazení `ba5e0d4` prošla kontrolou
verze, zdraví služby, MQTT, SSE, nodů, statistik a souborů frontendu.

## Bod 10 – detail nodu, telemetrie, historie a komentáře

Lokální změny na větvi `refactor/point-8-panels` oddělují čtyři controllery
v `src/` – `node-detail-controller.js`, `node-health-controller.js`,
`node-history-controller.js` a `comments-controller.js`. Rozsah `main.js`
se zmenšil z 6 787 na 5 776 řádků. Opožděné odpovědi historie a analytiky
odpojených panelů už neaktualizují cache. Starší odpověď o počtu komentářů
nepřepisuje hodnotu z načteného seznamu. Odpověď na odeslání komentáře
patří konkrétnímu otevření dialogu, i když jde o tentýž nod.

V Chromium se před opravou podařilo zopakovat ztrátu druhého rozepsaného
komentáře při pozdním potvrzení prvního. Po opravě prošlo všech 20 scénářů
včetně čtyř nových v `e2e/node-detail.spec.js`, návratu do mapy, změny
období a porovnání snímků. Simulované požadavky zůstaly lokální.
Testy modelu tras 14/14 včetně souhrnů spojů a TRACE. Node 22 celkem
287 úspěšných, 3 referenční přeskočeny. Samostatný serverový test ve workeru,
5 testů nasazení a sestavení pro /beta/ prošly. Commit `ba5e0d4` byl nasazen 15. 12. na betu.

## Bod 11 – živé pakety a kreslení tras

Lokálně ověřeno 15. 12. 2026. Modul `src/packet-stream.js` spravuje SSE,
obnovu po pěti minutách nečinnosti a načtení posledních 30 sekund.
Události z nahrazeného spojení už nemění stav mapy.
`src/live-packets.js` zpracuje nejprve snímek a frontu ze startu, poté
předá nově příchozí pakety do živého režimu. Při překryvu dávek se
závěrečné překreslení vyvolá po dokončení poslední dávky.

`src/route-renderer.js` skládá úseky a vrstvy Leafletu pro živé i archivní
trasy. `src/route-animation-controller.js` řídí animace SVG a Canvas.
Těla funkcí pro kreslení a animace byla porovnána s verzí před přesunem.
Výběr tras, přepínání historie a souhrny archivních spojů zůstaly v main.js.

Šest nových testů pokrývá pořadí při startu, stáří a duplicity, překryv
dávek, výměnu SSE, mizení úseků a mezery v TRACE včetně chybějících měření.
Chromium kontroluje i chybný příznak „Z cache“ po načtení čerstvých nodů.
Node.js 293 úspěšných, 3 přeskočené. Prošlo 5 testů nasazovacích nástrojů,
build pro /beta/ a 23 scénářů Chromium včetně původních snímků 1440 a 390 px.
Na betě ověřen build `20261215-1730-eb48506` bez restartu. Chromium načetlo mapu a přijalo stav SSE i živý paket bez chyby stránky. CI prošlo na `61e9ba6`.

## Bod 12 – styly komponent

Lokálně ověřeno na integrační větvi nad `20e377e`. `src/style.css` určuje
pořadí importů z `src/styles/`. Základní styly komponent a pozdější společné
korekce motivu, typografie a responzivního zobrazení zachovávají pořadí
původní kaskády. Před sloučením duplicit se shodoval celý syntaktický
strom CSS včetně pořadí pravidel a deklarací. Osm dvojic sousedních
pravidel se shodnými deklaracemi nyní sdílí seznam selektorů. Relativní
odkaz na SVG byl upraven podle umístění modulu.

Chromium porovnalo 12 dočasných snímků před a po změně. Mapa, seznam nodů
a detail se shodovaly ve světlém i tmavém režimu při 1440 × 900 a 390 × 844,
s nulovým povoleným počtem odlišných pixelů podle komparátoru Playwright.
Testy používaly syntetická data a náhradní dlaždice. Původní referenční
snímky zůstaly beze změny. Prošlo všech 27 scénářů Chromium včetně čtyř
dočasných, 293 testů Node.js (3 přeskočeny), 5 testů nasazovací logiky
a build pro `/beta/`. Vite upozornil na velikost balíčků. CI prošlo na `61e9ba6`.

Frontend z commitu `59f1d81` byl nasazen na betu bez restartu jako
`20261215-1747-59f1d81`. Chromium ověřilo CSS, mapu, MQTT a příjem stavu
i živého paketu přes SSE. Health byl `ok`, nody a statistiky čerstvé.
Rollback ID `20261215T174708Z` vrací frontend `20261215-1730-eb48506`.

## Lokální ověření 5J.3B, 6C.2 a 6C.3

Worker měří sběr nodů po jednotlivých fázích. Backend resolveru na betě
přidává Server-Timing a nejvýše 20 podrobných záznamů za minutu.
Klientský přehled na betě s `?perf` měří čekání dávky a propojuje její
časování s odhadem zobrazení konkrétní trasy.

Syntetický benchmark na Node 22 porovnává výchozí commit `d021f0a`
s pracovním stromem. Medián se zapnutým měřením přidal serveru přibližně
2 µs na zásah cache a 7 µs na požadavek mimo cache. Na klientovi přidal
3,7 µs na dávku s `?perf` a přibližně 1,1 ms na sestavení přehledu.
Běžná klientská cesta byla v tomto běhu srovnatelná. Výsledky sběru nodů
kolísaly mezi běhy a neoddělují režii časování od variability SQLite.
Jde o lokální syntetická data bez síťové latence a produkční zátěže.

Příkaz pro opakování je `node scripts/benchmark-diagnostics.mjs`.

Ověření na Node 22 dne 16. 12. 2026. Prošlo 306 testů, 3 byly přeskočeny.
Prošlo 5 testů nasazení, oba buildy a všech 26 scénářů Chromium včetně
vizuálních kontrol. Změny jsou zatím lokální.

Krok 14 má první lokální prototyp **Zimní mapa**. Používá stávající vektorové
zdroje OpenFreeMap a upravuje paletu ve světlém i tmavém režimu. Při rychlém
přepnutí se výsledek staršího načtení ignoruje. Vlastní vrstevnice a stínování
reliéfu zbývají. Krok 15 zůstává samostatný.

Zimní mapa nyní lokálně používá stínovaný reliéf MapLibre od zoomu 7.
Výškové dlaždice Mapzen Terrain Tiles se načítají jen při volbě Zimní mapy.
Beta CSP povoluje konkrétní cestu k dlaždicím Terrarium. Vizuální ověření vykreslení v prohlížeči zbývá.

Prototyp vrstevnic používá maplibre-contour v pracovním vlákně a sdílí cache
výškových dlaždic se stínováním. Vrstvy se zobrazují od zoomu 11. Build pro
betu prošel. Následuje vizuální kontrola a prototyp rendereru tras (bod 15).

Krok 15 má lokální prototyp pod parametrem `?base=winter&routeRenderer=maplibre`.
MapLibre kreslí geometrii živých a archivních tras z existujících vrstev
Leafletu. Leaflet nadále spravuje interakce, výběr a mizení úseků.
Prototyp obnovuje geometrii čtyřikrát za sekundu a kreslí souvislé čáry.
Při přepnutí na rastrový podklad se obnoví viditelnost čar Leafletu.
Build pro betu prošel. Vizuální ověření, čárkování a srovnání výkonu zbývají.

Beta build `20261216-0654-0ba5ceb` nasazen 16. 12. 2026. Chromium ověřilo
aktivní Zimní mapu a 52 úspěšných odpovědí výškových dlaždic při zoomu 12.

Po zpětné vazbě se Zimní mapa v beta buildu `20261216-0717-f27c166` připravuje paralelním načtením
MapLibre, stylu a modulu vrstevnic. Stínování začíná od zoomu 9 a vrstevnice
od zoomu 13, aby přehled mapy vyžadoval méně výškových dlaždic a výpočtů.
Provozní přínos ještě nebyl změřen.

Krátké srovnání v Chromium se softwarovým WebGL a DPR 2 na betě
`20261216-0717-f27c166` ukázalo p95 doby snímku při zkoušce posunu
17 ms pro raster, 150 ms pro vektor a 283 ms pro Zimní mapu. Výsledek
popisuje testovací prostředí, hodnoty se mohou na GPU uživatele lišit.
Od beta buildu `20261216-0724-1fe32a9` má Zimní mapa omezený poměr pixelů plátna na 1 a vynechává 3D
budovy. Parametr `winterDetail=0` dovoluje srovnat zimní paletu bez
výškových vrstev. Build prošel, Chromium ověřilo poměr 1 při DPR 2
a nulové požadavky na výškové dlaždice v režimu bez detailu.

Krok 20 v původní roadmapě má další lokální prototyp. MapLibre získává
GeoJSON přímo z modelu tras. V experimentálním režimu se po načtení
vektorového podkladu příslušné čáry Leafletu nevytvářejí. Výběr používá
dotaz na vykreslené vrstvy MapLibre. Prototyp kreslí statické čárkování
a odstraňuje celé hopy podle stáří trasy. Archivní souhrny spojů a
rastrové podklady používají Leaflet. Cílené testy a beta build prošly.
Ověření klikání a srovnání výkonu v prohlížeči zbývá.

Chromium lokálně ověřilo viditelnou živou i archivní trasu v Canvas a
MapLibre nad stejným testovacím podkladem. U MapLibre prošlo otevření
detailu obou typů. Kliknutí na testovací bod čáry Canvas detail neotevřelo,
a proto srovnání měří viditelnou čáru podle snímku. Orientační jednorázový
odečet 153 ms pro Canvas a 179 ms pro MapLibre zahrnuje čekání Playwrightu
a pořízení snímku. Pro výběr cílového rendereru zbývá zkouška s větším
počtem tras. Geometrie MapLibre se nyní znovu připravuje až při změně dat
a GeoJSON se odesílá při změně viditelných úseků.

Renderer z bodu 20 je na betě v buildu `20261216-0859-a4ce9ac`. Nad
syntetickými pakety prošly 2 scénáře Chromium, 309 testů Node.js
(3 přeskočeny), 5 testů nasazení a beta build. Na veřejné betě
Chromium ověřilo načtení modulu a mapy bez chyby stránky.

Pohyblivé čárkování MapLibre je v commitu `c866801` a na betě od buildu
`20261216-1520-3e132bf`. Trasy kreslí vlastní WebGL2 vrstva MapLibre:
segmenty a kulaté spoje se rozšiřují až v shaderu, barvy a šířky zůstávají
shodné s Leaflet Canvas (živé 4 px / 6–10 px, archivní 2,5 px / 4–8 px).
Fázový posun se předává jako uniform a řídí se stejnou funkcí
`routeDashOffset` jako Canvas, tedy 10 fps (7 fps od 120 tras). Po odmazání
úvodních hopů se do vzdálenosti započítá původní vzdálenost, takže čárky
neposkočí. Archív zůstává statický. Původní GeoJSON vrstva MapLibre zůstává
v transparentním režimu jako cíl dotazů pro výběr trasy; při selhání shaderu
se automaticky zobrazí statické čárkování této vrstvy. Rastrové podklady a
archivní souhrny spojů dál kreslí Leaflet.

Podrobnější srovnání bodu 22 proběhlo nad stejnou prázdnou vektorovou
základní vrstvou, stejnou syntetickou sítí 24 nodů a stejnými trasami
v Chromiu se softwarovým WebGL (SwiftShader), DPR 2. Naměřené intervaly
mezi snímky (rAF) v ms:

| Scénář | Renderer | Animace tras p50 / p95 / max | Posun mapy p50 / p95 / max |
| --- | --- | --- | --- |
| Desktop 1440×900, 80 tras | Canvas | 16,7 / 33,3 / 33,4 | 100,0 / 116,7 / 133,4 |
| Desktop 1440×900, 80 tras | MapLibre | 33,4 / 116,7 / 133,4 | 150,0 / 183,4 / 216,7 |
| Mobil 390×844, 60 tras | Canvas | 16,7 / 16,8 / 33,4 | 33,3 / 50,1 / 83,3 |
| Mobil 390×844, 60 tras | MapLibre | 16,7 / 33,4 / 50,0 | 49,9 / 50,1 / 66,6 |

Měření je krátké a popisuje testovací prostředí se softwarovým WebGL, ne
hardware uživatele; zahrnuje i náklady sdílené základní vrstvy. MapLibre
přes vlastní WebGL vrstvu v něm Canvas nepřekonal, proto zůstává výchozím
rendererem tras Leaflet Canvas a MapLibre je nadále volitelný experiment na
betě pod `?routeRenderer=maplibre`. Cesta bez WebGL (Leaflet Canvas) tím
zůstává zachovaná; volbu lze přehodnotit po měření na skutečných GPU.

Lokální ověření `c866801`: `npm run check` (320 úspěšných testů, 3 přeskočené,
5/5 deploy testů, build) a `npm run test:e2e` (29/29 scénářů Chromium včetně
pohybu čárek a zastavení animace). V prohlížeči byly nad syntetickými daty
ověřeny živé i archivní trasy na vektorovém a zimním podkladu a výběr trasy
přes transparentní vrstvu. Na veřejné betě build `20261216-1520-3e132bf`
načetl MapLibre preview bez chyby stránky a archivní režim zobrazil 931 tras.

Body 19 a 21 jsou v commitu `0617254`; beta build `20261216-1553-f73eb03` byl
však po ověření na reálných datech vrácen rollbackem `20261216T160154Z`.
Experimentální renderer markerů se zapínal parametrem
`?markerRenderer=maplibre` na vektorovém nebo zimním podkladu. Nody kreslí
MapLibre GeoJSON zdroj s clusterováním (`clusterRadius` 42 px,
`clusterMaxZoom` 12): shluky mají vlastní kruhovou vrstvu a při dostupných
glyfech i počet; kliknutí na shluk přes sdílený callback přiblíží mapu.
Jednotlivé nody jsou data-driven kruhy se stejnými barvami, poloměry a obrysy
jako v Leaflet modelu. Observeři mají v MapLibre vrstvy pro přibližné polygony
25 km a jednotlivé body; DOM ikona observer clusteru zůstává v Leafletu.

Interakce zůstávají v Leaflet Canvasu: kruhy nodů a observerů mají příznak
`webglHitOnly`, takže Canvas je při aktivní WebGL vrstvě přeskočí při kreslení,
ale jejich hit test, tooltipy, popupy, stackování i režimy LOS/pokrytí fungují
dál. Při přepnutí třídy se Canvas překreslí, takže na rastrovém podkladu nebo
při selhání MapLibre vrstvy se okamžitě vrátí viditelné Leaflet markery.

Popisky nodů jsou nově prioritizované a řízené hustotou podle zoomu. Sdílený
modul `node-label-layout.js` řadí kandidáty podle tieru, aktivity a role a
greedy výběrem přeskakuje překrývající se obdélníky; limity jsou 32 / 55 / 90
/ 140 / 210 / 400 popisků pro pásma zoomu 9–9,99 / 10–10,99 / 11–11,99 /
12–12,99 / 13–13,99 / 14+. Hodnoty
zdravotních popisků zůstávají s přesným DOM resolverem kolizí a jsou také
řazené podle priority.

Ověření `0617254`: `npm run check` (326 úspěšných testů, 3 přeskočené,
5/5 deploy testů, build) a `npm run test:e2e` (32/32 scénářů Chromium).
Cílené testy ověřují MapLibre vrstvy, prázdný Leaflet Canvas při aktivní
WebGL vrstvě, klik na node i observera, shlukování, fallback na rastrový
podklad a omezení hustoty popisků. Na veřejné betě build `20261216-1553-f73eb03`
načetl marker preview s reálnými daty, shluky s počty, při zoomu 9 omezil
popisky na 32 a v kombinaci s MapLibre trasami neměl chybu stránky. Uživatel
však hlásil výrazné zpomalení a rušivé chování; Leaflet Canvas totiž dál drží
všechny markery a hit-test a MapLibre k tomu kreslí další WebGL vrstvy. Beta
byla proto vrácena na `20261216-1520-3e132bf`. Overlay přístup je pro další
práci zamítnutý; případné WebGL markery musí nahradit Leaflet markery a jejich
hit-test úplně, ne jen přeskočit jejich kreslení.

Bod 16 je v commitu `df8641d` a na betě od buildu `20261216-1629-fa87965`.
Zimní mapě přibyly popisky hlavních vrstevnic: symbolová vrstva čte `ele`
a `level` z vektorových dlaždic maplibre-contour, zobrazuje hodnoty jako
`1200 m` od zoomu 13, používá dostupný font ze stylu a barvy podle motivu.
Při ověřování se ukázalo, že se stínování a vrstevnice vkládaly před první
`line` vrstvu, kterou je v podkladu `park_outline`, takže je překrývaly
následné fill vrstvy lesů, vody a zástavby. Vkládají se nyní před první
symbol nebo linkovou vrstvu mimo `park`/`waterway`, tedy nad fill vrstvy
a pod silnice a popisky. Novinka má zelenou tečku přes nový klíč
`meshcoreWinterContourLabelsSeen` na stávajících prvcích Zimních vrstev;
skryje se při první změně přepínačů.

Ověření `df8641d`: `npm run check` (328 úspěšných testů, 3 přeskočené,
5/5 deploy testů, build) a `npm run test:e2e` (32/32 scénářů Chromium).
V prohlížeči byly na Krkonoších při zoomu 14 a 15 ověřeny stínování,
vrstevnice i popisky `1200 m` / `1400 m` bez chyby stránky. Na veřejné betě
build `20261216-1629-fa87965` zobrazil stejné popisky, novou tečku
`meshcoreWinterContourLabelsSeen` a health byl `ok` s připojeným MQTT.

Bod 13 je v commitu `213476a` a na betě od buildu `20261216-1638-1204373`.
Nový modul `src/basemap-manager.js` vlastní definice rastrových a vektorových
podkladů, výběr úvodního podkladu podle URL, uložené volby, motivu a beta
příznaku, tvorbu a cache podkladů podle motivu a stavu Zimních vrstev,
ochranu proti zastaralému požadavku, paletu Zimní mapy, napojení terénních
vrstev, ukládání volby a záložní návrat při selhání. `main.js` zůstává jen
pro UI callbacky a sdílené gettery (`getActiveKey`, `getMaplibreMap`,
`isVectorBaseLayer`, `getWinterOptions`, `setBaseLayer`,
`updateWinterOptions`). Testy `test/basemap-manager.test.mjs` pokrývají
inicializaci, přepínání rastr/vektor, cache stejného rozlišení, paletu,
terénní vrstvy, ukládání voleb a obnovu po chybě.

Ověření `213476a`: `npm run check` (332 úspěšných testů, 3 přeskočené,
5/5 deploy testů, build) a `npm run test:e2e` (32/32 scénářů Chromium).
Na veřejné betě build `20261216-1638-1204373` ověřil health `ok`, MQTT
a Zimní mapu s popisky `1200 m` / `1400 m` bez chyby stránky.

Bod 14 je rozpracovaný v commitu `18be143` a na betě od buildu
`20261216-1648-220c9e3`. Nový modul `src/map-layers.js` soustřeďuje vytvoření Leaflet vrstvových skupin
a SNR panelu, oba route renderery, napojení sdíleného dash offsetu, přeskočení
kreslení WebGL hit markerů a viditelnost route/selected/observer/neighbor
vrstev. `main.js` už vrstvy jen přebírá a používá metody správce vrstev.
Testy `test/map-layers.test.mjs` ověřují inicializaci panelu a vrstev,
viditelnostní přepínače, dash offset i přeskočení WebGL hit markerů. Modelové
rendery nodů, observerů, popisků a zdravotních odznaků zůstávají v `main.js`
jako další krok bodu 14.

Ověření `18be143`: `npm run check` (334 úspěšných testů, 3 přeskočené,
5/5 deploy testů, build) a `npm run test:e2e` (32/32 scénářů Chromium).
Na veřejné betě build `20261216-1648-220c9e3` ověřil health `ok`, MQTT
a Zimní mapu s popisky `1200 m` / `1400 m` bez chyby stránky.

V commitu `7172057` pokračuje bod 14 vyčleněním dalších modelových rendererů.
`src/observer-map-layer.js` přebírá polohu observeru podle nodu nebo IATA,
zdraví, barvy, detailní řádky, HTML popupů a shluků, seskupení observerů a
kreslení do Leaflet vrstvy včetně napojení na WebGL scheduler. `src/node-label-layer.js`
přebírá řízení hustoty a priorit popisků, kolizní výběr jmen, přesný resolver
kolizí zdravotních hodnot a vytváření markerů. `main.js` už jen předává
společné modelové callbacky. Zbývá vytěsnit vytváření a aktualizaci samotných
markerů nodů a zdravotních odznaků. Změna je na betě v buildu
`20261216-1701-6bbdcd4`.

Ověření `7172057`: `npm run check` (339 úspěšných testů, 3 přeskočené,
5/5 deploy testů, build) a `npm run test:e2e` (32/32 scénářů Chromium).
Na veřejné betě build `20261216-1701-6bbdcd4` ověřil health `ok`, MQTT
a Zimní mapu s popisky a zapnutými observery bez chyby stránky.

Bod 14 dokončuje commit `567340b` vyčleněním markerů nodů a zdravotních
odznaků do `src/node-map-layer.js`. Modul vlastní styl a tier markerů,
vytváření a aktualizaci Leaflet markerů, tooltip/popup napojení přes
callbacky, pořadí stackování, členství v zobrazené oblasti podle filtrů
a boundů, skrývání/odstraňování markerů a synchronizaci zdravotních odznaků
nad `healthLayer` včetně titulku a ikony. `main.js` mu předává modelové
callbacky (`nodePassesFilters`, `nodeHealthSnapshot`, `nodeTooltip`,
`nodePopup`, click handler režimů LOS/pokrytí/staku) a dál řeší jen UI
popupy, režimy a globální refresh. Testy `test/node-map-layer.test.mjs`
pokrývají barvy a tiery markerů, vytvoření a aktualizaci markeru, tooltip
a popup callbacky, stackování, skrytí mimo viewport, reveal, zdravotní
odznaky i odstranění markeru. Bod 14 je tím hotový a změna je na betě
v buildu `20261216-1713-7de5a33`.

Ověření `567340b`: `npm run check` (341 úspěšných testů, 3 přeskočené,
5/5 deploy testů, build) a `npm run test:e2e` (32/32 scénářů Chromium).
Na veřejné betě build `20261216-1713-7de5a33` ověřil health `ok`, MQTT,
správný build stamp a Zimní mapu s popisky, zapnutými observery
a 119 zdravotními odznaky bez chyby stránky.

Body 25–27 mají návrh v `PREVIEW-2.0.md` a první opt-in kostru v commitu
`f013717`, na betě od buildu `20261216-1736-651f319`. Nový režim se zapíná
parametrem `?preview=2` a na obrazovkách do 700 px se nepoužije, takže
výchozí rozhraní zůstává beze změny. `src/preview-mode.js` validuje režim
a mapuje časová okna; `src/preview-shell.js` přesune hlavičku, hledání a stav
do horní lišty, nástroje do levé navigační kolejnice, zobrazí časové okno
v levém panelu a při zúžení obrazovky umí prvky vrátit zpět;
`src/styles/preview.css` drží veškeré nové styly pod
`html[data-preview="2"]`. Detail nodu se v preview ukotví vpravo a podklad
zůstane vidět; výchozí HUD, dialogy a všechny `meshcore*` klíče jsou beze
změny. Přibyly sdílené parametry `window=15m` a `window=6h`; stávající
`5m`, `1h` a `24h` fungují dál. Testy `test/preview-mode.test.mjs` ověřují
validaci parametru a mapování oken; `e2e/preview.spec.js` ověřuje přesun
ovládání, aktivní okno, časové okno uvnitř levého panelu, přepínání panelu
Vrstvy i vypnutí preview na mobilu.

Commit `651f319` přidává levou navigační kolejnici s přesunutými nástroji
a přepínačem Vrstvy; panel lze v preview skrýt a znovu zobrazit. Commit
`925dca1` potom v preview seskupuje ovládání v levém panelu do čtyř
sbalitelných sekcí (Podklad mapy, Nody a zdraví, Trasy a provoz, Legenda
a stav) pomocí wrapperu a placeholders, takže při vypnutí preview se všechny
prvky vrátí do původního pořadí.

Commit `b5560d8` otevírá v preview detail trasy i paketu v novém pravém
kontextovém panelu (`#preview-context`) místo Leaflet popupu; detail nodu
zůstává v ukotveném dialogu vpravo. Mimo preview se nic nemění, výchozí
Leaflet popupy fungují dál. Při ověření `b5560d8` prošlo `npm run check`
(343 úspěšných testů, 3 přeskočené, 5/5 deploy testů, build)
a `npm run test:e2e` (36/36 scénářů Chromium). Na veřejné betě build
`20261216-1807-b5560d8` ověřil health `ok`, MQTT, správný build stamp
a přítomnost skrytého kontextového panelu a správce vrstev bez chyby stránky.

## Regrese z auditu 2.0 Preview

- Správce podkladu zneplatní starší požadavek i při návratu k již zobrazenému
  podkladu nebo k předchozí kombinaci stínování a vrstevnic.
- Desktopové `?preview=2` se aktivuje jen v beta buildu. Experiment WebGL
  markerů navíc vyžaduje `VITE_MARKER_PREVIEW=1` při sestavení.
- `/api/history` vrací `truncated`, pokud existuje další řádek za limitem.
  Mapa v takovém případě upozorní na možný neúplný časový rozsah. Se starším
  backendem zobrazí stejné upozornění při dosažení limitu. Tato změna
  zachovává stávající limity a nepřidává stránkování.

### Body 51–53 – regrese, výkon a stabilita (lokálně a na betě)

Lokální opakovatelný scénář `e2e/release.spec.js` používá syntetickou síť
24 nodů a 120 archivních tras za 15 minut, stejné náhradní dlaždice a
Chromium bez externí sítě. Měří čas do použitelného Preview, navigační
milníky, p50/p95/max intervalů `requestAnimationFrame` po dobu 1,2 s,
počet a trvání `longtask`, počet dlaždic a jejich přenesené bajty. Výsledky
jednoho běhu po zahřátí (headless Chromium, náhradní dlaždice):

| Prostředí | Připraveno | DOMContentLoaded / load | Tras | rAF p50 / p95 / max (ms) | Longtask | Dlaždice |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| Desktop 1440×900 | 398 ms | 135 / 243 ms | 120 | 16,7 / 16,7 / 16,8 | 1× 58 ms | 35 / 4 725 B |
| Mobil 390×844 | 359 ms | 104 / 141 ms | 120 | 16,7 / 16,8 / 16,8 | 0 | 15 / 2 025 B |

Opakování `--repeat-each=3` (9/9 testů) mělo stabilní výsledky: desktop
ready 441–484 ms, mobil 357–364 ms, rAF p95 16,7–16,8 ms na obou
velikostech, longtask max 53–63 ms na desktopu a 0 na mobilu. Jde o
syntetickou lokální vzorku, nikoli měření reálné sítě nebo skutečného
telefonu; dřívější jednorázové srovnání MapLibre/Canvas na stejné síti je
v sekci bodu 22. Referenční snímky jsou `e2e/baseline/release-preview-1440.png`
a `e2e/baseline/release-preview-390.png`.

Zátěžový test `preview SSE burst and reconnect keep DOM and heap bounded`
posílá přes SSE 4 600 syntetických paketů (3 200 + 1 200 + 200 po obnově
streamu) a po vynuceném GC měří `JSHeapUsedSize`, počet DOM uzlů a
listenerů přes CDP. Počet zobrazených tras se zastavil na limitu 3 000.
Naměřené hodnoty jednoho běhu: halda 3,22 → 6,92 → 7,11 → 7,18 MB, DOM
3 642 → 3 644 → 3 645 → 3 646 uzlů, listenery 515 → 523 a po přerušení
a obnově SSE zůstal jeden nový stream bez chyby stránky. Opakování třikrát
(9/9) skončilo bez chyby a s haldou do 7,62 MB. Delší sledování na betě
s reálným provozem zůstává před vydáním 2.0.

### Sdílení pohledu mapy

Lokální úprava sdíleného odkazu nodu zachovává samostatné volby stínování
a vrstevnic, aktivní desktopové Preview a volitelný renderer tras MapLibre
na betě. Chromium ověřilo zkopírování odkazu se Zimní mapou bez obou
výškových vrstev. Běžné odkazy a produkční volby zůstávají kompatibilní.

Panel nodů a sdílení pohledu jsou na betě v buildu `20261216-2102-189a024`.
Prošlo 347 testů Node.js (3 přeskočeny), 5 testů nasazení, beta build a
7 scénářů Preview v Chromium. Veřejná beta ověřena otevřením panelu.

Panel Aktivity v Preview je na betě v buildu `20261216-2110-0b1458d`.
Chromium ověřilo přepnutí na Historii a návrat k trasám na mapě.

### Uložená volba Preview a migrace (37–38)

Na betě v buildu `20261217-0657-b1996af` se Preview řídí i uloženou volbou
`meshcorePreviewMode` (`2` / `classic`), kterou lze vybrat v Nastavení.
Produkce uloženou volbu ignoruje; explicitní `?preview=0` nebo
`?preview=classic` Preview pro dané otevření potlačí. Tlačítko „Zpět na
výchozí rozhraní“ uloží `classic`, odstraní `preview`/`from`/`to` z URL
a načte výchozí UI. Při prvním použití Preview se původní `meshcoreFontSize`
převede do `meshcorePreviewFontSize` a klasický klíč zůstane beze změny.
Ověřeno `npm run check` (353 testů, 350 úspěšných, 3 přeskočené, 5/5 deploy
testů, build) a `npm run test:e2e` (50/50 scénářů Chromium); na veřejné
betě ověřeno vlastní období proti reálnému backendu (`until` potvrzeno,
567 archivních tras).

### Exporty a reporty podle rozsahu a filtrů (bod 50)

`export-controller.js` nově zobrazuje tlačítko Export v Preview 2.0 (s tečkou
novinky `meshcorePreviewExportSeen`; klasické rozhraní ho dál skrývá).
Dialog přidává časový rozsah (aktuální okno mapy, 1 h, 24 h, 7 dní, 30 dní
nebo vlastní datetime rozsah), filtry role nodu, typů paketů (podle mapy /
hlavní / všechny), velikosti hashe a hledání. Uzly a observery se filtrují
před exportem, trasy z jiného než mapového rozsahu se načtou přes
`/api/history` s `since`/`until` (limit 20 000, zkrácení se v dialogu
oznámí). Formát JSON je dostupný u Síťového reportu, CSV a GeoJSON zůstávají
u datových sad. `src/network-health.js` skládá CSV reportu
(`section;subject;metric;value;detail`) se souhrnem, filtry, pravidly
výpočtu, spoji, výpadky a anomáliemi; endpoint `/api/network-report` vrací
strukturovaný JSON stejného výpočtu. Testy `test/network-health.test.mjs`
a E2E scénář ověřují filtry, časové rozsahy, stažení CSV/JSON reportu
a načtení tras vlastního rozsahu. `npm run check` prošel (375 testů,
372 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e`
(58/58 scénářů Chromium). Na betě je změna v plném buildu
`20261217-1322-dbcdf1a`.

### Network Health (body 48–49)

`packet-store.mjs` přidává `networkHealth(since, until, options)` nad
tabulkou archivních tras. Okno se dělí na úseky (15 min do 26 h, 1 h do
8 dnů, 6 h pro delší okna; počet úseků dokumentuje odpověď). Pro každý spoj
(normalizovaná dvojice klíčů) počítá počet pozorování, unikátní hashe,
pozorované úseky, spojitost `observed_buckets / bucket_count`, mezery mezi
pozorováními a na konci okna, průměr SNR a posun průměru SNR mezi prvním
a druhým půlkou okna a změnu počtu pozorování mezi půlkami. Mezi výchozí
prahy patří min. 5 pozorování pro zařazení spoje, min. 4 SNR vzorky v každé
půlce, posun SNR ≥ 6 dB a změna aktivity ≥ 2× (resp. ≤ 0,5×). Odpověď nese
`method.rules` s textovým popisem výpočtu, `summary`, seřazené `links`,
`outages` a `anomalies`. Endpoint `/api/network-health` (a stejný výpočet
pod `/api/network-report`) validuje okno, typy (hlavní/všechny) a minimální
velikost hashe. Panel Statistiky vykresluje průměrnou spojitost, počty
spojů/výpadků/anomálií, nejméně stabilní spoje, nejdelší výpadky, neobvyklé
změny a viditelný popis výpočtu. Testy `test/packet-store.test.mjs`,
`test/network-health.test.mjs` a E2E scénář ověřují agregaci, výpadky,
SNR i aktivitní anomálie a vykreslení panelu. `npm run check` prošel
(375 testů, 372 úspěšných, 3 přeskočené, 5/5 deploy testů, build)
a `npm run test:e2e` (58/58 scénářů Chromium). Na betě je změna v plném
buildu `20261217-1322-dbcdf1a`; jedná se o první verzi výpočtu.

### Přehrávání historie a porovnání oken (body 46–47)

`src/history-playback.js` dědí čistou logiku: výběr rozsahu (pevné okno
nebo vlastní období), rozdělení až na 12 časových úseků, hranice pro krokování,
pohyb kurzoru podle rychlosti 1×–8× (celé okno při 1× za 30 s), předchozí
srovnávací okno a výpočet rozdílů mezi souhrny. `history-playback-controller.js`
ovládá lištu v Preview timeline mimo výchozí rozhraní: přehrát/pauza, krok
vpřed/vzad, rychlost, posuvník času, návrat na celé okno a Porovnat. První
použití skryje zelenou tečku novinky (`meshcorePreviewPlaybackSeen`).
`src/main.js` načítá úseky průběžně přes `/api/history?since=&until=&limit=`
s limitem úměrným délce úseku, skládá trasy stejným modelem jako běžný archiv
(mezery u neznámých hopů, TRACE podle měření, samostatná pozorování observerů)
a při přehrávání filtruje archivní trasy i odkazy podle kurzoru. Stav lišty
rozlišuje doložená data, odvozené polohy z aktuálního seznamu nodů, chybějící
úsek a zkrácený archiv. Porovnat volá `/api/network-overview` pro obě okna
a ukáže pakety, unikátní pakety, observery, průměrné SNR a hopy; endpoint
nově povoluje zlomkové hodiny až od 1/60 h pro krátká okna. Testy
`test/history-playback.test.mjs`, `test/archive-history-limit.test.mjs`
a E2E scénář pokrývají krokování, pauzu, rychlost, porovnání, tečku novinky
a skrytí lišty mimo archiv. `npm run check` prošel (370 testů, 367 úspěšných,
3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (55/55 scénářů
Chromium). Na betě je změna v plném nasazení `20261217-0837-ef0b2ac`
(release `20261217T083727Z`); v Chromiu na veřejné betě ověřena lišta
přehrávání (12 úseků), krok vzad na úsek 11/12 (135 tras v úseku, celkem
2 263, hlášen zkrácený archiv), skrytí tečky novinky a porovnání oken
(14 848 vs 12 909 paketů, +15 %) bez chyby stránky.

### Mapy aktivity (body 43–45)

`src/activity-map-layer.js` přidává překryv mapy s režimy Provoz (relay
za 24 h), Nody (relay + adverty za 24 h) a Observeři (pakety/h, fallback
na celkový počet paketů). Velikost a průhlednost kruhů se normalizuje
podle maxima; překryv je kreslený přes vlastní canvas renderer a tooltipy
ukazují hodnotu a stav. Ovládání je v panelu vrstev a v Preview je
v samostatné sbalitelné sekci Analytika mapy. Testy
`test/activity-map-layer.test.mjs` a E2E scénář ověřují výpočet vah,
přepínání režimů a odstranění vrstvy při vypnutí. `npm run check` prošel
(364 testů, 361 úspěšných, 3 přeskočené, 5/5 deploy testů, build)
a `npm run test:e2e` (54/54 scénářů Chromium). Na betě je změna v buildu
`20261217-0816-1f30212` (release `20261217T081645Z`); reálné ověření
zobrazilo 882 bodů Provoz (maximum 5 837) a 914 bodů Nody (maximum 5 838).

Lokálně doplněny další režimy: Spoje načítají spojení za 24 h z
`/api/network-health?hours=24&limit=500` a kreslí je jako čáry tloušťkou
a neprůhledností podle počtu pozorování; SNR používá stejná spojení
obarvená podle průměrného SNR; Telemetrie zobrazuje nody s baterií nebo
teplotou (barva podle teploty, tooltip hodnoty) a Růst sítě nody podle
`first_seen` s většími a zelenými novými nody (do 7 dní), oranžovými do
30 dní a modrými staršími. Testy `test/activity-map-layer.test.mjs`
pokrývají výpočet i kreslení čar a E2E scénář ověřuje všechny nové režimy
v Preview. `npm run check` prošel (378 testů, 375 úspěšných, 3 přeskočené,
5/5 deploy testů, build) a `npm run test:e2e` (60/60 scénářů Chromium).
Na betě je rozšíření v plném buildu `20261217-1322-dbcdf1a`.

### Link Analytics a historie SNR (body 41–42)

Detail nodu u sousedů přidává tlačítko Spoj, které otevře dialog Link
Analytics s okny 24 h / 7 / 30 dní. Backend `/api/link-analytics` ověřuje
dvojici klíčů, omezuje okno a přes `packet-store.mjs` počítá adjacency
v `resolved_path` v obou směrech, unikátní hashe, první/poslední čas
a SNR statistiku (medián, populační rozptyl, směrodatnou odchylku, průměr,
min/max a počet vzorků). Dialog zobrazuje vzdálenost, upozornění na omezené
pokrytí archivu a tlačítko Profil a LOS, které zavře detail nodu a otevře
existující LOS dialog s předvybranými body. Testy `test/packet-store.test.mjs`,
`test/node-activity.test.mjs` a `e2e/node-detail.spec.js` pokrývají SNR
souhrn, agregaci směrů, validaci API i dialog v Chromiu. `npm run check`
prošel (362 testů, 359 úspěšných, 3 přeskočené, 5/5 deploy testů, build)
a `npm run test:e2e` (53/53 scénářů Chromium). Na betě je změna v buildu
`20261217-0753-c1b6feb` (release `20261217T075357Z`); reálný endpoint ověřen
v Chromiu (7 dní: 345 pozorování, 213/132 směr, medián SNR 11 dB).

### Aktivita nodu v archivu (bod 40)

`packet-store.mjs` přidává `nodeActivity(key, since, until)` s SQL agregací
výskytů nodu v `resolved_path`, unikátních hashů, observerů, advertů a SNR.
Endpoint `/api/node-activity?key=&days=1|7|30` ověřuje klíč, omezuje okno
a vrací i nejstarší dostupný archivní záznam. `node-history-controller.js`
načítá okna 24 h / 7 / 30 dní s cache a hlídá pozdní odpovědi při přepínání;
v panelu Analytika v záložce Síť zobrazuje metriky a upozornění na omezené
pokrytí archivu. Testy `test/node-activity.test.mjs`, `test/packet-store.test.mjs`
a `e2e/node-detail.spec.js` pokrývají agregaci, API i přepínání oken. Ověřeno
`npm run check` (360 testů, 357 úspěšných, 3 přeskočené, 5/5 deploy testů,
build) a `npm run test:e2e` (52/52 scénářů Chromium). Na betě je změna
v buildu `20261217-0742-eb8d36a` (release `20261217T074212Z`); reálný endpoint
ověřen v Chromiu (7 dní: 794 výskytů, 791 unikátních paketů, 37 observerů,
25 advertů, SNR ø 8,3 dB).

### Přehled sítě (bod 39)

Přehled sítě je nový blok v panelu Statistiky, který načítá
`/api/network-overview?hours=24`. Backend v `packet-store.mjs` agreguje
uložené pakety v SQLite (počty, unikátní hashe, observery, typy paketů,
SNR a počet hopů přes JSON délku resolved cesty) a `packet-routes.mjs`
přidává dostupnost zdrojů z `healthPayload()` (MQTT, cache nodů a statistik,
uložené pakety). `src/network-overview.js` počítá aktivní nody/repeatery
(12 h) a observeře online/stale/offline. Testy `test/network-overview.test.mjs`,
`test/packet-store.test.mjs` a `test/archive-history-limit.test.mjs` pokrývají
agregace, validaci API a model; E2E scénář ověřuje vykreslení panelu v Preview.
`npm run check` prošel (357 testů, 354 úspěšných, 3 přeskočené, 5/5 deploy
testů, build) a `npm run test:e2e` (51/51 scénářů Chromium). Na betě je změna
v buildu `20261217-0726-c58b662` (release `20261217T072646Z`); veřejné ověření
načetlo Přehled sítě s reálnými daty (~295 tis. paketů za 24 h, 16 typů, SNR,
hopů a dostupnost zdrojů) bez chyby stránky.

## Zimní mapa 2.1.1 v Brave

17. 12. 2026, Brave ve Windows bez okna, hardwarové WebGL2 přes ANGLE D3D11 na NVIDIA MX550, 1366 × 768, DPR 1. Srovnání produkce `20261217-1833-886eac7` a bety `20261217-1911-9452c3a` se zapnutými animacemi, stínováním i vrstevnicemi. Po načtení 6,2 s a klidu 4,5 s následovalo 100 pohybů myší po 25 ms a doběh 600 ms. Souřadnice 50,72 N a 15,60 E. Počítána volání drawElements a drawArrays a počet různých časů snímků s těmito voláními.

| Zoom a pořadí | Snímky 2.1 | Snímky beta | Volání 2.1 | Volání beta |
| --- | ---: | ---: | ---: | ---: |
| 7, produkce první | 367 | 102 | 110 544 | 28 163 |
| 14, beta první | 371 | 76 | 141 913 | 28 241 |
| 7, beta první | 360 | 100 | 109 399 | 27 429 |

MapLibre má fadeDuration 0, přesah 5 % a interval synchronizace polohy 34 ms. Další snímky mohou vzniknout například při načítání dlaždic. V klidu podklad v obou verzích vykázal nulu. Animace tras nově spojuje změny v Canvas přes Leaflet a plánuje aktualizace podle počtu tras. Počty mazání velkých pláten v klidu při zoomu 7 byly 87 a 45 v produkci, 44 a 43 na betě. Živé pakety se mezi běhy liší. Z těchto měření nelze odvodit procentuální úsporu energie ani celkového vytížení GPU. Při části běhů vracela obě prostředí některé HTTP 502, následná kontrola proběhla bez nich a SSE běželo.
