# MeshCore LiveMap 2.0

Stav k 16. 12. 2026. Tento dokument používá původní číslování 1–59.
Tady se eviduje stav úkolů a zbývající práce. Technické detaily a výsledky
měření jsou v [REFACTOR.md](REFACTOR.md). Pro předání práce viz [HANDOFF.md](HANDOFF.md).

## 1. Stabilita a výkon

| Bod | Výsledek a zbývající práce |
| --- | --- |
| 1–4 | Sjednocen vývojový základ, zavedeny testy Chromium, odděleno nasazení frontendu a backendu a připravený seznam nodů na pozadí. |
| 5A–5H | Výchozí měření, sjednocení sběru statistik, obnova s opakováním, SQL agregace advertů, unikátních paketů a historie. Změny a diagnostika běží na betě. |
| 5J a 5K | Vyhodnotit diagnostiku za 24–48 hodin. Určit fázi pravidelných prodlev workeru kolem sběru nodů a ověřit čerstvost statistik. Pak rozhodnout o zbývající optimalizaci. |
| 6A–6D | Dávkování resolveru, cache, provozní měření a diagnostika pomalých požadavků jsou na betě. Zbývá vyhodnotit krajní latence a uzavřít bod. |
| 7 | Sdílené nastavení, API klient a označení novinek jsou hotové. |

Před vydáním ověřit obnovu SSE při skutečném přerušení a delší stabilitu
prohlížeče i služby. Krátká běžná kontrola postačí u průběžných změn.

## 2. Modularizace

| Bod | Výsledek a zbývající práce |
| --- | --- |
| 8 | Vyčleněn seznam nodů, statistiky a grafy, LOS a pokrytí. |
| 9 | Rozděleno HTTP API, cache a pomocné služby. Přetrvávající blokující operace řeší bod 5. |
| 10 | Oddělen detail nodu, telemetrie, komentáře a historie. Ošetřeny opožděné odpovědi a rozepsané komentáře. |
| 11 | Odděleno SSE, zpracování paketů a kreslení tras. |
| 12 | CSS rozděleno podle komponent, vzhled ověřen v Chromium. |

## 3. Mapová platforma

| Bod | Návrh a stav |
| --- | --- |
| 13 | Samostatný správce mapových podkladů `src/basemap-manager.js` je na betě v buildu `20261216-1638-1204373`; testy pokrývají přepínání, cache, terénní vrstvy a fallback. |
| 14 | Hotovo na betě v buildu `20261216-1713-7de5a33` (commit `567340b`): vrstvy a route renderery (`map-layers.js`), observery (`observer-map-layer.js`), popisky nodů (`node-label-layer.js`) i markery nodů a zdravotní odznaky (`node-map-layer.js`) jsou oddělené od `main.js`. |
| 15 | Vlastní vektorový styl inspirovaný MapTiler Winter. První verze Zimní mapy běží na betě. |
| 16 | Výškové popisky hlavních vrstevnic (`1200 m` apod.) a oprava pořadí terénních vrstev jsou na betě v buildu `20261216-1629-fa87965`; ověřeno na Krkonoších při zoomu 14. |
| 17 | Stínovaný reliéf je na betě, odlehčený zimní podklad dovoluje výškové vrstvy vynechat. |
| 18 | Samostatné přepínače stínování a vrstevnic jsou na betě. Volby se ukládají; obě vypnuté dávají odlehčenou variantu Zimní palety. Základní mapa zůstává výchozí; později viditelnost a průhlednost tematických vrstev. |
| 19 | Experimentální WebGL vrstvy nodů a observerů (`?markerRenderer=maplibre`) byly vyzkoušeny, ale na reálných datech byly pomalejší než Leaflet kvůli souběhu se skrytým Leaflet hit-testem; beta build byl vrácen. Pokračovat má smysl až s úplným nahrazením Leaflet markerů. |
| 20 | Volitelný MapLibre renderer tras na betě čte přímo model. Podporuje živé a archivní trasy, výběr, pohyblivé čárkování a odmazávání po úsecích (beta build `20261216-1520-3e132bf`); porovnání při 60–80 trasách je v REFACTOR.md. |
| 21 | Shlukování nodů a prioritizované popisky byly ověřeny v rámci marker preview, ale spolu s ním byly z bety vráceny kvůli celkovému zhoršení výkonu. Samotný modul pro řídší popisky a testy zůstávají v kódu pro pozdější nasazení. |
| 22 | Hotovo krátkým měřením lokálně: stejný podklad, geometrie a 60–80 tras v Chromiu se softwarovým WebGL na desktopu i mobilu; Canvas zůstal rychlejší. Čísla jsou v REFACTOR.md, měření na skutečném GPU může výsledek upřesnit. |
| 23 | Pro 2.0 zůstává výchozí Leaflet Canvas, MapLibre je volitelný experiment na betě. Cesta bez WebGL zůstává zachovaná. |
| 24 | Volitelný 3D terén až po ověření 2D řešení. |

