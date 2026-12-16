/** Evenly spaced "nice" ticks (steps of 1/2/5 × 10^n) from 0 up to a max that covers `max`. */
export function niceTicks(max: number, count = 5): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const n = Math.ceil(max / step - 1e-9);
  // toPrecision strips float noise like 0.30000000000000004
  return Array.from({ length: n + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

export function formatFrequency(val: number): string {
  if (val <= 0) return "0%";
  if (val < 0.1) return `${val.toFixed(2)}%`;
  const s = val.toFixed(1);
  return s.endsWith(".0") ? `${s.slice(0, -2)}%` : `${s}%`;
}
