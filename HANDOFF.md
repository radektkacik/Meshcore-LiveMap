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
- `567340b` dokončuje bod 14 lokálně: `src/node-map-layer.js` přebírá
  vytváření a aktualizaci markerů nodů, stackování, viditelnost ve viewportu
  a zdravotní odznaky. Změna čeká na schválení nasazení na betu.
- Poslední evidovaný beta build je `20261216-1701-6bbdcd4` s vyčleněnými
  observery a popisky nodů. Nasazen pouze frontend, health ok a MQTT
  připojené. Návrat je evidován jako `20261216T170145Z`. Produkce je vedena
  samostatně v evidenci nasazení.

## Otevři a porovnej

- [Základní mapa](https://mapa.meshcore.cz/beta/?base=osm&anim=canvas)
- [Zimní mapa](https://mapa.meshcore.cz/beta/?base=winter)
- [Zimní mapa bez výškových vrstev](https://mapa.meshcore.cz/beta/?base=winter&winterDetail=0)
- [MapLibre renderer tras](https://mapa.meshcore.cz/beta/?base=winter&routeRenderer=maplibre)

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
3. **Body 19 a 21: experiment marker preview byl z bety vrácen.** Kód zůstává
   v historii (`0617254`), ale overlay přes Leaflet Canvas je na reálných datech
   pomalejší. Případné pokračování má smysl jen po úplném nahrazení Leaflet
   markerů a jejich hit-testu, ne jen skrytím kreslení. Výchozí zůstává
   Leaflet Canvas.
4. **Body 13 a 14 jsou hotové; na betě je část bodu 14 z buildu
   `20261216-1701-6bbdcd4`, poslední krok `567340b` čeká na schválení
   nasazení.** Vrstvy, renderery, observery, popisky, markery nodů a zdravotní
   odznaky jsou vyčleněné. Dalším krokem je návrh volitelné 2.0 Preview
   (kontextový panel, časová osa, navigace); analytiku a replay rozvíjet podle
   ROADMAP-2.0.md.

Při ověření `567340b` prošlo 341 testů Node.js, 3 byly přeskočeny, 5 testů
nasazení, build a 32 scénářů Chromium. Pro malé kroky uživatel preferuje
krátké ověření. Před commitem dodrž AGENTS.md. Pro testy s localhostem mohou
být potřeba odpovídající oprávnění sandboxu. Testy lze spouštět v dočasné
kopii zdrojů bez provozních souborů a se symlinkem na nainstalované
node_modules.

Pracuj česky. Provozní změny ověřuj na betě. Další nasazení vyžaduje souhlas
uživatele. Nepublikuj tajemství, nepřidávej do Gitu konfiguraci nasazení,
klíče, databáze, uploady ani zálohy. Při schváleném nasazení používej
existující beta skript, jehož konfiguraci a klíč obslouží skript.
