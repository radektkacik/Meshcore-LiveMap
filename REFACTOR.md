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
