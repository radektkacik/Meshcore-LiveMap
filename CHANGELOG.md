# Changelog

Výběr významných funkčních změn MeshCore CZ live mapy. Technický seznam všech
nasazení a rollbacků zůstává v [`deploy/RELEASES.md`](deploy/RELEASES.md).

## 2026-12-29 — Kolečka observerů se skrývají s filtry nodů
- Prostředí: produkce i beta
- Build: 20261229-2032-c8df48c

- Když filtr omezuje zobrazené nody (**Jen nody s telemetrií**, **Jen nody s fotkou**, **Jen neaktivní nody** nebo **Jen hlídané nody**), skryjí se i zelená poloprůhledná kolečka observerů. Po vypnutí filtru se observer kruhy znovu zobrazí; přepínač Observer zůstává zachovaný. Platí i pro WebGL náhled markerů.

## 2026-12-29 — Kolečka s odhadem nabití u nodů s telemetrií
- Prostředí: produkce i beta
- Build: 20261229-1853-7b97d29
- Beta build: 20261229-1839-7168cab

- V režimu **Jen nody s telemetrií** obklopí každý nod kruh s odhadem nabití baterie v procentech; procento je vycentrované místo původního bodu nodu. Odhad se počítá z napětí na článek podle chemie (Li-ion/`auto`, LiFePO4, LTO, Pb), barva kruhu odpovídá skutečnému stavu baterie. Bez známé chemie, počtu článků nebo napětí se zobrazí neutrální kruh s `–`.
- Přepínač nové funkce nese zelenou tečku, která po prvním zapnutí zmizí a její skrytí se pamatuje v prohlížeči.

## 2026-12-28 — Smazání fotky nebo info nodu se schválením správce
- Prostředí: produkce i beta
- Build: 20261228-1222-e3a549d
- Beta build: 20261228-1220-e3a549d

- Když uživatel nemá původní heslo ani token, může v dialogu správy fotky nebo uživatelského info nodu požádat správce o schválení smazání. Před odesláním musí vyplnit důvod smazání (stačí neprázdný). Obsah se smaže až po schválení v administraci; správce může žádost i zamítnout. Přímé smazání vlastníkem pomocí tokenu nebo hesla funguje dál.

## 2026-12-28 — Odznak Upozornění po otevření zmizí
- Prostředí: produkce i beta
- Build: 20261228-1148-a0a91d1

- Červené číslo u tlačítka **Upozornění** se po otevření přehledu označí jako viděné a zmizí. Potvrzení se pamatuje v prohlížeči, takže odznak zůstane skrytý i po obnovení stránky; znovu se objeví až při novém nebo změněném nálezu u hlídaného nodu. Přehled Upozornění dál zobrazuje aktuální stav.

## 2026-12-28 — Stavový štítek jen při problému
- Prostředí: produkce i beta
- Build: 20261228-0927-9e940c7

- Zdravý stavový štítek **Živě** v horní liště Preview 2.0 je výchozě skrytý (desktop i mobil). Zobrazí se jen při výpadku spojení / MQTT (`Offline`) nebo starých datech (`Stará data`); na mobilu jako barevná tečka s celým stavem po klepnutí. Otevřený detail stavu se při obnovení spojení sám zavře.

## 2026-12-28 — Jedna řada horních tlačítek na mobilu
- Prostředí: produkce i beta
- Build: 20261228-0905-522c2bf

- Všechna tlačítka horní lišty v Preview 2.0 jsou na mobilu v jedné řadě: logo, hledání, stav, nastavení, téma, jazyk a odkaz na MeshCore.cz. Na šířce do 350 px se tlačítka zúží na 40 × 44 px, od 360 px zůstávají 44 × 44 px. Stavový text je na mobilu vizuálně skrytý (zůstává barevná tečka) a celý stav se zobrazí po klepnutí na tečku.

## 2026-12-28 — Zoom ovládání i na mobilu
- Prostředí: produkce i beta
- Build: 20261228-0849-b4b6987

- Tlačítka **+** / **−** pro zoom jsou nově vidět i na mobilu vlevo dole, v klasickém rozhraní i Preview 2.0. Mají dotykovou plochu 44 × 44 px, drží se nad atribucí mapy i při jejím zalomení a levé panely mají nad nimi rezervu.

## 2026-12-28 — Zoom ovládání vlevo dole
- Prostředí: produkce i beta
- Build: 20261228-0828-421ae6e

- Tlačítka **+** / **−** pro zoom jsou zpět vlevo dole na mapě. Levý panel na desktopu má nad nimi rezervu, takže je nepřekrývá (v klasickém rozhraní i Preview 2.0); na mobilu zůstávají skrytá.

## 2026-12-27 — Větší minimální písmo v celém rozhraní
- Prostředí: produkce i beta
- Build: 20261227-1909-90a6e39
- Beta build: 20261227-1906-5b1e4b9

- Minimální velikost písma v celém rozhraní je nově 12 px základu (při výchozím měřítku ~11,25 px místo dřívějších 7–10 px). Zvětšeny jsou drobné popisky sousedů, badge, tooltipy, osy grafů, taby, tlačítka, filtry, fotogalerie, LOS, statistiky i export; prohlížeč už také nezmenšuje `<small>`.
- Text sousedů v detailu nodu je nově 12 px Manrope místo 9 px DM Mono a minimální velikosti v Preview 2.0 jsou podložené 12 px.

## 2026-12-27 — Čitelnější popisky grafů v detailu nodu
- Prostředí: produkce i beta
- Build: 20261227-1824-389d80b
- Beta build: 20261227-1823-389d80b

- Nadpisy a souhrny u **Historie užitečnosti** a kompaktních grafů zdraví jsou větší a kontrastnější: nadpisy 13 px Manrope bez uppercase, souhrny 12 px, popisky os 11 px a tooltipy 12 px. Tooltip se u okrajů už neořezává, ale dynamicky se posune dovnitř grafu.
- Vylepšení platí i pro tmavý motiv; při výchozím nastavení „Malé“ je text zhruba o 20–35 % větší než dřív.

## 2026-12-26 — Zelená kolečka observerů
- Prostředí: produkce i beta
- Build: 20261226-1021-33735ca

- Kolečka observerů na mapě mají nově zelený obrys a světle mátovou výplň místo oranžové; přibližní observeři zůstávají čárkovaní a stav (online / stale / offline) je dál v popupu a tooltipu. Stejnou zelenou mají i skupiny observerů a vektorový náhled mapy.

## 2026-12-25 — Limity v grafech zdraví
- Prostředí: produkce i beta
- Build: 20261225-1406-5e02c07

- Náhledové grafy zdraví v detailu nodu nově ukazují referenční čáry a legendu: u baterie hranici varování a kritickou mez podle chemie a počtu článků, u teploty **Bod mrazu** 0 °C a u proudu **Nulový proud** 0 mA.
- Čáry jsou tenké přerušované (1 px) a v tmavém motivu mají vlastní barvy; rozšířený graf je měl už dříve.

## 2026-12-25 — Výpadky komunikace v historii užitečnosti nodu
- Prostředí: produkce i beta
- Build: 20261225-1323-06dbfaa
- Beta build: 20261225-1322-06dbfaa

- Graf **Historie užitečnosti** (14 dní) nově označuje výpadky komunikace: při tichu delším než 24 h se křivka v daném místě přeruší, úsek se oranžově podbarví a tooltip i souhrn ukážou délku výpadku.
- Starší vzorky bez uložené aktivity navazují na nejbližší známou aktivitu; sedmidenní a měsíční průměry se nemění.

## 2026-12-24 — Rychlejší rozpoznání nových hopů
- Prostředí: produkce i beta
- Build: 20261224-1238-49f52d6
- Beta build: 20261224-1237-49f52d6

- Prázdné nebo `no_match` odpovědi resolveru hopů se nově drží v cache jen 60 s (klient je ukládá s TTL 120 s), takže nově přidaný repeater se v trasách rozpozná bez dlouhého čekání. Rozpoznané prefixy se dál kešují standardně.

## 2026-12-20 — Přehlednější panel Statistiky
- Prostředí: produkce i beta
- Build: 20261220-2105-a81c7d7

- Panel Statistiky má jeden souvislý posuvník místo dvou samostatně scrollovaných částí. Přehled sítě, Zdraví sítě, vysvětlení metrik, ovládání i žebříček jsou dostupné v jednom sloupci a nic nevyčnívá mimo panel.
- Statistiky návštěvnosti webu jsou ukotvené ve spodní části panelu, takže jsou vidět bez rolování. Výslovně uvádějí maximum návštěvníků dnes i celkové maximum.

## 2026-12-19 — Odznak Upozornění jen pro hlídané nody
- Prostředí: produkce i beta
- Build: 20261219-1946-21e8291
- Beta build: 20261219-1945-21e8291

- Červený počet u tlačítka **Upozornění** se zobrazuje jen u hlídaných nodů, které vyžadují pozornost. Bez hlídaných nodů odznak zmizí; celý přehled zůstává dostupný po otevření tlačítka.

## 2026-12-19 — Hlídané nody, Upozornění a živá URL
- Prostředí: produkce i beta
- Build: 20261219-1931-3bd7240
- Beta build: 20261219-1930-3bd7240

