import { address, canonical, columns, coordinates, rows } from './address.js';
import { fromCsv, toCsv } from './files.js';
import { display, isError } from './formula.js';
import { sample } from './sample.js';
import { Workbook, maxBytes } from './workbook.js';

const width = 8;
const height = 14;
const storageKey = 'calcweft-sheet-v1';
const $ = id => document.getElementById(id);
let savedWorkbook = null;
let workbook = restore();
let active = 'A1';
let top = 0, left = 0;
let last = null;

function restore() {
  try {
    savedWorkbook = localStorage.getItem(storageKey);
    if (savedWorkbook && savedWorkbook.length <= maxBytes) return new Workbook(JSON.parse(savedWorkbook));
  } catch {
    // The sample remains available if there is no readable saved workbook.
  }
  return new Workbook(sample);
}

async function remember() {
  const snapshot = JSON.stringify(workbook.document());
  function save() {
    if (localStorage.getItem(storageKey) !== savedWorkbook) {
      announce('Another tab saved this workbook. Export JSON before reloading to keep your changes.', true);
      return;
    }
    localStorage.setItem(storageKey, snapshot);
    savedWorkbook = snapshot;
  }
  try {
    if (navigator.locks) await navigator.locks.request(storageKey, save);
    else save();
  } catch { announce('Browser storage is unavailable. Export JSON to save the sheet.', true); }
}

function announce(message, error = false) {
  const status = $('status');
  status.hidden = !message;
  status.textContent = message;
  status.classList.toggle('error-message', error);
}

function element(tag, attributes = {}, ...content) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== null && value !== undefined) node.setAttribute(key, value);
  }
  node.append(...content.flat().filter(part => part !== null && part !== undefined));
  return node;
}

function cellLink(id) {
  return element('button', { type: 'button', class: 'cell-link', 'data-jump': id }, id);
}

function labelValue(value) {
  return value == null || value === '' ? 'Blank' : display(value);
}

function goto(id, focus = false) {
  active = id;
  const point = coordinates(id);
  if (point.row < top || point.row >= top + height) top = Math.floor(point.row / height) * height;
  if (point.column < left || point.column >= left + width) left = Math.floor(point.column / width) * width;
  render();
  if (focus) $('viewport').querySelector('[data-cell="' + active + '"]')?.focus();
}

function page(rowOffset, columnOffset) {
  const nextRow = Math.max(0, Math.min(rows - 1, top + rowOffset * height));
  const nextColumn = Math.max(0, Math.min(columns - 1, left + columnOffset * width));
  goto(address(nextRow, nextColumn));
}

function renderGrid() {
  const endRow = Math.min(rows, top + height);
  const endColumn = Math.min(columns, left + width);
  const recalculated = new Set(last?.evaluated.map(item => item.cell));
  const refs = new Set(workbook.precedents(active));
  const headers = [element('th', { class: 'index', scope: 'col' }, element('span', { class: 'sr' }, 'Row'))];
  for (let c = left; c < endColumn; c++) headers.push(element('th', { scope: 'col' }, String.fromCharCode(c + 65)));
  const body = [];
  for (let r = top; r < endRow; r++) {
    const line = [element('th', { class: 'index', scope: 'row' }, String(r + 1))];
    for (let c = left; c < endColumn; c++) {
      const id = address(r, c);
      const value = workbook.value(id);
      const text = display(value);
      const flags = [];
      if (active === id) flags.push('selected');
      if (refs.has(id)) flags.push('precedent');
      if (last?.edited === id && last.changed) flags.push('edited');
      if (recalculated.has(id)) flags.push('evaluated');
      if (isError(value)) flags.push('cell-error');
      const button = element('button', {
        type: 'button', 'data-cell': id, class: flags.join(' '), tabindex: active === id ? '0' : '-1',
        'aria-label': id + ', ' + labelValue(value), 'aria-pressed': String(active === id), title: id + ' ' + text,
      }, element('span', {}, text));
      line.push(element('td', {}, button));
    }
    body.push(element('tr', {}, line));
  }
  const table = element('table', { class: 'grid' }, element('caption', { class: 'sr' }, 'Spreadsheet cells'),
    element('thead', {}, element('tr', {}, headers)), element('tbody', {}, body));
  $('viewport').replaceChildren(table);
  $('range').textContent = address(top, left) + ':' + address(endRow - 1, endColumn - 1);
  $('left').disabled = left === 0;
  $('right').disabled = endColumn === columns;
  $('up').disabled = top === 0;
  $('down').disabled = endRow === rows;
}

function links(label, values) {
  return element('section', { class: 'edge-group' }, element('h3', {}, label),
    values.length ? element('ul', { class: 'nodes' }, values.map(id => element('li', {}, cellLink(id)))) :
      element('p', { class: 'quiet' }, 'None'));
}

function renderInspector() {
  const value = workbook.value(active);
  const box = element('div', { class: 'current-value' }, element('span', {}, 'Computed value'),
    element('strong', { class: isError(value) ? 'cell-error' : '' }, labelValue(value)));
  if (isError(value)) box.append(element('p', { class: 'quiet' }, value.detail));
  $('inspect-address').textContent = active;
  $('details').replaceChildren(box, links('Direct precedents', workbook.precedents(active)),
    links('Direct dependents', workbook.dependents(active)));
}

