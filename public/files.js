import { address, columns, coordinates, rows } from './address.js';
import { display } from './formula.js';
import { Workbook } from './workbook.js';

export function fromCsv(raw, title = 'Imported CSV') {
  const cells = [];
  let row = 0, column = 0, field = '', quoted = false, closed = false;
  const add = () => {
    if (row >= rows || column >= columns) throw new Error('CSV exceeds 128 rows or 26 columns.');
    if (field) cells.push([address(row, column), /^[=']/.test(field) ? "'" + field : field]);
    column++;
    field = '';
    closed = false;
  };

  const data = raw.replace(/^\uFEFF/, '');
  for (let i = 0; i < data.length; i++) {
    const next = data[i];
    if (quoted) {
      if (next !== '"') field += next;
      else if (data[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
      continue;
    }
    if (next === ',') add();
    else if (next === '\n' || next === '\r') {
      add();
      row++;
      column = 0;
      if (next === '\r' && data[i + 1] === '\n') i++;
    } else if (closed) throw new Error('Unexpected text after a quoted CSV field.');
    else if (next === '"') {
      if (field) throw new Error('A quoted CSV field must start with a quote.');
      quoted = true;
    } else field += next;
  }
  if (quoted) throw new Error('A CSV quote was never closed.');
  if (field || closed || column) add();
  return new Workbook({ version: 1, title, cells });
}

function csvValue(value) {
  let result = display(value);
  if (typeof value === 'string' && /^[\u0000-\u0020\uFEFF]*[=+@\-\t\r\n]/u.test(result)) result = "'" + result;
  return '"' + result.replaceAll('"', '""') + '"';
}

export function toCsv(workbook) {
  const populated = workbook.entries();
  if (!populated.length) return '';
  const edges = populated.reduce((bounds, [id]) => {
    const point = coordinates(id);
    return { row: Math.max(bounds.row, point.row), column: Math.max(bounds.column, point.column) };
  }, { row: 0, column: 0 });
  const records = [];
  for (let row = 0; row <= edges.row; row++) {
    const fields = [];
    for (let column = 0; column <= edges.column; column++) fields.push(csvValue(workbook.value(address(row, column))));
    records.push(fields.join(','));
  }
  return records.join('\r\n') + '\r\n';
}