- V detailu a popupu nodu lze nod označit hvězdičkou jako hlídaný; stav se ukládá v prohlížeči. Přibyl filtr **Jen hlídané nody** na mapě a volba **Pouze hlídané** v seznamu nodů.
- Tlačítko **Upozornění** otevírá přehled nodů vyžadujících pozornost: kritická či nízká baterie, stará telemetrie, brownout nebo neočekávaný restart, výrazný pokles aktivity, dlouhá neaktivita a změna firmware. Hlídané nody jsou nahoře; kliknutím se otevře detail.
- Adresní řádek se průběžně aktualizuje podle aktuálního pohledu: mapa, filtry, podklad, časové okno, režim Mapa aktivity, hledání, vybraný nod či paket a filtr hlídaných nodů. Po obnovení i při navigaci zpět/vpřed se stav obnoví; parametry LOS, galerie a rendereru zůstávají zachované.

## 2026-12-19 — Hledání v lupě
- Prostředí: produkce i beta
- Build: 20261219-1701-25a885f
- Beta build: 20261219-1700-25a885f

- Na desktopu se globální hledání skrývá do tlačítka s lupou vedle loga. Po kliknutí se pole plynule rozvine doprava; Escape, kliknutí mimo nebo volba výsledku ho znovu sbalí. Na mobilu zůstává otevírání přes celou šířku pod lištou.

## 2026-12-19 — Odstranění Link Analytics
- Prostředí: produkce i beta
- Build: 20261219-1648-c7d3bca
- Beta build: 20261219-1647-c7d3bca

- Dialog Link Analytics a tlačítko Spoj u sousedů byly odstraněny jako málo užitečné. Kliknutím na souseda se dál otevře jeho detail; nástroj LOS zůstává dostupný samostatně.

## 2026-12-19 — CzHealth telemetrie v detailu nodu
- Prostředí: produkce i beta
- Build: 20261219-1422-fe7392b
- Beta build: 20261219-1421-fe7392b

- Detail nodu s CzHealth telemetrií nabízí odkaz přímo na jeho profil v CzHealth. Novinku označí zelená tečka na odkazu a na tlačítku **Otevřít detail**; po prvním použití se skryje a volba se uloží v prohlížeči.

## 2026-12-18 — Mobilní vyhledávání
- Prostředí: produkce i beta
- Build: 20261218-0902-5166bb4

- Mobilní vyhledávání se otevírá klepnutím na lupu a využívá celou šířku mapy. Po výběru výsledku nebo klepnutí mimo hledání se opět sbalí.

## 2026-12-18 — Načítání mapy ve WebKitu
- Prostředí: produkce i beta
- Build: 20261218-0851-2ba696b

- Při prvním otevření na iPhonu se při pomalejším načítání stylů mohlo zobrazit jen ovládání bez mapy. Mapa má nyní určenou polohu už v HTML.

## 2026-12-18 — Základní mapa a mobilní menu
- Prostředí: produkce i beta
- Build: 20261218-0818-912cbe0

- Při prvním otevření se načte Základní mapa (OpenStreetMap). Uložený výběr podkladu zůstane zachovaný.
- Na telefonu se menu otevírá přímo pod logem. V záhlaví menu zůstávají dostupné přepínače motivu a jazyka i odkaz na MeshCore.cz.
- Mobilní panely nechávají místo pro údaje o autorech mapy i při zalomení na více řádků. Export je vedle Pokrytí.

## 2026-12-17 — Předvolby v panelu Čas
- Prostředí: produkce i beta
- Build: 20261217-1930-6acc54f

- V panelu Čas zůstávají Živě, 15 min, 1 h, 6 h a 24 h. Staré odkazy na vlastní období bez předvolby nově otevřou živou mapu. Při exportu lze dál zadat vlastní období.

## 2026-12-17 — MeshCore LiveMap 2.1.1
- Prostředí: produkce i beta
- Build: 20261217-1911-8860b3f

- Zimní mapa při posunu vynechává prolínání popisků a vykresluje menší plochu kolem okrajů. Reliéf i vrstevnice zůstávají dostupné.
- V tmavém režimu Zimní mapy mají názvy obcí světlé písmo s tmavým obrysem. V produkci jsou menší, mírně tmavší a zachovávají přirozený zápis názvů. Názvy vodních ploch jsou světle modré.
- V produkci se na Zimní mapě při přiblížení postupně objevují názvy menších měst, vesnic a osad. Platí pro světlý i tmavý režim.
- Animované trasy se překreslují jen v oblasti změn a jejich aktualizace se slučují s příchodem nových paketů.

## 2026-12-17 — MeshCore LiveMap 2.1
- Prostředí: produkce i beta
- Build: 20261217-1830-1f9c0df

- Na zařízeních bez WebGL2 se načte náhradní podklad. Dočasný výpadek Zimní mapy už nepřepíše uloženou volbu.
- Mapa aktivity upřednostňuje nejpoužívanější spoje a průběžně obnovuje data. SNR jednotlivých spojů vychází pouze z měření TRACE.
- Zdraví sítě zohledňuje začátek dostupného archivu. Přehledy a reporty se počítají na pozadí.
- Porovnání období sleduje obnovu mapy a nezapočítává hraniční paket dvakrát. Export respektuje vybrané velikosti hashe a upozorní na omezený rozsah dat.

## 2026-12-17 — MeshCore LiveMap 2.0 v produkci
- Prostředí: produkce i beta
- Build: 20261217-1430-ecfc1aa

- Beta build tohoto vydání je `20261217-1431-ecfc1aa`; MeshCore LiveMap 2.0 je od dnešního dne výchozí rozhraní v produkci i na betě. V Nastavení lze kdykoli přepnout zpět na Původní rozhraní (nebo jednorázově `?preview=0`), volba se ukládá a starší `meshcore*` klíče zůstávají zachované.
- Výchozím mapovým podkladem je Zimní mapa se stínovaným reliéfem, vrstevnicemi a popisky výšek; starší automaticky uložené OSM se převede na Zimní mapu, dokud uživatel podklad ručně nezmění.
- Součástí produkčního vydání jsou analytické panely Přehled sítě, Zdraví sítě, aktivita nodu, Link Analytics, Mapa aktivity (Provoz / Nody / Observeři / Spoje / SNR / Telemetrie / Růst sítě), přehrávání historie a porovnání oken, Export a Síťový report CSV/JSON, tmavý motiv a mobilní 2.0.
- Observery jsou ve výchozím stavu zapnuté jako stejně velká oranžová poloprůhledná kolečka pod nody; přibližní observeři mají jen čárkované kolečko a skupiny bez číselného markeru. Maximální rádius Pokrytí terénu je 200 km a detail nodu v 2.0 správně scrolluje.
- Všechna existující produkční data, fotky, uživatelské popisy a komentáře zůstaly zachované; podrobnosti o záloze a ověření jsou v [RELEASE-2.0.md](RELEASE-2.0.md).

## 2026-12-17 — Pokrytí terénu až do 200 km
- Prostředí: beta
- Build: 20261217-1421-168609f

- Maximální rádius výpočtu pokrytí terénu se zvýšil ze 100 na 200 km; výchozí hodnota zůstává 100 km.

## 2026-12-17 — Bez velké oranžové plochy přibližných observerů
- Prostředí: beta
- Build: 20261217-1409-de016b9

- Přibližní observeři už nekreslí velký oranžový kruh přes okolí letiště; zůstává jen malé oranžové kolečko s čárkovaným obrysem a informace o přibližné poloze v popupu.

## 2026-12-17 — Skupiny observerů jako oranžové kolečko bez čísla
- Prostředí: beta
- Build: 20261217-1406-03f11b0

- Více observerů na stejném místě se zobrazuje stejné oranžové poloprůhledné kolečko jako jednotlivý observer, bez velkého čísla a bez markeru nad nody. Počet a seznam observerů zůstávají v tooltipu a popupu po kliknutí.

## 2026-12-17 — Oprava scrollování detailu nodu v Preview
- Prostředí: beta
- Build: 20261217-1403-1adb200

- Ukotvený detail nodu v Preview 2.0 se přizpůsobí výšce okna a jeho panely jdou rolovat kolečkem i posuvníkem. Dřív dialog přetékal mimo obrazovku a spodní část nešla zobrazit.

## 2026-12-17 — Observery jako oranžové kolečko pod nody
- Prostředí: beta
- Build: 20261217-1353-56be618

- Observery se zobrazují ve výchozím stavu spolu s nody. Všechny mají oranžové poloprůhledné kolečko stejného průměru s tenkým obrysem; přesný observer je v samostatné vrstvě pod markerem nodu, přibližný zůstává čárkovaný. Stav observeru je dál v popupu a tooltipu.

## 2026-12-17 — Větší písmo panelu Statistiky
- Prostředí: beta
- Build: 20261217-1353-56be618

- Panel Statistiky má větší písmo v Přehledu sítě, Zdraví sítě, ovládání i seznamu metrik a je širší na desktopu i mobilu.

## 2026-12-17 — Tmavý režim a zimní mapa
- Prostředí: beta
- Build: 20261217-1322-dbcdf1a

- Tmavý režim dostal tmavé pozadí mapy před načtením i bez WebGL, kontrastnější sekce Zdraví sítě a nová verze ovládacích prvků přehrávání používá SVG ikony místo nečitelných znaků.
- Ověřena čitelnost nových částí Preview, Exportu, přehrávání, Mapy aktivity a Zimní mapy včetně reliéfu, vrstevnic a popisků výšek v tmavém motivu.

## 2026-12-17 — Mapa aktivity: spoje, SNR, telemetrie a růst sítě
- Prostředí: beta
- Build: 20261217-1322-dbcdf1a

