# Calcweft design

Calcweft is a single-sheet spreadsheet for inspecting formula recalculation. An operator edits a value or formula, sees which formulas ran after the edit, checks the old and new results, and follows their current dependency links. JSON workbooks preserve the original inputs. CSV provides a values-only exchange format.

## Execution and limits

Cells use A1 addresses in a bounded grid. A compact expression parser recognizes scalar literals, cell references, ranges, arithmetic, comparisons, concatenation, and the SUM, COUNT, IF, and INDIRECT functions. IF evaluates the chosen branch. INDIRECT resolves its argument to a cell or range in the current grid. Error values propagate through formulas and can be inspected independently of their display text.

Evaluation yields dependency reads to a workbook scheduler. The scheduler walks cell chains with an explicit stack, memoizes resolved cells, and records each read, including reads of blank cells. An address already on the active stack produces a cycle error. Iterative cell traversal bounds the JavaScript call stack even for long chains.

The graph maintains edges from each formula to its precedents and reverse edges from each precedent to its dependents. An edit uses the old reverse edges to invalidate downstream caches. A re-evaluation replaces the formula's dependency set with the addresses it reads, removing obsolete branch and INDIRECT targets. The inspector records the direct reasons for invalidation and shows any changed dependency edges.

The sheet supports 26 columns, 128 rows, and up to 768 populated cells. Cell input is limited to 512 characters. One formula can read up to 256 cells. The import format limits input bytes and validates all addresses before replacing the active workbook.

## Verification

Compare incremental results to a separate evaluator that calculates every cell directly from the input map. Exercise dynamic targets, blank precedents, lazy branches, range dependencies, errors, and cycles that an edit repairs. Use browser tests to walk edits, import and export real files, and inspect the rendered sheet at desktop and narrow widths. The sheet and recalculation report are browser-local.

## Local data and input boundaries

The server reads a fixed set of static assets at startup and listens on loopback. It provides no upload endpoint. The browser validates files before changing the active workbook, renders cell text as text, and stores one versioned workbook on its own origin. Formulas have no filesystem or network functions. The parser bounds token count and nesting, and evaluation bounds dependency reads and computed text size.

## Sources

- [Microsoft Excel recalculation](https://learn.microsoft.com/en-us/office/client-developer/excel/excel-recalculation) describes dependency trees and dirty propagation.
- [Microsoft INDIRECT reference semantics](https://support.microsoft.com/en-us/excel/functions/indirect-function) defines a reference selected from text.
- [HyperFormula dependency graphs](https://handsontable.com/docs/hyperformula/guide/dependency-graph.html) discusses range and cell dependencies.
