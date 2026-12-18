# MeshCore CZ • rychlý start

- Piš stručně česky. Dodržuj AGENTS.md. Pro nový úkol načti jen související úseky kódu. Z testů vypiš souhrn a případné chyby.
- K 18. 12. 2026 běží na betě i produkci 2.1.1 z `main`, commit `9d0280c`. Aktuální nasazení ověř v [evidenci](deploy/RELEASES.md).
- Výchozí mapa je OpenStreetMap. Mobilní menu pod logem sbalí šipka nebo logo. Ověřeno v mobilní emulaci Chromia na obou webech.
- Menu najdeš v `src/preview-shell.js`, `src/styles/preview.css` a `index.html`. Testy jsou v `e2e/preview.spec.js`.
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
