import { canonical, referenceRange } from './address.js';

export const maxReads = 256;
const maxTokens = 200;
const numericText = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const word = /^[A-Z_][A-Z0-9_.]*/i;
const refShape = /^[A-Z]+\d+$/i;
const precedence = new Map([['=', 1], ['<>', 1], ['<', 1], ['<=', 1], ['>', 1], ['>=', 1],
  ['&', 2], ['+', 3], ['-', 3], ['*', 4], ['/', 4]]);

export function fault(code, detail) {
  return Object.freeze({ code, detail });
}

export function isError(value) {
  return value !== null && typeof value === 'object' && typeof value.code === 'string';
}

export function display(value) {
  if (isError(value)) return value.code;
  if (value == null) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

export function literal(source) {
  if (!source) return null;
  if (source.startsWith("'")) return source.slice(1);
  const text = source.trim();
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return finite(Number(text));
  if (/^true$/i.test(text)) return true;
  if (/^false$/i.test(text)) return false;
  return source;
}

function tokens(source) {
  const list = [];
  let index = 0;
  while (index < source.length) {
    if (/\s/.test(source[index])) { index++; continue; }
    if (list.length >= maxTokens) throw new Error('Formula exceeds the token limit.');
    const at = index + 1;
    const char = source[index];
    if (char === '"') {
      let text = '';
      index++;
      let closed = false;
      while (index < source.length) {
        const next = source[index++];
        if (next !== '"') text += next;
        else if (source[index] === '"') { text += '"'; index++; }
        else { closed = true; break; }
      }
      if (!closed) throw new Error('Unclosed text literal.');
      list.push({ type: 'literal', value: text, at });
      continue;
    }
    const rest = source.slice(index);
    const number = numericText.exec(rest);
    if (number) {
      list.push({ type: 'literal', value: finite(Number(number[0])), at });
      index += number[0].length;
      continue;
    }
    const name = word.exec(rest);
    if (name) {
      list.push({ type: 'word', value: name[0].toUpperCase(), at });
      index += name[0].length;
      continue;
    }
    const pair = source.slice(index, index + 2);
    if (['<>', '<=', '>='].includes(pair)) {
      list.push({ type: pair, at });
      index += 2;
    } else if ('=<>:+-*/&,()'.includes(char)) {
      list.push({ type: char, at });
      index++;
    } else throw new Error('Unexpected formula character at column ' + at + '.');
  }
  list.push({ type: 'end', at: source.length + 1 });
  return list;
}

export function parse(formula) {
  const list = tokens(formula);
  let next = 0;
  const peek = () => list[next];
  const consume = type => peek().type === type ? list[next++] : null;
  function expect(type) {
    const token = consume(type);
    if (!token) throw new Error('Expected ' + type + ' at column ' + peek().at + '.');
    return token;
  }

  function expression(minimum, depth) {
    if (depth > 32) throw new Error('Formula nesting limit exceeded.');
    const token = list[next++];
    let result;
    if (token.type === 'literal') result = { kind: 'constant', value: token.value };
    else if (token.type === '+' || token.type === '-') result = { kind: 'unary', op: token.type, inner: expression(5, depth + 1) };
    else if (token.type === '(') {
      result = expression(0, depth + 1);
      expect(')');
    } else if (token.type === 'word') {
      const name = token.value;
      if (consume('(')) {
        const args = [];
        if (!consume(')')) {
          do { args.push(expression(0, depth + 1)); } while (consume(','));
          expect(')');
        }
        result = { kind: 'call', name, args };
      } else if (name === 'TRUE' || name === 'FALSE') result = { kind: 'constant', value: name === 'TRUE' };
      else if (refShape.test(name)) {
        if (consume(':')) {
          const last = expect('word').value;
          result = { kind: 'range', start: name, end: last };
        } else result = { kind: 'cell', address: name };
      } else result = { kind: 'constant', value: fault('#NAME?', 'Unknown name ' + name + '.') };
    } else throw new Error('Expected an expression at column ' + token.at + '.');
    while (precedence.has(peek().type) && precedence.get(peek().type) >= minimum) {
      const op = list[next++].type;
      result = { kind: 'binary', op, left: result, right: expression(precedence.get(op) + 1, depth + 1) };
    }
    return result;
  }
  const result = expression(0, 0);
  expect('end');
  return result;
}

function number(value) {
  if (typeof value === 'number') return value;
  if (value === null) return 0;
  if (typeof value === 'boolean') return Number(value);
  return fault('#VALUE!', 'The operation requires a number.');
}

function finite(value) {
  return Number.isFinite(value) ? value : fault('#NUM!', 'The result is outside the finite numeric range.');
}

function binary(op, left, right) {
  if (Array.isArray(left) || Array.isArray(right)) return fault('#VALUE!', 'The operation requires scalar values.');
  if (op === '=') return left === right;
  if (op === '<>') return left !== right;
  if (op === '&') {
    const combined = display(left) + display(right);
    return combined.length <= 2048 ? combined : fault('#LIMIT!', 'Text results can contain up to 2048 characters.');
  }
  const a = number(left);
  if (isError(a)) return a;
  const b = number(right);
  if (isError(b)) return b;
  switch (op) {
    case '+': return finite(a + b);
    case '-': return finite(a - b);
    case '*': return finite(a * b);
    case '/': return b === 0 ? fault('#DIV/0!', 'Division by zero.') : finite(a / b);
    case '<': return a < b;
    case '<=': return a <= b;
    case '>': return a > b;
    case '>=': return a >= b;
  }
}

function* readCell(input) {
  const id = canonical(input);
  return id ? yield id : fault('#REF!', 'Address is outside the sheet.');
}

function* readRange(first, last) {
  const ids = referenceRange(first, last);
  if (!ids) return fault('#REF!', 'Range is outside the sheet.');
  if (ids.length > maxReads) return fault('#LIMIT!', 'Range exceeds the maximum of 256 cells.');
  const values = [];
  for (const id of ids) {
    const value = yield id;
    if (isError(value)) return value;
    values.push(value);
  }
  return values;
}

function* call(name, args) {
  if (name === 'IF') {
    if (args.length !== 3) return fault('#ARGS!', 'IF requires a condition and two branches.');
    const condition = yield* evaluate(args[0]);
    if (isError(condition)) return condition;
    const truth = number(condition);
    if (isError(truth)) return truth;
    return yield* evaluate(args[truth !== 0 ? 1 : 2]);
  }
  if (name === 'INDIRECT') {
    if (args.length !== 1) return fault('#ARGS!', 'INDIRECT requires one text argument.');
    const target = yield* evaluate(args[0]);
    if (isError(target)) return target;
    if (typeof target !== 'string') return fault('#REF!', 'INDIRECT needs an address or range in text.');
    const parts = target.split(':');
    if (parts.length === 1) return yield* readCell(parts[0]);
    if (parts.length === 2) return yield* readRange(parts[0], parts[1]);
    return fault('#REF!', 'INDIRECT needs an address or range in text.');
  }
  if (name !== 'SUM' && name !== 'COUNT') return fault('#NAME?', 'Unknown function ' + name + '.');
  let result = 0;
  for (const arg of args) {
    const value = yield* evaluate(arg);
    if (isError(value)) return value;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item === 'number') result += name === 'COUNT' ? 1 : item;
    }
  }
  return finite(result);
}

// Dependencies are yielded to the workbook. Formula nesting is independent
// of the number of cells in a dependency chain.
export function* evaluate(node) {
  switch (node.kind) {
    case 'constant': return node.value;
    case 'cell': return yield* readCell(node.address);
    case 'range': return yield* readRange(node.start, node.end);
    case 'unary': {
      const value = yield* evaluate(node.inner);
      if (isError(value)) return value;
      const scalar = number(value);
      return isError(scalar) ? scalar : node.op === '-' ? finite(-scalar) : scalar;
    }
    case 'binary': {
      const left = yield* evaluate(node.left);
      if (isError(left)) return left;
      const right = yield* evaluate(node.right);
      return isError(right) ? right : binary(node.op, left, right);
    }
    case 'call': return yield* call(node.name, node.args);
  }
}