- Mapa aktivity má nové režimy: Spoje (hustota spojů za 24 h z `/api/network-health`), SNR (spojů obarvené podle průměrného SNR), Telemetrie (nody s baterií nebo teplotou) a Růst sítě (nody podle data prvního zachycení).
- Dosavadní režimy Provoz, Nody a Observeři zůstávají beze změny; nové režimy respektují tmavý i světlý motiv a jejich poznámka ukazuje počet zobrazených spojů nebo nodů.

## 2026-12-17 — Odebrání podkladu VersaTiles
- Prostředí: beta
- Build: 20261217-1322-dbcdf1a

- Z nabídky mapových podkladů byla odebrána VersaTiles. Zůstávají OpenStreetMap, OSM Vector (OpenFreeMap), Zimní mapa, OpenTopoMap a Satelitní. Starší uložená volba VersaTiles se bezpečně přepne na výchozí podklad a z CSP byly odstraněny domény VersaTiles.

## 2026-12-17 — Exporty a reporty podle rozsahu a filtrů
- Prostředí: beta
- Build: 20261217-1322-dbcdf1a

- Preview 2.0 na betě zobrazuje Export s volbou časového rozsahu (aktuální okno mapy, 1 h, 24 h, 7 dní, 30 dní nebo vlastní rozsah) a filtry role nodu, typů paketů, velikosti hashe a hledání.
- Přibyl Síťový report (CSV/JSON) s popisem okna, filtrů, výpočtu, souhrnem, spoji, výpadky a neobvyklými změnami. Trasy lze exportovat i z jiného archivního rozsahu, než je právě zobrazené okno mapy.
- Nová volba Exportu má zelenou tečku novinky; v klasickém rozhraní zůstává skrytá.

## 2026-12-17 — Network Health
- Prostředí: beta
- Build: 20261217-1322-dbcdf1a

- Panel Statistiky nově obsahuje Zdraví sítě za 24 h: průměrnou spojitost spojů, nejméně stabilní spoje, nejdelší výpadky a neobvyklé změny SNR nebo aktivity mezi polovinami okna.
- Výpočet je doložený přímo v panelu: spojitost = pozorované úseky / všechny úseky, výpadek = chybějící úseky mezi pozorováními nebo do konce okna, neobvyklá změna = posun průměru SNR ≥ 6 dB nebo změna aktivity ≥ 2×. Backend agreguje archiv přes `/api/network-health`.

## 2026-12-17 — Observery ve výchozím zobrazení
- Prostředí: beta
- Build: 20261217-1322-dbcdf1a

- Vrstva Observer je nyní na mapě zapnutá ve výchozím stavu, takže dostupné observery včetně oranžových přibližných oblastí podle IATA jsou vidět hned po načtení. Přepínačem ji lze dál skrýt a odkazy s `observers=0` respektují vypnutou volbu.

## 2026-12-17 — Přehrávání historie
- Prostředí: beta
- Build: 20261217-0837-ef0b2ac

- V Preview 2.0 lze u archivního okna přehrát historii po časových úsecích: přehrát a pauza, krok vpřed a vzad, volitelná rychlost 1×–8×, posuvník času a návrat na celé okno.
- Přehrávání načítá archiv průběžně po úsecích, ukazuje doložená data a odvozené polohy z aktuálního seznamu nodů a upozorní na chybějící či zkrácená data. Nejednoznačné a chybějící hopy zůstávají jako mezery.
- Tlačítko Porovnat zobrazí vybrané okno proti předchozímu stejně dlouhému oknu (pakety, unikátní pakety, observeři, průměrné SNR a hopy). Backend `/api/network-overview` nově přijímá i zlomkové hodiny pro krátká okna.

## 2026-12-17 — Mapy aktivity
- Prostředí: beta
- Build: 20261217-0816-1f30212
- Do panelu vrstev na betě přibyla volba Mapa aktivity pro překryv mapy: Provoz (relay provoz za 24 h), Nody (relay + adverty za 24 h) a Observeři (pakety/h podle dostupných dat).

## 2026-12-17 — Link Analytics a historie SNR
- Prostředí: beta
- Build: 20261217-0753-c1b6feb
- V detailu nodu u každého souseda přibylo tlačítko Spoj s analytikou za 24 h / 7 / 30 dní: počet pozorování a směr, unikátní pakety, vzdálenost, poslední čas, medián a rozptyl SNR, počet vzorků a tlačítko Profil a LOS.

## 2026-12-17 — Aktivita nodu v archivu
- Prostředí: beta
- Build: 20261217-0742-eb8d36a
- Detail nodu v záložce Síť nově ukazuje vlastní aktivitu v archivu za 24 h / 7 dní / 30 dní: výskyty v trasách, unikátní pakety, observery, adverty a průměrné SNR. U delšího okna ukáže, od kdy archiv data pokrývá.

## 2026-12-17 — Přehled sítě
- Prostředí: beta
- Build: 20261217-0726-c58b662
- Panel Statistiky nově obsahuje Přehled sítě za 24 h: aktivní nody a repeatery, observery online, počty a typy paketů, SNR, počet hopů a dostupnost zdrojů. Data agreguje backend přímo v SQLite.

## 2026-12-17 — Časový rozsah a uložená volba v Preview 2.0
- Prostředí: beta
- Build: 20261217-0657-b1996af

- Preview umožňuje zobrazit vlastní časové období a sdílet jej odkazem. Aktivita rozlišuje živé a archivní trasy.
- Stupnice písma v Preview má dosavadní menší velikost označenou jako normální. Původní volba velikosti zůstává zachována.
- 2.0 Preview lze na betě uložit jako volbu v Nastavení; platí jen v beta prostředí a produkce ji ignoruje. Tlačítko „Zpět na výchozí rozhraní“ nebo `?preview=0` vrátí klasické rozhraní bez změny sdílených voleb.

## 2026-12-16 — Ovládání v Preview 2.0
- Prostředí: beta
- Build: 20261216-2241-addeba7

- Preview má logo MeshCore CZ s plovoucím hledáním vlevo a stav připojení s nastavením vpravo. Klepnutí na stav ukáže podrobnosti a stáří posledního paketu.
- Motiv, přepínač jazyka a odkaz na MeshCore.cz jsou přímo na mapě. Na mobilu tvoří malou skupinu pod hlavní řadou.
- Nody, Aktivita, Statistiky a další nástroje jsou v hlavním panelu se sbalitelnými vrstvami. Panel se otevírá kliknutím na logo.
- Hledání zachová dotaz po výběru výsledku. Po zavření detailu nodu se znovu ukáže seznam se stejnými filtry.

## 2026-12-16 — Mobilní Preview 2.0
- Prostředí: beta
- Build: 20261216-2146-3543793

- Preview má na mobilu posuvnou spodní navigaci, hledání nahoře a vysouvací panely pro vrstvy, nody, aktivitu a detaily.
- Preview sjednocuje velikosti písma, zvětšuje drobné popisky a zvýrazňuje vybrané panely a režimy ve světlém i tmavém motivu.

## 2026-12-16 — Aktivita v Preview 2.0
- Prostředí: beta
- Build: 20261216-2110-0b1458d

- Aktivita má vlastní pravý panel s volbami Trasy na mapě, Historie a Kanály. Při výběru paketu přenechá prostor jeho detailu.

## 2026-12-16 — Seznam nodů v Preview 2.0
- Prostředí: beta
- Build: 20261216-2102-189a024

- Desktopové Preview nabízí postranní seznam nodů s hledáním, sbalitelnými filtry a volitelnou úplnou tabulkou. Mapa je při otevřeném panelu dál ovladatelná.

## 2026-12-16 — První kostra 2.0 Preview
- Prostředí: beta
- Build: 20261216-1807-b5560d8
- Na betě je volitelný náhled nového rozvržení `?preview=2`: horní lišta s hledáním a stavem, levá navigační kolejnice s nástroji a přepínačem Vrstvy, časové okno Živě / 15 min / 1 h / 6 h / 24 h v panelu, sbalitelné sekce Podklad mapy / Nody a zdraví / Trasy a provoz / Legenda a stav a ukotvený pravý kontextový panel pro detail nodu, trasy i paketu. Výchozí rozhraní zůstává beze změny; preview je zatím jen na desktopu.

## 2026-12-16 — Výškové popisky vrstevnic
- Prostředí: beta
- Build: 20261216-1629-fa87965
- Zimní mapa zobrazuje na hlavních vrstevnicích popisky nadmořské výšky (např. `1200 m`). Stínování a vrstevnice se nově kreslí nad fill vrstvami podkladu, takže jsou lépe vidět.

## 2026-12-16 — Pohyblivé čárkování MapLibre preview
- Prostředí: beta
- Build: 20261216-1520-3e132bf
- Volitelný MapLibre renderer tras (`?routeRenderer=maplibre`) kreslí pohyblivé čárkování živých tras stejnou rychlostí jako výchozí Leaflet Canvas. Archivní trasy zůstávají statické. Výchozí renderer zůstává Leaflet Canvas; MapLibre preview je experiment dostupný na betě.

## 2026-12-16 — Samostatné vrstvy Zimní mapy
- Prostředí: beta
- Build: 20261216-1155-1cbebab
- Zimní mapa má samostatné přepínače Stínování a Vrstevnice. Volby se pamatují; obě vypnuté dávají odlehčenou variantu bez výškových vrstev.

## 2026-12-16 — Zimní mapa
- Prostředí: beta
- Build: 20261216-0654-0ba5ceb
- V nabídce podkladů je volitelný vektorový styl se studenější paletou, stínováním reliéfu a vrstevnicemi.

