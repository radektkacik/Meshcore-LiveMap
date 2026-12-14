# MeshCore CZ Live Map – plán refaktoru

Analýza z 12. 12. 2026. Výchozí verze: beta `4920d07`, produkce `e56a0b9`.
Plán není souhlas s nasazením. Hotové položky odškrtni a připiš odkaz na commit a výsledek ověření.

## Stav před předáním (14. 12. 2026)

- Kanonická větev: `main` (synchronizováno s GitHubem).
- Hotové body: 1, 3, 4, 7. Otevřené: 2, 5, 6, 8, 9, 10, 11, 12.
- Aktuální buildy: produkce `20261213-1559-e9d2a52`, beta `20261213-1558-e9d2a52`.
- Testy: 265 prošlo, 3 přeskočeny (celkem 268); CI na Node 20 a 22.
- Provozní a nasazovací dokumentace: [`deploy/VPS.md`](deploy/VPS.md) a [`deploy/RELEASES.md`](deploy/RELEASES.md).
- Při předání Codexu začít bodem 5; Nginx limity jsou oddělené ve větvi `ops/nginx-write-limits`.

## Největší přínos

- **Dostupnost při nasazení:** tři produkční restarty 12. 12. trvaly 27, 32 a 33 sekund. Ve stejných minutách Nginx evidoval 120 odpovědí `502` mimo betu.
- **Rychlost `/api/nodes`:** za 24 h do 21:57 CET bylo na produkci 1 149 sestavení cache nad prahem 250 ms. Jen u těchto pomalých sestavení byl medián 344 ms, p95 677 ms a maximum 3 292 ms. Nejvíc času zabralo přidávání metrik a telemetrie.
- **Údržba frontendu:** `src/main.js` měl 8 479 řádků a měnil se ve 44 z posledních 100 neslučovacích commitů. Začít samostatnými panely, živé trasy nechat nakonec.

## Pořadí práce

### Příprava

