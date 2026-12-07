# Leikir Gróttu

Vefsíða sem heldur utan um leiki hjá völdum liðum Gróttu: næstu leiki, úrslit, stöðu í deild og leikskýrslur. Gögnin koma af [ksi.is](https://www.ksi.is/).

- **Síðan** (`index.html`) er hýst á GitHub Pages og les gögnin úr `data.json`.
- **Uppfærslan** (`scripts/scrape.mjs`) keyrir í GitHub Actions á 20 mínútna fresti kl. 7–23. Hún sækir leiki, stöðutöflur og leikskýrslur og leitar einu sinni á dag að nýjum mótum, t.d. Lengjubikar eða Bestu deild. Ef gögnin breytast vistar hún nýja útgáfu af `data.json`.
- **Meldingar:** Þegar leikskýrsla birtist (oftast um klst. fyrir leik) og barn úr `config.json` er á henni, sendir uppfærslan meldingu í símann í gegnum [ntfy](https://ntfy.sh). ntfy er ókeypis og þarf engan aðgang.

## Uppsetning (um 10 mínútur)

1. **Stofnaðu geymslu** á GitHub, t.d. `leikir-grottu`. Hún þarf að vera *Public* til að GitHub Pages sé ókeypis.
2. **Settu skrárnar inn.** Smelltu á *Add file › Upload files*, dragðu allt innihald möppunnar inn (ekki `node_modules` eða `test`) og veldu *Commit changes*.
   Mappan `.github` er falin á Mac og Windows og kemst oft ekki með þegar dregið er. Athugaðu því á eftir hvort `.github/workflows/update.yml` sést í geymslunni. Ef hún sést ekki, veldu *Add file › Create new file*, skrifaðu nafnið `.github/workflows/update.yml`, límdu innihald skrárinnar inn og vistaðu.
3. **Leyfðu uppfærslunni að vista.** Farðu í *Settings › Actions › General › Workflow permissions*, veldu *Read and write permissions* og vistaðu.
4. **Kveiktu á síðunni.** Farðu í *Settings › Pages*, veldu *Deploy from a branch*, svo `main` og `/ (root)`, og vistaðu. Síðan birtist eftir 1–2 mínútur á `https://<notandanafn>.github.io/leikir-grottu/`.
5. **Settu upp meldingar.**
   - Sæktu **ntfy** appið (App Store eða Google Play) og gerstu áskrifandi að rásinni `grotta-9dbe60a78ff4`. Heitið er handahófskennt, svo aðrir finna hana ekki.
   - Á GitHub skaltu fara í *Settings › Secrets and variables › Actions › New repository secret*. Nafnið er `NTFY_TOPIC` og gildið `grotta-9dbe60a78ff4`.
6. **Prófaðu.** Farðu í *Actions › Uppfæra leiki af ksi.is › Run workflow*. Eftir um mínútu sérðu í keyrslunni hvað var sótt.

## Breytingar

- **Börn:** Breyttu `kids` í `config.json`. `playerId` er talan í slóð leikmannsins á ksi.is (`leikmadur?id=50804`).
- **Lið:** Breyttu `teams` í `config.json`. `teamId` er talan í `lid?id=…` á ksi.is. `discover.queries` eru leitarorð fyrir ný mót.
- **Tíðni:** Breyttu `cron` í `.github/workflows/update.yml`.

Athugaðu að í opinni geymslu getur hver sem er séð `config.json`, og þar með nöfn barnanna. Þau nöfn eru reyndar þegar opinber á leikskýrslum ksi.is.
