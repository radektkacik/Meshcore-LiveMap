# Předání pro pokračování v OpenCode

## Kontext

Projekt je v `/home/radek/Meshcore`. Komunikuj s uživatelem česky a před dalšími úpravami si přečti `AGENTS.md`. Uživatel postupně ladí opt-in rozhraní Preview 2.0 a chce pokračovat podle `ROADMAP-2.0.md`.

Větev byla sloučena do `main` (fast-forward) a je synchronizovaná s `integration/livemap-refactor-beta` i vzdálenými větvemi. Pracovní strom je po vydání čistý. Produkční i beta build 2.0 je commit `ecfc1aa`; podrobnosti jsou v [RELEASE-2.0.md](RELEASE-2.0.md). Změny pro body 33–34 a 37–38 (vlastní časový rozsah, typografie Preview a uložená beta volba Preview) jsou v commitu `8180e44` a nasazené na betě. Bod 39 (Přehled sítě) je v commitu `6bd9c14` a je nasazený v buildu `20261217-0726-c58b662`, bod 40 (aktivita nodu v archivu) je v commitu `66330e1` a je nasazený v buildu `20261217-0742-eb8d36a`, body 41–42 (Link Analytics a historie SNR) jsou v commitu `ae4b9ba` a jsou nasazené v buildu `20261217-0753-c1b6feb`, body 43–45 (Mapy aktivity – první verze) jsou v commitu `ea72562` a jsou nasazené v buildu `20261217-0816-1f30212` (release `20261217T081645Z`). Body 46–47 (přehrávání historie a porovnání časových oken) jsou v commitu `1dfd75a` a jsou nasazené v plném buildu `20261217-0837-ef0b2ac` (release `20261217T083727Z`). Vrstva observerů je ve výchozím stavu zapnutá (commit `3fa5e02`; `observers=0` ji dál vypíná), body 48–49 a 50 jsou v `e4678de`, rozšíření bodů 43–45 (režimy Spoje, SNR, Telemetrie, Růst sítě) v `e88ae1e`, tmavé opravy v `2234a11`, odebrání VersaTiles v `dfbe4ac` a release výkonové/SSE testy v `f192c8e`. To vše je nasazené v plném beta buildu `20261217-1322-dbcdf1a` (release `20261217T132209Z`). Frontendové úpravy `a8e1e22` (větší typografie Statistik, širší panel) a `1f1ea30` (oranžové poloprůhledné kolečko observerů stejného průměru pod nody) jsou nasazené ve frontendovém buildu `20261217-1353-56be618` (release `20261217T135341Z`), bez restartu. Commit `1adb200` s opravou scrollování detailu nodu v Preview a přípravou vydání 54–57 je nasazený ve frontendovém buildu `20261217-1403-1adb200` (release `20261217T140333Z`), bez restartu. Commit `03f11b0` kreslí skupiny observerů jako stejné oranžové kolečko bez čísla (v `observerPane` pod nody) a je nasazený ve frontendovém buildu `20261217-1406-03f11b0` (release `20261217T140651Z`), bez restartu. Commit `de016b9` odstranil velký oranžový kruh přibližné oblasti observeru a je nasazený ve frontendovém buildu `20261217-1409-de016b9` (release `20261217T140913Z`), bez restartu.

## Nasazená beta a lokální Preview

Poslední zaznamenané beta i produkční nasazení je frontend `20261217-1708-ebed910` (commit `ebed910`), release `20261217T170850Z`, bez restartu. Předchozí opravený build 2.0: `20261217-1617-0c1ebe2` (release `20261217T161759Z`); původní vydání 2.0: produkce `20261217-1430-ecfc1aa` (release `20261217T143054Z`, plné nasazení `20261217T142848Z`), beta `20261217-1431-ecfc1aa` (release `20261217T143129Z`). Obě prostředí mají výchozí 2.0 rozhraní a Zimní mapu; původní rozhraní je v Nastavení. Veřejný health `ok`, MQTT připojené, opravené CSS pravidlo ověřeno v nasazeném assetu. Beta Preview je na `https://mapa.meshcore.cz/beta/?preview=2&lang=cs`. Produkce se neměnila.

Vlastní časové období je na betě dostupné včetně backendu (`/api/history` přijímá `until`, SQLite filtruje před limitem). Lokální dev server lze spustit z kořene projektu:

