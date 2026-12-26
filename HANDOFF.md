# MeshCore CZ • rychlý start

- Piš stručně česky. Dodržuj AGENTS.md. Pro nový úkol načti jen související úseky kódu. Z testů vypiš souhrn a případné chyby.
- K 26. 12. 2026 běží v produkci i na betě LiveMap 2.1.1. Produkce: release `20261225T140642Z`, frontend `20261225-1406-5e02c07`, backend z plného nasazení `20261225T132332Z` (`20261225-1323-06dbfaa`); beta: release `20261225T140630Z`, frontend `20261225-1406-5e02c07`, backend `20261225T132201Z`. Aktuální nasazení a rollbacky jsou v [deploy/RELEASES.md](deploy/RELEASES.md).
- Výchozí mapa je OpenStreetMap; výchozí rozhraní je 2.1.1, původní lze zvolit v Nastavení nebo `?preview=0`.
- Hlídané nody, přehled **Upozornění** a živá URL se stavem pohledu jsou v `src/attention-controller.js`, `src/node-attention.js` a `src/styles/attention.css`.
- Watch-alert funkcionalita (Telegram upozornění na hlídané nody) je na větvi `feat/watch-alerts`, commit `31e2d40`, pushnutá na GitHub, ale zatím nenasazená ani nemergnutá do `main`.
- Lokální plné spuštění: `cp .env.example .env`, doplnit MQTT/tokeny, `npm run build`, `npm start` na `http://localhost:4173`; `npm run dev` je jen frontendový náhled proti upstream API.
- Tento úkol je hotový. Předchozí souhlas s nasazením neplatí pro další změny.

<details>
<summary>Další dokumentace a lokální náhled</summary>

- Produkční vydání 2.0: [RELEASE-2.0.md](RELEASE-2.0.md).
- Stav úkolů a další kroky: [ROADMAP-2.0.md](ROADMAP-2.0.md).
- Měření a technické závěry: [REFACTOR.md](REFACTOR.md).
- Návrh Preview a přijímací kritéria: [PREVIEW-2.0.md](PREVIEW-2.0.md).
- Nasazený build a ověření: [deploy/RELEASES.md](deploy/RELEASES.md).
- Postup nasazení: [deploy/VPS.md](deploy/VPS.md).
- Předání pro Codex: [HANDOVER-CODEX.md](HANDOVER-CODEX.md).
- Pravidla práce: [AGENTS.md](AGENTS.md).
- Komunikace v projektu probíhá česky.

## Náhled mapy

- [Preview na betě](https://mapa.meshcore.cz/beta/?preview=2)
- [Porovnání základního podkladu](https://mapa.meshcore.cz/beta/?base=osm&anim=canvas), [Zimní mapy](https://mapa.meshcore.cz/beta/?base=winter) a [experimentu MapLibre](https://mapa.meshcore.cz/beta/?base=winter&routeRenderer=maplibre)

Lokální Preview spustíš příkazem `VITE_BETA=1 npm run dev -- --host 127.0.0.1 --port 5173`.
Otevři `http://127.0.0.1:5173/?preview=2`.

</details>
