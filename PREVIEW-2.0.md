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
  parametrem `?preview=2`, nebo na betě uloženou volbou v Nastavení.
  Explicitní `?preview=0` Preview pro dané otevření vypne. Produkce uloženou
  volbu ignoruje a sdílené `meshcore*` klíče zůstávají zachované.
- **Postupné kroky.** Každá část musí projít stávajícími testy, Chromium E2E
  a krátkou kontrolou na veřejné betě.

## 2. Rozvržení na desktopu

```
 [ Logo ] [ Hledat na mapě… ]       [ Živě ] [ ⚙ ] [ Motiv EN ↗ ]
+---------------+------------------------------------+---------------+
|               |                                    |               |
| hlavní panel  |                                    | kontextový    |
| nástroje      |                 MAPA               | detail nodu / |
| a vrstvy      |                                    | trasy         |
|               |                                    |               |
+---------------+------------------------------------+---------------+
```

Časové okno (Živě · 15 min · 1 h · 6 h · 24 h · Vlastní) je součástí levého panelu;
přehrávání historie naváže později.

- **Plovoucí ovládání:** vlevo je logo MeshCore CZ a globální hledání nodu,
  observeru, paketu nebo kanálu, vpravo stav a Nastavení. Logo otevírá hlavní panel.
  Klepnutí na stav zobrazí podrobnosti připojení, příznak zastaralých dat
  a stáří posledního paketu, pokud je známé.
  Motiv, jazyk a odkaz na MeshCore.cz jsou po ruce přímo na mapě.
  Po výběru výsledku zůstane dotaz v hledání.
- **Hlavní panel vlevo:** nástroje (Nody, Aktivita, Statistiky, LOS, Pokrytí,
  Export, Kniha návštěv), časové okno a sbalitelné sekce Podklad mapy,
  Nody a zdraví, Trasy a provoz a Legenda a stav.
- **Pravá část:** kontextový panel pro vybraný nod, trasu nebo paket. Detail
  nodu se v preview režimu ukotví vpravo místo celoobrazovkového dialogu;
  záložky zůstávají Přehled, Fotky, Komentáře a Síť. Detail trasy a paketu se
  otevírá ve stejném pravém panelu místo Leaflet popupu. Panel nesmí překrýt
  levé nástroje ani časovou osu.
- **Časové okno v panelu:** režimy Živě, 15 min, 1 h, 6 h, 24 h a vlastní
  období s výběrem začátku a konce. Sdílený odkaz přenáší vybrané období.
  Přehrávání historie naváže později.

### Rozvržení do 700 px

- Logo, hledání, stav a Nastavení jsou v jedné řadě vysoké 44 px. Zdravé připojení
  označuje tečka. Při výpadku nebo zastarání dat se zobrazí i text.
- Motiv, jazyk a odkaz na MeshCore.cz jsou společně vpravo pod hlavní řadou.
- Logo otevře hlavní panel od spodního okraje. Nody a Aktivita se otevírají
  z jeho mřížky nástrojů a využívají stejný spodní prostor.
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
| Filtry a vrstvy | části HUD | levý panel; později správce vrstev |
| Seznam nodů | modální tabulka | kompaktní levý panel s volitelnou úplnou tabulkou |
| Detail nodu | modální dialog | ukotvený pravý kontextový panel |
| Detail trasy | Leaflet popup | stejný pravý kontextový panel |
| Časové okno | nastavení HUD | levý panel, nastavení zůstává dostupné |
| Aktivita | plovoucí panel | pravý panel s volbami Trasy na mapě, Historie a Kanály |
| Volba rozhraní | jen URL `?preview=2` | uložená volba v Nastavení (jen beta), rychlý návrat na výchozí UI |

## 5. Přijímací kritéria

- Výchozí rozhraní bez `?preview=2` je vizuálně i funkčně shodné.
- Všechny existující E2E scénáře projdou v obou režimech tam, kde dávají smysl.
- Otevřený detail nodu v preview nezakryje levý panel na desktopu
  1280×720 a 1440×900.
- Přepnutí časového okna v preview aktualizuje mapu, štítek i sdílený odkaz.
- Změna jazyka, motivu a velikosti písma funguje i v preview.
- Uložená volba Preview se aplikuje jen na betě, produkce ji ignoruje;
  přepnutí zpět na výchozí rozhraní ani migrace písma nemění klasické klíče.
- Mobilní Preview poskytuje přístup k nástrojům i v šířce 320 px a zachová
  rozpracované filtry při otočení telefonu.