## 2026-12-15 — Přepočet přímé viditelnosti
- Prostředí: beta
- Build: 20261215-0838-94fec64
- Po změně polohy A nebo B zmizí stará čára i výškový profil. Při rychlém výběru se přepočítá poslední dvojice bodů.
- Při dočasném omezení výškových dat do dvou minut mapa nabídne informaci o automatickém opakování výpočtu.

## 2026-12-15 — Živé trasy a rozepsané komentáře
- Prostředí: beta
- Build: 20261215-0820-ba5e0d4
- Mapa slučuje dotazy na společné mezihopy při příjmu více živých paketů.
- Pozdní odpověď po odeslání komentáře už nesmaže další rozepsaný komentář. Při načítání údajů o nodu zůstane zachovaný i rozepsaný popis.

## 2026-12-13 — Trasy respektují přesun nodu
- Prostředí: produkce i beta
- Build: 20261213-1559-e9d2a52
- Beta build: 20261213-1558-e9d2a52
- Po přesunu nodu se jeho body v existujících trasách přepočítají a trasy se překreslí. Nové trasy používají aktuální polohu i pro mezihopy.

## 2026-12-13 — Stabilní poloha nodů
- Prostředí: produkce i beta
- Build: 20261213-1549-28674e2
- Živý advert posune nod okamžitě a starší cache už polohu nevrací zpět. Historické snapshoty nemohou přepsat známou polohu.

## 2026-12-13 — Pořadí překrývajících se značek
- Prostředí: produkce i beta
- Build: 20261213-1415-64905d5
- Beta build: 20261213-1414-64905d5
- Při překryvu jsou červené značky (top) nad oranžovými a ostatními. Stejné pořadí má i seznam nodů na jednom místě.

## 2026-12-13 — Žebříčky změn užitečnosti bez čerstvých nodů
- Prostředí: produkce i beta
- Build: 20261213-1349-eaefd30
- Beta build: 20261213-1348-eaefd30
- Do top 10 nárůstu a poklesu se nezahrnují nody s výchozí užitečností pod 1 %. Nově zapnuté repeatery tak nepřebíjejí skutečné změny.

## 2026-12-13 — Filtr nodů podle krajů
- Prostředí: produkce i beta
- Build: 20261213-0913-113b7bd
- Beta build: 20261213-0906-b1d7fbf
- V přehledu nodů lze vybrat jeden ze 14 krajů. Zařazení vychází z polohy nodu; nody bez polohy nebo mimo Česko se při výběru kraje nezobrazí.

## 2026-12-13 — Statistiky dostupné i po restartu
- Prostředí: produkce i beta
- Build: 20261213-0859-8cd1948
- Beta build: 20261213-0858-8cd1948
- Žebříček změn užitečnosti se po restartu načte z uložených dat, takže není dočasně nedostupný. Neúspěšný sběr nodů se zkouší znovu dřív než za obvyklých 15 minut.

## 2026-12-12 — Rychlejší načítání nodů
- Prostředí: produkce i beta
- Build: 20261212-2204-7189623
- Beta build: 20261212-2158-27ae02f
- Mapa dostává přehled nodů s metrikami a telemetrií připravený na pozadí. Při chybě aktualizace zůstane dostupný poslední platný přehled s označením zastaralých dat.

## 2026-12-12 — Sjednocení bety s produkcí
- Prostředí: beta
- Build: 20261212-2149-c895623
- Beta má nyní stejné rozložení panelů, nastavení témat a funkce jako produkční mapa. Experimentální kompaktní panel a filtr firmwaru byly z bety odstraněny.

## 2026-12-12 — Aktualizace rozhraní bez zastavení mapy
- Prostředí: produkce i beta
- Build: 20261212-2122-79f34ed
- Beta build: 20261212-2117-d5f9e21
- Při změnách samotného rozhraní zůstává server i příjem živých paketů v provozu. Otevřená mapa se po zjištění nové verze automaticky obnoví.

## 2026-11-28 — Plynulejší mapa a spolehlivější příjem paketů
- Prostředí: produkce i beta
- Build: 20261128-1057-567ee90
- Beta build: 20261128-1055-c07e658
- Příjem MQTT a zápisy do archivu tras běží v samostatném procesu. Živé pakety i archivní dávky zapisuje stejný proces, aby se zápisy navzájem neblokovaly.
- Sběr metrik a výpočet počtů paketů běží mimo webový proces. Odpověď s přehledem nodů se krátce ukládá do cache.
- Rozpoznávání hopů ukládá výsledky po jednotlivých prefixech. Chybějící prefixy se dohledávají souběžně po dávkách.

## 2026-11-22 — Přehled uzlů
- Prostředí: beta
- Build: 20261122-0933-90eb3d4
- Nový přehled uzlů s hledáním, filtrem rolí, řazením a přepínačem neaktivních uzlů.
- Tabulka ukazuje dostupnou polohu, aktivitu, relay provoz, hardware, firmware a telemetrii; kliknutím se otevře detail nodu.

## 2026-11-22 — Jednodušší levý panel a dialog Nastavení
- Prostředí: beta
- Build: 20261122-0811-9636069
- Levý panel obsahuje stav, hledání, filtry, časové okno a hlavní akce.
- Přepínače zobrazení, Companion TRACE, legenda a informace o aplikaci jsou v hlavním panelu v rozbalovacích skupinách.
- V dialogu Nastavení zůstává podklad mapy, zobrazení tras a velikost písma.
- Všechny filtry nodů a tras jsou na jednom místě v panelu Filtry.
- Nastavení otevírá tlačítko v záhlaví panelu.

## 2026-11-22 — Přehlednější detail nodu a delší historie
- Prostředí: produkce i beta
- Build: 20261122-0705-33d0fe9
- Beta build: 20261122-0659-1c08265
- Horní lišta detailu nodu se na mobilu už nezmenšuje a nepřekrývá.
- Tlačítko „Napsat správci soukromě“ je na mobilu pod titulem na samostatném řádku.
- Historie užitečnosti nově zobrazuje výchozích 14 dní.
- Beta obsahuje panel Filtry s filtrem firmwaru, telemetrie a přehledem aktivních filtrů.

## 2026-11-20 — Telemetrie z CzHealth-Hubu
- Prostředí: produkce i beta
- Build: 20261120-1126-3be352c
- Beta build: 20261120-1103-56026cd
- Telemetrie repeaterů se nově načítá z CzHealth-Hubu do vlastní databáze mapy.
- Detail nodu nabízí firmware, desku, dobu běhu, důvod startu a vypnutí a regiony.
- Grafy nově zobrazují i proud a vlhkost, pokud je repeater posílá.
- Nody s novějšími statistikami mají sekci Provoz; starší firmware zobrazuje jen dostupné údaje.

## 2026-11-19 — Skutečný trace přes připojený companion
- Prostředí: produkce i beta
- Build: 20261119-2050-b24b575
- Beta build: 20261119-2048-b24b575
- Companion lze připojit přes Bluetooth nebo USB/Serial.
- Uživatel nakliká repeaterové hopy v pořadí a až tlačítkem odešle skutečný TRACE paket.
- Hopy lze přeuspořádat, automaticky doplnit zpáteční cestu a zobrazit jejich pořadí na mapě.
- Výsledek a SNR se zobrazí v panelu i trase na mapě; používají se dvoubajtové prefixy a kontrolují se známé kolize.
- Panel Companionu má větší písmo a přehlednější ovládací prvky.
- Mapa umí navrhnout cestu podle pozorovaných tras a nabídnout další variantu; první repeater lze uložit pro další použití.
- Naměřené SNR se zobrazuje barevně u jednotlivých hopů a písmo v ovládacím panelu je sjednocené.

## 2026-11-17 — Plynulejší úsporná animace tras
- Prostředí: produkce i beta
- Build: 20261117-0827-7e31d9d
- Beta build: 20261117-0825-7e31d9d
- Od 120 vykreslených tras se animace nově zpomalí na 7 FPS místo 5 FPS.

## 2026-11-17 — QR profil repeateru a soukromý vzkaz správci
- Prostředí: produkce i beta
- Build: 20261117-1034-84904bf
- Beta build: 20261117-0820-71b30b3
- U nodu lze zobrazit a stáhnout PNG s QR odkazem na profil.
- Profil nabízí soukromý vzkaz správci s automatickým kontextem nodu; veřejné zveřejnění je pro tento formulář vypnuté.

## 2026-11-17 — Nižší práh pro úspornou animaci tras
- Prostředí: produkce i beta
- Build: 20261117-0807-7b04f78
- Beta build: 20261117-0804-2e65962
- Přechod z 10 na 5 FPS se nově aktivuje od 120 vykreslených tras místo 175.

## 2026-11-17 — Adaptivní FPS animace tras
- Prostředí: produkce i beta
- Build: 20261117-0801-e4e022e
- Beta build: 20261117-0751-8983503
- Při méně než 175 vykreslených trasách zůstává animace na 10 FPS; při vyšším zatížení klesne na 5 FPS.
- Trasy zůstávají viditelné, snižuje se jen frekvence jejich animovaného překreslování.

## 2026-11-17 — Obnova filtrů po probuzení mapy
- Prostředí: produkce i beta
- Build: 20261117-0725-6521df5
- Beta build: 20261117-0723-fdbdddb
- Po návratu z uspání mapy se znovu aplikuje stav filtrů a viditelnost vrstev.
- Při aktivním „Jen nody s telemetrií“ se trasy po probuzení znovu skryjí.

