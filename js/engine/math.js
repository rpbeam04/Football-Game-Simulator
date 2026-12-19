export function clamp(value, low, high) {
    return Math.min(Math.max(value, low), high);
}
export function logit(probability) {
    const p = clamp(probability, 0.0001, 0.9999);
    return Math.log(p / (1 - p));
}
/** Move a probability up or down by a rating edge without ever leaving 0-1. */
export function adjust(probability, shift) {
    return 1 / (1 + Math.exp(-(logit(probability) + shift)));
}
/** Read a calibrated quantile table at position u (0-1). */
export function quantile(table, u) {
    const position = clamp(u, 0, 1) * (table.length - 1);
    const low = Math.floor(position);
    const high = Math.min(low + 1, table.length - 1);
    return table[low] + (table[high] - table[low]) * (position - low);
}