```bash
VITE_BETA=1 npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

## Co je hotové na betě (commit `8180e44` / build `20261217-0657-b1996af`)

- Roadmapa 33–34: Preview nabízí vlastní datum a čas začátku a konce, sdílený odkaz `from`/`to`, aktivní stav volby a tečku novinky na volbě i logu hlavního panelu. Tečky se skryjí po platném použití a stav se ukládá do prohlížeče. Přepnutí filtrů zachovává rozsah.
- Archivní API v `packet-routes.mjs` a `packet-store.mjs` přijímá nepovinné `until`. Časový filtr se použije v databázi před limitem, hranice jsou včetně. Existující dotazy se `since` zachovávají chování. Aktivita rozlišuje živé a archivní trasy a vlastní období uvádí v titulku.
- Typografie: základní menší velikost písma běžné bety zůstává dostupná v Preview jako **Normální**; Preview má vlastní klíč `meshcorePreviewFontSize`, při prvním použití převede původní `meshcoreFontSize` a klasický klíč nemění. Původní největší volba má v Preview šestou variantu `xxlarge`.
- Roadmapa 37–38: Preview lze na betě uložit v Nastavení (`meshcorePreviewMode`, hodnoty `2` / `classic`). Produkce uloženou volbu ignoruje. Tlačítko „Zpět na výchozí rozhraní“ uloží `classic`, odstraní `preview`/`from`/`to` z URL a načte klasické UI; `?preview=0` nebo `?preview=classic` volbu jednorázově potlačí. Uložení Preview přepne rozhraní i bez parametru v adrese.
- `CHANGELOG.md`, `PREVIEW-2.0.md`, `ROADMAP-2.0.md`, `REFACTOR.md`, `README.md` a `deploy/RELEASES.md` popisují nasazené změny. Poslední záznam nasazení `20261217T074212Z` je v evidenci nasazení.
- Analytická část 39–50 je hotová a nasazená. Body 39–40 a 41–42 byly nasazené dříve, body 43–45 (mapa aktivity včetně režimů Spoje / SNR / Telemetrie / Růst sítě), 46–47 (přehrávání historie), 48–49 (Network Health) a 50 (Export a Síťový report) jsou v plném beta buildu `20261217-1322-dbcdf1a` (release `20261217T132209Z`). Lokálně a na betě ověřené body 51–53 (`f192c8e`, `e2e/release.spec.js`, referenční snímky `e2e/baseline/release-preview-*.png`): syntetický vzorek 24 nodů a 120 tras, rAF p95 16,7–16,8 ms, longtask max 63 ms na desktopu a 0 na mobilu, 4 600 SSE paketů s limitem 3 000 tras, haldou do 7,62 MB a obnovou streamu bez chyby. Před vydáním 2.0 zbývá delší sledování na betě a body 54–59 (kompatibilita, zálohy, dokumentace, ověření celku a vydání).

## Ověření a navázání

V `8180e44` prošlo `npm run check` (353 testů, 350 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (50/50 scénářů Chromium). Po nasazení bylo ověřeno vlastní období v beta Preview proti reálnému backendu (`until` potvrzeno, 567 archivních tras) bez chyby stránky. V tomto prostředí potřebovalo Chromium stažené knihovny:

```bash
LD_LIBRARY_PATH=/tmp/opencode/chromium-libs/root/usr/lib/x86_64-linux-gnu npm run test:e2e
```

Pokud `/tmp/opencode/chromium-libs` chybí, lze balíčky `libnspr4 libnss3 libasound2t64` stáhnout přes `apt-get download` a rozbalit `dpkg-deb -x`.

Provedené ověření bodů 43–45: `npm run check` (364 testů, 361 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (54/54 scénářů Chromium) s Chromiem přes `LD_LIBRARY_PATH=/tmp/opencode/chromium-libs/root/usr/lib/x86_64-linux-gnu`; po nasazení ověřeny režimy Provoz (882 bodů) a Nody (914 bodů) na veřejné betě bez chyby stránky.

Provedené ověření bodů 46–47: `npm run check` (370 testů, 367 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (55/55 scénářů Chromium); po nasazení ověřena lišta přehrávání (12 úseků), krok vzad (úsek 11/12, 135 tras v úseku, celkem 2 263, hlášen zkrácený archiv), skrytí tečky novinky a porovnání oken (14 848 vs 12 909 paketů, +15 %) na veřejné betě bez chyby stránky.

Provedené ověření výchozího zobrazení observerů: `npm run check` (370 testů, 367 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (56/56 scénářů Chromium); E2E ověřuje výchozí zaškrtnutí, zapnutí vrstvy, vypnutí přepínačem i potlačení parametrem `observers=0`.

Provedené ověření bodů 48–50: `npm run check` (375 testů, 372 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (58/58 scénářů Chromium). Nové testy pokrývají SQL agregaci spojitosti, výpadků a SNR/aktivitních změn, endpointy `/api/network-health` a `/api/network-report`, vykreslení panelu Zdraví sítě, filtry a časové rozsahy exportu a stažení CSV/JSON reportu.

Provedené ověření tmavého režimu (commit `2234a11`): zkontrolovány nové části v tmavém motivu – Zdraví sítě, Export včetně vlastního rozsahu, přehrávání historie, Mapa aktivity a zimní mapa. Doplněno tmavé pozadí `#map` před načtením/bez WebGL, tmavé styly sekcí Zdraví sítě a náhrada textových ikon přehrávání SVG (v tmavém režimu se zobrazovaly jako prázdné čtverečky). Zimní mapa ověřena na veřejné betě v tmavém motivu (z7, z13, z15 včetně reliéfu, vrstevnic a popisků `1400 m`) a unit testem pro tmavou paletu (`#212d37` pozadí, `#253f59` voda, `#2c413d` vegetace, tmavý hillshade). `npm run check` prošel (376 testů, 373 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (59/59 scénářů Chromium); E2E scénář ověřuje kontrastní barvy nových ovládacích prvků a zimních voleb v tmavém režimu.