## 2026-11-14 — Vektorové podklady OSM Vector a VersaTiles
- Prostředí: produkce i beta
- Build: 20261114-1709-508b292
- Přibyly podklady **OSM Vector** (OpenFreeMap) a **VersaTiles**.
- MapLibre GL se načítá lazy až při prvním výběru vektorového podkladu.
- Vektorové podklady se přepínají i podle světlého/tmavého tématu.
- Stávající rastrové podklady OpenStreetMap, OpenTopoMap a satelit zůstávají.
- Doplněna atribuce OpenFreeMap, OpenMapTiles, VersaTiles a úprava CSP.

## 2026-11-13 — Mazání uživatelského info majitelem
- Prostředí: produkce i beta
- Build: 20261113-1859-379233b
- V dialogu uživatelského info je tlačítko **Smazat info**.
- Info může smazat majitel pomocí tokenu nebo správného hesla.
- Správce může info smazat i nadále v administraci.
- Cizí uživatel bez tokenu a hesla dostane odmítnutí; delete se neukládá jako čekající návrh.

## 2026-11-13 — Vlastnictví uživatelského info
- Prostředí: produkce i beta
- Build: 20261113-1850-f311deb
- První text se zveřejní ihned a prohlížeč dostane token vlastníka.
- Heslo je nepovinné; token nebo správné heslo umožní zveřejnit další změnu ihned.
- Bez platného tokenu a bez správného hesla se změna uloží jako návrh ke schválení správcem.
- Schválení návrhu zachová vlastníka a jeho heslo.
- Token se ukládá pouze v prohlížeči; po jeho ztrátě je potřeba heslo nebo schválení správcem.

## 2026-11-13 — Čas vzorku health
- Prostředí: produkce i beta
- Build: 20261113-1705-1f2c751
- U telemetrie je vidět čas posledního přijatého health vzorku.
- Čas je v tooltipu nodu, v health badge na mapě a v detailu nodu.

## 2026-11-13 — Menší písmo na 15 px
- Prostředí: produkce i beta
- Build: 20261113-1603-472b2a8
- Volba **Menší** má základní velikost přesně **15 px** (měřítko 0,9375).

## 2026-11-13 — Oprava animace tras
- Prostředí: produkce i beta
- Build: 20261113-1559-d6dc216
- Respektování `prefers-reduced-motion` už automaticky nevypíná animaci tras.
- O animaci rozhoduje přepínač **Animovat trasy**; ostatní animace a zoom mapy zůstávají při omezení pohybu vypnuté.

## 2026-11-13 — Menší písmo o 1 px větší
- Prostředí: produkce i beta
- Build: 20261113-1547-024d84e
- Volba **Menší** má nyní měřítko 0,97 místo 0,91.
- Základní písmo je 15,52 px místo 14,56 px, tedy přibližně o 1 px větší.

## 2026-11-13 — Hodnota na mapě ve výchozím stavu zapnutá
- Prostředí: produkce i beta
- Build: 20261113-1542-727bd05
- Volba **Hodnota na mapě** je ve výchozím stavu zapnutá.
- Pokud ji uživatel ručně vypne, volba se uloží a zůstane vypnutá.

## 2026-11-13 — Teplota pod 0 °C modře (beta)
- Prostředí: beta
- Build: 20261113-1538-276dca3
- Hodnoty teploty pod **0 °C** jsou na mapě modré.
- Hodnoty nad **40 °C** a nízká/kritická baterie zůstávají červené.
- Běžné/OK hodnoty zůstávají ve výchozí barvě.

## 2026-11-13 — Trend sítě, barvy hodnot a přístupnost
- Prostředí: produkce i beta
- Build: 20261113-1535-b538da9
- Statistiky nově obsahují trend počtu nodů a observerů za 7 dní.
- Hodnoty teploty a napětí na mapě jsou trvale barevně odlišené: běžné/OK hodnoty zůstávají černé, problémové jsou červené (nízká/kritická baterie, teplota pod 0 °C nebo nad 40 °C).
- Větší touch targety na mobilu a swipe mezi taby detailu nodu.
- Focus stavy, `aria-label` u ikonových tlačítek a respektování `prefers-reduced-motion`.

## 2026-11-13 — Odkaz na GitHub v patičce mapy
- Prostředí: produkce i beta
- Build: 20261113-1018-d65f45e
- V patičce mapy přibyl odkaz **GitHub** na veřejný repozitář projektu.
- Odkaz se otevírá v nové kartě a má český i anglický tooltip.

## 2026-11-12 — Bez problikávání hodnot na mapě
- Prostředí: produkce i beta
- Build: 20261112-1159-61b2f68
- Mapové popisky se už zbytečně nemažou a nevytvářejí při každé obnově stavu nodů.
- Obnova popisků proběhne jen při změně hodnot, filtrů, zoomu, velikosti mapy nebo písma.
- Ověřeno 65 sekund bez zásahu: **0 zbytečných překreslení popisků**.
- Změna filtru i velikosti písma popisky správně obnoví.

## 2026-11-12 — Tučnější hodnoty teplot a napětí na mapě
- Prostředí: produkce i beta
- Build: 20261112-1159-61b2f68
- Hodnoty teploty a napětí přímo na mapě používají váhu **Manrope 800** místo 700.
- Písmo 800 je nyní skutečně načtené, ne syntetizované.
- Ostatní texty zůstávají beze změny.

## 2026-11-12 — Filtr `< Baterie OK`
- Prostředí: produkce i beta
- Build: 20261112-0844-41b3a46
- Ve filtru stavu telemetrie přibyla volba **`< Baterie OK`**.
- Zobrazí pouze nody s **nízkou** nebo **kritickou** baterií.
- Nezahrnuje plnou, OK, stará data ani neznámý stav baterie.

## 2026-11-12 — Kompaktnější hodnoty telemetrie na mapě
- Prostředí: produkce i beta
- Build: 20261112-0844-41b3a46
- Překrývající se hodnoty teploty a napětí se už neskládají do vysokého sloupce.
- Popisky se rozmisťují do kompaktní mřížky maximálně **4 řad**; podle potřeby se posunou i vlevo nebo vpravo.
- Mezera mezi popisky je 2 px, takže řady na sebe těsně navazují.
- Při extrémním počtu nodů na jednom místě se přebytečné popisky skryjí, aby mapa zůstala čitelná.

## 2026-11-12 — Výchozí metrika statistik: Užitečnost
- Prostředí: produkce i beta
- Build: 20261112-0830-6b56860
- V rozbalovacím seznamu metrik statistik je **Užitečnost** nyní první a výchozí volbou.
- Po otevření statistik se rovnou zobrazí žebříček podle užitečnosti za zvolené období.
- Ostatní metriky zůstávají dostupné ve stejném pořadí za ní.

## 2026-11-12 — Nepřekrývající se hodnoty telemetrie
- Prostředí: produkce i beta
- Build: 20261112-0801-28c4a93
- Pokud se na mapě překrývají hodnoty teploty nebo napětí u blízkých nodů, další popisky se posunou svisle nad sebe.
- Rozložení se přepočítá po pohybu a zoomu mapy, změně velikosti písma i změně rozměru okna.
- Ošetřeno je až 8 úrovní; při velkém počtu nodů na stejném místě zůstává omezení.

## 2026-11-11 — Galerie fotek se obnovuje automaticky
- Prostředí: produkce i beta
- Build: 20261111-1931-d2edf1c
- Otevření galerie vždy načte aktuální seznam fotek, ne pouze 60s cache.
- Pokud je galerie otevřená, obnovuje se každých 30 sekund; nová fotka se objeví bez F5.
- Po vlastním uploadu se otevřená galerie obnoví okamžitě.
- Při obnovení zůstává zachované hledání i pozice scrollování.

## 2026-11-11 — Popisek telemetrie v3/v4
- Prostředí: produkce i beta
- Build: 20261111-1439-cdefdcf
- Popisek filtru už neuvádí jen `CzHealth v3`, ale **`CzHealth v3/v4`**.
- Odpovídá současnému stavu po nasazení RC9.

## 2026-11-11 — Plná baterie zeleně v tooltipu a na mapě
- Prostředí: produkce i beta
- Build: 20261111-1434-97ab436
- Doplněna barva pro stav `full` u ikony baterie v tooltipu a v malém health badge na mapě.
- Ikona už u plné baterie nezůstává šedá; používá stejnou zelenou jako hlavička nodu.
- Ověřeno na `Hladke Zivotice`: 4,28 V, stav `full`, zelená `rgb(7, 142, 98)`.

## 2026-11-11 — LTO Vlastik: stav z BMS
- Prostředí: produkce i beta
- Build: 20261111-1424-d80e22a
- U typu `lto-vlastik` se při zdroji **BMS** vyhodnocují úrovně LTO baterie.
- Při záložním zdroji **ADC/INA** se stav baterie nadále nehodnotí, protože napětí může být výstup měniče.
- `naion-vlastik` zůstává bez hodnocení stavu, protože pro Na-ion nejsou definované úrovně.
- Ověřeno: `staralisen.meshcore.cz` 2,577 V, 1S, BMS → `ok`; `Lp00.meshcore.cz` 2,535 V, 1S, BMS → `ok`.

## 2026-11-11 — LOS: výchozí výška antény 2 m
- Prostředí: produkce i beta
- Build: 20261111-1228-03a70dd
- V nástroji **Přímá viditelnost (LOS)** mají oba body výchozí výšku antény **2 m**.
- Platí pro otevření nástroje i pro sdílené odkazy bez explicitně zadané výšky.