Vlastní zimní styl má tlumené lesy, ledově modrou vodu, neutrální zástavbu
a nízkokontrastní reliéf. Ověřit čitelnost tras a popisků, pokrytí ČR a okolí,
licenci, atribuci a provozní náklady. Na slabších GPU vyzkoušet odlehčený
vektorový styl nebo předrenderované rastrové dlaždice, pokud zůstane pomalý
i podklad bez výškových vrstev. Podklad a renderer tras porovnávat samostatně.

## 4. Rozhraní 2.0 Preview

| Bod | Návrh |
| --- | --- |
| 25–27 | Na betě od buildu `20261216-2241-addeba7` (`?preview=2`) je vlevo logo MeshCore CZ s plovoucím hledáním, vpravo stav, Nastavení, motiv, jazyk a odkaz na MeshCore.cz. Rozvržení, hlavní panel i přepínání motivu a jazyka z mapy ověřeno lokálně v Chromium. |
| 28–29 | Na betě od buildu `20261216-2241-addeba7` Preview slučuje nástroje a vrstvy do hlavního panelu. Nástroje jsou nahoře, pod nimi zůstávají sbalitelné sekce Podklad mapy, Nody a zdraví, Trasy a provoz a Legenda a stav. Detail nodu je ukotvený vpravo. |
| 30–32 | Na betě je globální hledání, ukotvený detail nodu, trasy a paketu i seznam nodů s filtry a úplnou tabulkou. Od buildu `20261216-2241-addeba7` hledání zachovává dotaz po výběru a po zavření detailu nodu se vrací stejný seznam s filtry. Chování ověřeno lokálně v Chromium. |
| 33–34 | Na betě v buildu `20261217-0657-b1996af` je vlastní rozsah se sdíleným odkazem a přesnými hranicemi archivního dotazu (`until` ověřen proti backendu). Aktivita rozlišuje živé a archivní trasy a u vlastního rozsahu ukazuje datum a čas. Přehrávání historie navazuje v bodech 46–47. |
| 35–36 | Na betě od buildu `20261216-2241-addeba7` používá mobilní Preview jednu horní řadu s cíli 44 px a společný spodní panel otevíraný logem. Zbývá kontrola obou motivů na fyzickém telefonu. |
| 37–38 | Na betě v buildu `20261217-0657-b1996af`: 2.0 Preview lze zvolit a uložit v Nastavení (produkce volbu ignoruje), migrace písma zapisuje jen `meshcorePreviewFontSize` bez změny klasického klíče a tlačítko „Zpět na výchozí rozhraní“ či `?preview=0` vrátí výchozí UI. |

Na desktopu ponechat mapu ve středu. Nahoře vyhledávání a stav dat a SSE.
Vlevo nástroje pro nody, statistiky, historii, LOS, pokrytí, vrstvy a export.
Vpravo kontextový detail s aktivitou, telemetrií, sousedy, trasami, historií,
fotkami a komentáři. Dole režimy Živě, 15 min, 1 h, 6 h a 24 h i vlastní rozsah.
Na mobilu použít spodní panel otevřený logem, vysouvací detail, větší dotykové cíle a
úsporné vykreslování. Zachovat zelené tečky pro novinky a bezpečnou migraci
nastavení sdílených betou a produkcí.

## 5. Analytika a historie

