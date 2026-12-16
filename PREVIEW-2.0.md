# Návrh MeshCore LiveMap 2.0 Preview

Stav k 16. 12. 2026. První kostra je na betě v buildu
`20261216-1807-b5560d8` pod `?preview=2` (zatím jen desktop).
Návrh pokrývá body 25–38 v
[ROADMAP-2.0.md](ROADMAP-2.0.md) a navazuje na modulární základ bodů 8–14.
Cílem je ověřit nové rozvržení na betě přes volitelný parametr `?preview=2`,
aniž by se změnilo výchozí rozhraní, uložené volby nebo stávající API.

## 1. Principy

- **Mapa zůstává středem.** Ovládání nesmí trvale zakrývat větší část mapy;
  panely jsou oddělené, s jasným tvarem a jednotným odsazením.
- **Existující obsah se přeskládá, nekopíruje.** Nody, filtry, statistiky,
  historie, LOS, pokrytí, export i detail nodu zůstávají napojené na stejné
  kontrolery a uložené klíče.
- **Volitelný režim.** Výchozí UI zůstává beze změny. Preview se zapíná
  parametrem `?preview=2` (později i uloženou volbou v nastavení) a na malých
  obrazovkách se zatím nepoužívá, dokud nebude hotový mobilní layout.
- **Postupné kroky.** Každá část musí projít stávajícími testy, Chromium E2E
  a krátkou kontrolou na veřejné betě.

## 2. Rozvržení na desktopu

```
+--------------------------------------------------------------------+
|  hlavička + brand        globální hledání        stav dat + SSE    |
+---------------+------------------------------------+---------------+
|               |                                    |               |
|  levé nástroje|                                    | kontextový    |
|  a vrstvy     |                 MAPA               | detail nodu / |
|               |                                    | trasy         |
|               |                                    |               |
+---------------+------------------------------------+---------------+
```

Časové okno (Živě · 15 min · 1 h · 6 h · 24 h) je součástí levého panelu;
později k němu přibude vlastní rozsah a přehrávání historie.

- **Horní lišta:** brand a utility (nastavení, motiv, jazyk, odkaz na web),
  globální hledání nodu/observeru/paketu/kanálu a stav připojení, MQTT a SSE.
- **Levá část:** navigační kolejnice s nástroji (Nody, Aktivita, Statistiky,
  LOS, Pokrytí, Export, Kniha návštěv) a přepínačem Vrstvy. Pod ní je
  otevíratelný panel s časovým oknem a sbalitelnými sekcemi správce vrstev:
  Podklad mapy, Nody a zdraví, Trasy a provoz a Legenda a stav.
- **Pravá část:** kontextový panel pro vybraný nod, trasu nebo paket. Detail
  nodu se v preview režimu ukotví vpravo místo celoobrazovkového dialogu;
  záložky zůstávají Přehled, Fotky, Komentáře a Síť. Detail trasy a paketu se
  otevírá ve stejném pravém panelu místo Leaflet popupu. Panel nesmí překrýt
  levé nástroje ani časovou osu.
- **Časové okno v panelu:** režimy Živě, 15 min, 1 h, 6 h a 24 h; později
  vlastní rozsah a přehrávání historie. Aktivní režim odpovídá
  `state.routeWindowMs` a sdílený odkaz přenáší i nové hodnoty `window=15m`
  a `window=6h`.

## 3. Vizuální systém

- **Typografie:** Manrope pro ovládání a obsah, DM Mono pro čísla, časy,
  identifikátory a metrické popisky. Zachovat nastavení velikosti písma přes
  `--font-scale` a `html[data-font-size]`.
- **Barvy:** vycházet ze stávajících tokenů `--paper`, `--line`, `--muted`,
  `--green`, `--shadow` a chybových/semafořících barev zdraví a tierů.
  Nepřidávat novou paletu; v preview sjednotit průsvitnost povrchů, rámečky
  a stínování panelů.
- **Tvary a rytmus:** velké panely 14 px, vnitřní karty 10–12 px, ovládací
  prvky 7–8 px; základní rytmus 4/8/12/16 px. Akční cíle na mobilu alespoň
  44 px.
- **Stavy:** aktivní prvek používá zelenou (`--green`) nebo modrou podle
  významu; novinky zůstávají označené zelenou tečkou
  (`settings-new-dot`, `settings-new-dot-corner`) a stav se ukládá do
  existujících `meshcore*Seen` klíčů.
- **Přístupnost:** viditelný `:focus-visible`, klávesové ovládání dialogů,
  `aria-label`/`aria-pressed` u přepínačů, kontrast v tmavém i světlém
  motivu, respektování `prefers-reduced-motion`.

## 4. Mapování stávajících celků

| Celek | Současná podoba | Preview 2.0 |
| --- | --- | --- |
| Brand + utility | hlavička HUD | horní lišta, zachované akce a zelené tečky |
| Hledání | uvnitř HUD | horní lišta, výsledky ukotvené pod polem |
| Stav dat | uvnitř HUD | horní lišta vedle hledání |
| Nástroje | mřížka tlačítek v HUD | levá navigační kolejnice pod horní lištou |
| Filtry a vrstvy | části HUD | levý panel; později správce vrstev |
| Seznam nodů | modální tabulka | kompaktní levý panel s volitelnou úplnou tabulkou |
| Detail nodu | modální dialog | ukotvený pravý kontextový panel |
| Detail trasy | Leaflet popup | stejný pravý kontextový panel |
| Časové okno | nastavení HUD | levý panel, nastavení zůstává dostupné |
| Aktivita | plovoucí panel | pravý panel s volbami Trasy na mapě, Historie a Kanály |

## 5. Fáze implementace

1. **Kostra a tokeny (25–27, 28, 30, 33, 38 – první část).** Parametr
   `?preview=2`, horní lišta s hledáním a stavem, levé nástroje pod lištou,
   ukotvený detail vpravo, časové okno v levém panelu a rozšířené sdílené
   odkazy. Výchozí UI zůstává nedotčené.
2. **Navigace a správce vrstev (28–29).** Hotovo v první podobě: kolejnice
   nástrojů, přepínač Vrstvy a sbalitelné sekce Podklad mapy / Nody a zdraví /
   Trasy a provoz / Legenda a stav. Další úpravy podle zpětné vazby.
3. **Kontextový panel, seznam nodů, hledání a filtry (30–32).** Detail nodu,
   trasy a paketu v pravém panelu je základ; doladit ještě seznam nodů,
   rychlé přepínání výsledků hledání a filtrů bez ztráty rozepsaného stavu.
4. **Časová osa a živý feed (33–34).** Vlastní rozsah, pauza/krok přehrávání,
   nový feed s filtry a jasným oddělením živých a archivních dat.
5. **Mobil a motivy (35–36).** Spodní navigace, vysouvací detail, větší
   dotykové cíle, úsporné vykreslování a kontrola obou motivů.
6. **Migrace a beta (37–38).** Uložená volba preview jen na betě, bezpečná
   migrace `meshcore*` klíčů a rychlý návrat na výchozí rozhraní.

## 6. Přijímací kritéria

- Výchozí rozhraní bez `?preview=2` je vizuálně i funkčně shodné.
- Všechny existující E2E scénáře projdou v obou režimech tam, kde dávají smysl.
- Otevřený detail nodu v preview nezakryje levý panel na desktopu
  1280×720 a 1440×900.
- Přepnutí časového okna v preview aktualizuje mapu, štítek i sdílený odkaz.
- Změna jazyka, motivu a velikosti písma funguje i v preview.
- Na mobilu se preview zatím nepoužije a zůstane výchozí rozhraní.
