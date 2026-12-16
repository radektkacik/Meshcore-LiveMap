# Předání MeshCore LiveMap

Stav k 16. 12. 2026. Pokračuj na větvi `integration/livemap-refactor-beta`.
Na začátku přečti [AGENTS.md](AGENTS.md), [ROADMAP-2.0.md](ROADMAP-2.0.md)
a [REFACTOR.md](REFACTOR.md). K rodině služeb a nasazení viz
[deploy/VPS.md](deploy/VPS.md) a [deploy/RELEASES.md](deploy/RELEASES.md).

## Co je hotové

- Základní refaktor do bodu 12. Otevřené provozní vyhodnocení bodů 5 a 6.
  Navázat na měření a známé limity z REFACTOR.md.
- Diagnostika workeru 5J.3 a resolveru 6C je na betě od `0ba5ceb`.
  Server se řídí `STATS_DIAGNOSTICS` a veřejnou beta cestou. Podrobnosti klienta
  zobrazí parametr `?perf`. Diagnostika pracuje s agregacemi a časováním.
- Zimní podklad je ve stávající integraci Leaflet a MapLibre. Používá
  OpenFreeMap a výškové dlaždice Mapzen Terrarium. Úpravy `f27c166` a
  `1fe32a9` posunuly počáteční zoom reliéfu a vrstevnic a omezily rozlišení
  plátna na poměr pixelů 1. Uživatel potvrdil subjektivní zrychlení lokálně.
  Vektorový podklad je na jeho zařízení stále pomalejší než základní raster.
- Lokální Vite beta přesměrovává čtení `/api/nodes` na veřejnou betu,
  protože původní vývojový zdroj vracel nody bez rozšířené telemetrie.
- `a4ce9ac` nasazuje volitelný renderer MapLibre přímo nad modelem tras.
  Geometrii připravuje při změně dat a aktualizuje viditelné úseky.
  Rastrové podklady a archivní souhrny spojů používají Leaflet.
- `c866801` doplňuje pohyblivé čárkování MapLibre pomocí vlastní
  WebGL2 vrstvy se stejnou fází jako Leaflet Canvas. Původní vrstva zůstává
  jako neviditelný cíl výběru a záložní statické čárkování při selhání
  shaderu. Živé i archivní trasy, výběr a zimní podklad jsou ověřené
  v Chromiu; změna je na betě v buildu `20261216-1520-3e132bf`.
- Porovnání bodu 22 se 60–80 trasami nad stejným podkladem a se softwarovým
  WebGL (desktop i mobil) neukázalo přínos MapLibre nad Leaflet Canvas.
  Výchozím rendererem proto zůstává Leaflet Canvas a MapLibre je volitelný
  experiment na betě; čísla jsou v REFACTOR.md.
- `0617254` přidává experimentální WebGL vrstvy nodů a observerů
  (`?markerRenderer=maplibre`), shlukování nodů a prioritizované řídší popisky.
  Na reálných datech byl ale marker preview pomalejší než původní Leaflet kvůli
  souběhu skrytého Leaflet hit-testu a MapLibre WebGL vrstev, proto byl beta
  build `20261216-1553-f73eb03` vrácen rollbackem `20261216T160154Z`.
- `df8641d` doplňuje bod 16: popisky nadmořské výšky na hlavních vrstevnicích
  Zimní mapy a opravu pořadí vkládání stínování/vrstevnic nad fill vrstvy
  podkladu. Změna je na betě v buildu `20261216-1629-fa87965`.
- `213476a` vyčleňuje správce mapových podkladů do `src/basemap-manager.js`
  (bod 13). Chování podkladů a Zimních vrstev zůstává zachované; změna je na
  betě v buildu `20261216-1638-1204373`.
- `18be143` začíná bod 14: `src/map-layers.js` soustřeďuje Leaflet vrstvové
  skupiny, SNR panel, route renderery, dash hook a viditelnost vrstev. Změna
  je na betě v buildu `20261216-1648-220c9e3`.
- `7172057` pokračuje bodem 14: `src/observer-map-layer.js` přebírá
  observery a jejich popupy, `src/node-label-layer.js` popisky nodů a jejich
  kolize. Změna je na betě v buildu `20261216-1701-6bbdcd4`.
- `567340b` dokončuje bod 14: `src/node-map-layer.js` přebírá
  vytváření a aktualizaci markerů nodů, stackování, viditelnost ve viewportu
  a zdravotní odznaky. Změna je na betě v buildu `20261216-1713-7de5a33`.
- `f013717` přináší návrh `PREVIEW-2.0.md` a první opt-in kostru 2.0 Preview
  (`?preview=2`, zatím jen desktop): horní lišta s hledáním a stavem, levé
  nástroje, ukotvený detail nodu vpravo, časové okno Živě / 15 min / 1 h /
  6 h / 24 h a sdílené odkazy `window=15m` / `window=6h`. Výchozí UI zůstává
  beze změny. `f660631` přesunul časové okno z plovoucí lišty do levého panelu.