- [x] **1. Sjednotit betu s produkcí.** [a599411](https://github.com/radektkacik/Meshcore-LiveMap/commit/a599411) – 12. 12. 2026 převzaly beta i `main` produkční kód `c895623` včetně výpočtu advertů ve workeru a diagnostiky `/api/nodes`. Na VPS ověřena shoda kontrolních součtů backendu a souborů závislostí. V prohlížeči ověřeny stejné styly, ovládací prvky, 1 187 nodů a živý příjem na obou instancích. Původní beta je ve větvi `archive/beta-before-align-20261212`.
- [ ] **2. Doplnit testy v prohlížeči.** Použít opakovatelné vzorky paketů. Pokrýt načtení mapy, výpadek a obnovu SSE, trasy, historii, filtry, detail nodu, telemetrii, statistiky, tečky novinek, jazyky a mobilní zobrazení. Pořídit výchozí snímky pro vizuální porovnání.

### Dostupnost a výkon

- [x] **3. Oddělit nasazení frontendu a backendu.** [d5f9e21](https://github.com/radektkacik/Meshcore-LiveMap/commit/d5f9e21) – ověřeno 12. 12. 2026 na betě. Výměna frontendu a návrat na předchozí build bez restartu a reconnectu MQTT, dostupné soubory obou verzí. Plný deploy: 7,68 s od zahájení zastavení po úspěšnou kontrolu webu. Záloha obsahovala všech 33 modulů a 8 databází, všechny prošly `PRAGMA quick_check`. Produkce `20261212-2122-79f34ed`: výměna frontendu bez restartu, 15/15 kontrol verze uspělo.
- [x] **4. Připravovat `/api/nodes` na pozadí.** Beta [27ae02f](https://github.com/radektkacik/Meshcore-LiveMap/commit/27ae02f), produkce [7189623](https://github.com/radektkacik/Meshcore-LiveMap/commit/7189623) – 12. 12. 2026. Worker čte SQLite v režimu pouze pro čtení, obnovuje JSON každých 5 s a při změně zdroje. Ověřena shoda polí a klíčů 1 186 nodů, stáří telemetrie, poslední platná odpověď při chybě a `X-Data-Stale`. Testy: 255 prošlo, 3 přeskočeny.
  - Produkce po nasazení: 62/62 čerstvých odpovědí, `Server-Timing` medián 0,195 ms, p95 0,73 ms, maximum 1 ms. Na localhostu do prvního bajtu medián 6,04 ms, p95 20,58 ms, maximum 71,1 ms. Maximální zpoždění event loopu v posledním minutovém okně 159 ms.
  - Beta před → po (62 dotazů po 1 s, 250 kontrol zdraví po 250 ms, localhost): medián do prvního bajtu 21,87 → 7,26 ms, p95 341,66 → 124,10 ms. Maximum vzrostlo 443 → 1 425 ms, maximum zpoždění event loopu 433 → 816 ms. Cíl obsluhy pod 20 ms bez přenosu nebyl absolutní: `Server-Timing` p95 0,74 ms, maximum 60,43 ms.
  - Kontrolní souběžné měření stejnou zátěží na každé instanci: produkce → beta p95 do prvního bajtu 438,93 → 69,25 ms, maximální zpoždění event loopu 1 106 → 243 ms. Beta `Server-Timing` p95 0,41 ms, maximum 5,45 ms (62/62 pod 20 ms). Příčina ojedinělé špičky v prvním měření nepotvrzena.
- [ ] **5. Prověřit statistiky a SQL agregace.** Změřit zvlášť čekání na worker, SQLite a CoreScope. Prověřit plán dotazů pro 24h počty advertů, zvážit průběžné součty. Sjednotit sběr v `collectors.mjs` a `metrics-worker.mjs`. Výchozí stav za 24 h: 40 timeoutů statistik, medián pomalých výpočtů advertů 775 ms. Kontrola 14. 12. 2026: 76 timeoutů statistik za 24 h.
- [ ] **6. Dávkovat resolver napříč živými pakety.** Vyzkoušet společnou frontu 50–100 ms, slučování překryvů a omezení souběhu. Zachovat `Retry-After`. Měřit počet dotazů, zásahy cache, `429` i zpoždění vykreslení. Výchozí stav za 24 h: 70 808 požadavků, 42 odpovědí `429`. Kontrola 14. 12. 2026: 3 121 pomalých `/api/resolve-hops` za 24 h.

### Postupné rozdělení kódu

- [x] **7. Sdílené funkce frontendu.** Beta `f65286b`, produkce `c895623` – `feature-notices.js`, `settings.js` a `api-client.js`. Dne 12. 12. 2026 v obou prostředích ověřeno zachování nastavení a přečtených novinek po obnovení stránky i rychlé přepínání období statistik. Na betě ověřeno také obrácené pořadí odpovědí. Testy: beta 256 úspěšných, produkce 254 úspěšných, v obou 3 přeskočené.
- [ ] **8. Vyčlenit samostatné panely z `src/main.js`.** Postupně seznam nodů, grafy statistik, LOS a pokrytí. Navázat na stávající controllery a modely.
- [ ] **9. Rozdělit backend.** Z `http-server.mjs` vyčlenit obsluhu API po oblastech, ponechat společné kontroly metod, oprávnění, původu a limitů. Ze `server.mjs` oddělit Telegram a cache, prověřit nepoužívaný `refreshStatsCache()` a blokující převod fotografií.
- [ ] **10. Vyčlenit komentáře, telemetrii, detail nodu a historii.** Ověřit přepínání nodů a období během načítání, návrat do živé mapy a správnost souhrnů spojů.
- [ ] **11. Oddělit živý příjem, zpracování paketů a vykreslování.** Ověřit pořadí při startu a obnově spojení, věk paketu, stav přerušení a načítání historie. Zachovat tři režimy tras, rychlost čárkování a mizení po celých úsecích. Nepřemosťovat neznámé hopy, nepřidělovat jim souřadnice, u TRACE ukazovat jen doložená měření.
- [ ] **12. Rozdělit `src/style.css` po komponentách.** Nejprve zachovat pořadí pravidel, pak odstranit duplicity. Porovnat světlý a tmavý režim na počítači i mobilu.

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
Před budoucím vydáním ověřit čistý schválený commit včetně všech změn a zopakovat kontrolu
z něj. Po nasazení vlastníkem ověřit prostředí beta a skutečnou přítomnost záznamů
stats-diagnostics. Provozní konfigurace na VPS nebyla kontrolována.
