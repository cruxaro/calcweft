import assert from 'node:assert/strict';
import test from 'node:test';
import { address, addressOrder } from '../public/address.js';
import { evaluate, fault, isError, literal, maxReads, parse } from '../public/formula.js';
import { Workbook } from '../public/workbook.js';
import { fromCsv, toCsv } from '../public/files.js';

const make = cells => new Workbook({ version: 1, title: 'Test sheet', cells });
const entries = sheet => sheet.entries().map(([id]) => [id, comparable(sheet.value(id))]);
const comparable = value => isError(value) ? value.code : value;

// Recompute each root from raw input with a fresh recursion stack. This oracle
// shares expression semantics while using no workbook cache or dependency graph.
function fullOracle(sheet) {
  const source = new Map(sheet.entries());
  function resolve(id, parents = new Set()) {
    if (parents.has(id)) return fault('#CYCLE!', '');
    const raw = source.get(id);
    if (!raw?.startsWith('=')) return literal(raw);
    let expression;
    try { expression = parse(raw.slice(1)); }
    catch { return fault('#PARSE!', ''); }
    const path = new Set([...parents, id]);
    const interpreter = evaluate(expression);
    let reply;
    for (let calls = 0; calls <= maxReads; calls++) {
      const next = interpreter.next(reply);
      if (next.done) return Array.isArray(next.value) ? fault('#VALUE!', '') : next.value;
      if (calls === maxReads) return fault('#LIMIT!', '');
      reply = resolve(next.value, path);
    }
  }
  return sheet.entries().map(([id]) => [id, comparable(resolve(id))]);
}

test('dynamic targets and ranges update only dependent formula paths', () => {
  const sheet = make([['A1', '5'], ['A2', '9'], ['B1', 'A2'], ['C1', '=INDIRECT(B1)'],
    ['D1', '=SUM(A1:A3)'], ['E1', '=IF(A1>0,C1,A3)']]);
  assert.equal(sheet.value('C1'), 9);
  assert.deepEqual(sheet.precedents('C1'), ['B1', 'A2']);
  const pointer = sheet.edit('B1', 'A3');
  const entry = pointer.evaluated.find(row => row.cell === 'C1');
  assert.deepEqual(entry, { cell: 'C1', previous: 9, value: null, causes: ['B1'], added: ['A3'], removed: ['A2'] });

  const old = sheet.edit('A2', '12');
  assert.deepEqual(old.evaluated.map(row => row.cell), ['D1']);
  assert.deepEqual(sheet.dependents('A2'), ['D1']);

  const next = sheet.edit('A3', '11');
  assert.deepEqual(next.evaluated.map(row => row.cell).sort(addressOrder), ['C1', 'D1', 'E1']);
  assert.equal(sheet.value('E1'), 11);
  assert.deepEqual(entries(sheet), fullOracle(sheet));
});

test('cycles and propagated errors can be repaired by an edit', () => {
  const sheet = make([['A1', '=B1+1'], ['B1', '=A1'], ['C1', '=SUM(A1:B1)'],
    ['D1', '=1/0'], ['E1', '=D1+1'], ['F1', '=INDIRECT("A130")']]);
  assert.deepEqual(entries(sheet), [['A1', '#CYCLE!'], ['B1', '#CYCLE!'], ['C1', '#CYCLE!'],
    ['D1', '#DIV/0!'], ['E1', '#DIV/0!'], ['F1', '#REF!']]);
  sheet.edit('B1', '2');
  assert.equal(sheet.value('A1'), 3);
  assert.equal(sheet.value('C1'), 5);
  assert.deepEqual(sheet.precedents('B1'), []);
  assert.deepEqual(entries(sheet), fullOracle(sheet));
});

test('retargets lazy and dynamic dependencies after cached errors', () => {
  const sheet = make([['A1', '5'], ['A2', '9'], ['A3', 'true'], ['B1', 'A2'],
    ['C1', '=IF(A3,INDIRECT(B1),A1)'], ['D1', '=C1*2']]);
  const transitions = [
    ['B1', 'C1', '#CYCLE!', '#CYCLE!', ['A3', 'B1', 'C1']],
    ['A3', 'false', 5, 10, ['A1', 'A3']],
    ['B1', 'Z129', 5, 10, ['A1', 'A3']],
    ['A3', 'true', '#REF!', '#REF!', ['A3', 'B1']],
    ['B1', 'A2', 9, 18, ['A2', 'A3', 'B1']],
  ];
  for (const [id, raw, indirect, downstream, edges] of transitions) {
    sheet.edit(id, raw);
    assert.equal(comparable(sheet.value('C1')), indirect);
    assert.equal(comparable(sheet.value('D1')), downstream);
    assert.deepEqual(sheet.precedents('C1'), edges.sort(addressOrder));
    assert.deepEqual(entries(sheet), fullOracle(sheet));
  }
});

test('iterates a long chain without using host recursion for cell traversal', () => {
  const ids = Array.from({ length: 730 }, (_, i) => address(Math.floor(i / 26), i % 26));
  const initial = ids.map((id, i) => [id, i ? '=' + ids[i - 1] + '+1' : '1']);
  // Start at the deep end to force the entire dependency chain to evaluate.
  const sheet = make(initial.reverse());
  assert.equal(sheet.value(ids.at(-1)), 730);
  assert.equal(sheet.edit(ids[0], '2').evaluated.length, 729);
  assert.equal(sheet.value(ids.at(-1)), 731);
});

test('incremental results agree with uncached recalculation across repeated edits', () => {
  let seed = 19;
  const draw = max => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor(seed / 2 ** 32 * max);
  };
  const sheet = make([['A1', '7'], ['A2', '2'], ['A3', 'true'], ['B1', 'A2'], ['C1', '=IF(A3,INDIRECT(B1),A1)'],
    ['D1', '=C1*2'], ['E1', '=SUM(A1:A3)+D1'], ['F1', '=D1/(A2-2)'], ['G1', '=COUNT(A1:D1)']]);
  for (let i = 0; i < 160; i++) {
    const choices = [
      ['A1', String(draw(20) - 10)], ['A2', String(draw(11) - 5)], ['A3', draw(2) ? 'true' : 'false'],
      ['B1', ['A1', 'A2', 'C1', 'Z60'][draw(4)]], ['F1', draw(2) ? '=D1/(A2-2)' : '=C1+2'],
    ];
    const [id, value] = choices[draw(choices.length)];
    sheet.edit(id, value);
    assert.deepEqual(entries(sheet), fullOracle(sheet), 'edit ' + i);
  }
});

test('keeps imports bounded, retains JSON formulas, and exports CSV text safely', () => {
  const sheet = fromCsv('12,"=text","a,b"\r\n"quoted ""data""",,7', 'CSV fixture');
  assert.equal(sheet.value('A1'), 12);
  assert.equal(sheet.value('B1'), '=text');
  assert.equal(sheet.value('C1'), 'a,b');
  assert.equal(sheet.value('A2'), 'quoted "data"');
  assert.equal(sheet.value('C2'), 7);
  sheet.edit('B2', '=SUM(A1,C2)');
  assert.match(toCsv(sheet), /"'=text"/);
  assert.equal(make(sheet.document().cells).value('B2'), 19);
  assert.throws(() => fromCsv('"bad"tail'), /after a quoted/);
  assert.throws(() => make([['A1', '1'], ['a1', '2']]), /more than once/);
  assert.throws(() => sheet.edit('A1', 'a'.repeat(513)), /512/);
});