## 2026-11-10 — Tučné hodnoty telemetrie na mapě
- Prostředí: produkce i beta
- Build: 20261110-1931-c63fc8e
- Hodnoty teploty a napětí na mapě používají skutečně tučné písmo **Manrope 700**.
- Původní DM Mono nemá načtenou váhu 700 a se zapnutým `font-synthesis: none` se tučně nezobrazovalo.
- Číslice zůstávají zarovnané tabulkovými šířkami.

## 2026-11-10 — Velikost písma pro všechny texty
- Prostředí: produkce i beta
- Build: 20261110-1922-212880b
- Volba velikosti písma nyní škáluje **všechny texty** v UI, panelech, popupech, dialozích, tooltipech i mapových labelech.
- Místo pevných výjimek používá společný koeficient; změna se aplikuje i na nově přidané prvky.
- Přidány dva stavy: **Nejmenší** a **Největší**. Stupnice je nyní: Nejmenší, Menší, Normální, Větší, Největší.
- Rozdíly mezi stavy jsou výraznější; Normální odpovídá základu.
- Hodnota telemetrie na mapě má při Normální velikosti **15 px**; při ostatních stavech se škáluje s celým UI.
- Ověřeno na HUD, filtrech, popupu nodu, mapových hodnotách a ovládacích prvcích.

## 2026-11-10 — Hodnota telemetrie přímo na mapě
- Prostředí: produkce i beta
- Build: 20261110-1904-7bb74b8
- V režimu **Jen nody s telemetrií** přibyla volba **Hodnota na mapě** s výběrem **Teplotu / Napětí**.
- Zobrazuje se vždy jen jedna hodnota, písmem 16 px, bez bílého pozadí a nad bodem nodu, aby ji nezakrývala ikona baterie.
- Pokud zvolená hodnota u nodu chybí, použije se druhá dostupná; název nodu se nezobrazuje.

## 2026-11-10 — Filtr Stará data bez neznámého stavu
- Prostředí: produkce i beta
- Build: 20261110-1836-ea1b9fd
- Filtr **Stará data** nyní zobrazuje pouze skutečně zastaralá health data.
- Nody s čerstvými daty a nevyhodnoceným stavem baterie (např. Vlastik BMS, kde se stav záměrně nehodnotí) se už pod tímto filtrem nezobrazují.
- Diagnostika: `e22p Kostelec - TK` zůstává skutečně stale — poslední health je z 8. 11. 2026 16:29, poslední advert z 8. 11. 2026 19:23.

## 2026-11-10 — Auto baterie jako Li-ion
- Prostředí: produkce i beta
- Build: 20261110-1819-682de8a
- Pokud zdravotní zpráva uvádí typ baterie `auto`, úrovně nabití a symbol baterie se počítají jako pro **Li-ion**.
- V datech zůstává původní typ `auto`; mění se pouze vyhodnocení stavu baterie.
- Ověřeno na produkci i betě: `Hermanice` 3,983 V → `ok`, `rip4.meshcore.cz` 4,096 V → `full`, `sonne.meshcore.cz` 3,884 V → `ok`.

## 2026-11-10 — Limit skoku 2B tras 300 km
- Prostředí: produkce i beta
- Build: 20261110-1426-dcb4441
- Maximální povolený skok mezi body trasy je pro 2B+ hash nyní **300 km** místo 200 km.
- Limit pro 1B trasy zůstává **170 km**.
- Delší skok se i nadále přeskočí; celková trasa je omezená 32 prefixy.

## 2026-11-09 — CzHealth v4 (RC9) vedle v3 (RC8)
- Prostředí: produkce i beta
- Build: 20261109-1916-fb102a8
- Dekodér rozlišuje v3 (`43 48 03`) a v4 (`04`) ještě před čtením offsetů.
- v4 DAY: 6bitové řady napětí, proudu a vlhkosti, společné dvouhodinové sloty, zdroje napětí včetně smíšeného režimu, baterie a počet sériových článků.
- v4 SUMMARY a CONFIG: nový regionový tag 4 včetně rolí, `*`, UTF-8 názvů, neúplného seznamu a zachování regionů při CONFIG bez regionového bloku.
- v3 DAY, SUMMARY i CONFIG zůstávají beze změny funkční; historická data se nemažou.
- Společné úložiště vede obě verze vedle sebe a historii doplňuje bez duplicit od více observerů.
- Ověřeno na živých RC9 datech: `OVA-Test` (3,09 V, -475 mA), `Portable_26ED` (3,79 V, 24,5 °C), `Lp00` (LTO vlastik, BMS, bez hodnocení stavu baterie) a v4 CONFIG regionů.
- Po nasazení na produkci se zobrazovalo 13 v4 a 12 v3 nodů s telemetrií.
- Produkce: release `20261109T191635Z`, záloha `/opt/meshcore-live-map/backups/20261109T191635Z.tar.gz`; beta build `20261109-1906-1d623b1`.
- Testy: 162 prošlo, 3 přeskočeny.

## 2026-11-09 — Prefix nodu v tooltipu
- Prostředí: produkce i beta
- Build: 20261109-1655-d816b26
- Po najetí myší na nod v mapě se v tooltipu zobrazí prefix nodu vedle role, např. `REPEATER · 9FF5`.
- Prefix se bere podle hash režimu nodu.
- V health badge v hlavičce nodu se prefix nezobrazuje; původní umístění bylo na přání odstraněno.

## 2026-11-09 — Lajky v náhledech fotek u nodu
- Prostředí: produkce i beta
- Build: 20261109-1131-cf6a2d6
- Náhledy fotek v popupu i detailu nodu zobrazují **👍 a počet**, pokud má fotka alespoň jeden like.
- Fotky bez lajků zůstávají bez odznaku.
- Po hlasování v lightboxu se odznak v náhledu okamžitě aktualizuje.

## 2026-11-09 — Vlhkost v hlavičce nodu
- Prostředí: produkce i beta
- Build: 20261109-1046-aee0de1
- Pokud telemetrie posílá vlhkost, zobrazí se v hlavičce nodu vedle baterie a teploty.
- Pokud vlhkost nemá, hlavička ji vůbec neuvádí.

## 2026-11-09 — Odkaz na galerii konkrétního nodu
- Prostředí: produkce i beta
- Build: 20261109-0924-2355a50
- V záhlaví každé nodové sekce v galerii je tlačítko **Sdílet**.
- Zkopíruje odkaz ve tvaru `?gallery=1&galleryNode=<public_key>`.
- Odkaz otevře fotogalerii filtrovanou přesně na daný nod.

## 2026-11-09 — Hodnocení fotek
- Prostředí: produkce i beta
- Build: 20261109-0937-03d3a97
- U fotek lze anonymně kliknout na **👍 like** nebo **👎 dislike**.
- Hlasovací tlačítka jsou overlay přímo na fotce, ne pod ní; v lightboxu jsou v pravém dolním rohu fotky.
- V přehledu galerie se zobrazují jen nenulové počty jako statické odznaky; lajkovat se dá v detailu/lightboxu.
- Opraveno: přehled galerie zobrazuje existující hlasy i na produkci.
- Hlasování lze vypnout přes `PHOTO_VOTING=0`.
- Jeden prohlížeč má jeden hlas na fotku; opakovaným kliknutím se hlas zruší.
- Počty jsou vidět v galerii i v lightboxu a aktualizují se okamžitě.
- Hlasy se ukládají lokálně do `photos.sqlite`; server uchovává jen hash anonymního voliče.
- Přidán `POST /api/photos/:id/vote`.

## 2026-11-08 — Sdílený odkaz na fotogalerii
- Prostředí: produkce i beta
- Build: 20261108-2057-ac924c0
- Galerii lze otevřít přímo odkazem `?gallery=1`.
- Produkce: `https://mapa.meshcore.cz/?gallery=1`
- Beta: `https://mapa.meshcore.cz/beta/?gallery=1`

## 2026-11-08 — Modularizace serveru
- Prostředí: produkce i beta
- Build: 20261108-2017-fae08cc
- `server.mjs` zmenšen z 3 348 na 1 474 řádků.
- HTTP routing je v `http-server.mjs`.
- Přihlašování a admin session jsou v `admin-auth.mjs`.
- MQTT příjem, reconnect a CzHealth ingest jsou v `mqtt-ingest.mjs`.
- Periodické collectory jsou v `collectors.mjs`.
- Výšky a terénní dlaždice jsou v `elevation-terrain.mjs`.
- Provozní monitoring je v `monitor.mjs`.
- Deploy skripty a release kontrola byly rozšířené o nové moduly.
- Ověřeno: health, MQTT, veřejné API, admin login, statistiky, hledání, fotogalerie, terénní dlaždice.

