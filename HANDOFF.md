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
- `c866801` lokálně doplňuje pohyblivé čárkování MapLibre pomocí vlastní
  WebGL2 vrstvy se stejnou fází jako Leaflet Canvas. Původní vrstva zůstává
  jako neviditelný cíl výběru a záložní statické čárkování při selhání
  shaderu. Živé i archivní trasy, výběr a zimní podklad jsou ověřené
  v Chromiu; změna zatím není nasazená na betě.
- Porovnání bodu 22 se 60–80 trasami nad stejným podkladem a se softwarovým
  WebGL (desktop i mobil) neukázalo přínos MapLibre nad Leaflet Canvas.
  Výchozím rendererem proto zůstává Leaflet Canvas a MapLibre je volitelný
  experiment na betě; čísla jsou v REFACTOR.md.
- Poslední evidovaný beta build je `20261216-1155-1cbebab` s bodem 18.
  Nasazen pouze frontend, health ok a MQTT připojené. Návrat je evidován jako
  `20261216T115556Z`. Produkce je vedena samostatně v evidenci nasazení.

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

1. **Body 20 a 22 jsou hotové lokálně (`c866801`) a čekají na nasazení
   na betu.** Pohyblivé čárkování MapLibre je ověřené v Chromiu včetně
   zastavení animace a výběru trasy. Před nasazením je potřeba schválení
   uživatele; po něm doplnit CHANGELOG.md a deploy/RELEASES.md.
2. **Body 19, 21 a 23.** Prozatím zůstává výchozí Leaflet Canvas, MapLibre
   je volitelný experiment. Dál lze zkoušet nody a clustery ve WebGL,
   optimalizovat clustery a popisky a případně přehodnotit volbu po měření
   na skutečném GPU.
3. Souběžně připravit návrh volitelné 2.0 Preview, zejména kontextový panel
   a časovou osu. Analytiku a replay rozvíjet podle ROADMAP-2.0.md.

Při ověření `c866801` prošlo 320 testů Node.js, 3 byly přeskočeny, 5 testů
nasazení, build a 29 scénářů Chromium. Pro malé kroky uživatel preferuje
krátké ověření. Před commitem dodrž AGENTS.md. Pro testy s localhostem mohou
být potřeba odpovídající oprávnění sandboxu. Testy lze spouštět v dočasné
kopii zdrojů bez provozních souborů a se symlinkem na nainstalované
node_modules.

Pracuj česky. Provozní změny ověřuj na betě. Další nasazení vyžaduje souhlas
uživatele. Nepublikuj tajemství, nepřidávej do Gitu konfiguraci nasazení,
klíče, databáze, uploady ani zálohy. Při schváleném nasazení používej
existující beta skript, jehož konfiguraci a klíč obslouží skript.