- `651f319` přidává levou navigační kolejnici s přesunutými nástroji (Nody,
  Aktivita, Statistiky, LOS, Pokrytí, Export, Kniha návštěv) a přepínačem
  Vrstvy pro skrytí či zobrazení levého panelu s filtry a časovým oknem.
- `925dca1` sjednocuje ovládání v levém panelu do sbalitelných sekcí
  Podklad mapy, Nody a zdraví, Trasy a provoz a Legenda a stav. Při zúžení
  na mobilní šířku se preview vypne a původní prvky se vrátí do výchozího
  pořadí.
- `b5560d8` otevírá v preview detail trasy a paketu v pravém kontextovém
  panelu místo Leaflet popupu; detail nodu zůstává ukotvený v dialogu vpravo.
  Změna je na betě v buildu `20261216-1807-b5560d8`.
- Poslední evidovaný beta build je `20261216-2146-3543793` s mobilním Preview a sjednocenou typografií. Pokrytí ověřeno na veřejné betě při 100 km. Panel Aktivity je dostupný od buildu `20261216-2110-0b1458d`.
  Panel nodů a sdílení nastavení pohledu jsou dostupné od předešlého
  buildu `20261216-2102-189a024`. Předchozí plné nasazení
  oprav po auditu zahrnuje správce podkladů, omezení Preview na betu
  a hlášení zkráceného archivu. Health po zahřátí ok, MQTT připojené.
  Release `20261216T202234Z` je v evidenci nasazení.

## Otevři a porovnej

- [Základní mapa](https://mapa.meshcore.cz/beta/?base=osm&anim=canvas)
- [Zimní mapa](https://mapa.meshcore.cz/beta/?base=winter)
- [Zimní mapa bez výškových vrstev](https://mapa.meshcore.cz/beta/?base=winter&winterDetail=0)
- [MapLibre renderer tras](https://mapa.meshcore.cz/beta/?base=winter&routeRenderer=maplibre)
- [2.0 Preview (desktop)](https://mapa.meshcore.cz/beta/?preview=2)

Lokální náhled spustíš příkazem
`VITE_BETA=1 npm run dev -- --host 127.0.0.1 --port 5173`.
Otevři stejnou sadu parametrů na adrese `http://127.0.0.1:5173/`.

## Kde navázat

Bod 18 je hotový na betě: Zimní mapa má v HUD samostatné přepínače Stínování
a Vrstevnice; obě vypnuté dávají odlehčenou variantu bez výškových vrstev.

1. **Body 20 a 22 jsou hotové na betě v buildu `20261216-1520-3e132bf`.**
   Pohyblivé čárkování MapLibre je ověřené v Chromiu včetně zastavení
   animace a výběru trasy; na veřejné betě ověřen archiv s 931 trasami.
2. **Bod 16 je hotový na betě v buildu `20261216-1629-fa87965`.**
   Výškové popisky vrstevnic a oprava pořadí terénních vrstev jsou ověřené
   na Krkonoších v prohlížeči i na veřejné betě.
3. **Body 19 a 21: experiment marker preview byl z bety vrácen.** Kód je v repozitáři a vyžaduje build s `VITE_MARKER_PREVIEW=1` pro betu.
   Overlay přes Leaflet Canvas je na reálných datech
   pomalejší. Případné pokračování má smysl jen po úplném nahrazení Leaflet
   markerů a jejich hit-testu, ne jen skrytím kreslení. Výchozí zůstává
   Leaflet Canvas.
4. **Body 13 a 14 jsou hotové na betě v buildu `20261216-1713-7de5a33`.**
   Vrstvy, renderery, observery, popisky, markery nodů a zdravotní odznaky
   jsou vyčleněné.
5. **2.0 Preview má návrh v `PREVIEW-2.0.md` a první kostru na betě v buildu
   `20261216-1807-b5560d8` pod `?preview=2` (jen desktop), včetně levé
   navigační kolejnice, přepínače Vrstvy, sbalitelných sekcí správce vrstev
   a pravého kontextového panelu pro trasu i paket.** Další krok: doladit
   seznam nodů, hledání a filtry (30–32), vlastní rozsah a nový feed (33–34),
   mobilní layout a motivy (35–36), uložená volba a migrace nastavení (37–38).
   Analytiku a replay rozvíjet podle ROADMAP-2.0.md.

Při ověření `b5560d8` prošlo 343 testů Node.js, 3 byly přeskočeny, 5 testů
nasazení, build a 36 scénářů Chromium. Pro malé kroky uživatel preferuje
krátké ověření. Před commitem dodrž AGENTS.md. Pro testy s localhostem mohou
být potřeba odpovídající oprávnění sandboxu. Testy lze spouštět v dočasné
kopii zdrojů bez provozních souborů a se symlinkem na nainstalované
node_modules.

Pracuj česky. Provozní změny ověřuj na betě. Další nasazení vyžaduje souhlas
uživatele. Nepublikuj tajemství, nepřidávej do Gitu konfiguraci nasazení,
klíče, databáze, uploady ani zálohy. Při schváleném nasazení používej
existující beta skript, jehož konfiguraci a klíč obslouží skript.
