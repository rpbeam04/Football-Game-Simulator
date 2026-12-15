export function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

export function logit(probability: number): number {
  const p = clamp(probability, 0.0001, 0.9999);
  return Math.log(p / (1 - p));
}

/** Move a probability up or down by a rating edge without ever leaving 0-1. */
export function adjust(probability: number, shift: number): number {
  return 1 / (1 + Math.exp(-(logit(probability) + shift)));
}

/** Read a calibrated quantile table at position u (0-1). */
export function quantile(table: number[], u: number): number {
  const position = clamp(u, 0, 1) * (table.length - 1);
  const low = Math.floor(position);
  const high = Math.min(low + 1, table.length - 1);
  return table[low] + (table[high] - table[low]) * (position - low);
}
