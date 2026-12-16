# Úsporná iterace v MeshCore

- Začni příkazem `git status --short --branch` a cíleným `git diff` k aktuálnímu úkolu.
- Hledej přes `rg`. Čti relevantní funkce a odstavce, celé soubory podle potřeby.
- Při běžném hledání vynechávej závislosti, cache, buildy a provozní data.
- Roadmapu čti od aktuálního bodu. Stav bety a nasazení ověř v [evidenci nasazení](deploy/RELEASES.md).
- Během úprav spouštěj cílené testy. Před commitem dodrž kontroly z [AGENTS.md](AGENTS.md).
- Při chybě čti výpis selhání. Úspěšnou kontrolu opakuj po změně, která ji může ovlivnit.
- Při předání zapiš jen větev, rozpracované soubory, ověření a nejbližší krok.