function renderReport() {
  const content = $('report');
  const count = last?.evaluated.length ?? 0;
  $('change-count').textContent = last?.changed ? last.edited + ' edited · ' + count + ' evaluated' : '';
  if (!count) {
    content.replaceChildren(element('p', { class: 'empty' }, last?.changed
      ? 'The edit did not require any formula evaluation.' : 'Apply an edit to trace its recalculation.'));
    return;
  }
  const header = element('thead', {}, element('tr', {},
    ['Cell', 'Before', 'After', 'Cause and dependency changes'].map(text => element('th', { scope: 'col' }, text))));
  const body = element('tbody', {}, last.evaluated.map(item => {
    const cause = item.cell === last.edited ? 'Formula edited' :
      item.causes.length ? 'Invalidated through ' + item.causes.join(', ') : 'Needed during recalculation';
    const details = [
      cause, item.added.length ? 'Added ' + item.added.join(', ') : null,
      item.removed.length ? 'Removed ' + item.removed.join(', ') : null,
    ].filter(Boolean);
    return element('tr', {}, element('th', { scope: 'row' }, cellLink(item.cell)),
      element('td', {}, labelValue(item.previous)), element('td', {}, labelValue(item.value)),
      element('td', {}, details.map(text => element('div', {}, text))));
  }));
  content.replaceChildren(element('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Scrollable recalculation report' },
    element('table', { class: 'evaluation' }, element('caption', { class: 'sr' }, 'Evaluated formulas'), header, body)));
}

function render() {
  $('title').textContent = workbook.title;
  $('selected-address').textContent = active;
  $('jump-id').value = active;
  $('formula').value = workbook.source(active);
  renderGrid();
  renderInspector();
  renderReport();
}

function switchWorkbook(next, message) {
  workbook = next;
  last = null;
  top = 0;
  left = 0;
  announce(message);
  remember();
  goto('A1');
}

$('edit').addEventListener('submit', event => {
  event.preventDefault();
  apply();
});
function apply() {
  try {
    last = workbook.edit(active, $('formula').value);
    const count = last.evaluated.length;
    announce(last.changed ? 'Updated ' + active + '. ' + count + (count === 1 ? ' formula evaluated.' : ' formulas evaluated.') : 'Cell input matches the previous value.');
    remember();
    render();
  } catch (error) { announce(error.message, true); }
}
$('formula').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); apply(); }
});

$('jump').addEventListener('submit', event => {
  event.preventDefault();
  const id = canonical($('jump-id').value);
  if (id) goto(id, true);
  else announce('Enter an address from A1 to Z128.', true);
});
for (const [id, r, c] of [['left', 0, -1], ['right', 0, 1], ['up', -1, 0], ['down', 1, 0]]) {
  $(id).addEventListener('click', () => page(r, c));
}

$('viewport').addEventListener('click', event => {
  const cell = event.target.closest('[data-cell]');
  if (cell) goto(cell.dataset.cell, true);
});
$('viewport').addEventListener('keydown', event => {
  const id = event.target.dataset.cell;
  if (!id) return;
  const point = coordinates(id);
  const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  if (arrows[event.key]) {
    event.preventDefault();
    const [dr, dc] = arrows[event.key];
    goto(address(Math.max(0, Math.min(rows - 1, point.row + dr)), Math.max(0, Math.min(columns - 1, point.column + dc))), true);
  } else if (event.key === 'Enter' || event.key === 'F2') {
    event.preventDefault();
    $('formula').focus();
    $('formula').select();
  }
});
for (const section of ['details', 'report']) {
  $(section).addEventListener('click', event => {
    const target = event.target.closest('[data-jump]');
    if (target) goto(target.dataset.jump, true);
  });
}
$('sample').addEventListener('click', () => {
  if (confirm('Replace this workbook with the sample? Export JSON first to keep a copy.')) {
    switchWorkbook(new Workbook(sample), 'Sample loaded.');
  }
});
$('new').addEventListener('click', () => {
  if (confirm('Replace this workbook with a blank sheet? Export JSON first to keep a copy.')) {
    switchWorkbook(new Workbook(), 'New sheet created.');
  }
});
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async event => {
  const input = event.target;
  const file = input.files[0];
  if (!file) return;
  try {
    if (file.size > maxBytes) throw new Error('Workbook files can contain up to 3 MB.');
    let data;
    try { data = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error('Workbook files must be valid UTF-8.'); }
    const filename = file.name.toLowerCase();
    let next;
    if (filename.endsWith('.json')) next = new Workbook(JSON.parse(data));
    else if (filename.endsWith('.csv')) next = fromCsv(data, file.name.slice(0, -4).slice(0, 80).trim() || 'Imported CSV');
    else throw new Error('Choose a JSON or CSV workbook file.');
    if (confirm('Replace this workbook with the imported file? Export JSON first to keep a copy.')) {
      switchWorkbook(next, 'Workbook imported.');
    }
  } catch (error) { announce(error.message, true); }
  finally { input.value = ''; }
});

function download(content, type, filename) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = element('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce('Workbook exported.');
}
$('export').addEventListener('click', () => download(JSON.stringify(workbook.document(), null, 2) + '\n', 'application/json', 'calcweft.json'));
$('csv').addEventListener('click', () => download(toCsv(workbook), 'text/csv', 'calcweft-values.csv'));

render();
