import { addressOrder, canonical } from './address.js';
import { evaluate, fault, literal, maxReads, parse } from './formula.js';

export const maxSource = 512;
export const maxPopulated = 768;
export const maxBytes = 3_000_000;

function validateSource(value) {
  if (typeof value !== 'string' || value.length > maxSource) {
    throw new Error('Cell input must be text with at most 512 characters.');
  }
  return value;
}

function* formulaIterator(raw) {
  let expression;
  try { expression = parse(raw.slice(1)); }
  catch (error) { return fault('#PARSE!', error.message); }
  const value = yield* evaluate(expression);
  return Array.isArray(value) ? fault('#VALUE!', 'Use a function to reduce a range to one value.') : value;
}

export class Workbook {
  #raw = new Map();
  #values = new Map();
  #precedents = new Map();
  #dependents = new Map();
  #title;

  constructor(document = { version: 1, title: 'Untitled sheet', cells: [] }) {
    if (!document || document.version !== 1 || typeof document.title !== 'string' ||
      !document.title.trim() || document.title.length > 80 || !Array.isArray(document.cells) ||
      document.cells.length > maxPopulated) {
      throw new Error('Expected a version 1 sheet with a title and up to 768 cell entries.');
    }
    this.#title = document.title.trim();
    const seen = new Set();
    for (const entry of document.cells) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new Error('Each cell must contain its address and input.');
      const id = canonical(entry[0]);
      if (!id || seen.has(id)) throw new Error('A cell address is invalid or occurs more than once.');
      const raw = validateSource(entry[1]);
      seen.add(id);
      if (raw) this.#raw.set(id, raw);
    }
    for (const id of seen) this.#resolve(id);
  }

  get title() { return this.#title; }

  source(id) { return this.#raw.get(this.#requireAddress(id)) ?? ''; }

  value(id) { return this.#resolve(this.#requireAddress(id)); }

  precedents(id) {
    return [...(this.#precedents.get(this.#requireAddress(id)) ?? [])].sort(addressOrder);
  }

  dependents(id) {
    return [...(this.#dependents.get(this.#requireAddress(id)) ?? [])].sort(addressOrder);
  }

  entries() {
    return [...this.#raw].sort((a, b) => addressOrder(a[0], b[0]));
  }

  document() {
    return { version: 1, title: this.title, cells: this.entries() };
  }

  edit(input, raw) {
    const id = this.#requireAddress(input);
    validateSource(raw);
    const previousSource = this.#raw.get(id) ?? '';
    if (previousSource === raw) return { edited: id, changed: false, evaluated: [] };
    if (!previousSource && raw && this.#raw.size >= maxPopulated) throw new Error('This sheet already has 768 populated cells.');

    const affected = [id];
    const reasons = new Map([[id, new Set()]]);
    for (const cell of affected) {
      for (const downstream of this.#dependents.get(cell) ?? []) {
        if (!reasons.has(downstream)) {
          reasons.set(downstream, new Set());
          affected.push(downstream);
        }
        reasons.get(downstream).add(cell);
      }
    }
    const prior = new Map(affected.map(cell => [cell, { value: this.#values.get(cell) ?? null, references: new Set(this.#precedents.get(cell)) }]));
    if (raw) this.#raw.set(id, raw);
    else this.#raw.delete(id);
    for (const cell of affected) this.#values.delete(cell);

    const evaluated = [];
    for (const cell of affected) this.#resolve(cell, evaluated);
    return {
      edited: id,
      changed: true,
      evaluated: evaluated.map(cell => {
        const before = prior.get(cell) ?? { value: null, references: new Set() };
        const after = this.precedents(cell);
        return {
          cell,
          previous: before.value,
          value: this.#values.get(cell),
          causes: [...(reasons.get(cell) ?? [])].sort(addressOrder),
          added: after.filter(ref => !before.references.has(ref)),
          removed: [...before.references].filter(ref => !after.includes(ref)).sort(addressOrder),
        };
      }),
    };
  }

  #requireAddress(id) {
    const result = canonical(id);
    if (!result) throw new Error('Address is outside A1 to Z128.');
    return result;
  }

  #replaceReferences(id, references) {
    const before = this.#precedents.get(id) ?? new Set();
    for (const ref of before) {
      if (references.has(ref)) continue;
      const reverse = this.#dependents.get(ref);
      reverse.delete(id);
      if (!reverse.size) this.#dependents.delete(ref);
    }
    for (const ref of references) {
      if (!this.#dependents.has(ref)) this.#dependents.set(ref, new Set());
      this.#dependents.get(ref).add(id);
    }
    if (references.size) this.#precedents.set(id, references);
    else this.#precedents.delete(id);
  }

  #resolve(id, evaluated) {
    if (this.#values.has(id)) return this.#values.get(id);
    const active = new Map();
    const stack = [];
    const push = cell => {
      const raw = this.#raw.get(cell);
      if (!raw?.startsWith('=')) {
        const value = literal(raw);
        this.#replaceReferences(cell, new Set());
        this.#values.set(cell, value);
        return value;
      }
      active.set(cell, stack.length);
      stack.push({ cell, generator: formulaIterator(raw), references: new Set(), reads: 0 });
      return undefined;
    };
    const finish = value => {
      const frame = stack.pop();
      active.delete(frame.cell);
      this.#replaceReferences(frame.cell, frame.references);
      this.#values.set(frame.cell, value);
      evaluated?.push(frame.cell);
      return value;
    };

    let reply = push(id);
    while (stack.length) {
      const frame = stack[stack.length - 1];
      const next = frame.generator.next(reply);
      if (next.done) {
        reply = finish(next.value);
        continue;
      }
      if (++frame.reads > maxReads) {
        reply = finish(fault('#LIMIT!', 'A formula can read at most 256 cells.'));
        continue;
      }
      const ref = next.value;
      frame.references.add(ref);
      if (active.has(ref)) {
        const cycle = stack.slice(active.get(ref)).map(entry => entry.cell);
        cycle.sort(addressOrder);
        reply = fault('#CYCLE!', 'Circular reference through ' + cycle.join(', ') + '.');
      } else if (this.#values.has(ref)) {
        reply = this.#values.get(ref);
      } else {
        reply = push(ref);
      }
    }
    return reply;
  }
}
