# Návrh MeshCore LiveMap 2.0 Preview

Rozhraní se ověřuje na betě přes parametr `?preview=2`. Cílem je vyzkoušet
nové rozvržení při zachování výchozího rozhraní, uložených voleb a API.
Stav implementace je v [roadmapě, body 25–38](ROADMAP-2.0.md#4-rozhraní-20-preview).
Nasazené buildy uvádí [evidence nasazení](deploy/RELEASES.md).

## 1. Principy

- **Mapa zůstává středem.** Ovládání nesmí trvale zakrývat větší část mapy;
  panely jsou oddělené, s jasným tvarem a jednotným odsazením.
- **Existující obsah se přeskládá, nekopíruje.** Nody, filtry, statistiky,
  historie, LOS, pokrytí, export i detail nodu zůstávají napojené na stejné
  kontrolery a uložené klíče.
- **Volitelný režim.** Výchozí UI zůstává beze změny. Preview se zapíná
  parametrem `?preview=2` (později i uloženou volbou v nastavení).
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

### Rozvržení do 700 px

- Hledání je v horní liště pod ovládáním motivu, jazyka a nastavení.
- Vrstvy, Nody a Aktivita jsou na začátku spodní navigace. Další nástroje
  jsou dostupné vodorovným posunem.
- Vrstvy, seznam nodů a Aktivita střídají jeden spodní prostor. Detail
  nodu, trasy či paketu se otevře nad navigací a po zavření vrací přístup
  k předchozímu panelu. Otočení displeje zachová otevřený seznam a filtry.
- Hlavní dotykové prvky mají nejméně 44 px a hlavní panely nepoužívají
  rozmazání pozadí.

## 3. Vizuální systém

- **Typografie:** při volbě Normální má rozhraní dvě základní velikosti
  písma Manrope. Běžný text, popisky i ovládání mají 14 px, nadpisy a hlavní
  hodnoty 17 px. Poznámky se odlišují barvou, stav a akce váhou písma.
  Identifikátory mohou zůstat neproporcionální. Volba velikosti písma dál
  škáluje ovládání i obsah a hledání na mobilu má minimum 16 px.
- **Barvy:** světlý a tmavý motiv mají společná pravidla pro panely,
  vnořené sekce a zvýraznění aktivního režimu. Ploché ovládací prvky v
  navigaci zvýrazňují aktivní panel zeleně.
- **Odsazení:** navigace a horní lišta mají zaoblení 16 px, vnitřní
  ovládání 8–10 px. Hlavní dotykové cíle mají alespoň 44 px.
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

## 5. Přijímací kritéria

- Výchozí rozhraní bez `?preview=2` je vizuálně i funkčně shodné.
- Všechny existující E2E scénáře projdou v obou režimech tam, kde dávají smysl.
- Otevřený detail nodu v preview nezakryje levý panel na desktopu
  1280×720 a 1440×900.
- Přepnutí časového okna v preview aktualizuje mapu, štítek i sdílený odkaz.
- Změna jazyka, motivu a velikosti písma funguje i v preview.
- Mobilní Preview poskytuje přístup k nástrojům i v šířce 320 px a zachová
  rozpracované filtry při otočení telefonu.