## 2026-11-08 — Fotogalerie všech fotek
- Prostředí: produkce i beta
- Build: 20261108-1927-32fb548
- Beta používá stejné funkční UI jako produkce; export, sdílení pohledu a beta-only legendu už beta navíc nezobrazuje.
- Vedle filtru **Jen nody s fotkou** je tlačítko **Galerie**.
- Galerie zobrazí všechny schválené fotky všech nodů.
- Fotky jsou seskupené podle nodu.
- Nody jsou seřazené podle své **nejnovější fotky** — nod s nejnovějším uploadem je první.
- Uvnitř každého nodu jsou fotky **od nejnovějších**.
- Fotky nahrané za poslední **3 dny** mají badge **nový**.
- Kliknutím na název nodu v kartě nebo v záhlaví sekce přejdeš přímo na nod na mapě.
- Kliknutím na fotku se otevře lightbox; lze v něm listovat všemi fotkami galerie.
- Tlačítko **Přejít na nod** v lightboxu zavře galerii a zobrazí nod na mapě.
- Opraveno: proklik z názvu nodu v galerii i ze záhlaví sekce znovu otevírá nod na mapě.
- Hledání filtruje podle názvu nodu, popisu nebo autora.
- Nový endpoint `GET /api/photos/all` vrací jen schválené fotky a veřejná metadata.
- Logika galerie je v samostatném `photo-gallery-controller.js`; řazení a badge řeší `photo-gallery-model.js`.
- Lightbox, zoom, swipe, report a otevírání správy jsou v samostatném `photo-lightbox-controller.js`.
- Upload, HEIC převod, tokeny a správa fotek jsou v samostatných `photo-upload-controller.js`, `photo-manage-controller.js`, `photo-token-store.js` a `photo-file-utils.js`.
- Hledání nodů, observerů, paketů a kanálů je v samostatném `search-controller.js`.
- Statistiky sítě, žebříčky nodů a statistiky návštěv jsou v samostatném `stats-controller.js`.

## 2026-11-07 — Neaktivita po 12 hodinách
- Prostředí: produkce i beta
- Build: 20261107-1443-4644ef0
- Nod je nyní považovaný za neaktivní po **12 hodinách** bez aktivity, místo dřívější 1 hodiny.
- Filtr se jmenuje **Jen neaktivní nody (12 h)**.
- Platí i pro štítek AKTIVNÍ/NEAKTIVNÍ v popupu a detailu.

## 2026-11-07 — Nové nody na mapě
- Prostředí: produkce i beta
- Build: 20261107-1438-1b5521b
- Nově objevené nody mají po dobu **24 hodin** oranžový kroužek.
- V popupu, tooltipu a detailu mají štítek **nový**.
- V legende je položka **Nový nod (24 h)**.
- Hranice se počítá z `first_seen`; starší nody vzhled nemění.

## 2026-11-07 — Správa vlastních fotek
- Prostředí: produkce i beta
- Build: 20261107-1221-7f965b3
- Uživatel může upravit autora/popisek nebo smazat fotku, kterou nahrál.
- Po uploadu se vydá náhodný token; prohlížeč si ho uloží lokálně a server ukládá jen jeho hash.
- Volitelné heslo při uploadu umožňuje správu i z jiného zařízení nebo po ztrátě tokenu; heslo je na serveru uložené jako scrypt hash.
- V lightboxu je akce „Upravit / smazat vlastní fotku“; token nebo heslo je nutné ověřit před každou změnou.
- Starší fotky nemají vlastnický token/heslo a zůstávají spravovatelné přes administraci.

## 2026-11-07 — Více fotek na nod
- Prostředí: produkce i beta
- Build: 20261107-0853-7f01719
- Výchozí limit fotek na jeden nod zvýšen z 8 na **12**.
- Počet fotek v dávce zůstává 5; celkové limity uložiště se nemění.
- Hodnotu lze dál přepsat proměnnou `PHOTO_MAX_PER_NODE`.

## 2026-11-06 — Úrovně baterie podle chemie
- Prostředí: produkce i beta
- Build: 20261106-1934-24fc93e
- Status baterie se počítá z napětí na článek podle typu baterie.
- Li-ion: plná ≥ 4,05 V, ok ≥ 3,60 V, nízká ≥ 3,40 V, kritická < 3,40 V.
- LiFePO4: plná ≥ 3,35 V, ok ≥ 3,20 V, nízká ≥ 3,00 V, kritická < 3,00 V.
- LTO: plná ≥ 2,60 V, ok ≥ 2,40 V, nízká ≥ 2,20 V, kritická < 2,20 V.
- Pb: plná ≥ 2,10 V, ok ≥ 2,05 V, nízká ≥ 1,95 V, kritická < 1,95 V.
- U 2S/3S se napětí dělí počtem článků; `auto`, Na-ion a neznámé typy zůstávají bez statusu.
- Přidána úroveň **Plná** do filtru, legendy a ikony baterie.

## 2026-11-06 — CzHealth v3 a regiony
- Prostředí: produkce i beta
- Build: 20261106-1920-e6ee871
- Podpora nového formátu CzHealth v3: DAY, SUMMARY i CONFIG.
- Kompaktní faceplate nodu zůstává krátký; regiony, typ baterie a doplňková telemetrie jsou až v detailu nodu.
- Ikona baterie se zobrazuje i u neznámého stavu (neutrální obrys), takže není zaměnitelná s vypnutou/chybějící baterií.
- U uzlů, které posílají jen SUMMARY, detail zobrazí rozsahy min/avg/max/last místo prázdného grafu.
- U nodu se zobrazuje napětí, teplota, případně proud a vlhkost.
- Zobrazen je typ baterie, počet článků v sérii a zdroj napětí (`ADC`, `INA`, `BMS`).
- Status baterie se počítá jen pro Li-ion se známým počtem článků; u ostatních typů se zobrazuje pouze měřené napětí.
- CONFIG zobrazuje domácí, výchozí a flood regiony včetně `*` a upozornění na neúplný seznam.
- CONFIG sám nevytváří senzorový vzorek ani nemění čas posledního měření.
- SUMMARY se ukládá jako rozsahy a poslední hodnoty, ne jako smyšlená historie.
- Staré v1 záznamy se ignorují; telemetrický filtr používá pouze přijatá senzorová data.
- Beta ověřena na živých v3 repeaterech `Dev_68B76D`, `OVA-Test`, `BraEastYagi` a `nedvezi.meshcore.cz`.

## 2026-11-05 — Trasy skryté při filtru nodů
- Prostředí: produkce i beta
- Build: 20261105-1107-e492fb4
- Při zapnutém filtru **Jen nody s fotkou** nebo **Jen nody s telemetrií** se automaticky skryjí trasy.
- Spolu s trasami se skryjí i SNR popisky a animace tras.
- Po vypnutí filtru se trasy vrátí podle původního nastavení „Skrýt trasy“.

## 2026-11-05 — Filtr telemetrie a stav baterie
- Prostředí: produkce i beta
- Build: 20261105-1102-9485e81
- Filtr **Jen nody s telemetrií** zobrazí pouze nody s CzHealth daty.
- Volba stavu umožňuje zobrazit všechny, nebo jen baterie OK / nízká / kritická / stará data.
- U health nodů je na mapě malý štítek s baterkou; počet čárek a barva určují stav.
- Barvy samotných nodů zůstávají podle užitečnosti, takže se zdraví baterie neplete s Top 5 % a Top 5–15 %.
- Legenda se při zapnutém filtru rozšíří o stavy baterie.

## 2026-11-05 — Mobil: žádné zvětšování celé stránky
- Prostředí: produkce i beta
- Build: 20261105-0914-38af917
- Pinch na levém panelu, dialogu nebo jiném UI už nemění zoom celé stránky.
- Pinch na mapě dál plynule zoomuje mapu.
- Fotogalerie má vlastní dvouprstý pinch zoom, takže zvětšování fotky funguje i bez zoomu celé stránky.
- Ve fotogalerii lze vodorovným swipe přepínat mezi fotkami; u zvětšené fotky swipe posouvá fotografii.
- Upravený viewport a `touch-action`; na iOS navíc blokované systémové gesto stránky.
- Po nasazení je potřeba stránku jednou obnovit, aby se zrušil případný starý zoom.

## 2026-11-05 — Schvalování přímo z Telegramu
- Prostředí: produkce
- Build: 20261105-0812-f980e4d
- Nové fotky, žádosti o smazání/nahlášení fotky a čekající změny info nodu lze potvrdit tlačítky v Telegramu.
- Tlačítka **Schválit**, **Smazat fotku**, **Zamítnout žádost**, **Schválit změnu** a **Zamítnout** provádějí stejnou akci jako administrace.
- Webhook se sám registruje při startu a je chráněný tajným tokenem; tlačítka mají podepsaná data.
- Akce je povolená jen pro nakonfigurovaný chat, případně pro seznam `TELEGRAM_ADMIN_USER_IDS`.
- Beta zůstává bez interaktivních tlačítek, protože s produkcí sdílí stejného bota a webhook může být jen jeden.

## 2026-11-04 — CzHealth: baterie, teplota a historie
- Prostředí: produkce i beta
- Build: 20261104-2157-f6d9eb8
- Mapa dekóduje vlastní CzHealth pakety z MQTT i z uložené historie tras.
- U repeatérů se zobrazuje napětí baterie, teplota, proud, nabíjení a externí napájení.
- Health data se doplňují i zpětně z již uložených paketů; historie se drží 90 dní.
- V detailu nodu je graf baterie a teploty pro 24 h, 7 dní a 30 dní.
- Stav baterie je vidět v hlavičce nodu, v tooltipu při najetí a v sekci Provoz.
- Přibyl endpoint `/api/node-health`; `/api/nodes` obsahuje poslední health stav.

## 2026-11-04 — Přehlednější karta nodu a čitelnější UI
- Prostředí: produkce i beta
- Build: 20261104-2157-f6d9eb8
- Skóre a užitečnost jsou sjednocené v Síťovém hodnocení, historie je níže v Přehledu.
- Veřejný klíč s kopírováním je přímo na hlavní obrazovce nodu.
- Nody bez souřadnic jdou najít v hledání a otevřít v detailu jako „bez polohy“.
- Písmo v kartách, popupech a dialozích je větší a kontrastnější.
- Uživatel si může zvolit velikost písma: Menší / Normální / Větší; volba se ukládá v prohlížeči.
- Health údaje se zobrazují také v minimalistickém tooltipu repeateru.

