# Calcweft

Calcweft is a local spreadsheet for inspecting what recalculates after a cell edit. Select an evaluated cell to see its current precedents and dependents. The edit report shows previous and current results, the dependency paths that caused an evaluation, and newly added or removed edges.

## Start

With Node.js 24 or newer, run:

```sh
npm start
```

Open [Calcweft on localhost](http://127.0.0.1:8077). The server listens on loopback. The sheet is evaluated in the browser and the current workbook is saved in that browser's local storage. Export JSON for a portable copy.

## Walk through a recalculation

1. Open the **Greenhouse allocation** sample and select C11. Its formula reads the bench address in B11, then reads B9 for the visible result of 39.
2. Change B11 to `C9` and apply it. C11 shows 49. The recalculation table identifies B11 as the cause and shows C9 replacing B9 as a precedent.
3. Select B4 and change its inventory. Calcweft still recomputes the affected bench and overall totals. C11 keeps its value because the selected bench already moved to C9.
4. Enter `=C11` into C11 to see a cycle propagate. Replace it with `=INDIRECT(B11)` to repair the cycle.

The arrow keys traverse cells. Enter or F2 moves to the formula input. Enter applies the edit. Use **Go to** for an address beyond the visible region.

![The Greenhouse allocation sheet after C11 changes from 39 to 49 and switches its precedent from B9 to C9](docs/screenshots/desktop.png)

[View the same recalculation at 390 pixels](docs/screenshots/narrow.png).

## Formulas and files

The sheet covers A1 through Z128, with up to 768 populated cells. It supports direct and dynamic cell and range references, arithmetic, comparisons, concatenation, and the SUM, COUNT, IF and INDIRECT functions. This is a deliberately bounded formula language. The [format reference](docs/format.md) documents its syntax, errors and import boundaries. The [design notes](docs/design.md) explain evaluation and dependency tracking.

Export JSON to retain formulas, original cell inputs and the workbook title. CSV exchange carries values. CSV export quotes all fields and prefixes text that could otherwise be interpreted as a formula by spreadsheet software. Calcweft asks before replacing the active workbook with a validated import. Tabs on the same browser origin share one saved workbook. Work in one tab when editing its saved copy.

## Development

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

Development checks use Playwright (Apache-2.0) and axe-core (MPL-2.0). Node tests compare cached results with an uncached recalculation oracle. The Chromium suite exercises workbook edits, dependencies, file exchange and persistence, and runs a WCAG accessibility scan at 390 pixels.

[MIT License](LICENSE) · [Changelog](CHANGELOG.md)
