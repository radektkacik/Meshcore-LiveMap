# Předání pro pokračování v OpenCode

## Kontext

Projekt je v `/home/radek/Meshcore`. Komunikuj s uživatelem česky a před dalšími úpravami si přečti `AGENTS.md`. Uživatel postupně ladí opt-in rozhraní Preview 2.0 a chce pokračovat podle `ROADMAP-2.0.md`.

Větev je `integration/livemap-refactor-beta` a je synchronizovaná s vzdálenou větví. Pracovní strom je čistý. Commit `8180e44` obsahuje lokálně připravené změny pro body 33–34 a 37–38 (vlastní časový rozsah, typografie Preview a uložená beta volba Preview); tento handover je v navazujícím dokumentačním commitu.

## Nasazená beta a lokální Preview

Poslední zaznamenané beta nasazení je frontend `20261216-2241-addeba7`, release `20261216T224146Z`. Po nasazení byl veřejný health `ok`, MQTT připojené. Beta Preview je na `https://mapa.meshcore.cz/beta/?preview=2&lang=cs`. Produkční ani další beta nasazení od té doby neproběhlo.

Lokální změny v `8180e44` na veřejné betě ještě nejsou. Vlastní časové období potřebuje změny frontendu i backendu (`/api/history` přijímá `until`, SQLite filtruje před limitem). Lokální dev server lze spustit z kořene projektu:

```bash
VITE_BETA=1 npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

## Co je hotové lokálně v `8180e44`

- Roadmapa 33–34: Preview nabízí vlastní datum a čas začátku a konce, sdílený odkaz `from`/`to`, aktivní stav volby a tečku novinky na volbě i logu hlavního panelu. Tečky se skryjí po platném použití a stav se ukládá do prohlížeče. Přepnutí filtrů zachovává rozsah.
- Archivní API v `packet-routes.mjs` a `packet-store.mjs` přijímá nepovinné `until`. Časový filtr se použije v databázi před limitem, hranice jsou včetně. Existující dotazy se `since` zachovávají chování. Aktivita rozlišuje živé a archivní trasy a vlastní období uvádí v titulku.
- Typografie: základní menší velikost písma běžné bety zůstává dostupná v Preview jako **Normální**; Preview má vlastní klíč `meshcorePreviewFontSize`, při prvním použití převede původní `meshcoreFontSize` a klasický klíč nemění. Původní největší volba má v Preview šestou variantu `xxlarge`.
- Roadmapa 37–38: Preview lze na betě uložit v Nastavení (`meshcorePreviewMode`, hodnoty `2` / `classic`). Produkce uloženou volbu ignoruje. Tlačítko „Zpět na výchozí rozhraní“ uloží `classic`, odstraní `preview`/`from`/`to` z URL a načte klasické UI; `?preview=0` nebo `?preview=classic` volbu jednorázově potlačí. Uložení Preview přepne rozhraní i bez parametru v adrese.
- `CHANGELOG.md`, `PREVIEW-2.0.md`, `ROADMAP-2.0.md`, `REFACTOR.md` a `README.md` popisují připravované změny. Datum a build připravovaného záznamu doplň až po skutečném nasazení. Záznam posledního nasazení `20261216T224146Z` je v `deploy/RELEASES.md`.

## Ověření a navázání

V `8180e44` prošlo `npm run check` (353 testů, 350 úspěšných, 3 přeskočené, 5/5 deploy testů, build) a `npm run test:e2e` (50/50 scénářů Chromium). V tomto prostředí potřebovalo Chromium stažené knihovny:

```bash
LD_LIBRARY_PATH=/tmp/opencode/chromium-libs/root/usr/lib/x86_64-linux-gnu npm run test:e2e
```

Pokud `/tmp/opencode/chromium-libs` chybí, lze balíčky `libnspr4 libnss3 libasound2t64` stáhnout přes `apt-get download` a rozbalit `dpkg-deb -x`.

Před případným commitem spusť projektové kontroly vyžadované v `AGENTS.md`. Další krok je schválení nasazení na betu (frontend i backend kvůli `until`), ověření vlastního období proti reálnému backendu a potom pokračovat podle `ROADMAP-2.0.md` (body 37–38 po nasazení, analytika 39–50, přehrávání historie 46–47). Mobilní motivy zatím nebyly ověřeny na fyzickém telefonu. Nepublikuj tajemství, nenasazuj bez výslovného souhlasu uživatele a neměň produkci ani VPS bez schválení.
