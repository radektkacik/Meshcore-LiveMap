# MeshCore CZ Live Map

Pro běžnou práci používej postup z [WORKFLOW.md](WORKFLOW.md).

Nové funkce v mapě označ malou zelenou tečkou v pravém horním rohu příslušného ovládacího prvku. Použij stávající styly `settings-new-dot` a `settings-new-dot-corner`; tečku po prvním použití funkce skryj a volbu ulož v prohlížeči.

Pokud je novinka uvnitř panelu, označ stejnou tečkou i tlačítko, které panel otevírá z hlavní mapy. Obě tečky skryj až po použití novinky.

Výraznější změny zapisuj do [`CHANGELOG.md`](CHANGELOG.md) ve formátu stávajících záznamů. Uveď stručně, co se změnilo pro uživatele a zda je změna dostupná na betě, v produkci, nebo v obou prostředích. Drobné úpravy není potřeba zapisovat.

Při refaktoru vycházej z plánu v [`REFACTOR.md`](REFACTOR.md) a po ověření průběžně aktualizuj stav úkolů.

## Ověřování

Před commitem spusť odpovídající testy a build:

```bash
npm test
npm run test:deploy
npm run build
```

Pro kompletní kontrolu lze použít `npm run check`. CI na GitHubu běží na Node 20 a 22, kontroluje syntaxi, testy, deploy testy a build.

## Prostředí a nasazení

- `main` je společný zdroj pro produkci i betu. Produkce je na `/`, beta na `/beta/`; obě sdílejí doménu a `localStorage`, ale mají oddělené databáze a služby.
- Nasazení na betu a produkci provádí vlastník projektu z čistého pracovního stromu pomocí `deploy/update-vps.sh` a `deploy/update-vps-staging.sh`. Bez výslovného schválení nenasazuj produkci a neměň VPS.
- Nikdy necommituj `.deploy.env`, `cntb`, SSH klíče, `.env`, `data/`, `uploads/`, zálohy ani provozní tajemství. Do kódu nepatří skutečný `DEPLOY_HOST` ani přihlašovací údaje.
- Podrobnosti o VPS, režimech nasazení, zálohách a rollbacku jsou v [`deploy/VPS.md`](deploy/VPS.md). Historie nasazení je v [`deploy/RELEASES.md`](deploy/RELEASES.md).