## 2026-11-01 — Přehlednější popup nodu na produkci
- Prostředí: produkce i beta
- Build: 20261101-0848-beadd9a
- Popup nodu zobrazuje základní info a fotky přímo na hlavním panelu.
- Uživatelské info má viditelných prvních 5 řádků, zbytek se rozbaluje.
- Přibyli sousedé a tlačítka Odkaz / QR kontakt / Otevřít v Analyzeru.
- Z meshcore.cz bylo převzato 18 textů a 47 fotek; fotky jsou lokální, zmenšené a se zdrojem.

## 2026-11-01 — Ruční sync z meshcore.cz
- Prostředí: beta
- Build: 20261101-0904-30f2482
- V administraci lze porovnat uložené info s aktuální wiki stránkou.
- Sync jde spustit jednotlivě i hromadně pro všechny importované nody.
- Přenáší se text a nové obrázky; nic se nespouští automaticky ani pravidelně.

## 2026-11-01 — Beta na mapa.meshcore.cz/beta
- Prostředí: beta
- Build: 20261101-0808-91339dd
- Beta je nově na `https://mapa.meshcore.cz/beta/`.
- Stará adresa `https://2b.meshcore.cz/betamap/` na ni přesměrovává.

## 2026-11-01 — Beta: detail nodu
- Prostředí: beta
- Build: 20261101-0803-c6ee71c
- Popup nodu na mapě je zkrácený na přehled a krátký výňatek info.
- Plné info, fotky, komentáře a síťové údaje jsou na `/nod/<public_key>` v tabech.
- Detail má vlastní adresu, tlačítko zpět a na mobilu celoobrazovkový režim.

## 2026-11-01 — Beta: import z meshcore.cz
- Prostředí: beta
- Build: 20261101-0748-101ba4f
- V administraci přibyl ruční import textu z veřejné wiki stránky repeateru.
- Před uložením se zobrazí náhled a zdroj; fotky se zatím nekopírují.
- Importovaný text má u nodu odkaz na původní stránku a uvádí zdroj.

## 2026-10-31 — Beta: přehlednější mapa
- Prostředí: beta
- Build: 20261031-1308-232a0ef
- Legenda doplněna o Direct a ostatní typy paketů.
- Tlačítko „Sdílet pohled“ uloží kompletní filtry, vrstvy i přiblížení do odkazu.
- Detail nodu má souhrn fotek, komentářů, infa a poslední aktivity.
- Observerské shluky se na mobilu otevírají ve spodním panelu.
- Beta má zapnutý provozní monitoring s upozorněními do Telegramu.

## 2026-10-31 — Větší přiblížení mapy
- Prostředí: produkce i beta
- Build: 20261031-1238-2672080
- Maximální zoom mapy je nově 19 místo 14.

## 2026-10-29 — Beta na nové adrese
- Prostředí: beta
- Build: 20261029-0756-86b61ad
- Beta je nově na `https://2b.meshcore.cz/betamap/`.
- Původní `https://2b.meshcore.cz/map/` přesměrovává na produkci `https://mapa.meshcore.cz/`.

## 2026-10-29 — Komentáře k nodům
- Prostředí: produkce i beta
- Build: 20261029-0649-4e2748e
- V detailu nodu je tlačítko „Zobrazit komentáře“ s vlastním dialogem.
- Komentáře se zveřejňují ihned, jméno je nepovinné a text má 2–500 znaků.
- Správce je může mazat v `/admin/comments`.

## 2026-10-28 — Uživatel volí náhled fotky
- Prostředí: produkce i beta
- Build: 20261028-1608-47316e5
- Při nahrání dvou až pěti fotek lze u jedné zvolit „Náhled“.
- U fotky čekající na schválení se náhled nastaví po schválení; správce může volbu kdykoli přepsat.

## 2026-10-28 — Fotky v tooltipu a volba náhledu
- Prostředí: produkce i beta
- Build: 20261028-0913-50b8d88
- Při najetí na nod se zobrazí malý náhled fotky, pokud ji nod má.
- Náhled se stahuje až při najetí a používá zvolenou, případně nejnovější schválenou fotku.
- Správce může v `/admin/photos` zvolit „Nastavit jako náhled“; při skrytí nebo smazání fotky se použije další.

## 2026-10-27 — Veřejný changelog
- Prostředí: produkce i beta
- Build: 20261027-1628-e4d4c8c
- Přidána stránka `/changelog` (beta `/map/changelog`) s výběrem významných změn.
- Produkční a beta verze zobrazují pouze změny pro své prostředí.

## 2026-10-27 — Uživatelské info k nodům
- Prostředí: produkce i beta
- Build: 20261027-1154-c992da8
- V detailu nodu lze zveřejnit info o hardwaru, baterii, panelu, anténě a podobně.
- První text se zveřejní ihned, další změny čekají na schválení správcem.
- Volitelné heslo omezí navrhování dalších změn; správce může text přímo upravit.

## 2026-10-27 — Fotky: dávky, popisy a okamžité zveřejnění
- Prostředí: produkce i beta
- Build: 20261027-0825-ee388fd
- Nahrání až pěti fotek najednou s volitelným popisem u každé fotky.
- Fotky se zveřejňují ihned a správce dostane Telegram notifikaci.
- Galerie, lightbox a přepínač „Jen nody s fotkou“.

## 2026-10-26 — Administrace s heslem
- Prostředí: produkce i beta
- Build: 20261026-1940-7519e41
- Jedna administrace na `/admin` s heslem a dvanáctihodinovou session.
- Moderace fotek a žádostí, kniha návštěv a správa uživatelského info.
- Staré tokenové odkazy zůstávají funkční.

## 2026-10-26 — Fotogalerie a lightbox
- Prostředí: produkce i beta
- Build: 20261026-1920-4f42d90
- Dávkové nahrávání fotek, mřížka náhledů a popisky.
- Celoobrazovkový lightbox se zoomem, procházením a klávesovými zkratkami.
- Žádosti o smazání nebo nahlášení fotky.

## 2026-10-26 — Delší historie Paketů/h
- Prostředí: produkce i beta
- Build: 20261026-1847-03fb01d
- Graf Paketů/h nově nabízí 24 h, 7 dní, 30 dní a 1 rok.
- Surová data se drží 30 dní, hodinové agregáty 730 dní a denní 1825 dní.

## 2026-10-26 — Analytika nodu
- Prostředí: produkce i beta
- Build: 20261026-1824-294b033
- Souhrnné statistiky z Analyzeru, přímé observery, adverty a trasy přes nod.
- Clock skew a další diagnostika přímo v detailu nodu.

## 2026-10-26 — TRACE, SNR a přerušení tras
- Prostředí: produkce i beta
- Build: 20261026-1229-79e5e36
- SNR štítky u TRACE při přiblížení a barvy podle SNR.
- Seskupení TRACE podle tagu a označení přerušení trasy.

## 2026-10-25 — Sousedé nodu a Telegram notifikace
- Prostředí: produkce i beta
- Build: 20261025-1944-9780605
- Sousedé nodu na mapě se spojnicemi, četnostmi a souhrnnou lištou.
- Telegram notifikace na nové fotky, žádosti o smazání a knihu návštěv.

## 2026-10-25 — Fotky nodů
- Prostředí: produkce i beta
- Build: 20261025-1856-3e81ef4
- Veřejné nahrávání fotek s moderací, galerií a lightboxem.
- Převod HEIC z iPhonu, limit rozlišení 2400 px a filtr „Jen nody s fotkou“.
- Fotky jsou uložené mimo zálohy.

## 2026-10-25 — Hledání, zdraví a export
- Prostředí: produkce i beta
- Build: 20261025-1410-73eff1c
- Globální hledání nodů, observerů, paketů a kanálů.
- API `/api/health` a `/api/search`.
- Export nodů, observerů a tras do CSV/GeoJSON je dostupný na betě.

## 2026-10-25 — Detail nodu a odkazy do Analyzeru
- Prostředí: produkce i beta
- Build: 20261025-1534-6f8c3c6
- Detail nodu ukazuje V síti od, region a obohacené sousedy.
- Odkazy na paket, trasu a nod v Analyzeru.

## 2026-10-25 — Graf a historie Paketů/h
- Prostředí: produkce i beta
- Build: 20261025-0920-af3b587
- Klik na Paketů/h otevře graf za 24 hodin a 7 dní.
- Historie se plní vzorky každých pět minut.

## 2026-10-24 — Kanály, zdraví observerů a anomálie
- Prostředí: produkce i beta
- Build: 20261024-1435-a3cb8d3
- Zdraví observerů, síťový souhrn a detekce anomálií tras.
- Veřejné kanály rozdělené podle #kanálů.

## 2026-10-24 — Clustery observerů
- Prostředí: produkce i beta
- Build: 20261024-1902-bdcd33f
- Observeři bez přesné polohy se shlukují podle IATA.
- Clustery mají rozbalitelné detaily jednotlivých observerů.

## 2026-10-23 — Vrstva observerů a historie
- Prostředí: produkce i beta
- Build: 20261023-1219-7d0320c
- Vrstva observerů s přesnou nebo přibližnou polohou.
- Historie paketů s filtry a SNR hodnotami u TRACE.
