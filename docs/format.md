# Formulas and workbook formats

## Cell inputs

Cells accept up to 512 characters. Start a formula with `=`. Decimal and scientific-notation literals and case-insensitive TRUE and FALSE have their corresponding scalar types. Text can be forced by beginning the input with an apostrophe, which Calcweft strips for display.

| Syntax | Behavior |
| --- | --- |
| `A1`, `B2:C9` | Case-insensitive cell or rectangular range |
| `+`, `-`, `*`, `/` | Arithmetic with parentheses and unary signs |
| `&` | Concatenate scalar display values |
| `=`, `<>`, `<`, `<=`, `>`, `>=` | Equality and comparison |
| `SUM(...)`, `COUNT(...)` | Sum or count the numeric arguments and numeric cells in ranges |
| `IF(condition, ifTrue, ifFalse)` | Evaluate the condition and only the chosen branch |
| `INDIRECT(address)` | Read the cell or range represented by a text result |
| `"quoted text"` | Text literal. Double a quote to include it in the result |

Ranges are valid where a function consumes them. A formula can read at most 256 addresses, counting repeated reads. Computed text is limited to 2,048 characters. Parse, invalid reference, value, division, cycle and limit errors are displayed in the sheet with details in **Inspect cell**. Errors propagate through the functions and operands that read them.

## JSON version 1

```json
{
  "version": 1,
  "title": "Stock",
  "cells": [["A1", "12"], ["B1", "=A1*2"]]
}
```

The title may contain up to 80 characters. Each cell row pairs a unique A1 address with the original input string. The import validates bounds and format before replacing the workbook. Uploads are capped at 3 MB, with a separate 768-populated-cell limit.

## CSV

Calcweft reads comma-delimited UTF-8 CSV with doubled quotes, quoted multiline fields, an optional UTF-8 BOM, and either LF or CRLF line endings. The first field is A1. Blank fields leave blank cells. Imported fields that start with an equals sign remain text. Other fields use the usual scalar parser, so a field like 000123 is read as a number. Export evaluates formulas and writes all fields from A1 to the last populated row and column, including intervening blank cells.

CSV is a values report. Neutralized text fields can carry a protective apostrophe, and the export may include computed text longer than the import cell limit. Use JSON to recover original inputs and formulas.
