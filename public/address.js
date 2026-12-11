export const columns = 26;
export const rows = 128;

export function address(row, column) {
  return String.fromCharCode(65 + column) + (row + 1);
}

export function coordinates(value) {
  if (typeof value !== 'string') return null;
  const match = /^([A-Z])([1-9]\d{0,2})$/i.exec(value.trim());
  if (!match) return null;
  const row = Number(match[2]) - 1;
  return row < rows ? { row, column: match[1].toUpperCase().charCodeAt(0) - 65 } : null;
}

export function canonical(value) {
  const point = coordinates(value);
  return point ? address(point.row, point.column) : null;
}

export function referenceRange(first, last) {
  const a = coordinates(first);
  const b = coordinates(last);
  if (!a || !b) return null;
  const cells = [];
  for (let row = Math.min(a.row, b.row); row <= Math.max(a.row, b.row); row++) {
    for (let column = Math.min(a.column, b.column); column <= Math.max(a.column, b.column); column++) {
      cells.push(address(row, column));
    }
  }
  return cells;
}

export function addressOrder(a, b) {
  const left = coordinates(a);
  const right = coordinates(b);
  return left.row - right.row || left.column - right.column;
}