| Bod | Funkce |
| --- | --- |
| 39 | Na betě od buildu `20261217-0726-c58b662` je Přehled sítě v panelu Statistiky: aktivní nody a repeatery, observery online, typy a počty paketů, SNR, počet hopů a dostupnost zdrojů z backendového `/api/network-overview` (24 h agregace v SQLite). Ověřeno s reálnými daty (~295 tis. paketů). |
| 40 | Na betě od buildu `20261217-0742-eb8d36a` je aktivita nodu za 24 h / 7 / 30 dní (`/api/node-activity`): výskyty v trasách, unikátní pakety, observery, adverty a průměrné SNR včetně upozornění na omezené pokrytí archivu. Telemetrie, sousedé, observery, trasy a adverty jsou v detailu nodu podle dostupnosti dat; historické polohy nejsou uložené. |
| 41–42 | Na betě od buildu `20261217-0753-c1b6feb` je u sousedů tlačítko Spoj s Link Analytics za 24 h / 7 / 30 dní: počet a směr pozorování, unikátní pakety, poslední čas, medián, rozptyl a počet SNR vzorků, vzdálenost a otevření Profil a LOS. Backend `/api/link-analytics` agreguje archiv; ověřeno s reálnými daty (7 dní: 345 pozorování, medián 11 dB). |
| 43–45 | Na betě od buildu `20261217-1322-dbcdf1a` je Mapa aktivity s režimy Provoz / Nody / Observeři / Spoje (hustota spojů za 24 h) / SNR (barvy podle průměrného SNR) / Telemetrie (nody s baterií a teplotou) / Růst sítě (nody podle prvního zachycení). Ověřeno testy i na veřejné betě. |
| 46–47 | Na betě od buildu `20261217-0837-ef0b2ac` je v Preview 2.0 přehrávání archivního okna po časových úsecích s pauzou, krokem vpřed/vzad, rychlostí 1×–8×, posuvníkem a návratem na celé okno. Přehrávání načítá úseky průběžně, označuje doložená data a odvozené polohy, upozorňuje na chybějící či zkrácená data a zachovává mezery u neznámých hopů. Porovnat zobrazí vybrané okno proti předchozímu stejně dlouhému oknu. Ověřeno na veřejné betě. |
| 48–49 | Na betě od buildu `20261217-1322-dbcdf1a` je v panelu Statistiky Zdraví sítě za 24 h: spojitost spojů po úsecích, výpadky a neobvyklé změny SNR či aktivity mezi polovinami okna. Panel uvádí použitý výpočet a prahy; backend agreguje archiv přes `/api/network-health`. Ověřeno s reálnými daty (2 196 spojů, spojitost 18,8 %). |
| 50 | Na betě od buildu `20261217-1322-dbcdf1a` je v Preview 2.0 Export s časovým rozsahem (okno mapy, 1 h, 24 h, 7 dní, 30 dní, vlastní) a filtry role, typů paketů, velikosti hashe a hledání. Přibyl Síťový report (CSV/JSON) přes `/api/network-report` a export tras z libovolného archivního rozsahu. |

Při přehrávání číst po časových úsecích a respektovat historickou platnost
poloh. Označit doložená, odvozená, nejednoznačná, chybějící či zastaralá data.
U neznámých hopů zachovat mezery. TRACE barvit podle doloženého měření,
pozorování observerů vést samostatně a odlišovat skutečné pozorování od LOS.

## 6. Vydání

| Bod | Úkol |
| --- | --- |
| 51–53 | Lokálně ověřeno: `e2e/release.spec.js` měří start a vykreslení syntetického vzorku 24 nodů / 120 archivních tras na desktopu 1440×900 a mobilu 390×844, dlouhé úlohy, rAF a dlaždice; zátěžový SSE test posílá 4 600 syntetických paketů, ověřuje limit 3 000 tras, obnovu streamu a stabilitu haldy a DOM. Referenční snímky jsou v `e2e/baseline/release-preview-1440.png` a `release-preview-390.png`. Regrese prošla (`npm run check` 378 testů / 375 úspěšných / 3 přeskočené, 5/5 deploy testů, build; `npm run test:e2e` 63/63). Po nasazení na betu `20261217-1322-dbcdf1a` ověřeny health a smoke scénáře; před vydáním zůstává delší sledování na betě s reálným provozem. |
| 54–55 | Lokálně ověřeno: `test/settings-compatibility.test.mjs` hlídá stabilní `localStorage` klíče, migraci písma a Preview, fallback odebraného podkladu VersaTiles a zimní volby; E2E scénář načte kombinaci starých uložených hodnot. `test/deploy_test.py` ověřuje frontend rollback, zachování assetů, návrat při neúspěšném probe/startu včetně dat a odmítnutí rollbacku s jiným backendem. Postup zálohy, rollbacku a release checklist je v `deploy/VPS.md`. Zbývá cvičný rollback celé instance na betě před vydáním. |
| 56–57 | Lokálně doplněno: README, `PREVIEW-2.0.md` a `deploy/VPS.md` popisují Preview 2.0, analytiku, mapu aktivity, export/reporty, observery, Zimní mapu, tmavý režim, kompatibilitu, zálohy a rollback. Opraveno scrollování ukotveného detailu nodu v Preview (E2E ověřuje výšku dialogu i scroll panelů kolečkem). Ověřeno `npm run check`, `npm run test:deploy`, `npm run test:e2e` a smoke testem na betě; zbývá křížové testování na více prohlížečích a zařízeních. |
| 58–59 | Schválení vydání po křížovém testování na více modelech a produkční vydání 2.0. |

Původní orientační cíle byly první použitelná mapa do 2,5 s, při posunu
50 FPS na desktopu a 30 FPS na mobilu a p95 pod 250 ms pro lokální
zpracování známého paketu. Posuzovat je na definovaném zařízení a vzorku.
