# MeshCore LiveMap 2.0

Od 17. 12. 2026 je 2.0 výchozím rozhraním v produkci i na betě. Zachovává
uložené volby a API; původní rozhraní lze kdykoli zvolit v Nastavení
(„Původní rozhraní“) nebo jednorázově parametrem `?preview=0`. Parametr
`?preview=2` naopak 2.0 vynutí. Stav implementace je v
[roadmapě, body 25–38](ROADMAP-2.0.md#4-rozhraní-20-preview). Nasazené buildy
a zálohy uvádí [evidence nasazení](deploy/RELEASES.md) a [RELEASE-2.0.md](RELEASE-2.0.md).

## 1. Principy

- **Mapa zůstává středem.** Ovládání nesmí trvale zakrývat větší část mapy;
  panely jsou oddělené, s jasným tvarem a jednotným odsazením.
- **Existující obsah se přeskládá, nekopíruje.** Nody, filtry, statistiky,
  historie, LOS, pokrytí, export i detail nodu zůstávají napojené na stejné
  kontrolery a uložené klíče.
- **Výchozí režim a návrat.** 2.0 je výchozí v produkci i na betě. Původní
  rozhraní se volí v Nastavení a ukládá se do `meshcorePreviewMode`;
  explicitní `?preview=0` nebo `?preview=classic` ho zapne pro dané otevření
  bez změny uložené volby, `?preview=2` naopak 2.0 vynutí. Sdílené
  `meshcore*` klíče zůstávají zachované.
- **Postupné kroky.** Každá část musí projít stávajícími testy, Chromium E2E
  a krátkou kontrolou na veřejné betě.

## 2. Rozvržení na desktopu

```
 [ Logo ] [ 🔍 ]                    [ Živě ] [ ⚙ ] [ Motiv EN ↗ ]
+---------------+------------------------------------+---------------+
|               |                                    |               |
| hlavní panel  |                                    | kontextový    |
| nástroje      |                 MAPA               | detail nodu / |
| a vrstvy      |                                    | trasy         |
|               |                                    |               |
+---------------+------------------------------------+---------------+
```

Časové okno (Živě · 15 min · 1 h · 6 h · 24 h) je součástí levého panelu.

- **Plovoucí ovládání:** vlevo je logo MeshCore CZ a tlačítko hledání s lupou,
  vpravo stav a Nastavení. Logo otevírá hlavní panel. Klepnutím na lupu se pole
  hledání rozšíří doprava vedle tlačítka a hledá nod, observer, paket nebo kanál.
  Klepnutí na stav zobrazí podrobnosti připojení, příznak zastaralých dat
  a stáří posledního paketu, pokud je známé.
  Motiv, jazyk a odkaz na MeshCore.cz jsou po ruce přímo na mapě.
  Po výběru výsledku zůstane dotaz v hledání.
- **Hlavní panel vlevo:** nástroje (Nody, Aktivita, Statistiky, LOS, Pokrytí,
  Export, Kniha návštěv), časové okno a sbalitelné sekce Podklad mapy,
  Nody a zdraví, Trasy a provoz, Analytika mapy a Legenda a stav.
- **Pravá část:** kontextový panel pro vybraný nod, trasu nebo paket. Detail
  nodu se v preview režimu ukotví vpravo místo celoobrazovkového dialogu;
  záložky zůstávají Přehled, Fotky, Komentáře a Síť. Detail trasy a paketu se
  otevírá ve stejném pravém panelu místo Leaflet popupu. Panel nesmí překrýt
  levé nástroje ani časovou osu.
- **Časové okno v panelu:** režimy Živě, 15 min, 1 h, 6 h a 24 h.
  Sdílený odkaz přenáší vybranou předvolbu.
  U archivního okna je k dispozici přehrávání historie po úsecích (pauza,
  krok, rychlost, posuvník) a porovnání s předchozím stejně dlouhým oknem.

### Rozvržení do 700 px

- Logo, lupa hledání, stav a Nastavení jsou v jedné řadě vysoké 44 px. Zdravé
  připojení označuje tečka. Při výpadku nebo zastarání dat se zobrazí i text.
  Po klepnutí na lupu se pole hledání otevře přes celou šířku pod hlavní řadou.
- Motiv, jazyk a odkaz na MeshCore.cz jsou společně vpravo pod hlavní řadou.
- Logo otevře menu 6 px pod sebou. Motiv, jazyk a odkaz se přesunou
  do jeho záhlaví. Nody a Aktivita se dál otevírají u spodního okraje.
- Zavřením nástroje se uživatel vrátí do hlavního panelu. Detail nodu,
  trasy či paketu se otevírá ve stejném spodním prostoru. Otočení displeje
  zachová otevřený seznam a filtry. Po zavření detailu ze seznamu se znovu
  ukáže seznam se stejnými filtry.
- Hlavní dotykové prvky mají nejméně 44 px a hlavní panely nepoužívají
  rozmazání pozadí.

## 3. Vizuální systém

- **Typografie:** ve výchozí velikosti má běžný text Manrope a ovládání
  přibližně 13 px. Nadpisy mají zhruba 17 px. Poznámky se odlišují barvou,
  stav a akce váhou písma.
  Identifikátory mohou zůstat neproporcionální. Volba velikosti písma dál
  škáluje ovládání i obsah a hledání na mobilu má minimum 16 px.
- **Barvy:** světlý a tmavý motiv mají společná pravidla pro panely, vnořené
  sekce a zvýraznění aktivního režimu. Aktivní nástroj je zvýrazněný zeleně.
- **Odsazení:** hlavní panel má zaoblení 14 px, plovoucí horní ovládání 12 px
  a vnitřní ovládání 8–10 px. Hlavní dotykové cíle mají alespoň 44 px.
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
| Logo, motiv a jazyk | hlavička HUD | logo vlevo u hledání, motiv, jazyk a odkaz na web vpravo |
| Hledání | uvnitř HUD | plovoucí pole vlevo, výsledky pod ním |
| Stav dat | uvnitř HUD | tlačítko vpravo s rozbalovacími podrobnostmi |
| Nástroje | mřížka tlačítek v HUD | mřížka nahoře v hlavním panelu, který otevírá logo |
| Filtry a vrstvy | části HUD | levý panel se sbalitelnými sekcemi včetně Mapy aktivity a Zimních vrstev |
| Seznam nodů | modální tabulka | kompaktní levý panel s volitelnou úplnou tabulkou |
| Detail nodu | modální dialog | ukotvený pravý kontextový panel |
| Detail trasy | Leaflet popup | stejný pravý kontextový panel |
| Časové okno | nastavení HUD | levý panel, nastavení zůstává dostupné |
| Aktivita | plovoucí panel | pravý panel s volbami Trasy na mapě, Historie a Kanály |
| Analytika | samostatné sekce | Přehled sítě, Zdraví sítě, aktivita nodu, mapa aktivity |
| Export | skrytý | dialog s časovým rozsahem, filtry, CSV/JSON/GeoJSON a Síťovým reportem |
| Volba rozhraní | jen URL `?preview=2` | 2.0 výchozí; v Nastavení volba 2.0 / Původní rozhraní, `?preview=0` a `?preview=2` pro jednorázové přepnutí |

## 5. Přijímací kritéria

- 2.0 je výchozí v produkci i na betě; původní rozhraní je dostupné z Nastavení
  a přes `?preview=0` bez ztráty uložených voleb.
- Všechny existující E2E scénáře projdou v obou režimech tam, kde dávají smysl.
- Otevřený detail nodu v preview nezakryje levý panel na desktopu
  1280×720 a 1440×900.
- Přepnutí časového okna v preview aktualizuje mapu, štítek i sdílený odkaz.
- Změna jazyka, motivu a velikosti písma funguje i v preview.
- Uložená volba 2.0 / původního rozhraní se aplikuje v produkci i na betě;
  přepnutí zpět na původní rozhraní ani migrace písma nemění klasické klíče.
  - Mobilní rozhraní poskytuje přístup k nástrojům i v šířce 320 px a zachová
    rozpracované filtry při otočení telefonu.
  - Světlý i tmavý motiv, export, přehrávání historie, Zimní mapa a nové
    analytické panely jsou čitelné; tmavý režim a kontrast hlídá E2E scénář.

## 6. Stav a ověření 2.0

2.0, analytika (body 39–50), export, Zimní mapa jako výchozí podklad, tmavý
motiv i mobilní úpravy jsou nasazené v produkci i na betě. Produkční build
`20261217-1430-ecfc1aa` je popsaný v [RELEASE-2.0.md](RELEASE-2.0.md);
podrobný stav je v [ROADMAP-2.0.md](ROADMAP-2.0.md) a měření v
[REFACTOR.md](REFACTOR.md). Kompatibilitu uložených voleb hlídá
`test/settings-compatibility.test.mjs` a E2E scénáře starých uložených hodnot
(včetně odebráného podkladu VersaTiles a migrace automaticky uloženého OSM
na Zimní mapu). Postup zálohy, rollbacku a kontrolní seznam jsou v
[deploy/VPS.md](deploy/VPS.md#kontrolní-seznam-před-vydáním-20).