Provedené ověření odebrání podkladu VersaTiles (commit `dfbe4ac`): tlačítko bylo odstraněno z nabídky podkladů, zůstávají OpenStreetMap, OSM Vector (OpenFreeMap), Zimní mapa, OpenTopoMap a Satelitní; uložená volba `versatiles` se bezpečně přepne na výchozí podklad, domény byly odstraněny z CSP a atribuce. `npm run check` prošel (376 testů, 373 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (59/59 scénářů Chromium).

Provedené ověření rozšíření bodů 43–45 (commit `e88ae1e`): režimy Spoje (hustota spojů z `/api/network-health`), SNR (obarvení spojů podle průměrného SNR), Telemetrie (baterie a teplota nodů) a Růst sítě (stáří podle `first_seen` s barevnými pásmy 7/30 dní). `npm run check` prošel (378 testů, 375 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (60/60 scénářů Chromium); E2E scénář ověřuje všechny nové režimy v Preview.

Provedené ověření bodů 51–53 (commit `f192c8e`): `e2e/release.spec.js` přidal opakovatelné měření startu a vykreslení syntetického vzorku 24 nodů / 120 archivních tras na 1440×900 a 390×844 (ready 398/359 ms, rAF p95 16,7/16,8 ms, longtask max 58/0 ms, dlaždice 35/15) a SSE zátěžový test se 4 600 pakety, limitem 3 000 tras, obnovou streamu a haldou po GC 3,22 → 7,18 MB (opakování 3× stabilní). Referenční snímky jsou `e2e/baseline/release-preview-1440.png` a `release-preview-390.png`. `npm run check` prošel (378 testů, 375 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (63/63 scénářů Chromium).

Provedené ověření beta nasazení `20261217T132209Z` (build `20261217-1322-dbcdf1a`): plné nasazení s restartem, od zastavení po úspěšný probe 13,89 s, po zahřátí health `ok`, MQTT připojeno, nodes/stats čerstvé. V Chromiu na veřejné betě ověřena výchozí zapnutá vrstva observerů, absence VersaTiles, všech sedm režimů Mapy aktivity (Spoje zobrazily 483 spojů, maximum 25 pozorování), načtení Zdraví sítě z reálných dat (2 196 spojů, spojitost 18,8 %, 23 115 výpadků, 626 anomálií; endpoint ~1,1 s) a Export se sadou Síťový report; `/api/network-report` odpovídá ~0,2 s. Záloha `/opt/meshcore-live-map-stage/backups/20261217T132209Z.tar.gz`.

Provedené ověření zvětšení písma panelu Statistiky (commit `a8e1e22`, lokálně): `npm run check` (378 testů, 375 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (63/63 scénářů Chromium); E2E hlídá minimální velikost textu Zdraví sítě a šířku panelu.

Provedené ověření observerů jako oranžového kolečka (commit `1ee5a38`, lokálně): `observerPane` je pod nody (z-index 590 vs markerPane 600), přesný observer má pod nodem oranžový kruh s tenkým obrysem (váha 1,4 px), přibližný oranžový čárkovaný kruh (1,5 px). Klik na kolečko mimo node otevře popup observera přes mapový fallback; po načtení nodů se pozice observerů znovu přepočítají. Unit testy `test/observer-map-layer.test.mjs` a `test/map-layers.test.mjs` prošly; `npm run check` (378 testů, 375 úspěšných, 3 přeskočené, 5/5 deploy testů, build) i `npm run test:e2e` (63/63 scénářů Chromium) prošly.

Provedené ověření bodů 54–57: `test/settings-compatibility.test.mjs` hlídá stabilní klíče sdíleného úložiště, migraci písma a Preview bez změny klasického klíče, fallback odebraného podkladu VersaTiles a zimní volby; E2E scénář načítá kombinaci starých uložených hodnot. `test/deploy_test.py` ověřuje frontend rollback, zachování assetů, návrat při neúspěšném probe/startu včetně dat a odmítnutí rollbacku s jiným backendem. README, `PREVIEW-2.0.md` a `deploy/VPS.md` popisují Preview 2.0, analytiku, mapu aktivity, export/reporty, observery, Zimní mapu, tmavý režim, kompatibilitu, zálohy, rollback a kontrolní seznam před vydáním.

Oprava scrollování detailu nodu v Preview: ukotvený dialog měl z prohlížeče `height: fit-content`, takže přehlédl spodní `inset` a obsah přetékal mimo viewport; doplněno `height: auto`, takže `.node-detail-panels` scrollují uvnitř panelu. E2E scénář ověřuje, že dialog nepřesahuje viewport, panely mají `overflow-y: auto`, obsah přetéká a kolečko myši mění `scrollTop`.

Ověření před nasazením: `npm run check` (382 testů, 379 úspěšných, 3 přeskočené, 6/6 deploy testů, build) a `npm run test:e2e` (65/65 scénářů Chromium).

Před dalším krokem: křížové testování na více prohlížečích a zařízeních a případný cvičný rollback celé instance na betě provede uživatel; poté zbývá jen schválení a produkční vydání 2.0 (body 58–59). Nepublikuj tajemství, nenasazuj produkci ani neměň VPS bez výslovného schválení uživatele.

## Produkční vydání 2.0 (17. 12. 2026)

2.0 bylo vydáno do produkce z `main` (commit `ecfc1aa`) po záloze a ověření. Nejprve proběhlo plné nasazení `3076aa1` (release `20261217T142848Z`, záloha `/opt/meshcore-live-map/backups/20261217T142848Z.tar.gz`), poté frontend `ecfc1aa` (release `20261217T143054Z`, build `20261217-1430-ecfc1aa`, bez restartu). Beta byla sjednocena plným nasazením `ecfc1aa` (release `20261217T143129Z`, build `20261217-1431-ecfc1aa`, záloha `/opt/meshcore-live-map-stage/backups/20261217T143129Z.tar.gz`).

Před vydáním byla pořízena ruční produkční záloha `/opt/meshcore-live-map/backups/20261217T142618Z-pre-2.0-manual.tar.gz` včetně uploadů (205 MB, `PRAGMA quick_check` všech SQLite `ok`). Po nasazení zůstala zachovaná data: komentáře 15, uživatelské popisy 80, kniha návštěv 28, 9 434 unikátních návštěv, 164 souborů fotek se stejnými názvy; archiv tras rostl živým provozem 500 204 → 500 553. Ověřeno `/api/version`, `/api/health` (`ok`, MQTT připojeno, živé pakety), veřejné routy, CSP s terénními dlaždicemi, bez nových Nginx 5xx. Testy: `npm run check` 383 testů / 380 úspěšných / 3 přeskočené, 6/6 deploy testů, build OK; `npm run test:e2e` 67/67 scénářů Chromium. Výchozí je 2.0, v Nastavení lze zvolit Původní rozhraní (`?preview=0` pro jednorázové přepnutí); výchozí podklad je Zimní mapa s migrací staršího automaticky uloženého OSM. Podrobnosti a rollback jsou v [RELEASE-2.0.md](RELEASE-2.0.md).


Oprava po vydání 2.0 (`0c1ebe2`, build `20261217-1617-0c1ebe2`): novinkové tečky u tlačítek Nody a Statistiky se nyní skryjí hned po otevření příslušného panelu (spolu s vnitřními tečkami panelu) a stav se uloží do `meshcoreNodeListRegionSeen` / `meshcore.usefulnessChangeSeen`. Ověřeno `npm run check` (383 testů / 380 úspěšných / 3 přeskočené, 6/6 deploy testů, build), E2E testy (68/68) a živým ověřením na produkci; nasazeno na produkci i betu frontendem bez restartu.


Oprava vrstvy Telemetrie (`ebed910`, build `20261217-1708-ebed910`): kolečka režimu Telemetrie v Mapě aktivity byla kvůli stejné velikosti a vrstvě pod markery nodů zcela zakrytá. Nyní se kreslí v `activityMapPane` (z-index 610) nad markery nodů, ostatní režimy zůstávají pod nimi. Ověřeno `npm run check` (384 testů / 381 úspěšných / 3 přeskočené, 6/6 deploy testů, build), cílenými E2E testy a živě na produkci (Telemetrie aktivní, 120 nodů, canvas v pane 610); nasazeno na produkci i betu frontendem bez restartu.
